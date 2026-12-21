#include "common.h"
#include "aa_pass.h"
#include "aa_shader.h"
#include "cmaa2_shader.h"
#include "config.h"
#include "dispatch_math.h"
#include "log.h"

AaPass g_aaPass;

namespace
{
    template <typename T>
    void SafeRelease(T*& pointer)
    {
        if (pointer)
        {
            pointer->Release();
            pointer = nullptr;
        }
    }

    using D3DCompileFn = HRESULT(WINAPI*)(LPCVOID, SIZE_T, LPCSTR, const D3D_SHADER_MACRO*,
                                         ID3DInclude*, LPCSTR, LPCSTR, UINT, UINT,
                                         ID3DBlob**, ID3DBlob**);

    D3DCompileFn LoadD3DCompile()
    {
        HMODULE compiler = LoadLibraryA("d3dcompiler_47.dll");
        if (!compiler)
            return nullptr;
        return reinterpret_cast<D3DCompileFn>(GetProcAddress(compiler, "D3DCompile"));
    }

    struct ShaderParams
    {
        float TexelSize[2];
        float Threshold;
        float Strength;
        float Sharpness;
        float DebugMode;
        float Technique;
        float Padding;
    };

    struct SavedState
    {
        std::vector<D3D11_VIEWPORT> viewports;
        ID3D11RenderTargetView* renderTargets[D3D11_SIMULTANEOUS_RENDER_TARGET_COUNT] = {};
        UINT renderTargetCount = 0;
        ID3D11DepthStencilView* depthStencil = nullptr;
        ID3D11UnorderedAccessView* outputUavs[D3D11_1_UAV_SLOT_COUNT] = {};
        UINT outputUavStartSlot = 0;
        UINT outputUavCount = 0;
        ID3D11Predicate* predicate = nullptr;
        BOOL predicateValue = FALSE;
        ID3D11VertexShader* vertexShader = nullptr;
        ID3D11ClassInstance* vertexInstances[256] = {};
        UINT vertexInstanceCount = 0;
        ID3D11HullShader* hullShader = nullptr;
        ID3D11ClassInstance* hullInstances[256] = {};
        UINT hullInstanceCount = 0;
        ID3D11DomainShader* domainShader = nullptr;
        ID3D11ClassInstance* domainInstances[256] = {};
        UINT domainInstanceCount = 0;
        ID3D11GeometryShader* geometryShader = nullptr;
        ID3D11ClassInstance* geometryInstances[256] = {};
        UINT geometryInstanceCount = 0;
        ID3D11PixelShader* pixelShader = nullptr;
        ID3D11ClassInstance* pixelInstances[256] = {};
        UINT pixelInstanceCount = 0;
        ID3D11InputLayout* inputLayout = nullptr;
        D3D11_PRIMITIVE_TOPOLOGY topology = D3D11_PRIMITIVE_TOPOLOGY_UNDEFINED;
        ID3D11RasterizerState* rasterizer = nullptr;
        ID3D11DepthStencilState* depthStencilState = nullptr;
        UINT stencilRef = 0;
        ID3D11BlendState* blendState = nullptr;
        FLOAT blendFactor[4] = {};
        UINT sampleMask = 0;
        ID3D11ShaderResourceView* pixelResources[2] = {};
        ID3D11SamplerState* pixelSampler = nullptr;
        ID3D11Buffer* pixelConstantBuffer = nullptr;

        ID3D11ComputeShader* computeShader = nullptr;
        ID3D11ClassInstance* computeInstances[256] = {};
        UINT computeInstanceCount = 0;
        ID3D11UnorderedAccessView* computeUavs[8] = {};
        ID3D11ShaderResourceView* computeResources[4] = {};
        ID3D11SamplerState* computeSampler = nullptr;
        ID3D11Buffer* computeConstantBuffer = nullptr;

        void Save(ID3D11DeviceContext* context, UINT maxUavSlots)
        {
            UINT count = D3D11_VIEWPORT_AND_SCISSORRECT_OBJECT_COUNT_PER_PIPELINE;
            viewports.resize(count);
            context->RSGetViewports(&count, viewports.data());
            viewports.resize(count);

            context->OMGetRenderTargets(D3D11_SIMULTANEOUS_RENDER_TARGET_COUNT, renderTargets, &depthStencil);
            renderTargetCount = 0;
            for (UINT i = 0; i < D3D11_SIMULTANEOUS_RENDER_TARGET_COUNT; ++i)
            {
                if (renderTargets[i])
                    renderTargetCount = i + 1;
            }
            // UAV slots overlap the render target slots, so UAVStartSlot must
            // be at least the number of bound render targets.
            outputUavStartSlot = renderTargetCount;
            outputUavCount = maxUavSlots > renderTargetCount ? maxUavSlots - renderTargetCount : 0;
            if (outputUavCount > 0)
            {
                // This repeats the render target query; release the duplicates.
                ID3D11RenderTargetView* duplicateTargets[D3D11_SIMULTANEOUS_RENDER_TARGET_COUNT] = {};
                ID3D11DepthStencilView* duplicateDepthStencil = nullptr;
                if (renderTargetCount > 0)
                {
                    context->OMGetRenderTargetsAndUnorderedAccessViews(renderTargetCount, duplicateTargets, &duplicateDepthStencil,
                                                                      outputUavStartSlot, outputUavCount, outputUavs);
                    for (auto& target : duplicateTargets)
                        SafeRelease(target);
                    SafeRelease(duplicateDepthStencil);
                }
                else
                {
                    context->OMGetRenderTargetsAndUnorderedAccessViews(0, nullptr, nullptr,
                                                                      outputUavStartSlot, outputUavCount, outputUavs);
                }
            }
            context->GetPredication(&predicate, &predicateValue);
            // Class instances are part of a shader's linkage; restoring a
            // shader without them can disable a dynamically linked shader.
            UINT instanceCount = 256;
            context->VSGetShader(&vertexShader, vertexInstances, &instanceCount);
            vertexInstanceCount = instanceCount < 256 ? instanceCount : 256;
            instanceCount = 256;
            context->HSGetShader(&hullShader, hullInstances, &instanceCount);
            hullInstanceCount = instanceCount < 256 ? instanceCount : 256;
            instanceCount = 256;
            context->DSGetShader(&domainShader, domainInstances, &instanceCount);
            domainInstanceCount = instanceCount < 256 ? instanceCount : 256;
            instanceCount = 256;
            context->GSGetShader(&geometryShader, geometryInstances, &instanceCount);
            geometryInstanceCount = instanceCount < 256 ? instanceCount : 256;
            instanceCount = 256;
            context->PSGetShader(&pixelShader, pixelInstances, &instanceCount);
            pixelInstanceCount = instanceCount < 256 ? instanceCount : 256;
            context->IAGetInputLayout(&inputLayout);
            context->IAGetPrimitiveTopology(&topology);
            context->RSGetState(&rasterizer);
            context->OMGetDepthStencilState(&depthStencilState, &stencilRef);
            context->OMGetBlendState(&blendState, blendFactor, &sampleMask);
            context->PSGetShaderResources(0, 2, pixelResources);
            context->PSGetSamplers(0, 1, &pixelSampler);
            context->PSGetConstantBuffers(0, 1, &pixelConstantBuffer);

            instanceCount = 256;
            context->CSGetShader(&computeShader, computeInstances, &instanceCount);
            computeInstanceCount = instanceCount < 256 ? instanceCount : 256;
            context->CSGetUnorderedAccessViews(0, 8, computeUavs);
            context->CSGetShaderResources(0, 4, computeResources);
            context->CSGetSamplers(0, 1, &computeSampler);
            context->CSGetConstantBuffers(0, 1, &computeConstantBuffer);
        }

