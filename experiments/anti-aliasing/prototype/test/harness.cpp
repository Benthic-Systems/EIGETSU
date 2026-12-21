// Offline harness for the FateSR AA prototype.
//
// It creates the same DXGI factory + D3D11 device path the game uses, renders a
// procedural test scene at 1080p, renders the identical scene at 4x and box
// downsamples it as ground truth, then presents the 1080p image once so the
// proxy dxgi.dll can apply and capture its AA pass.
//
// No game files are read or written.

#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif

#include <windows.h>
#include <d3d11.h>
#include <dxgi.h>
#include <dxgi1_2.h>
#include <d3dcompiler.h>

#include <cstdint>
#include <cstdio>
#include <cstring>
#include <string>
#include <vector>

#include "dispatch_math.h"

static const UINT kWidth = 1920;
static const UINT kHeight = 1080;

static const char* kSceneShader = R"HLSL(
struct VSOut
{
    float4 Position : SV_Position;
    float2 Uv       : TEXCOORD0;
};

VSOut VS(uint id : SV_VertexID)
{
    VSOut o;
    float2 p = float2((id << 1) & 2, id & 2);
    o.Uv = p;
    o.Position = float4(p * float2(2.0, -2.0) + float2(-1.0, 1.0), 0.0, 1.0);
    return o;
}

float3 SceneColor(float2 uv)
{
    float2 p = uv * float2(1920.0, 1080.0);
    float3 col = lerp(float3(0.04, 0.05, 0.07), float3(0.18, 0.16, 0.14), uv.y);

    // Rotated families of one-pixel lines.
    [unroll] for (int i = 0; i < 5; ++i)
    {
        float a = 0.22 + i * 0.31;
        float2 n = float2(-sin(a), cos(a));
        float d = abs(frac(dot(p, n) / 7.0) - 0.5) * 7.0;
        col = lerp(col, float3(0.92, 0.88, 0.78), 1.0 - step(1.0, d));
    }

    // Circle outlines.
    [unroll] for (int j = 0; j < 3; ++j)
    {
        float radius = 60.0 + j * 90.0;
        float d = abs(length(p - float2(420.0, 330.0)) - radius);
        col = lerp(col, float3(0.75, 0.85, 0.95), 1.0 - step(1.0, d));
    }

    // Fine checkerboard.
    float2 cell = floor(p / 4.0);
    float checker = frac((cell.x + cell.y) * 0.5) * 2.0;
    float inBox = step(1000.0, p.x) * step(p.x, 1240.0) * step(120.0, p.y) * step(p.y, 360.0);
    col = lerp(col, lerp(float3(0.05, 0.05, 0.05), float3(0.85, 0.85, 0.85), checker), inBox);

    // Zone plate.
    float2 z = p - float2(1580.0, 760.0);
    float r = length(z);
    float zp = 0.5 + 0.5 * sin(r * r * 0.0018);
    col = lerp(col, zp.xxx, 1.0 - step(230.0, r));

    // Colored edges.
    float band = step(100.0, p.y) * step(p.y, 220.0);
    float stripe = frac(p.x / 12.0);
    float3 colored = lerp(float3(0.9, 0.1, 0.1), float3(0.1, 0.8, 0.2), stripe);
    col = lerp(col, colored, band * step(1300.0, p.x));

    return col;
}

float4 PS_Scene(VSOut i) : SV_Target
{
    return float4(SceneColor(i.Uv), 1.0);
}

Texture2D SourceTexture : register(t0);
SamplerState PointSampler : register(s0);

float4 PS_Downsample(VSOut i) : SV_Target
{
    int2 base = int2(i.Uv * float2(1920.0, 1080.0)) * 4;
    float3 sum = 0.0;
    [unroll] for (int y = 0; y < 4; ++y)
    {
        [unroll] for (int x = 0; x < 4; ++x)
        {
            sum += SourceTexture.Load(int3(base + int2(x, y), 0)).rgb;
        }
    }
    return float4(sum / 16.0, 1.0);
}
)HLSL";

template <typename T>
static void SafeRelease(T*& pointer)
{
    if (pointer)
    {
        pointer->Release();
        pointer = nullptr;
    }
}