        void Restore(ID3D11DeviceContext* context)
        {
            if (!viewports.empty())
                context->RSSetViewports(static_cast<UINT>(viewports.size()), viewports.data());
            // A null initial-counts array leaves UAV counters unchanged.
            ID3D11RenderTargetView* const* restoredTargets = renderTargetCount > 0 ? renderTargets : nullptr;
            if (outputUavCount > 0)
                context->OMSetRenderTargetsAndUnorderedAccessViews(renderTargetCount, restoredTargets, depthStencil,
                                                                  outputUavStartSlot, outputUavCount, outputUavs, nullptr);
            else
                context->OMSetRenderTargets(renderTargetCount, restoredTargets, depthStencil);
            context->SetPredication(predicate, predicateValue);
            context->VSSetShader(vertexShader, vertexInstances, vertexInstanceCount);
            context->HSSetShader(hullShader, hullInstances, hullInstanceCount);
            context->DSSetShader(domainShader, domainInstances, domainInstanceCount);
            context->GSSetShader(geometryShader, geometryInstances, geometryInstanceCount);
            context->PSSetShader(pixelShader, pixelInstances, pixelInstanceCount);
            context->IASetInputLayout(inputLayout);
            context->IASetPrimitiveTopology(topology);
            context->RSSetState(rasterizer);
            context->OMSetDepthStencilState(depthStencilState, stencilRef);
            context->OMSetBlendState(blendState, blendFactor, sampleMask);
            context->PSSetShaderResources(0, 2, pixelResources);
            context->PSSetSamplers(0, 1, &pixelSampler);
            context->PSSetConstantBuffers(0, 1, &pixelConstantBuffer);

            context->CSSetShader(computeShader, computeInstances, computeInstanceCount);
            context->CSSetUnorderedAccessViews(0, 8, computeUavs, nullptr);
            context->CSSetShaderResources(0, 4, computeResources);
            context->CSSetSamplers(0, 1, &computeSampler);
            context->CSSetConstantBuffers(0, 1, &computeConstantBuffer);

            for (auto& target : renderTargets)
                SafeRelease(target);
            SafeRelease(depthStencil);
            for (auto& uav : outputUavs)
                SafeRelease(uav);
            SafeRelease(predicate);
            SafeRelease(vertexShader);
            for (auto& instance : vertexInstances)
                SafeRelease(instance);
            SafeRelease(hullShader);
            for (auto& instance : hullInstances)
                SafeRelease(instance);
            SafeRelease(domainShader);
            for (auto& instance : domainInstances)
                SafeRelease(instance);
            SafeRelease(geometryShader);
            for (auto& instance : geometryInstances)
                SafeRelease(instance);
            SafeRelease(pixelShader);
            for (auto& instance : pixelInstances)
                SafeRelease(instance);
            SafeRelease(inputLayout);
            SafeRelease(rasterizer);
            SafeRelease(depthStencilState);
            SafeRelease(blendState);
            for (auto& resource : pixelResources)
                SafeRelease(resource);
            SafeRelease(pixelSampler);
            SafeRelease(pixelConstantBuffer);
            SafeRelease(computeShader);
            for (auto& instance : computeInstances)
                SafeRelease(instance);
            for (auto& uav : computeUavs)
                SafeRelease(uav);
            for (auto& resource : computeResources)
                SafeRelease(resource);
            SafeRelease(computeSampler);
            SafeRelease(computeConstantBuffer);
        }
    };
}

bool AaPass::Initialize(IDXGISwapChain* swapChain)
{
    if (!swapChain)
        return false;

    if (!m_device)
    {
        ID3D11Device* device = nullptr;
        if (FAILED(swapChain->GetDevice(IID_ID3D11Device, reinterpret_cast<void**>(&device))) || !device)
        {
            LogMessage("AA: could not get D3D11 device from swap chain");
            return false;
        }
        device->GetImmediateContext(&m_context);
        m_device = device;
        m_featureLevel = m_device->GetFeatureLevel();
        QueryPerformanceFrequency(&m_frequency);

        LogMessage("AA: D3D11 device acquired");
    }

    if (!m_pixelShader && !CompileShaders())
        return false;
    if (!m_rasterizer && !CreateStates())
        return false;

    return true;
}

bool AaPass::CompileShaders()
{
    D3DCompileFn compile = LoadD3DCompile();
    if (!compile)
    {
        LogMessage("AA: d3dcompiler_47.dll or D3DCompile not available");
        return false;
    }

    const char* source = kAaShaderSource;
    ID3DBlob* vertexBlob = nullptr;
    ID3DBlob* pixelBlob = nullptr;
    ID3DBlob* errors = nullptr;

    HRESULT hr = compile(source, strlen(source), "FateSRAA.hlsl", nullptr, nullptr,
                         "VS", "vs_5_0", D3DCOMPILE_OPTIMIZATION_LEVEL3, 0, &vertexBlob, &errors);
    if (FAILED(hr))
    {
        LogMessage("AA: vertex shader compile failed (0x%08lX): %s", static_cast<unsigned long>(hr),
                   errors ? static_cast<const char*>(errors->GetBufferPointer()) : "no message");
        SafeRelease(errors);
        SafeRelease(vertexBlob);
        return false;
    }
    SafeRelease(errors);

    hr = compile(source, strlen(source), "FateSRAA.hlsl", nullptr, nullptr,
                 "PS", "ps_5_0", D3DCOMPILE_OPTIMIZATION_LEVEL3, 0, &pixelBlob, &errors);
    if (FAILED(hr))
    {
        LogMessage("AA: pixel shader compile failed (0x%08lX): %s", static_cast<unsigned long>(hr),
                   errors ? static_cast<const char*>(errors->GetBufferPointer()) : "no message");
        SafeRelease(errors);
        SafeRelease(vertexBlob);
        SafeRelease(pixelBlob);
        return false;
    }
    SafeRelease(errors);

    hr = m_device->CreateVertexShader(vertexBlob->GetBufferPointer(), vertexBlob->GetBufferSize(),
                                      nullptr, &m_vertexShader);
    if (SUCCEEDED(hr))
        hr = m_device->CreatePixelShader(pixelBlob->GetBufferPointer(), pixelBlob->GetBufferSize(),
                                         nullptr, &m_pixelShader);

    SafeRelease(vertexBlob);
    SafeRelease(pixelBlob);

    if (FAILED(hr))
    {
        LogMessage("AA: shader creation failed (0x%08lX)", static_cast<unsigned long>(hr));
        return false;
    }

    D3D11_BUFFER_DESC bufferDesc = {};
    bufferDesc.ByteWidth = sizeof(ShaderParams);
    bufferDesc.Usage = D3D11_USAGE_DYNAMIC;
    bufferDesc.BindFlags = D3D11_BIND_CONSTANT_BUFFER;
    bufferDesc.CPUAccessFlags = D3D11_CPU_ACCESS_WRITE;
    hr = m_device->CreateBuffer(&bufferDesc, nullptr, &m_constantBuffer);
    if (FAILED(hr))
    {
        LogMessage("AA: constant buffer creation failed (0x%08lX)", static_cast<unsigned long>(hr));
        return false;
    }

    LogMessage("AA: shaders compiled");
    return true;
}

bool AaPass::CreateStates()
{
    D3D11_SAMPLER_DESC samplerDesc = {};
    samplerDesc.Filter = D3D11_FILTER_MIN_MAG_MIP_LINEAR;
    samplerDesc.AddressU = D3D11_TEXTURE_ADDRESS_CLAMP;
    samplerDesc.AddressV = D3D11_TEXTURE_ADDRESS_CLAMP;
    samplerDesc.AddressW = D3D11_TEXTURE_ADDRESS_CLAMP;
    samplerDesc.MaxLOD = D3D11_FLOAT32_MAX;
    HRESULT hr = m_device->CreateSamplerState(&samplerDesc, &m_sampler);
    if (FAILED(hr))
        return false;

    D3D11_RASTERIZER_DESC rasterizerDesc = {};
    rasterizerDesc.FillMode = D3D11_FILL_SOLID;
    rasterizerDesc.CullMode = D3D11_CULL_NONE;
    rasterizerDesc.DepthClipEnable = FALSE;
    rasterizerDesc.ScissorEnable = FALSE;
    hr = m_device->CreateRasterizerState(&rasterizerDesc, &m_rasterizer);
    if (FAILED(hr))
        return false;

    D3D11_DEPTH_STENCIL_DESC depthDesc = {};
    depthDesc.DepthEnable = FALSE;
    depthDesc.DepthWriteMask = D3D11_DEPTH_WRITE_MASK_ZERO;
    depthDesc.DepthFunc = D3D11_COMPARISON_ALWAYS;
    depthDesc.StencilEnable = FALSE;
    hr = m_device->CreateDepthStencilState(&depthDesc, &m_depthState);
    if (FAILED(hr))
        return false;

    D3D11_BLEND_DESC blendDesc = {};
    blendDesc.RenderTarget[0].BlendEnable = FALSE;
    blendDesc.RenderTarget[0].RenderTargetWriteMask = D3D11_COLOR_WRITE_ENABLE_ALL;
    hr = m_device->CreateBlendState(&blendDesc, &m_blendState);
    if (FAILED(hr))
        return false;

    return true;
}

namespace
{
    ID3D11UnorderedAccessView* CreateTexture2DUav(ID3D11Device* device, ID3D11Texture2D* texture, DXGI_FORMAT format)
    {
        D3D11_UNORDERED_ACCESS_VIEW_DESC desc = {};
        desc.Format = format;
        desc.ViewDimension = D3D11_UAV_DIMENSION_TEXTURE2D;
        desc.Texture2D.MipSlice = 0;
        ID3D11UnorderedAccessView* uav = nullptr;
        device->CreateUnorderedAccessView(texture, &desc, &uav);
        return uav;
    }

    ID3D11UnorderedAccessView* CreateBufferUav(ID3D11Device* device, ID3D11Buffer* buffer, UINT numElements,
                                              UINT flags, DXGI_FORMAT format)
    {
        D3D11_UNORDERED_ACCESS_VIEW_DESC desc = {};
        desc.Format = format;
        desc.ViewDimension = D3D11_UAV_DIMENSION_BUFFER;
        desc.Buffer.FirstElement = 0;
        desc.Buffer.NumElements = numElements;
        desc.Buffer.Flags = flags;
        ID3D11UnorderedAccessView* uav = nullptr;
        device->CreateUnorderedAccessView(buffer, &desc, &uav);
        return uav;
    }
}