static bool SaveBmp(ID3D11Device* device, ID3D11DeviceContext* context,
                    ID3D11Texture2D* texture, const wchar_t* path)
{
    D3D11_TEXTURE2D_DESC desc = {};
    texture->GetDesc(&desc);

    const bool bgra = desc.Format == DXGI_FORMAT_B8G8R8A8_UNORM || desc.Format == DXGI_FORMAT_B8G8R8A8_UNORM_SRGB;
    const bool rgba = desc.Format == DXGI_FORMAT_R8G8B8A8_UNORM || desc.Format == DXGI_FORMAT_R8G8B8A8_UNORM_SRGB;
    if (!bgra && !rgba)
    {
        printf("save: unsupported format %u\n", (unsigned)desc.Format);
        return false;
    }

    D3D11_TEXTURE2D_DESC stagingDesc = desc;
    stagingDesc.BindFlags = 0;
    stagingDesc.MiscFlags = 0;
    stagingDesc.CPUAccessFlags = D3D11_CPU_ACCESS_READ;
    stagingDesc.Usage = D3D11_USAGE_STAGING;

    ID3D11Texture2D* staging = nullptr;
    if (FAILED(device->CreateTexture2D(&stagingDesc, nullptr, &staging)))
        return false;
    context->CopyResource(staging, texture);

    D3D11_MAPPED_SUBRESOURCE mapped = {};
    if (FAILED(context->Map(staging, 0, D3D11_MAP_READ, 0, &mapped)))
    {
        staging->Release();
        return false;
    }

    const UINT width = desc.Width;
    const UINT height = desc.Height;
    const UINT rowBytes = width * 3;
    const UINT padding = (4 - (rowBytes % 4)) % 4;
    const UINT imageBytes = (rowBytes + padding) * height;
    const UINT fileBytes = 54 + imageBytes;

    FILE* file = nullptr;
    _wfopen_s(&file, path, L"wb");
    if (!file)
    {
        context->Unmap(staging, 0);
        staging->Release();
        return false;
    }

    unsigned char header[54] = {};
    header[0] = 'B';
    header[1] = 'M';
    memcpy(&header[2], &fileBytes, 4);
    UINT offset = 54;
    memcpy(&header[10], &offset, 4);
    UINT dibSize = 40;
    memcpy(&header[14], &dibSize, 4);
    memcpy(&header[18], &width, 4);
    memcpy(&header[22], &height, 4);
    unsigned short planes = 1;
    memcpy(&header[26], &planes, 2);
    unsigned short bits = 24;
    memcpy(&header[28], &bits, 2);
    memcpy(&header[34], &imageBytes, 4);
    fwrite(header, 1, sizeof(header), file);

    const unsigned char* source = static_cast<const unsigned char*>(mapped.pData);
    std::vector<unsigned char> row(rowBytes + padding, 0);
    for (UINT y = 0; y < height; ++y)
    {
        const unsigned char* line = source + (height - 1 - y) * mapped.RowPitch;
        for (UINT x = 0; x < width; ++x)
        {
            const unsigned char* pixel = line + x * 4;
            row[x * 3 + 0] = bgra ? pixel[0] : pixel[2];
            row[x * 3 + 1] = pixel[1];
            row[x * 3 + 2] = bgra ? pixel[2] : pixel[0];
        }
        fwrite(row.data(), 1, row.size(), file);
    }

    fclose(file);
    context->Unmap(staging, 0);
    staging->Release();
    return true;
}

static bool LoadBmp(const char* path, std::vector<unsigned char>& rgba, UINT& width, UINT& height)
{
    FILE* file = nullptr;
    fopen_s(&file, path, "rb");
    if (!file)
        return false;

    unsigned char header[54] = {};
    if (fread(header, 1, sizeof(header), file) != sizeof(header) || header[0] != 'B' || header[1] != 'M')
    {
        fclose(file);
        return false;
    }

    int w = 0;
    int h = 0;
    int bits = 0;
    UINT offset = 0;
    memcpy(&offset, &header[10], 4);
    memcpy(&w, &header[18], 4);
    memcpy(&h, &header[22], 4);
    memcpy(&bits, &header[28], 2);
    if (bits != 24 || w <= 0 || h <= 0)
    {
        fclose(file);
        return false;
    }

    const UINT stride = ((UINT)w * 3 + 3) & ~3u;
    std::vector<unsigned char> row(stride);
    rgba.assign((size_t)w * h * 4, 255);
    fseek(file, offset, SEEK_SET);
    for (int y = 0; y < h; ++y)
    {
        if (fread(row.data(), 1, stride, file) != stride)
        {
            fclose(file);
            return false;
        }
        const int destY = h - 1 - y;
        for (int x = 0; x < w; ++x)
        {
            unsigned char* dest = &rgba[((size_t)destY * w + x) * 4];
            dest[0] = row[x * 3 + 2];
            dest[1] = row[x * 3 + 1];
            dest[2] = row[x * 3 + 0];
        }
    }
    fclose(file);
    width = (UINT)w;
    height = (UINT)h;
    return true;
}