bool AaPass::CompileCmaa2()
{
    D3DCompileFn compile = LoadD3DCompile();
    if (!compile)
    {
        LogMessage("AA: CMAA2 needs d3dcompiler_47.dll");
        return false;
    }

    D3D_SHADER_MACRO macros[] = {
        { "CMAA2_STATIC_QUALITY_PRESET", "2" },
        { "CMAA2_EXTRA_SHARPNESS", "0" },
        { "CMAA2_UAV_STORE_TYPED", "1" },
        { "CMAA2_UAV_STORE_TYPED_UNORM_FLOAT", "1" },
        { "CMAA2_UAV_STORE_CONVERT_TO_SRGB", m_cmaa2Srgb ? "1" : "0" },
        { "CMAA2_SUPPORT_HDR_COLOR_RANGE", "0" },
        { "CMAA2_EDGE_DETECTION_LUMA_PATH", "1" },
        { nullptr, nullptr }
    };

    struct Entry { const char* name; ID3D11ComputeShader** shader; };
    Entry entries[] = {
        { "EdgesColor2x2CS", &m_cmaaEdgesCs },
        { "ProcessCandidatesCS", &m_cmaaProcessCs },
        { "DeferredColorApply2x2CS", &m_cmaaDeferredCs },
        { "ComputeDispatchArgsCS", &m_cmaaDispatchArgsCs },
    };

    const char* source = kCmaa2ShaderSource;
    for (Entry& entry : entries)
    {
        ID3DBlob* blob = nullptr;
        ID3DBlob* errors = nullptr;
        HRESULT hr = compile(source, strlen(source), "CMAA2.hlsl", macros, nullptr, entry.name, "cs_5_0",
                             D3DCOMPILE_OPTIMIZATION_LEVEL3, 0, &blob, &errors);
        if (FAILED(hr))
        {
            LogMessage("AA: CMAA2 %s compile failed (0x%08lX): %s", entry.name,
                       static_cast<unsigned long>(hr),
                       errors ? static_cast<const char*>(errors->GetBufferPointer()) : "no message");
            SafeRelease(errors);
            SafeRelease(blob);
            return false;
        }
        hr = m_device->CreateComputeShader(blob->GetBufferPointer(), blob->GetBufferSize(), nullptr, entry.shader);
        SafeRelease(errors);
        SafeRelease(blob);
        if (FAILED(hr))
        {
            LogMessage("AA: CMAA2 %s creation failed (0x%08lX)", entry.name, static_cast<unsigned long>(hr));
            return false;
        }
    }
    LogMessage("AA: CMAA2 shaders compiled (sRGB output conversion: %d)", m_cmaa2Srgb ? 1 : 0);
    return true;
}

bool AaPass::CreateCmaa2Resources()
{
    if (m_cmaa2Ready)
        return true;
    if (m_featureLevel < D3D_FEATURE_LEVEL_11_0)
    {
        LogMessage("AA: CMAA2 requires feature level 11.0, device is 0x%X", static_cast<unsigned>(m_featureLevel));
        return false;
    }

    const aa_dispatch::Cmaa2Dispatch dispatch = aa_dispatch::ComputeCmaa2Dispatch(m_width, m_height);
    if (!aa_dispatch::FitsD3d11(dispatch))
    {
        LogMessage("AA: CMAA2 dispatch at %ux%u exceeds the D3D11 limit of %u groups per dimension "
                   "(edges %ux%u, process %u, deferred %u), falling back to technique 2",
                   m_width, m_height, aa_dispatch::kMaxGroupsPerDimension,
                   dispatch.edgesX, dispatch.edgesY, dispatch.processGroups, dispatch.deferredGroups);
        return false;
    }

    DXGI_FORMAT uavFormat = m_format;
    m_cmaa2Srgb = false;
    switch (m_format)
    {
    case DXGI_FORMAT_R8G8B8A8_UNORM_SRGB: uavFormat = DXGI_FORMAT_R8G8B8A8_UNORM; m_cmaa2Srgb = true; break;
    case DXGI_FORMAT_B8G8R8A8_UNORM_SRGB: uavFormat = DXGI_FORMAT_B8G8R8A8_UNORM; m_cmaa2Srgb = true; break;
    case DXGI_FORMAT_R8G8B8A8_UNORM:
    case DXGI_FORMAT_B8G8R8A8_UNORM:
        break;
    default:
        LogMessage("AA: CMAA2 unsupported swap chain format %u", static_cast<unsigned>(m_format));
        return false;
    }

    if (!m_cmaaEdgesCs && !CompileCmaa2())
        return false;

    m_sourceUav = CreateTexture2DUav(m_device, m_source, uavFormat);
    if (!m_sourceUav)
    {
        LogMessage("AA: CMAA2 color UAV creation failed (texture format %u, UAV format %u)",
                   static_cast<unsigned>(m_format), static_cast<unsigned>(uavFormat));
        return false;
    }

    HRESULT hr = S_OK;
    D3D11_TEXTURE2D_DESC texDesc = {};
    texDesc.MipLevels = 1;
    texDesc.ArraySize = 1;
    texDesc.SampleDesc.Count = 1;
    texDesc.Usage = D3D11_USAGE_DEFAULT;
    texDesc.BindFlags = D3D11_BIND_UNORDERED_ACCESS;

    texDesc.Width = (m_width + 1) / 2;
    texDesc.Height = m_height;
    texDesc.Format = DXGI_FORMAT_R8_UINT;
    hr = m_device->CreateTexture2D(&texDesc, nullptr, &m_cmaaEdges);
    if (SUCCEEDED(hr))
        m_cmaaEdgesUav = CreateTexture2DUav(m_device, m_cmaaEdges, DXGI_FORMAT_R8_UINT);
    if (FAILED(hr) || !m_cmaaEdgesUav)
    {
        LogMessage("AA: CMAA2 edges resource failed (0x%08lX)", static_cast<unsigned long>(hr));
        return false;
    }

    texDesc.Width = (m_width + 1) / 2;
    texDesc.Height = (m_height + 1) / 2;
    texDesc.Format = DXGI_FORMAT_R32_UINT;
    hr = m_device->CreateTexture2D(&texDesc, nullptr, &m_cmaaHeads);
    if (SUCCEEDED(hr))
        m_cmaaHeadsUav = CreateTexture2DUav(m_device, m_cmaaHeads, DXGI_FORMAT_R32_UINT);
    if (FAILED(hr) || !m_cmaaHeadsUav)
    {
        LogMessage("AA: CMAA2 heads resource failed (0x%08lX)", static_cast<unsigned long>(hr));
        return false;
    }

    const UINT candidateCount = m_width * m_height / 4;
    const UINT locationCount = (m_width * m_height + 3) / 6;
    const UINT itemCount = m_width * m_height / 2;

    auto createStructured = [&](UINT bytes, UINT stride, ID3D11Buffer** buffer) -> HRESULT
    {
        D3D11_BUFFER_DESC desc = {};
        desc.ByteWidth = bytes;
        desc.Usage = D3D11_USAGE_DEFAULT;
        desc.BindFlags = D3D11_BIND_UNORDERED_ACCESS;
        desc.MiscFlags = D3D11_RESOURCE_MISC_BUFFER_STRUCTURED;
        desc.StructureByteStride = stride;
        return m_device->CreateBuffer(&desc, nullptr, buffer);
    };

    hr = createStructured(candidateCount * 4, 4, &m_cmaaCandidates);
    if (SUCCEEDED(hr))
        m_cmaaCandidatesUav = CreateBufferUav(m_device, m_cmaaCandidates, candidateCount, 0, DXGI_FORMAT_UNKNOWN);
    hr = createStructured(locationCount * 4, 4, &m_cmaaLocations);
    if (SUCCEEDED(hr))
        m_cmaaLocationsUav = CreateBufferUav(m_device, m_cmaaLocations, locationCount, 0, DXGI_FORMAT_UNKNOWN);
    hr = createStructured(itemCount * 8, 8, &m_cmaaItems);
    if (SUCCEEDED(hr))
        m_cmaaItemsUav = CreateBufferUav(m_device, m_cmaaItems, itemCount, 0, DXGI_FORMAT_UNKNOWN);

    {
        D3D11_BUFFER_DESC desc = {};
        desc.ByteWidth = 16 * sizeof(UINT);
        desc.Usage = D3D11_USAGE_DEFAULT;
        desc.BindFlags = D3D11_BIND_UNORDERED_ACCESS;
        desc.MiscFlags = D3D11_RESOURCE_MISC_BUFFER_ALLOW_RAW_VIEWS;
        desc.StructureByteStride = sizeof(UINT);
        UINT zeros[16] = {};
        D3D11_SUBRESOURCE_DATA init = {};
        init.pSysMem = zeros;
        hr = m_device->CreateBuffer(&desc, &init, &m_cmaaControl);
        if (SUCCEEDED(hr))
            m_cmaaControlUav = CreateBufferUav(m_device, m_cmaaControl, 16, D3D11_BUFFER_UAV_FLAG_RAW, DXGI_FORMAT_R32_TYPELESS);
    }
    {
        D3D11_BUFFER_DESC desc = {};
        desc.ByteWidth = 4 * sizeof(UINT);
        desc.Usage = D3D11_USAGE_DEFAULT;
        desc.BindFlags = D3D11_BIND_UNORDERED_ACCESS;
        desc.MiscFlags = D3D11_RESOURCE_MISC_BUFFER_ALLOW_RAW_VIEWS | D3D11_RESOURCE_MISC_DRAWINDIRECT_ARGS;
        desc.StructureByteStride = sizeof(UINT);
        hr = m_device->CreateBuffer(&desc, nullptr, &m_cmaaIndirect);
        if (SUCCEEDED(hr))
            m_cmaaIndirectUav = CreateBufferUav(m_device, m_cmaaIndirect, 4, D3D11_BUFFER_UAV_FLAG_RAW, DXGI_FORMAT_R32_TYPELESS);
    }

    if (!m_cmaaCandidatesUav || !m_cmaaLocationsUav || !m_cmaaItemsUav || !m_cmaaControlUav || !m_cmaaIndirectUav)
    {
        LogMessage("AA: CMAA2 buffer or UAV creation failed (0x%08lX)", static_cast<unsigned long>(hr));
        return false;
    }

    D3D11_SAMPLER_DESC samplerDesc = {};
    samplerDesc.Filter = D3D11_FILTER_MIN_MAG_MIP_POINT;
    samplerDesc.AddressU = D3D11_TEXTURE_ADDRESS_CLAMP;
    samplerDesc.AddressV = D3D11_TEXTURE_ADDRESS_CLAMP;
    samplerDesc.AddressW = D3D11_TEXTURE_ADDRESS_CLAMP;
    samplerDesc.MaxLOD = D3D11_FLOAT32_MAX;
    hr = m_device->CreateSamplerState(&samplerDesc, &m_pointSampler);
    if (FAILED(hr))
        return false;

    m_cmaa2Ready = true;
    LogMessage("AA: CMAA2 resources ready %ux%u format %u%s", m_width, m_height,
               static_cast<unsigned>(m_format), m_cmaa2Srgb ? " (sRGB output)" : "");
    return true;
}