static ID3DBlob* Compile(const char* source, const char* entry, const char* target)
{
    ID3DBlob* blob = nullptr;
    ID3DBlob* errors = nullptr;
    HRESULT hr = D3DCompile(source, strlen(source), "harness.hlsl", nullptr, nullptr,
                           entry, target, D3DCOMPILE_OPTIMIZATION_LEVEL3, 0, &blob, &errors);
    if (FAILED(hr))
    {
        printf("compile %s/%s failed: %s\n", entry, target,
               errors ? (const char*)errors->GetBufferPointer() : "no message");
        SafeRelease(errors);
        return nullptr;
    }
    SafeRelease(errors);
    return blob;
}

static void WriteTestIni(float threshold, float strength, float sharpness, int technique, int captureFrames, int debugMode, int enableAA)
{
    FILE* file = nullptr;
    _wfopen_s(&file, L"FateSRAA.ini", L"w");
    if (!file)
        return;
    fprintf(file,
            "[FateSRAA]\n"
            "Enabled=%d\n"
            "Technique=%d\n"
            "Strength=%.4f\n"
            "Threshold=%.4f\n"
            "Sharpness=%.4f\n"
            "DebugMode=%d\n"
            "CaptureFrames=%d\n"
            "CaptureKey=0\n"
            "ToggleKey=0\n"
            "MaxCaptureSets=1\n"
            "CaptureBefore=1\n"
            "CaptureAfter=1\n"
            "LogFrameTimes=0\n",
            enableAA, technique, strength, threshold, sharpness, debugMode, captureFrames);
    fclose(file);
}

// Checks the CMAA2 dispatch size math against the D3D11 per-dimension limit
// without creating a device. Run: harness.exe --dispatch-check
static int RunDispatchCheck()
{
    using namespace aa_dispatch;
    struct Case
    {
        const char* label;
        std::uint32_t width;
        std::uint32_t height;
        std::uint32_t process;
        std::uint32_t deferred;
        bool fits;
    };
    const Case cases[] = {
        { "1920x1080", 1920, 1080, 4050, 10800, true },
        { "3840x2160", 3840, 2160, 16200, 43200, true },
        { "4096x3071", 4096, 3071, 24568, 65515, true },
        { "4096x3072", 4096, 3072, 24576, 65536, false },
        { "5120x2457", 5120, 2457, 24570, 65520, true },
        { "5120x2458", 5120, 2458, 24580, 65547, false },
        { "5120x2880", 5120, 2880, 28800, 76800, false },
        { "7680x4320", 7680, 4320, 64800, 172800, false },
    };

    int failures = 0;
    for (const Case& c : cases)
    {
        const Cmaa2Dispatch dispatch = ComputeCmaa2Dispatch(c.width, c.height);
        const bool fits = FitsD3d11(dispatch);
        const bool ok = dispatch.processGroups == c.process && dispatch.deferredGroups == c.deferred && fits == c.fits;
        std::printf("%s %-10s process=%u deferred=%u fits=%d\n", ok ? "PASS" : "FAIL", c.label,
                    dispatch.processGroups, dispatch.deferredGroups, fits ? 1 : 0);
        if (!ok)
            ++failures;
    }

    // The process pass reaches exactly its limit at 7680x4369 while deferred
    // is already over, so the two dimensions are checked independently.
    const Cmaa2Dispatch atLimit = ComputeCmaa2Dispatch(7680, 4369);
    const bool limitOk = atLimit.processGroups == kMaxGroupsPerDimension &&
                         atLimit.deferredGroups > kMaxGroupsPerDimension && !FitsD3d11(atLimit);
    std::printf("%s process-limit process=%u deferred=%u fits=%d\n", limitOk ? "PASS" : "FAIL",
                atLimit.processGroups, atLimit.deferredGroups, FitsD3d11(atLimit) ? 1 : 0);
    if (!limitOk)
        ++failures;

    std::printf("dispatch check: %s\n", failures == 0 ? "all passed" : "FAILURES");
    return failures == 0 ? 0 : 1;
}