void AaPass::ReleaseCmaa2Resources()
{
    SafeRelease(m_sourceUav);
    SafeRelease(m_cmaaEdgesUav);
    SafeRelease(m_cmaaEdges);
    SafeRelease(m_cmaaHeadsUav);
    SafeRelease(m_cmaaHeads);
    SafeRelease(m_cmaaCandidatesUav);
    SafeRelease(m_cmaaCandidates);
    SafeRelease(m_cmaaLocationsUav);
    SafeRelease(m_cmaaLocations);
    SafeRelease(m_cmaaItemsUav);
    SafeRelease(m_cmaaItems);
    SafeRelease(m_cmaaControlUav);
    SafeRelease(m_cmaaControl);
    SafeRelease(m_cmaaIndirectUav);
    SafeRelease(m_cmaaIndirect);
    SafeRelease(m_cmaaEdgesCs);
    SafeRelease(m_cmaaProcessCs);
    SafeRelease(m_cmaaDeferredCs);
    SafeRelease(m_cmaaDispatchArgsCs);
    SafeRelease(m_pointSampler);
    m_cmaa2Ready = false;
}

void AaPass::RunCmaa2()
{
    ID3D11DeviceContext* context = m_context;
    const aa_dispatch::Cmaa2Dispatch dispatch = aa_dispatch::ComputeCmaa2Dispatch(m_width, m_height);

    const UINT clearValues[4] = { 0xFFFFFFFFu, 0, 0, 0 };
    context->ClearUnorderedAccessViewUint(m_cmaaHeadsUav, clearValues);

    ID3D11UnorderedAccessView* uavs[8] = { nullptr, m_cmaaEdgesUav, m_cmaaCandidatesUav, m_cmaaLocationsUav,
                                          m_cmaaItemsUav, m_cmaaHeadsUav, m_cmaaControlUav, m_cmaaIndirectUav };
    context->CSSetUnorderedAccessViews(0, 8, uavs, nullptr);
    ID3D11ShaderResourceView* srvs[4] = { m_sourceSrv, nullptr, nullptr, nullptr };
    context->CSSetShaderResources(0, 4, srvs);
    context->CSSetSamplers(0, 1, &m_pointSampler);

    context->CSSetShader(m_cmaaEdgesCs, nullptr, 0);
    context->Dispatch(dispatch.edgesX, dispatch.edgesY, 1);

    context->CSSetShader(m_cmaaDispatchArgsCs, nullptr, 0);
    context->Dispatch(2, 1, 1);

    // Fixed upper-bound dispatches: the official shader bounds-checks against
    // the counters. DispatchIndirect is avoided because this driver does not
    // reliably order UAV writes before an indirect dispatch.
    context->CSSetShader(m_cmaaProcessCs, nullptr, 0);
    context->Dispatch(dispatch.processGroups, 1, 1);

    context->CSSetShader(m_cmaaDispatchArgsCs, nullptr, 0);
    context->Dispatch(1, 2, 1);

    ID3D11ShaderResourceView* nullSrv = nullptr;
    context->CSSetShaderResources(0, 1, &nullSrv);
    ID3D11UnorderedAccessView* colorUav = m_sourceUav;
    context->CSSetUnorderedAccessViews(0, 1, &colorUav, nullptr);

    context->CSSetShader(m_cmaaDeferredCs, nullptr, 0);
    context->Dispatch(1, dispatch.deferredGroups, 1);

    ID3D11UnorderedAccessView* nullUavs[8] = {};
    context->CSSetUnorderedAccessViews(0, 8, nullUavs, nullptr);
    context->CSSetShaderResources(0, 1, &nullSrv);
    context->CSSetShader(nullptr, nullptr, 0);
}

bool AaPass::EnsureTargets(ID3D11Texture2D* backBuffer)
{
    D3D11_TEXTURE2D_DESC desc = {};
    backBuffer->GetDesc(&desc);

    if (m_intermediate && m_width == desc.Width && m_height == desc.Height && m_format == desc.Format)
        return true;

    ReleaseTargets();

    D3D11_TEXTURE2D_DESC targetDesc = desc;
    targetDesc.BindFlags = D3D11_BIND_RENDER_TARGET;
    targetDesc.Usage = D3D11_USAGE_DEFAULT;
    targetDesc.CPUAccessFlags = 0;
    targetDesc.MiscFlags = 0;
    targetDesc.ArraySize = 1;
    targetDesc.MipLevels = 1;
    targetDesc.SampleDesc.Count = 1;
    targetDesc.SampleDesc.Quality = 0;

    HRESULT hr = m_device->CreateTexture2D(&targetDesc, nullptr, &m_intermediate);
    if (FAILED(hr))
    {
        LogMessage("AA: intermediate texture creation failed for %ux%u format %u (0x%08lX)",
                   desc.Width, desc.Height, static_cast<unsigned>(desc.Format),
                   static_cast<unsigned long>(hr));
        return false;
    }

    hr = m_device->CreateRenderTargetView(m_intermediate, nullptr, &m_intermediateRtv);
    if (FAILED(hr))
    {
        LogMessage("AA: intermediate RTV creation failed (0x%08lX)", static_cast<unsigned long>(hr));
        ReleaseTargets();
        return false;
    }

    // A swap chain back buffer normally has only the render-target bind flag,
    // so it cannot be read directly. Copy it into a shader-readable texture.
    // The working texture is typeless so the same surface can be read through
    // an sRGB SRV and written through a matching UNORM UAV (CMAA2 needs an
    // untyped-store-compatible view on the sRGB swap chain).
    D3D11_TEXTURE2D_DESC sourceDesc = targetDesc;
    switch (desc.Format)
    {
    case DXGI_FORMAT_B8G8R8A8_UNORM:
    case DXGI_FORMAT_B8G8R8A8_UNORM_SRGB:
        sourceDesc.Format = DXGI_FORMAT_B8G8R8A8_TYPELESS;
        break;
    case DXGI_FORMAT_R8G8B8A8_UNORM:
    case DXGI_FORMAT_R8G8B8A8_UNORM_SRGB:
        sourceDesc.Format = DXGI_FORMAT_R8G8B8A8_TYPELESS;
        break;
    default:
        break;
    }
    sourceDesc.BindFlags = D3D11_BIND_SHADER_RESOURCE | D3D11_BIND_UNORDERED_ACCESS;
    hr = m_device->CreateTexture2D(&sourceDesc, nullptr, &m_source);
    if (FAILED(hr))
    {
        LogMessage("AA: source UAV texture failed (0x%08lX), retrying SRV only", static_cast<unsigned long>(hr));
        sourceDesc.BindFlags = D3D11_BIND_SHADER_RESOURCE;
        hr = m_device->CreateTexture2D(&sourceDesc, nullptr, &m_source);
    }
    if (SUCCEEDED(hr))
    {
        D3D11_SHADER_RESOURCE_VIEW_DESC srvDesc = {};
        srvDesc.Format = desc.Format;
        srvDesc.ViewDimension = D3D11_SRV_DIMENSION_TEXTURE2D;
        srvDesc.Texture2D.MipLevels = 1;
        hr = m_device->CreateShaderResourceView(m_source, &srvDesc, &m_sourceSrv);
    }
    if (FAILED(hr))
    {
        LogMessage("AA: source texture creation failed (0x%08lX)", static_cast<unsigned long>(hr));
        ReleaseTargets();
        return false;
    }

    m_width = desc.Width;
    m_height = desc.Height;
    m_format = desc.Format;
    LogMessage("AA: targets created %ux%u format %u", m_width, m_height, static_cast<unsigned>(m_format));
    return true;
}

bool AaPass::ShouldCaptureFrame()
{
    if (m_captureRemaining > 0)
    {
        m_captureRemaining--;
        return true;
    }
    return false;
}

bool AaPass::Apply(IDXGISwapChain* swapChain, ID3D11Texture2D* backBuffer)
{
    if (!m_device || !m_context || !backBuffer)
        return false;

    if (g_config.ToggleKey)
    {
        if (ConfigKeyDown(g_config.ToggleKey))
        {
            g_config.Enabled = !g_config.Enabled;
            LogMessage("AA: toggled %s", g_config.Enabled ? "on" : "off");
        }
    }
    if (g_config.CaptureKey && ConfigKeyDown(g_config.CaptureKey))
    {
        m_captureRemaining = (g_config.CaptureFrames > 0) ? g_config.CaptureFrames : 1;
    }
    if (!m_captureInitialized)
    {
        m_captureInitialized = true;
        if (g_config.CaptureFrames > 0)
            m_captureRemaining = g_config.CaptureFrames;
    }

    const bool capture = ShouldCaptureFrame() && m_captureSets < g_config.MaxCaptureSets;
    const bool runAa = g_config.Enabled && EnsureTargets(backBuffer);
    if (!runAa && !capture)
        return false;

    LARGE_INTEGER start = {};
    if (g_config.LogFrameTimes)
        QueryPerformanceCounter(&start);

    ID3D11DeviceContext* context = m_context;
    const UINT maxUavSlots = (m_featureLevel >= D3D_FEATURE_LEVEL_11_1)
                                 ? D3D11_1_UAV_SLOT_COUNT
                                 : D3D11_PS_CS_UAV_REGISTER_COUNT;
    SavedState saved;
    saved.Save(context, maxUavSlots);

    // The game's hull, domain or geometry shader may suppress this fullscreen
    // draw (emit nothing for a 3-vertex input). Unbind them for the pass;
    // SavedState restores the shaders and their class instances afterwards.
    context->HSSetShader(nullptr, nullptr, 0);
    context->DSSetShader(nullptr, nullptr, 0);
    context->GSSetShader(nullptr, nullptr, 0);

    // Predication would silently skip the AA draw and dispatches.
    context->SetPredication(nullptr, FALSE);

    // Unbind the back buffer before it is used as a shader input.
    ID3D11RenderTargetView* nullTargets[D3D11_SIMULTANEOUS_RENDER_TARGET_COUNT] = {};
    context->OMSetRenderTargets(D3D11_SIMULTANEOUS_RENDER_TARGET_COUNT, nullTargets, nullptr);

    wchar_t baseName[MAX_PATH] = {};
    if (capture)
    {
        swprintf(baseName, MAX_PATH, L"%ls\\capture_%04d", g_moduleDir.c_str(), m_captureSets);
        if (g_config.CaptureBefore)
        {
            std::wstring path = std::wstring(baseName) + L"_before.bmp";
            if (!SaveTextureBmp(backBuffer, path.c_str()))
                LogMessage("AA: could not save %ls", path.c_str());
        }
    }

    bool useCmaa2 = false;
    if (runAa && g_config.Technique == 4)
    {
        if (!m_cmaa2Logged)
        {
            if (GetEnvironmentVariableA("FATESRAA_FORCE_CMAA2_FAIL", nullptr, 0) > 0)
            {
                LogMessage("AA: CMAA2 disabled by FATESRAA_FORCE_CMAA2_FAIL (test hook)");
                LogMessage("AA: CMAA2 FAILED - falling back to technique 2; the captured result is NOT CMAA2");
            }
            else if (CreateCmaa2Resources())
            {
                LogMessage("AA: CMAA2 applied %ux%u format %u%s", m_width, m_height,
                           static_cast<unsigned>(m_format), m_cmaa2Srgb ? " (sRGB)" : "");
            }
            else
            {
                // Release anything a partial initialization created. The
                // attempt is not repeated until the targets are recreated.
                ReleaseCmaa2Resources();
                LogMessage("AA: CMAA2 FAILED - falling back to technique 2; the captured result is NOT CMAA2");
            }
            m_cmaa2Logged = true;
        }
        useCmaa2 = m_cmaa2Ready;
    }
    if (useCmaa2)
    {
        context->CopyResource(m_source, backBuffer);
        RunCmaa2();
        context->CopyResource(backBuffer, m_source);
    }
    else if (runAa)
    {
        context->CopyResource(m_source, backBuffer);

        ShaderParams params = {};
        params.TexelSize[0] = 1.0f / static_cast<float>(m_width);
        params.TexelSize[1] = 1.0f / static_cast<float>(m_height);
        params.Threshold = g_config.Threshold;
        params.Strength = g_config.Strength;
        params.Sharpness = g_config.Sharpness;
        params.DebugMode = static_cast<float>(g_config.DebugMode);
        params.Technique = static_cast<float>((g_config.Technique == 4 && !useCmaa2) ? 2 : g_config.Technique);

        D3D11_MAPPED_SUBRESOURCE mapped = {};
        if (SUCCEEDED(context->Map(m_constantBuffer, 0, D3D11_MAP_WRITE_DISCARD, 0, &mapped)))
        {
            memcpy(mapped.pData, &params, sizeof(params));
            context->Unmap(m_constantBuffer, 0);
        }

        D3D11_VIEWPORT viewport = {};
        viewport.Width = static_cast<FLOAT>(m_width);
        viewport.Height = static_cast<FLOAT>(m_height);
        viewport.MinDepth = 0.0f;
        viewport.MaxDepth = 1.0f;

        context->RSSetViewports(1, &viewport);
        context->RSSetState(m_rasterizer);
        context->OMSetDepthStencilState(m_depthState, 0);
        context->OMSetBlendState(m_blendState, nullptr, 0xFFFFFFFF);
        context->OMSetRenderTargets(1, &m_intermediateRtv, nullptr);
        context->IASetInputLayout(nullptr);
        context->IASetPrimitiveTopology(D3D11_PRIMITIVE_TOPOLOGY_TRIANGLELIST);
        context->VSSetShader(m_vertexShader, nullptr, 0);
        context->PSSetShader(m_pixelShader, nullptr, 0);
        context->PSSetShaderResources(0, 1, &m_sourceSrv);
        context->PSSetSamplers(0, 1, &m_sampler);
        context->PSSetConstantBuffers(0, 1, &m_constantBuffer);
        context->Draw(3, 0);

        ID3D11ShaderResourceView* nullResource = nullptr;
        context->PSSetShaderResources(0, 1, &nullResource);
        ID3D11RenderTargetView* nullTarget = nullptr;
        context->OMSetRenderTargets(1, &nullTarget, nullptr);
        context->CopyResource(backBuffer, m_intermediate);
    }

    if (capture)
    {
        if (g_config.CaptureAfter)
        {
            std::wstring path = std::wstring(baseName) + L"_after.bmp";
            if (!SaveTextureBmp(backBuffer, path.c_str()))
                LogMessage("AA: could not save %ls", path.c_str());
        }
        m_captureSets++;
    }

    saved.Restore(context);

    if (g_config.LogFrameTimes)
    {
        LARGE_INTEGER end = {};
        QueryPerformanceCounter(&end);
        double ms = (end.QuadPart - start.QuadPart) * 1000.0 / static_cast<double>(m_frequency.QuadPart);
        m_accumulatedMs += ms;
        m_frameCount++;
        if (m_frameCount >= 120)
        {
            LogMessage("AA: average CPU submit time %.3f ms over %d frames", m_accumulatedMs / m_frameCount, m_frameCount);
            m_accumulatedMs = 0.0;
            m_frameCount = 0;
        }
    }

    return runAa;
}