int main(int argc, char** argv)
{
    if (argc > 1 && std::strcmp(argv[1], "--dispatch-check") == 0)
        return RunDispatchCheck();

    float threshold = (argc > 1) ? (float)atof(argv[1]) : 0.08f;
    float strength  = (argc > 2) ? (float)atof(argv[2]) : 1.0f;
    float sharpness = (argc > 3) ? (float)atof(argv[3]) : 0.0f;
    int technique   = (argc > 4) ? atoi(argv[4]) : 2;
    int capture     = (argc > 5) ? atoi(argv[5]) : 1;
    int debugMode   = (argc > 6) ? atoi(argv[6]) : 0;
    int enableAA    = (argc > 7) ? atoi(argv[7]) : 1;
    int enableSrgb = (argc > 8) ? atoi(argv[8]) : 0;
    int resizeTest = (argc > 9) ? atoi(argv[9]) : 0;
    const char* inputPath = (argc > 10) ? argv[10] : nullptr;
    WriteTestIni(threshold, strength, sharpness, technique, capture, debugMode, enableAA);
    DeleteFileW(L"capture_0000_before.bmp");
    DeleteFileW(L"capture_0000_after.bmp");
    printf("config: threshold=%.3f strength=%.2f sharpness=%.2f technique=%d capture=%d debug=%d aa=%d srgb=%d resize=%d\n",
           threshold, strength, sharpness, technique, capture, debugMode, enableAA, enableSrgb, resizeTest);

    WNDCLASSA windowClass = {};
    windowClass.lpfnWndProc = DefWindowProcA;
    windowClass.hInstance = GetModuleHandleA(nullptr);
    windowClass.lpszClassName = "FateSRAAHarness";
    RegisterClassA(&windowClass);
    HWND window = CreateWindowA("FateSRAAHarness", "FateSR AA harness", WS_OVERLAPPEDWINDOW,
                                0, 0, kWidth, kHeight, nullptr, nullptr, windowClass.hInstance, nullptr);
    if (!window)
    {
        printf("CreateWindow failed: %lu\n", GetLastError());
        return 1;
    }

    IDXGIFactory* factory = nullptr;
    HRESULT hr = CreateDXGIFactory(IID_IDXGIFactory, (void**)&factory);
    if (FAILED(hr) || !factory)
    {
        printf("CreateDXGIFactory failed: 0x%08lX\n", (unsigned long)hr);
        return 1;
    }

    IDXGIAdapter* adapter = nullptr;
    factory->EnumAdapters(0, &adapter);

    D3D_FEATURE_LEVEL featureLevel = D3D_FEATURE_LEVEL_11_0;
    ID3D11Device* device = nullptr;
    ID3D11DeviceContext* context = nullptr;
    hr = D3D11CreateDevice(adapter, D3D_DRIVER_TYPE_UNKNOWN, nullptr, 0, &featureLevel, 1,
                           D3D11_SDK_VERSION, &device, nullptr, &context);
    if (FAILED(hr))
    {
        printf("D3D11CreateDevice failed: 0x%08lX\n", (unsigned long)hr);
        return 1;
    }
    SafeRelease(adapter);

    DXGI_SWAP_CHAIN_DESC swapDesc = {};
    swapDesc.BufferCount = 1;
    swapDesc.BufferDesc.Width = kWidth;
    swapDesc.BufferDesc.Height = kHeight;
    swapDesc.BufferDesc.Format = enableSrgb ? DXGI_FORMAT_B8G8R8A8_UNORM_SRGB : DXGI_FORMAT_R8G8B8A8_UNORM;
    swapDesc.BufferDesc.RefreshRate.Numerator = 60;
    swapDesc.BufferDesc.RefreshRate.Denominator = 1;
    swapDesc.BufferUsage = DXGI_USAGE_RENDER_TARGET_OUTPUT;
    swapDesc.OutputWindow = window;
    swapDesc.SampleDesc.Count = 1;
    swapDesc.Windowed = TRUE;
    swapDesc.SwapEffect = DXGI_SWAP_EFFECT_DISCARD;

    IDXGISwapChain* swapChain = nullptr;
    hr = factory->CreateSwapChain(device, &swapDesc, &swapChain);
    if (FAILED(hr))
    {
        printf("CreateSwapChain failed: 0x%08lX\n", (unsigned long)hr);
        return 1;
    }

    ID3D11Texture2D* backBuffer = nullptr;
    hr = swapChain->GetBuffer(0, IID_ID3D11Texture2D, (void**)&backBuffer);
    if (FAILED(hr))
    {
        printf("GetBuffer failed: 0x%08lX\n", (unsigned long)hr);
        return 1;
    }

    ID3D11RenderTargetView* backBufferView = nullptr;
    device->CreateRenderTargetView(backBuffer, nullptr, &backBufferView);

    ID3DBlob* sceneVsBlob = Compile(kSceneShader, "VS", "vs_5_0");
    ID3DBlob* scenePsBlob = Compile(kSceneShader, "PS_Scene", "ps_5_0");
    ID3DBlob* downsamplePsBlob = Compile(kSceneShader, "PS_Downsample", "ps_5_0");
    if (!sceneVsBlob || !scenePsBlob || !downsamplePsBlob)
        return 1;

    ID3D11VertexShader* vertexShader = nullptr;
    ID3D11PixelShader* sceneShader = nullptr;
    ID3D11PixelShader* downsampleShader = nullptr;
    device->CreateVertexShader(sceneVsBlob->GetBufferPointer(), sceneVsBlob->GetBufferSize(), nullptr, &vertexShader);
    device->CreatePixelShader(scenePsBlob->GetBufferPointer(), scenePsBlob->GetBufferSize(), nullptr, &sceneShader);
    device->CreatePixelShader(downsamplePsBlob->GetBufferPointer(), downsamplePsBlob->GetBufferSize(), nullptr, &downsampleShader);

    auto makeTarget = [&](UINT width, UINT height, DXGI_FORMAT format) -> ID3D11Texture2D*
    {
        D3D11_TEXTURE2D_DESC desc = {};
        desc.Width = width;
        desc.Height = height;
        desc.MipLevels = 1;
        desc.ArraySize = 1;
        desc.Format = format;
        desc.SampleDesc.Count = 1;
        desc.Usage = D3D11_USAGE_DEFAULT;
        desc.BindFlags = D3D11_BIND_RENDER_TARGET | D3D11_BIND_SHADER_RESOURCE;
        ID3D11Texture2D* texture = nullptr;
        if (FAILED(device->CreateTexture2D(&desc, nullptr, &texture)))
            return nullptr;
        return texture;
    };

    const DXGI_FORMAT sceneFormat = enableSrgb ? DXGI_FORMAT_B8G8R8A8_UNORM_SRGB : DXGI_FORMAT_R8G8B8A8_UNORM;
    ID3D11Texture2D* scene1080 = makeTarget(kWidth, kHeight, sceneFormat);
    ID3D11Texture2D* reference4x = makeTarget(kWidth * 4, kHeight * 4, DXGI_FORMAT_R8G8B8A8_UNORM);
    ID3D11Texture2D* reference1080 = makeTarget(kWidth, kHeight, DXGI_FORMAT_R8G8B8A8_UNORM);
    if (!scene1080 || !reference4x || !reference1080)
    {
        printf("texture creation failed\n");
        return 1;
    }

    ID3D11RenderTargetView* sceneView = nullptr;
    ID3D11RenderTargetView* reference4xView = nullptr;
    ID3D11RenderTargetView* reference1080View = nullptr;
    device->CreateRenderTargetView(scene1080, nullptr, &sceneView);
    device->CreateRenderTargetView(reference4x, nullptr, &reference4xView);
    device->CreateRenderTargetView(reference1080, nullptr, &reference1080View);

    ID3D11ShaderResourceView* reference4xSrv = nullptr;
    device->CreateShaderResourceView(reference4x, nullptr, &reference4xSrv);

    D3D11_SAMPLER_DESC samplerDesc = {};
    samplerDesc.Filter = D3D11_FILTER_MIN_MAG_MIP_POINT;
    samplerDesc.AddressU = D3D11_TEXTURE_ADDRESS_CLAMP;
    samplerDesc.AddressV = D3D11_TEXTURE_ADDRESS_CLAMP;
    samplerDesc.AddressW = D3D11_TEXTURE_ADDRESS_CLAMP;
    ID3D11SamplerState* pointSampler = nullptr;
    device->CreateSamplerState(&samplerDesc, &pointSampler);

    D3D11_VIEWPORT viewport = {};
    viewport.Width = (FLOAT)kWidth;
    viewport.Height = (FLOAT)kHeight;
    viewport.MaxDepth = 1.0f;

    context->IASetPrimitiveTopology(D3D11_PRIMITIVE_TOPOLOGY_TRIANGLELIST);
    context->VSSetShader(vertexShader, nullptr, 0);

    // Native 1080p scene.
    context->OMSetRenderTargets(1, &sceneView, nullptr);
    context->RSSetViewports(1, &viewport);
    context->PSSetShader(sceneShader, nullptr, 0);
    context->Draw(3, 0);

    if (inputPath && enableSrgb)
    {
        printf("input frame mode is not supported with the sRGB swap chain\n");
        return 1;
    }
    if (inputPath)
    {
        std::vector<unsigned char> pixels;
        UINT inputWidth = 0;
        UINT inputHeight = 0;
        if (!LoadBmp(inputPath, pixels, inputWidth, inputHeight) ||
            inputWidth != kWidth || inputHeight != kHeight)
        {
            printf("could not load %s as a %ux%u image\n", inputPath, kWidth, kHeight);
            return 1;
        }

        D3D11_TEXTURE2D_DESC desc = {};
        desc.Width = inputWidth;
        desc.Height = inputHeight;
        desc.MipLevels = 1;
        desc.ArraySize = 1;
        desc.Format = DXGI_FORMAT_R8G8B8A8_UNORM;
        desc.SampleDesc.Count = 1;
        desc.Usage = D3D11_USAGE_DEFAULT;
        D3D11_SUBRESOURCE_DATA init = {};
        init.pSysMem = pixels.data();
        init.SysMemPitch = inputWidth * 4;
        ID3D11Texture2D* loaded = nullptr;
        if (FAILED(device->CreateTexture2D(&desc, &init, &loaded)))
        {
            printf("could not create the input texture\n");
            return 1;
        }
        context->CopyResource(scene1080, loaded);
        loaded->Release();

        if (!SaveBmp(device, context, scene1080, L"baseline.bmp") ||
            !SaveBmp(device, context, scene1080, L"reference.bmp"))
        {
            printf("could not save baseline/reference\n");
            return 1;
        }
        printf("using %s as the input frame\n", inputPath);
    }
    else
    {
        // 4x scene.
        viewport.Width = (FLOAT)(kWidth * 4);
        viewport.Height = (FLOAT)(kHeight * 4);
        context->OMSetRenderTargets(1, &reference4xView, nullptr);
        context->RSSetViewports(1, &viewport);
        context->PSSetShader(sceneShader, nullptr, 0);
        context->Draw(3, 0);

        // Box downsample to 1080p.
        viewport.Width = (FLOAT)kWidth;
        viewport.Height = (FLOAT)kHeight;
        context->OMSetRenderTargets(1, &reference1080View, nullptr);
        context->RSSetViewports(1, &viewport);
        context->PSSetShader(downsampleShader, nullptr, 0);
        context->PSSetShaderResources(0, 1, &reference4xSrv);
        context->PSSetSamplers(0, 1, &pointSampler);
        context->Draw(3, 0);

        if (!SaveBmp(device, context, scene1080, L"baseline.bmp") ||
            !SaveBmp(device, context, reference1080, L"reference.bmp"))
        {
            printf("could not save baseline/reference\n");
            return 1;
        }
    }
    printf("saved baseline.bmp and reference.bmp\n");

    // Put the 1080p scene into the back buffer and present once.
    context->CopyResource(backBuffer, scene1080);
    hr = swapChain->Present(0, 0);
    printf("Present returned 0x%08lX\n", (unsigned long)hr);

    Sleep(300);

    WIN32_FILE_ATTRIBUTE_DATA beforeData = {};
    WIN32_FILE_ATTRIBUTE_DATA afterData = {};
    bool before = GetFileAttributesExW(L"capture_0000_before.bmp", GetFileExInfoStandard, &beforeData) != 0;
    bool after = GetFileAttributesExW(L"capture_0000_after.bmp", GetFileExInfoStandard, &afterData) != 0;
    printf("capture before: %s, capture after: %s\n", before ? "yes" : "no", after ? "yes" : "no");

    if (resizeTest)
    {
        context->Flush();
        backBufferView->Release();
        backBufferView = nullptr;
        backBuffer->Release();
        hr = swapChain->ResizeBuffers(0, 1280, 720, DXGI_FORMAT_UNKNOWN, 0);
        printf("ResizeBuffers(1280x720): 0x%08lX\n", (unsigned long)hr);
        swapChain->GetBuffer(0, IID_ID3D11Texture2D, (void**)&backBuffer);
        swapChain->Present(0, 0);
        backBuffer->Release();
        hr = swapChain->ResizeBuffers(0, kWidth, kHeight, DXGI_FORMAT_UNKNOWN, 0);
        printf("ResizeBuffers(1920x1080): 0x%08lX\n", (unsigned long)hr);
        swapChain->GetBuffer(0, IID_ID3D11Texture2D, (void**)&backBuffer);
        swapChain->Present(0, 0);
        printf("resize test completed\n");
    }

    // GPU timing of a short present loop, with the AA pass on or off.
    {
        const int frames = 240;
        D3D11_QUERY_DESC queryDesc = {};
        queryDesc.Query = D3D11_QUERY_TIMESTAMP_DISJOINT;
        ID3D11Query* disjoint = nullptr;
        device->CreateQuery(&queryDesc, &disjoint);
        queryDesc.Query = D3D11_QUERY_TIMESTAMP;
        ID3D11Query* startQuery = nullptr;
        ID3D11Query* endQuery = nullptr;
        device->CreateQuery(&queryDesc, &startQuery);
        device->CreateQuery(&queryDesc, &endQuery);

        context->Begin(disjoint);
        context->End(startQuery);
        for (int i = 0; i < frames; ++i)
        {
            context->CopyResource(backBuffer, scene1080);
            swapChain->Present(0, 0);
        }
        context->End(endQuery);
        context->End(disjoint);
        context->Flush();

        D3D11_QUERY_DATA_TIMESTAMP_DISJOINT disjointData = {};
        while (context->GetData(disjoint, &disjointData, sizeof(disjointData), 0) == S_FALSE)
            Sleep(0);
        UINT64 startTime = 0;
        UINT64 endTime = 0;
        context->GetData(startQuery, &startTime, sizeof(startTime), 0);
        context->GetData(endQuery, &endTime, sizeof(endTime), 0);
        if (!disjointData.Disjoint && disjointData.Frequency)
        {
            double ms = (double)(endTime - startTime) / (double)disjointData.Frequency * 1000.0 / frames;
            printf("perf: %.4f ms/frame GPU over %d presents (AA %s)\n", ms, frames, enableAA ? "on" : "off");
        }
        else
        {
            printf("perf: timestamp data was disjoint, no measurement\n");
        }

        SafeRelease(disjoint);
        SafeRelease(startQuery);
        SafeRelease(endQuery);
    }

    SafeRelease(pointSampler);
    SafeRelease(reference4xSrv);
    SafeRelease(reference1080View);
    SafeRelease(reference4xView);
    SafeRelease(sceneView);
    SafeRelease(reference1080);
    SafeRelease(reference4x);
    SafeRelease(scene1080);
    SafeRelease(downsampleShader);
    SafeRelease(sceneShader);
    SafeRelease(vertexShader);
    SafeRelease(downsamplePsBlob);
    SafeRelease(scenePsBlob);
    SafeRelease(sceneVsBlob);
    SafeRelease(backBufferView);
    SafeRelease(backBuffer);
    SafeRelease(swapChain);
    SafeRelease(context);
    SafeRelease(device);
    SafeRelease(factory);

    return (before && after) ? 0 : 2;
}