void AaPass::ReleaseTargets()
{
    m_cmaa2Logged = false;
    ReleaseCmaa2Resources();
    SafeRelease(m_sourceSrv);
    SafeRelease(m_source);
    SafeRelease(m_intermediateRtv);
    SafeRelease(m_intermediate);
    m_width = 0;
    m_height = 0;
    m_format = DXGI_FORMAT_UNKNOWN;
}

void AaPass::OnResizeBuffers()
{
    LogMessage("AA: resize, releasing size-dependent resources");
    ReleaseTargets();
}

void AaPass::ReleaseAll()
{
    ReleaseTargets();
    SafeRelease(m_constantBuffer);
    SafeRelease(m_sampler);
    SafeRelease(m_rasterizer);
    SafeRelease(m_depthState);
    SafeRelease(m_blendState);
    SafeRelease(m_pixelShader);
    SafeRelease(m_vertexShader);
}

void AaPass::Shutdown()
{
    ReleaseAll();
    SafeRelease(m_context);
    SafeRelease(m_device);
}

bool AaPass::SaveTextureBmp(ID3D11Texture2D* texture, const wchar_t* path)
{
    D3D11_TEXTURE2D_DESC desc = {};
    texture->GetDesc(&desc);

    const bool bgra = desc.Format == DXGI_FORMAT_B8G8R8A8_UNORM || desc.Format == DXGI_FORMAT_B8G8R8A8_UNORM_SRGB;
    const bool rgba = desc.Format == DXGI_FORMAT_R8G8B8A8_UNORM || desc.Format == DXGI_FORMAT_R8G8B8A8_UNORM_SRGB;
    if (!bgra && !rgba)
    {
        LogMessage("AA: capture skipped, unsupported format %u", static_cast<unsigned>(desc.Format));
        return false;
    }

    D3D11_TEXTURE2D_DESC stagingDesc = desc;
    stagingDesc.BindFlags = 0;
    stagingDesc.MiscFlags = 0;
    stagingDesc.CPUAccessFlags = D3D11_CPU_ACCESS_READ;
    stagingDesc.Usage = D3D11_USAGE_STAGING;

    ID3D11Texture2D* staging = nullptr;
    if (FAILED(m_device->CreateTexture2D(&stagingDesc, nullptr, &staging)))
        return false;

    m_context->CopyResource(staging, texture);

    D3D11_MAPPED_SUBRESOURCE mapped = {};
    if (FAILED(m_context->Map(staging, 0, D3D11_MAP_READ, 0, &mapped)))
    {
        staging->Release();
        return false;
    }

    const UINT width = desc.Width;
    const UINT height = desc.Height;
    const UINT rowBytes = width * 3;
    const UINT padding = (4 - (rowBytes % 4)) % 4;
    const UINT imageBytes = (rowBytes + padding) * height;
    const UINT fileBytes = 14 + 40 + imageBytes;

    FILE* file = nullptr;
    _wfopen_s(&file, path, L"wb");
    if (!file)
    {
        m_context->Unmap(staging, 0);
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
        // BMP rows are stored bottom-up.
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
    m_context->Unmap(staging, 0);
    staging->Release();
    LogMessage("AA: saved capture %ls", path);
    return true;
}
