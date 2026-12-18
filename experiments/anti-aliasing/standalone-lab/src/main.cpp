// Standalone Anti-Aliasing Research Laboratory
// Task 023 — Fate/Samurai Remnant AA Research
//
// A standalone D3D11 application for evaluating anti-aliasing techniques
// independently of Fate/Samurai Remnant. Renders a procedural test scene
// with aliasing-prone features and applies multiple AA methods interactively.
//
// Controls:
//   0-4: Switch AA mode (0=None, 1=FXAA, 2=SMAA, 3=TAA, 4=SSAA 4x)
//   Space: Toggle scene animation
//   S: Save screenshot (BMP)
//   P: Toggle performance overlay
//   Esc: Exit
//
// Build: .\build.ps1
// Run:   .\build\standalone-aa-lab.exe

#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif

#include <windows.h>
#include <d3d11.h>
#include <dxgi.h>
#include <dxgi1_2.h>
#include <d3dcompiler.h>

#include <cstdio>
#include <cstring>
#include <cmath>
#include <string>
#include <vector>
#include <chrono>
#include <algorithm>

// ============================================================================
// Constants
// ============================================================================
static const UINT kWidth = 1920;
static const UINT kHeight = 1080;
static const UINT kSSAAFactor = 2; // 2x supersampling for SSAA mode

// ============================================================================
// SafeRelease helper
// ============================================================================
template <typename T>
static void SafeRelease(T*& pointer)
{
    if (pointer) { pointer->Release(); pointer = nullptr; }
}

// ============================================================================
// Shader source — all shaders embedded as strings
// ============================================================================

// --- Scene shader: procedural test scene with aliasing-prone features ---
static const char* kSceneShaderSource = R"HLSL(
cbuffer SceneParams : register(b0)
{
    float  Time;
    float  JitterX;
    float  JitterY;
    float  Padding;
};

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

// Enhanced procedural scene with multiple aliasing-prone features
// Jitter offsets UV by sub-pixel amount for TAA
float3 SceneColor(float2 uv, float time)
{
    // Apply sub-pixel jitter for TAA (shifts sampling position)
    uv += float2(JitterX, JitterY);
    float2 p = uv * float2(1920.0, 1080.0);
    float3 col = lerp(float3(0.04, 0.05, 0.07), float3(0.18, 0.16, 0.14), uv.y);

    // 1. Rotated families of thin lines (geometric aliasing)
    [unroll] for (int i = 0; i < 8; ++i)
    {
        float a = 0.15 + i * 0.23 + time * 0.05;
        float2 n = float2(-sin(a), cos(a));
        float d = abs(frac(dot(p, n) / 6.0) - 0.5) * 6.0;
        float3 lineCol = float3(0.92, 0.88, 0.78);
        col = lerp(col, lineCol, 1.0 - step(0.8, d));
    }

    // 2. Circle outlines (high-contrast silhouettes)
    [unroll] for (int j = 0; j < 5; ++j)
    {
        float radius = 40.0 + j * 70.0;
        float2 center = float2(320.0 + j * 30.0, 280.0 + j * 20.0);
        float d = abs(length(p - center) - radius);
        col = lerp(col, float3(0.75, 0.85, 0.95), 1.0 - step(1.2, d));
    }

    // 3. Fine checkerboard (texture aliasing / moire)
    float2 cell = floor(p / 3.0);
    float checker = frac((cell.x + cell.y) * 0.5) * 2.0;
    float inBox = step(900.0, p.x) * step(p.x, 1180.0) * step(100.0, p.y) * step(p.y, 380.0);
    col = lerp(col, lerp(float3(0.05, 0.05, 0.05), float3(0.85, 0.85, 0.85), checker), inBox);

    // 4. Zone plate (concentric rings, subpixel aliasing)
    float2 z = p - float2(1620.0, 780.0);
    float r = length(z);
    float zp = 0.5 + 0.5 * sin(r * r * 0.0015);
    col = lerp(col, zp.xxx, 1.0 - step(200.0, r));

    // 5. Colored high-contrast bands (color preservation test)
    float band = step(950.0, p.y) * step(p.y, 1070.0);
    float stripe = frac(p.x / 8.0);
    float3 colored = lerp(float3(0.9, 0.1, 0.1), float3(0.1, 0.8, 0.2), stripe);
    col = lerp(col, colored, band * step(1200.0, p.x));

    // 6. Hair-like strands (thin geometry)
    [unroll] for (int k = 0; k < 6; ++k)
    {
        float x0 = 1300.0 + k * 60.0;
        float y0 = 200.0 + k * 30.0;
        float angle = 0.4 + k * 0.3;
        float2 dir = float2(cos(angle), sin(angle));
        float2 toPixel = p - float2(x0, y0);
        float along = dot(toPixel, dir);
        float across = abs(dot(toPixel, float2(-dir.y, dir.x)));
        float strand = (across < 0.6) && (along > 0.0) && (along < 120.0);
        col = lerp(col, float3(0.6, 0.4, 0.2), strand * 0.9);
    }

    // 7. Distant textured surface (fine detail)
    float2 texP = p * 0.05;
    float texVal = frac(sin(dot(floor(texP), float2(12.9898, 78.233))) * 43758.5453);
    float farMask = step(50.0, p.y) * step(p.y, 180.0) * step(1400.0, p.x);
    col = lerp(col, lerp(col, float3(texVal, texVal * 0.8, texVal * 0.6), 0.5), farMask);

    // 8. Architecture silhouette (building outline)
    float building = step(600.0, p.x) * step(p.x, 850.0) * step(400.0, p.y) * step(p.y, 750.0);
    float window = step(620.0, p.x) * step(p.x, 680.0) * step(420.0, p.y) * step(p.y, 480.0);
    col = lerp(col, float3(0.12, 0.10, 0.08), building);
    col = lerp(col, float3(0.9, 0.85, 0.5), window);

    // 9. Moving circle (for TAA motion vector demonstration)
    float2 circleCenter = float2(600.0 + time * 80.0, 540.0);
    float circleDist = length(p - circleCenter);
    float circle = 1.0 - step(40.0, circleDist);
    col = lerp(col, float3(0.95, 0.3, 0.15), circle);

    // DEBUG: show p.x as color
    col = float3(p.x / 1920.0, 0.0, 0.0);

    return col;
}

// Motion vector generation: returns (dx, dy) in UV space for the moving circle
float2 SceneMotion(float2 uv, float time)
{
    float2 p = uv * float2(1920.0, 1080.0);
    float2 circleCenter = float2(600.0 + time * 80.0, 540.0);
    float circleDist = length(p - circleCenter);
    float circle = 1.0 - step(40.0, circleDist);

    // Motion: circle moves 80 px/sec * dt. dt = 1/60 sec per frame approx
    // In UV space: 80/1920 per frame = ~0.0417 UV units per frame
    float2 motion = float2(80.0 / 1920.0 * (1.0/60.0), 0.0) * circle;
    return motion;
}

// Depth generation: moving circle is closer (lower depth)
float SceneDepth(float2 uv, float time)
{
    float2 p = uv * float2(1920.0, 1080.0);
    float2 circleCenter = float2(600.0 + time * 80.0, 540.0);
    float circleDist = length(p - circleCenter);
    float circle = 1.0 - step(40.0, circleDist);

    float depth = 0.8; // background
    depth = lerp(depth, 0.3, circle); // circle is closer
    return depth;
}

float4 PS_Scene(VSOut i) : SV_Target
{
    return float4(SceneColor(i.Uv, Time), 1.0);
}

float4 PS_SceneAnimated(VSOut i) : SV_Target
{
    return float4(SceneColor(i.Uv, Time), 1.0);
}

float4 PS_Motion(VSOut i) : SV_Target
{
    float2 motion = SceneMotion(i.Uv, Time);
    return float4(motion, 0.0, 1.0);
}

float PS_Depth(VSOut i) : SV_Target
{
    return SceneDepth(i.Uv, Time);
}

// (old PS_Depth removed - replaced by SceneDepth-based version above)

Texture2D SourceTexture : register(t0);
SamplerState PointSampler : register(s0);
SamplerState LinearSampler : register(s1);

float4 PS_Downsample(VSOut i) : SV_Target
{
    int2 base = int2(i.Uv * float2(1920.0, 1080.0)) * 2;
    float3 sum = 0.0;
    [unroll] for (int y = 0; y < 2; ++y)
    {
        [unroll] for (int x = 0; x < 2; ++x)
        {
            sum += SourceTexture.Load(int3(base + int2(x, y), 0)).rgb;
        }
    }
    return float4(sum / 4.0, 1.0);
}
)HLSL";

// --- FXAA shader ---
static const char* kFXAAShaderSource = R"HLSL(
cbuffer Params : register(b0)
{
    float2 TexelSize;
    float  Threshold;
    float  Strength;
    float  Sharpness;
    float  DebugMode;
    float  FilterMode;
    float  Padding;
};

Texture2D    ColorTexture  : register(t0);
SamplerState LinearSampler : register(s0);

struct VSOut { float4 Position : SV_Position; float2 Uv : TEXCOORD0; };

float Luma(float3 c) { return dot(c, float3(0.299, 0.587, 0.114)); }

float3 Fetch(float2 uv) { return ColorTexture.SampleLevel(LinearSampler, uv, 0).rgb; }

VSOut VS(uint id : SV_VertexID)
{
    VSOut o;
    float2 p = float2((id << 1) & 2, id & 2);
    o.Uv = p;
    o.Position = float4(p * float2(2.0, -2.0) + float2(-1.0, 1.0), 0.0, 1.0);
    return o;
}

float4 PS(VSOut i) : SV_Target
{
    float2 uv = i.Uv;
    float2 texel = TexelSize;
    float3 m = Fetch(uv);
    float lm = Luma(m);
    float ln = Luma(Fetch(uv + float2(0.0, -1.0) * texel));
    float ls = Luma(Fetch(uv + float2(0.0,  1.0) * texel));
    float le = Luma(Fetch(uv + float2(1.0,  0.0) * texel));
    float lw = Luma(Fetch(uv + float2(-1.0, 0.0) * texel));

    float lmin = min(lm, min(min(ln, ls), min(le, lw)));
    float lmax = max(lm, max(max(ln, ls), max(le, lw)));
    float contrast = lmax - lmin;

    if (contrast < Threshold)
        return float4(m, 1.0);

    float2 grad = float2(le - lw, ls - ln);
    float2 dir = float2(-grad.y, grad.x);
    float reduce = max(contrast * 0.125, 1.0 / 128.0);
    float rcpMin = 1.0 / (min(abs(dir.x), abs(dir.y)) + reduce);
    dir = clamp(dir * rcpMin, -8.0, 8.0) * texel;

    float3 narrow = 0.5 * (Fetch(uv + dir * (1.0 / 3.0 - 0.5)) +
                          Fetch(uv + dir * (2.0 / 3.0 - 0.5)));
    float3 wide = narrow * 0.5 + 0.25 * (Fetch(uv - dir * 0.5) +
                                        Fetch(uv + dir * 0.5));

    float lw2 = Luma(wide);
    float3 result = (lw2 < lmin || lw2 > lmax) ? narrow : wide;
    result = lerp(m, result, saturate(Strength));
    return float4(saturate(result), 1.0);
}
)HLSL";

// --- SMAA shader (3 passes) ---
static const char* kSMAAShaderSource = R"HLSL(
cbuffer Params : register(b0)
{
    float2 TexelSize;
    float  Threshold;
    float  Strength;
    float  Sharpness;
    float  DebugMode;
    float  FilterMode; // 0=edge detect, 1=weights, 2=blend
    float  Padding;
};

Texture2D    ColorTexture  : register(t0);
Texture2D    EdgesTexture  : register(t1);
Texture2D    WeightsTexture : register(t2);
SamplerState LinearSampler : register(s0);
SamplerState PointSampler  : register(s1);

struct VSOut { float4 Position : SV_Position; float2 Uv : TEXCOORD0; };

float Luma(float3 c) { return dot(c, float3(0.299, 0.587, 0.114)); }

float3 Fetch(float2 uv) { return ColorTexture.SampleLevel(LinearSampler, uv, 0).rgb; }

VSOut VS(uint id : SV_VertexID)
{
    VSOut o;
    float2 p = float2((id << 1) & 2, id & 2);
    o.Uv = p;
    o.Position = float4(p * float2(2.0, -2.0) + float2(-1.0, 1.0), 0.0, 1.0);
    return o;
}

// Pass 0: Edge detection (luma-based)
float4 PS_EdgeDetect(VSOut i) : SV_Target
{
    float2 uv = i.Uv;
    float2 t = TexelSize;
    float3 c = Fetch(uv);
    float lc = Luma(c);
    float ln = Luma(Fetch(uv + float2(0.0, -1.0) * t));
    float ls = Luma(Fetch(uv + float2(0.0,  1.0) * t));
    float le = Luma(Fetch(uv + float2(1.0,  0.0) * t));
    float lw = Luma(Fetch(uv + float2(-1.0, 0.0) * t));

    float dx = abs(le - lw);
    float dy = abs(ln - ls);
    float edgeH = step(Threshold, dy);
    float edgeV = step(Threshold, dx);

    // Subpixel weighting: boost edges that are at subpixel level
    // (original formula was inverted and killed edges)
    float subH = saturate(dy / (dx + dy + 1e-4));
    float subV = saturate(dx / (dx + dy + 1e-4));

    return float4(edgeH, edgeV, 0.0, 1.0);
}

// Pass 1: Blending weight calculation
float4 PS_Weights(VSOut i) : SV_Target
{
    float2 uv = i.Uv;
    float2 t = TexelSize;
    float4 edges = EdgesTexture.SampleLevel(PointSampler, uv, 0);

    // Horizontal edge: blend vertically
    // Vertical edge: blend horizontally
    float wH = edges.g; // vertical edge -> horizontal blend
    float wV = edges.r; // horizontal edge -> vertical blend

    // Estimate blend length based on edge continuity
    float lenH = 0.0;
    float lenV = 0.0;
    [unroll] for (int k = 1; k <= 8; ++k)
    {
        float eR = EdgesTexture.SampleLevel(PointSampler, uv + float2(k * t.x, 0), 0).g;
        float eL = EdgesTexture.SampleLevel(PointSampler, uv - float2(k * t.x, 0), 0).g;
        if (eR > 0.5) lenH += 1.0; else break;
    }
    [unroll] for (int k = 1; k <= 8; ++k)
    {
        float eD = EdgesTexture.SampleLevel(PointSampler, uv + float2(0.0, k * t.y), 0).r;
        float eU = EdgesTexture.SampleLevel(PointSampler, uv - float2(0.0, k * t.y), 0).r;
        if (eD > 0.5) lenV += 1.0; else break;
    }

    float blendH = saturate(lenH / 8.0) * wH;
    float blendV = saturate(lenV / 8.0) * wV;

    return float4(blendH, blendV, 0.0, 1.0);
}

// Pass 2: Neighborhood blending
float4 PS_Blend(VSOut i) : SV_Target
{
    float2 uv = i.Uv;
    float2 t = TexelSize;
    float3 center = Fetch(uv);
    float4 weights = WeightsTexture.SampleLevel(LinearSampler, uv, 0);

    float blendH = weights.r;
    float blendV = weights.g;

    // Horizontal blend (for vertical edges)
    float3 blendColorH = 0.5 * (Fetch(uv + float2(t.x, 0)) + Fetch(uv - float2(t.x, 0)));
    // Vertical blend (for horizontal edges)
    float3 blendColorV = 0.5 * (Fetch(uv + float2(0.0, t.y)) + Fetch(uv - float2(0.0, t.y)));

    float3 result = center;
    if (blendH > 0.01)
        result = lerp(result, blendColorH, blendH * Strength);
    if (blendV > 0.01)
        result = lerp(result, blendColorV, blendV * Strength);

    // Optional sharpening
    float3 cross = (Fetch(uv + float2(0.0, -t.y)) + Fetch(uv + float2(0.0, t.y)) +
                    Fetch(uv + float2(-t.x, 0.0)) + Fetch(uv + float2(t.x, 0.0)) + center) / 5.0;
    result += (center - cross) * Sharpness;

    return float4(saturate(result), 1.0);
}
)HLSL";

// --- TAA shader ---
static const char* kTAAShaderSource = R"HLSL(
cbuffer Params : register(b0)
{
    float2 TexelSize;
    float  BlendFactor;  // history blend weight
    float  Padding1;
    float4 Jitter;       // xy = current jitter, zw = previous jitter
};

Texture2D    ColorTexture  : register(t0);  // current frame
Texture2D    HistoryTexture : register(t1); // previous frame (reprojected)
Texture2D    MotionTexture  : register(t2); // motion vectors
Texture2D    DepthTexture  : register(t3);  // current depth
Texture2D    HistoryDepthTexture : register(t4); // previous depth
SamplerState LinearSampler : register(s0);
SamplerState PointSampler  : register(s1);

struct VSOut { float4 Position : SV_Position; float2 Uv : TEXCOORD0; };

float Luma(float3 c) { return dot(c, float3(0.299, 0.587, 0.114)); }

float3 Fetch(Texture2D tex, float2 uv) { return tex.SampleLevel(LinearSampler, uv, 0).rgb; }

VSOut VS(uint id : SV_VertexID)
{
    VSOut o;
    float2 p = float2((id << 1) & 2, id & 2);
    o.Uv = p;
    o.Position = float4(p * float2(2.0, -2.0) + float2(-1.0, 1.0), 0.0, 1.0);
    return o;
}

// Neighborhood clamping to reduce ghosting
float3 ClampToNeighborhood(float3 center, float2 uv, float2 t)
{
    float3 minN = center, maxN = center;
    [unroll] for (int y = -1; y <= 1; ++y)
    {
        [unroll] for (int x = -1; x <= 1; ++x)
        {
            float3 s = ColorTexture.SampleLevel(LinearSampler, uv + float2(x, y) * t, 0).rgb;
            minN = min(minN, s);
            maxN = max(maxN, s);
        }
    }
    return clamp(center, minN, maxN);
}

float4 PS(VSOut i) : SV_Target
{
    float2 uv = i.Uv;
    float2 t = TexelSize;
    float3 current = Fetch(ColorTexture, uv);

    // Sample motion vector
    float2 motion = MotionTexture.SampleLevel(LinearSampler, uv, 0).rg;
    float2 prevUv = uv - motion;

    // Check if previous UV is valid
    float validHistory = 1.0;
    if (prevUv.x < 0.0 || prevUv.x > 1.0 || prevUv.y < 0.0 || prevUv.y > 1.0)
        validHistory = 0.0;

    // Depth-based disocclusion: compare current depth with reprojected depth
    float currDepth = DepthTexture.SampleLevel(PointSampler, uv, 0).r;
    float prevDepth = HistoryDepthTexture.SampleLevel(LinearSampler, prevUv, 0).r;
    float depthDiff = abs(currDepth - prevDepth);
    if (depthDiff > 0.15)
        validHistory = 0.0; // disocclusion detected

    // Color-based disocclusion: if history color is very different from neighborhood, discard
    float3 histCandidate = Fetch(HistoryTexture, prevUv);
    float3 nbrMin = current, nbrMax = current;
    [unroll] for (int y = -1; y <= 1; ++y)
    {
        [unroll] for (int x = -1; x <= 1; ++x)
        {
            float3 s = ColorTexture.SampleLevel(LinearSampler, uv + float2(x, y) * t, 0).rgb;
            nbrMin = min(nbrMin, s);
            nbrMax = max(nbrMax, s);
        }
    }
    // If history is outside neighborhood range, it's likely a ghost
    float3 clampedHist = clamp(histCandidate, nbrMin, nbrMax);
    float ghostDist = length(histCandidate - clampedHist);
    if (ghostDist > 0.3)
        validHistory *= 0.5; // reduce but don't fully discard

    float3 history = clampedHist;

    // Clamp history to neighborhood to reduce ghosting
    history = ClampToNeighborhood(history, uv, t);

    // Blend current and history
    float blend = validHistory > 0.5 ? BlendFactor : 0.0;
    float3 result = lerp(current, history, blend);

    return float4(saturate(result), 1.0);
}
)HLSL";

// --- Motion vector generation shader ---
static const char* kMotionShaderSource = R"HLSL(
cbuffer Params : register(b0)
{
    float4x4 PrevViewProj;
    float4x4 CurrViewProj;
    float2 TexelSize;
    float2 Padding;
};

Texture2D    DepthTexture : register(t0);
SamplerState PointSampler  : register(s0);

struct VSOut { float4 Position : SV_Position; float2 Uv : TEXCOORD0; };

VSOut VS(uint id : SV_VertexID)
{
    VSOut o;
    float2 p = float2((id << 1) & 2, id & 2);
    o.Uv = p;
    o.Position = float4(p * float2(2.0, -2.0) + float2(-1.0, 1.0), 0.0, 1.0);
    return o;
}

float4 PS(VSOut i) : SV_Target
{
    float2 uv = i.Uv;
    float depth = DepthTexture.SampleLevel(PointSampler, uv, 0).r;

    // Reconstruct world position from depth (simplified)
    float4 clipPos = float4(uv * 2.0 - 1.0, depth, 1.0);
    clipPos.y = -clipPos.y;

    float4 worldPos = mul(clipPos, PrevViewProj); // simplified: use as world pos proxy

    // Compute motion vector (simplified: small displacement based on position)
    float2 motion = (uv - 0.5) * 0.002; // placeholder motion

    return float4(motion, 0.0, 1.0);
}
)HLSL";

// ============================================================================
// Application state
// ============================================================================
enum AAMode { AA_NONE = 0, AA_FXAA = 1, AA_SMAA = 2, AA_TAA = 3, AA_SSAA = 4, AA_COUNT = 5 };
static const char* AAModeNames[] = { "None (Control)", "FXAA", "SMAA", "TAA", "SSAA 2x" };

struct AppState
{
    HWND hwnd = nullptr;
    bool running = true;
    bool animate = true;
    bool showPerf = true;
    AAMode aaMode = AA_NONE;
    float time = 0.0f;

    // D3D11
    ID3D11Device* device = nullptr;
    ID3D11DeviceContext* context = nullptr;
    IDXGISwapChain* swapChain = nullptr;
    ID3D11RenderTargetView* backBufferRTV = nullptr;
    ID3D11Texture2D* backBuffer = nullptr;

    // Scene resources
    ID3D11VertexShader* sceneVS = nullptr;
    ID3D11PixelShader* scenePS = nullptr;
    ID3D11PixelShader* scenePSAnimated = nullptr;
    ID3D11PixelShader* sceneMotionPS = nullptr;
    ID3D11PixelShader* sceneDepthPS = nullptr;
    ID3D11Buffer* sceneCB = nullptr;

    // FXAA resources
    ID3D11VertexShader* fxaaVS = nullptr;
    ID3D11PixelShader* fxaaPS = nullptr;
    ID3D11Buffer* fxaaCB = nullptr;
    ID3D11SamplerState* linearSampler = nullptr;

    // SMAA resources
    ID3D11VertexShader* smaaVS = nullptr;
    ID3D11PixelShader* smaaEdgePS = nullptr;
    ID3D11PixelShader* smaaWeightsPS = nullptr;
    ID3D11PixelShader* smaaBlendPS = nullptr;
    ID3D11Buffer* smaaCB = nullptr;
    ID3D11Texture2D* smaaEdges = nullptr;
    ID3D11Texture2D* smaaWeights = nullptr;
    ID3D11RenderTargetView* smaaEdgesRTV = nullptr;
    ID3D11RenderTargetView* smaaWeightsRTV = nullptr;
    ID3D11ShaderResourceView* smaaEdgesSRV = nullptr;
    ID3D11ShaderResourceView* smaaWeightsSRV = nullptr;
    ID3D11SamplerState* pointSampler = nullptr;

    // TAA resources
    ID3D11VertexShader* taaVS = nullptr;
    ID3D11PixelShader* taaPS = nullptr;
    ID3D11Buffer* taaCB = nullptr;
    ID3D11Texture2D* taaHistory = nullptr;
    ID3D11Texture2D* taaMotion = nullptr;
    ID3D11Texture2D* taaDepth = nullptr;
    ID3D11Texture2D* taaHistoryDepth = nullptr;
    ID3D11Texture2D* taaOutput = nullptr;
    ID3D11RenderTargetView* taaOutputRTV = nullptr;
    ID3D11RenderTargetView* taaHistoryRTV = nullptr;
    ID3D11ShaderResourceView* taaHistorySRV = nullptr;
    ID3D11ShaderResourceView* taaMotionSRV = nullptr;
    ID3D11RenderTargetView* taaMotionRTV = nullptr;
    ID3D11RenderTargetView* taaDepthRTV = nullptr;
    ID3D11ShaderResourceView* taaDepthSRV = nullptr;
    ID3D11ShaderResourceView* taaHistoryDepthSRV = nullptr;
    UINT taaWidth = 0, taaHeight = 0;
    int taaFrame = 0;
    float taaJitterX = 0.0f;
    float taaJitterY = 0.0f;
    float taaPrevJitterX = 0.0f;
    float taaPrevJitterY = 0.0f;

    // SSAA resources
    ID3D11Texture2D* ssaaTexture = nullptr;
    ID3D11RenderTargetView* ssaaRTV = nullptr;
    ID3D11ShaderResourceView* ssaaSRV = nullptr;
    ID3D11PixelShader* downsamplePS = nullptr;
    ID3D11VertexShader* downsampleVS = nullptr;

    // Intermediate textures for post-processing
    ID3D11Texture2D* intermediateTex = nullptr;
    ID3D11RenderTargetView* intermediateRTV = nullptr;
    ID3D11ShaderResourceView* intermediateSRV = nullptr;
    UINT interWidth = 0, interHeight = 0;

    // Performance
    double frameTimeMs = 0.0;
    double gpuTimeMs = 0.0;
    int frameCount = 0;

    // GPU timing queries
    ID3D11Query* disjointQuery = nullptr;
    ID3D11Query* startQuery = nullptr;
    ID3D11Query* endQuery = nullptr;
    bool gpuTimingActive = false;
    double fpsAccum = 0.0;
    double fps = 0.0;
    std::chrono::high_resolution_clock::time_point lastFrameTime;
};

static AppState g_app;

// ============================================================================
// Utility functions
// ============================================================================

static ID3DBlob* CompileShader(const char* source, const char* entry, const char* target)
{
    ID3DBlob* blob = nullptr;
    ID3DBlob* errors = nullptr;
    HRESULT hr = D3DCompile(source, strlen(source), "shader.hlsl", nullptr, nullptr,
                            entry, target, D3DCOMPILE_OPTIMIZATION_LEVEL3, 0, &blob, &errors);
    if (FAILED(hr))
    {
        printf("Shader compile %s/%s failed: %s\n", entry, target,
               errors ? (const char*)errors->GetBufferPointer() : "no message");
        SafeRelease(errors);
        return nullptr;
    }
    SafeRelease(errors);
    return blob;
}

static bool CreateIntermediateTarget(UINT width, UINT height)
{
    if (g_app.intermediateTex && g_app.interWidth == width && g_app.interHeight == height)
        return true;

    SafeRelease(g_app.intermediateSRV);
    SafeRelease(g_app.intermediateRTV);
    SafeRelease(g_app.intermediateTex);

    D3D11_TEXTURE2D_DESC desc = {};
    desc.Width = width;
    desc.Height = height;
    desc.MipLevels = 1;
    desc.ArraySize = 1;
    desc.Format = DXGI_FORMAT_R8G8B8A8_UNORM;
    desc.SampleDesc.Count = 1;
    desc.Usage = D3D11_USAGE_DEFAULT;
    desc.BindFlags = D3D11_BIND_RENDER_TARGET | D3D11_BIND_SHADER_RESOURCE;

    HRESULT hr = g_app.device->CreateTexture2D(&desc, nullptr, &g_app.intermediateTex);
    if (FAILED(hr)) return false;
    hr = g_app.device->CreateRenderTargetView(g_app.intermediateTex, nullptr, &g_app.intermediateRTV);
    if (FAILED(hr)) return false;
    hr = g_app.device->CreateShaderResourceView(g_app.intermediateTex, nullptr, &g_app.intermediateSRV);
    if (FAILED(hr)) return false;

    g_app.interWidth = width;
    g_app.interHeight = height;
    return true;
}

static bool SaveScreenshot(const wchar_t* filename)
{
    D3D11_TEXTURE2D_DESC desc = {};
    g_app.backBuffer->GetDesc(&desc);
    static bool printed = false;
    if (!printed) { FILE* f = fopen("format.txt", "w"); fprintf(f, "Back buffer format: %u\\n", (unsigned)desc.Format); fclose(f); printed = true; }
    // Debug: print format
    // (format debug removed)

    D3D11_TEXTURE2D_DESC stagingDesc = desc;
    stagingDesc.BindFlags = 0;
    stagingDesc.MiscFlags = 0;
    stagingDesc.CPUAccessFlags = D3D11_CPU_ACCESS_READ;
    stagingDesc.Usage = D3D11_USAGE_STAGING;

    ID3D11Texture2D* staging = nullptr;
    if (FAILED(g_app.device->CreateTexture2D(&stagingDesc, nullptr, &staging)))
        return false;

    g_app.context->CopyResource(staging, g_app.backBuffer);

    D3D11_MAPPED_SUBRESOURCE mapped = {};
    if (FAILED(g_app.context->Map(staging, 0, D3D11_MAP_READ, 0, &mapped)))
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
    _wfopen_s(&file, filename, L"wb");
    if (!file)
    {
        g_app.context->Unmap(staging, 0);
        staging->Release();
        return false;
    }

    unsigned char header[54] = {};
    header[0] = 'B'; header[1] = 'M';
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
            row[x * 3 + 0] = pixel[2]; // B from RGBA
            row[x * 3 + 1] = pixel[1]; // G
            row[x * 3 + 2] = pixel[0]; // R from RGBA
        }
        fwrite(row.data(), 1, row.size(), file);
    }

    fclose(file);
    g_app.context->Unmap(staging, 0);
    staging->Release();

    printf("Screenshot saved: %ls\n", filename);
    return true;
}

// ============================================================================
// Initialization
// ============================================================================

static bool InitD3D()
{
    // Create device and swap chain
    DXGI_SWAP_CHAIN_DESC swapDesc = {};
    swapDesc.BufferCount = 1;
    swapDesc.BufferDesc.Width = kWidth;
    swapDesc.BufferDesc.Height = kHeight;
    swapDesc.BufferDesc.Format = DXGI_FORMAT_R8G8B8A8_UNORM;
    swapDesc.BufferDesc.RefreshRate.Numerator = 60;
    swapDesc.BufferDesc.RefreshRate.Denominator = 1;
    swapDesc.BufferUsage = DXGI_USAGE_RENDER_TARGET_OUTPUT;
    swapDesc.OutputWindow = g_app.hwnd;
    swapDesc.SampleDesc.Count = 1;
    swapDesc.Windowed = TRUE;
    swapDesc.SwapEffect = DXGI_SWAP_EFFECT_DISCARD;

    D3D_FEATURE_LEVEL featureLevel = D3D_FEATURE_LEVEL_11_0;
    HRESULT hr = D3D11CreateDeviceAndSwapChain(
        nullptr, D3D_DRIVER_TYPE_HARDWARE, nullptr, 0,
        &featureLevel, 1, D3D11_SDK_VERSION,
        &swapDesc, &g_app.swapChain, &g_app.device, nullptr, &g_app.context);

    if (FAILED(hr))
    {
        printf("D3D11CreateDeviceAndSwapChain failed: 0x%08lX\n", (unsigned long)hr);
        return false;
    }

    // Get back buffer
    hr = g_app.swapChain->GetBuffer(0, IID_ID3D11Texture2D, (void**)&g_app.backBuffer);
    if (FAILED(hr)) return false;

    hr = g_app.device->CreateRenderTargetView(g_app.backBuffer, nullptr, &g_app.backBufferRTV);
    if (FAILED(hr)) return false;

    // Create samplers
    D3D11_SAMPLER_DESC linearDesc = {};
    linearDesc.Filter = D3D11_FILTER_MIN_MAG_MIP_LINEAR;
    linearDesc.AddressU = D3D11_TEXTURE_ADDRESS_CLAMP;
    linearDesc.AddressV = D3D11_TEXTURE_ADDRESS_CLAMP;
    linearDesc.AddressW = D3D11_TEXTURE_ADDRESS_CLAMP;
    linearDesc.MaxLOD = D3D11_FLOAT32_MAX;
    g_app.device->CreateSamplerState(&linearDesc, &g_app.linearSampler);

    D3D11_SAMPLER_DESC pointDesc = {};
    pointDesc.Filter = D3D11_FILTER_MIN_MAG_MIP_POINT;
    pointDesc.AddressU = D3D11_TEXTURE_ADDRESS_CLAMP;
    pointDesc.AddressV = D3D11_TEXTURE_ADDRESS_CLAMP;
    pointDesc.AddressW = D3D11_TEXTURE_ADDRESS_CLAMP;
    g_app.device->CreateSamplerState(&pointDesc, &g_app.pointSampler);

    // Create GPU timing queries
    D3D11_QUERY_DESC qDesc = {};
    qDesc.Query = D3D11_QUERY_TIMESTAMP_DISJOINT;
    g_app.device->CreateQuery(&qDesc, &g_app.disjointQuery);
    qDesc.Query = D3D11_QUERY_TIMESTAMP;
    g_app.device->CreateQuery(&qDesc, &g_app.startQuery);
    g_app.device->CreateQuery(&qDesc, &g_app.endQuery);

    return true;
}

static bool InitShaders()
{
    // Scene shaders
    {
        ID3DBlob* vsBlob = CompileShader(kSceneShaderSource, "VS", "vs_5_0");
        ID3DBlob* psBlob = CompileShader(kSceneShaderSource, "PS_Scene", "ps_5_0");
        ID3DBlob* psAnimBlob = CompileShader(kSceneShaderSource, "PS_SceneAnimated", "ps_5_0");
        ID3DBlob* psMotionBlob = CompileShader(kSceneShaderSource, "PS_Motion", "ps_5_0");
        ID3DBlob* psDepthBlob = CompileShader(kSceneShaderSource, "PS_Depth", "ps_5_0");
        if (!vsBlob || !psBlob) { FILE* f=fopen("shader_fail.txt","w"); fprintf(f,"vsBlob=%p psBlob=%p\n",(void*)vsBlob,(void*)psBlob); fclose(f); return false; }
        // Check if shader source contains our debug line
        {
            FILE* f = fopen("shader_check.txt", "w");
            const char* src = kSceneShaderSource;
            const char* found = strstr(src, "p.x / 1920");
            fprintf(f, "debug line in source: %s\n", found ? "YES" : "NO");
            fprintf(f, "source length: %zu\n", strlen(src));
            fclose(f);
        }
        g_app.device->CreateVertexShader(vsBlob->GetBufferPointer(), vsBlob->GetBufferSize(), nullptr, &g_app.sceneVS);
        g_app.device->CreatePixelShader(psBlob->GetBufferPointer(), psBlob->GetBufferSize(), nullptr, &g_app.scenePS);
        FILE* f=fopen("shader_ok.txt","w"); fprintf(f,"sceneVS=%p scenePS=%p\n",(void*)g_app.sceneVS,(void*)g_app.scenePS); fclose(f);
        if (psAnimBlob)
            g_app.device->CreatePixelShader(psAnimBlob->GetBufferPointer(), psAnimBlob->GetBufferSize(), nullptr, &g_app.scenePSAnimated);
        FILE* _af = fopen("anim_check.txt", "w");
        fprintf(_af, "psAnimBlob=%p scenePSAnimated=%p\n", (void*)psAnimBlob, (void*)g_app.scenePSAnimated);
        fclose(_af);
        if (psMotionBlob)
            g_app.device->CreatePixelShader(psMotionBlob->GetBufferPointer(), psMotionBlob->GetBufferSize(), nullptr, &g_app.sceneMotionPS);
        if (psDepthBlob)
            g_app.device->CreatePixelShader(psDepthBlob->GetBufferPointer(), psDepthBlob->GetBufferSize(), nullptr, &g_app.sceneDepthPS);
        SafeRelease(vsBlob);
        SafeRelease(psBlob);
        SafeRelease(psAnimBlob);
        SafeRelease(psMotionBlob);
        SafeRelease(psDepthBlob);

        // Scene constant buffer (time + jitter)
        D3D11_BUFFER_DESC cbDesc = {};
        cbDesc.ByteWidth = sizeof(float) * 4;
        cbDesc.Usage = D3D11_USAGE_DYNAMIC;
        cbDesc.BindFlags = D3D11_BIND_CONSTANT_BUFFER;
        cbDesc.CPUAccessFlags = D3D11_CPU_ACCESS_WRITE;
        g_app.device->CreateBuffer(&cbDesc, nullptr, &g_app.sceneCB);
    }

    // FXAA shaders
    {
        ID3DBlob* vsBlob = CompileShader(kFXAAShaderSource, "VS", "vs_5_0");
        ID3DBlob* psBlob = CompileShader(kFXAAShaderSource, "PS", "ps_5_0");
        if (!vsBlob || !psBlob) return false;
        g_app.device->CreateVertexShader(vsBlob->GetBufferPointer(), vsBlob->GetBufferSize(), nullptr, &g_app.fxaaVS);
        g_app.device->CreatePixelShader(psBlob->GetBufferPointer(), psBlob->GetBufferSize(), nullptr, &g_app.fxaaPS);
        SafeRelease(vsBlob);
        SafeRelease(psBlob);

        D3D11_BUFFER_DESC cbDesc = {};
        cbDesc.ByteWidth = sizeof(float) * 8;
        cbDesc.Usage = D3D11_USAGE_DYNAMIC;
        cbDesc.BindFlags = D3D11_BIND_CONSTANT_BUFFER;
        cbDesc.CPUAccessFlags = D3D11_CPU_ACCESS_WRITE;
        g_app.device->CreateBuffer(&cbDesc, nullptr, &g_app.fxaaCB);
    }

    // SMAA shaders
    {
        ID3DBlob* vsBlob = CompileShader(kSMAAShaderSource, "VS", "vs_5_0");
        ID3DBlob* edgeBlob = CompileShader(kSMAAShaderSource, "PS_EdgeDetect", "ps_5_0");
        ID3DBlob* weightsBlob = CompileShader(kSMAAShaderSource, "PS_Weights", "ps_5_0");
        ID3DBlob* blendBlob = CompileShader(kSMAAShaderSource, "PS_Blend", "ps_5_0");
        if (!vsBlob || !edgeBlob || !weightsBlob || !blendBlob) return false;
        g_app.device->CreateVertexShader(vsBlob->GetBufferPointer(), vsBlob->GetBufferSize(), nullptr, &g_app.smaaVS);
        g_app.device->CreatePixelShader(edgeBlob->GetBufferPointer(), edgeBlob->GetBufferSize(), nullptr, &g_app.smaaEdgePS);
        g_app.device->CreatePixelShader(weightsBlob->GetBufferPointer(), weightsBlob->GetBufferSize(), nullptr, &g_app.smaaWeightsPS);
        g_app.device->CreatePixelShader(blendBlob->GetBufferPointer(), blendBlob->GetBufferSize(), nullptr, &g_app.smaaBlendPS);
        SafeRelease(vsBlob);
        SafeRelease(edgeBlob);
        SafeRelease(weightsBlob);
        SafeRelease(blendBlob);

        D3D11_BUFFER_DESC cbDesc = {};
        cbDesc.ByteWidth = sizeof(float) * 8;
        cbDesc.Usage = D3D11_USAGE_DYNAMIC;
        cbDesc.BindFlags = D3D11_BIND_CONSTANT_BUFFER;
        cbDesc.CPUAccessFlags = D3D11_CPU_ACCESS_WRITE;
        g_app.device->CreateBuffer(&cbDesc, nullptr, &g_app.smaaCB);

        // Create SMAA intermediate textures
        D3D11_TEXTURE2D_DESC texDesc = {};
        texDesc.Width = kWidth;
        texDesc.Height = kHeight;
        texDesc.MipLevels = 1;
        texDesc.ArraySize = 1;
        texDesc.Format = DXGI_FORMAT_R8G8B8A8_UNORM;
        texDesc.SampleDesc.Count = 1;
        texDesc.Usage = D3D11_USAGE_DEFAULT;
        texDesc.BindFlags = D3D11_BIND_RENDER_TARGET | D3D11_BIND_SHADER_RESOURCE;

        g_app.device->CreateTexture2D(&texDesc, nullptr, &g_app.smaaEdges);
        g_app.device->CreateTexture2D(&texDesc, nullptr, &g_app.smaaWeights);
        g_app.device->CreateRenderTargetView(g_app.smaaEdges, nullptr, &g_app.smaaEdgesRTV);
        g_app.device->CreateRenderTargetView(g_app.smaaWeights, nullptr, &g_app.smaaWeightsRTV);
        g_app.device->CreateShaderResourceView(g_app.smaaEdges, nullptr, &g_app.smaaEdgesSRV);
        g_app.device->CreateShaderResourceView(g_app.smaaWeights, nullptr, &g_app.smaaWeightsSRV);
    }

    // TAA shaders
    {
        ID3DBlob* vsBlob = CompileShader(kTAAShaderSource, "VS", "vs_5_0");
        ID3DBlob* psBlob = CompileShader(kTAAShaderSource, "PS", "ps_5_0");
        if (vsBlob && psBlob)
        {
            g_app.device->CreateVertexShader(vsBlob->GetBufferPointer(), vsBlob->GetBufferSize(), nullptr, &g_app.taaVS);
            g_app.device->CreatePixelShader(psBlob->GetBufferPointer(), psBlob->GetBufferSize(), nullptr, &g_app.taaPS);
            FILE* f = fopen("taa_compile.txt", "w");
            fprintf(f, "TAA shader compiled OK, taaPS=%p\\n", (void*)g_app.taaPS);
            fclose(f);
        }
        else
        {
            FILE* f = fopen("taa_compile.txt", "w");
            fprintf(f, "TAA shader FAILED to compile! vsBlob=%p psBlob=%p\\n", (void*)vsBlob, (void*)psBlob);
            fclose(f);
        }
        SafeRelease(vsBlob);
        SafeRelease(psBlob);

        D3D11_BUFFER_DESC cbDesc = {};
        cbDesc.ByteWidth = sizeof(float) * 8;
        cbDesc.Usage = D3D11_USAGE_DYNAMIC;
        cbDesc.BindFlags = D3D11_BIND_CONSTANT_BUFFER;
        cbDesc.CPUAccessFlags = D3D11_CPU_ACCESS_WRITE;
        g_app.device->CreateBuffer(&cbDesc, nullptr, &g_app.taaCB);

        // TAA history and motion textures
        D3D11_TEXTURE2D_DESC texDesc = {};
        texDesc.Width = kWidth;
        texDesc.Height = kHeight;
        texDesc.MipLevels = 1;
        texDesc.ArraySize = 1;
        texDesc.Format = DXGI_FORMAT_R8G8B8A8_UNORM;
        texDesc.SampleDesc.Count = 1;
        texDesc.Usage = D3D11_USAGE_DEFAULT;
        texDesc.BindFlags = D3D11_BIND_RENDER_TARGET | D3D11_BIND_SHADER_RESOURCE;

        g_app.device->CreateTexture2D(&texDesc, nullptr, &g_app.taaHistory);
        g_app.device->CreateTexture2D(&texDesc, nullptr, &g_app.taaMotion);
        g_app.device->CreateRenderTargetView(g_app.taaHistory, nullptr, &g_app.taaHistoryRTV);
        g_app.device->CreateShaderResourceView(g_app.taaHistory, nullptr, &g_app.taaHistorySRV);
        g_app.device->CreateShaderResourceView(g_app.taaMotion, nullptr, &g_app.taaMotionSRV);
        g_app.device->CreateRenderTargetView(g_app.taaMotion, nullptr, &g_app.taaMotionRTV);

        // TAA depth textures (R8_UNORM for depth)
        D3D11_TEXTURE2D_DESC depthDesc = texDesc;
        depthDesc.Format = DXGI_FORMAT_R8_UNORM;
        g_app.device->CreateTexture2D(&depthDesc, nullptr, &g_app.taaDepth);
        g_app.device->CreateTexture2D(&depthDesc, nullptr, &g_app.taaHistoryDepth);
        g_app.device->CreateRenderTargetView(g_app.taaDepth, nullptr, &g_app.taaDepthRTV);
        g_app.device->CreateShaderResourceView(g_app.taaDepth, nullptr, &g_app.taaDepthSRV);
        g_app.device->CreateShaderResourceView(g_app.taaHistoryDepth, nullptr, &g_app.taaHistoryDepthSRV);

        // TAA output texture (separate from history for ping-pong)
        HRESULT hr1 = g_app.device->CreateTexture2D(&texDesc, nullptr, &g_app.taaOutput);
        HRESULT hr2 = g_app.device->CreateRenderTargetView(g_app.taaOutput, nullptr, &g_app.taaOutputRTV);
        FILE* f = fopen("taa_init.txt", "w");
        fprintf(f, "CreateTexture2D=0x%08lX CreateRTV=0x%08lX taaOutput=%p taaOutputRTV=%p\\n", (unsigned long)hr1, (unsigned long)hr2, (void*)g_app.taaOutput, (void*)g_app.taaOutputRTV);
        fclose(f);

        g_app.taaWidth = kWidth;
        g_app.taaHeight = kHeight;
    }

    // SSAA / downsample shaders
    {
        ID3DBlob* vsBlob = CompileShader(kSceneShaderSource, "VS", "vs_5_0");
        ID3DBlob* psBlob = CompileShader(kSceneShaderSource, "PS_Downsample", "ps_5_0");
        if (vsBlob && psBlob)
        {
            g_app.device->CreateVertexShader(vsBlob->GetBufferPointer(), vsBlob->GetBufferSize(), nullptr, &g_app.downsampleVS);
            g_app.device->CreatePixelShader(psBlob->GetBufferPointer(), psBlob->GetBufferSize(), nullptr, &g_app.downsamplePS);
        }
        SafeRelease(vsBlob);
        SafeRelease(psBlob);

        // SSAA texture (2x resolution)
        D3D11_TEXTURE2D_DESC texDesc = {};
        texDesc.Width = kWidth * kSSAAFactor;
        texDesc.Height = kHeight * kSSAAFactor;
        texDesc.MipLevels = 1;
        texDesc.ArraySize = 1;
        texDesc.Format = DXGI_FORMAT_R8G8B8A8_UNORM;
        texDesc.SampleDesc.Count = 1;
        texDesc.Usage = D3D11_USAGE_DEFAULT;
        texDesc.BindFlags = D3D11_BIND_RENDER_TARGET | D3D11_BIND_SHADER_RESOURCE;

        g_app.device->CreateTexture2D(&texDesc, nullptr, &g_app.ssaaTexture);
        g_app.device->CreateRenderTargetView(g_app.ssaaTexture, nullptr, &g_app.ssaaRTV);
        g_app.device->CreateShaderResourceView(g_app.ssaaTexture, nullptr, &g_app.ssaaSRV);
    }

    return true;
}

// ============================================================================
// Rendering
// ============================================================================

static void RenderScene(bool animated)
{
    ID3D11PixelShader* ps = animated ? g_app.scenePSAnimated : g_app.scenePS;
    if (!ps) ps = g_app.scenePS;

    // Update scene constant buffer with time and jitter
    if (g_app.sceneCB)
    {
        D3D11_MAPPED_SUBRESOURCE mapped = {};
        if (SUCCEEDED(g_app.context->Map(g_app.sceneCB, 0, D3D11_MAP_WRITE_DISCARD, 0, &mapped)))
        {
            float* data = (float*)mapped.pData;
            data[0] = g_app.time; // Time
            // Jitter only in TAA mode
            if (g_app.aaMode == AA_TAA)
            {
                data[1] = g_app.taaJitterX;
                data[2] = g_app.taaJitterY;
            }
            else
            {
                data[1] = 0.0f;
                data[2] = 0.0f;
            }
            data[3] = 0.0f; // padding
            g_app.context->Unmap(g_app.sceneCB, 0);
        }
    }

    g_app.context->IASetPrimitiveTopology(D3D11_PRIMITIVE_TOPOLOGY_TRIANGLELIST);
    g_app.context->VSSetShader(g_app.sceneVS, nullptr, 0);
    g_app.context->PSSetShader(ps, nullptr, 0);
    g_app.context->VSSetConstantBuffers(0, 1, &g_app.sceneCB);
    g_app.context->PSSetConstantBuffers(0, 1, &g_app.sceneCB);
    g_app.context->Draw(3, 0);
}

static void ApplyFXAA(ID3D11RenderTargetView* outputRTV, ID3D11ShaderResourceView* inputSRV, UINT width, UINT height)
{
    // Update constant buffer
    D3D11_MAPPED_SUBRESOURCE mapped = {};
    if (SUCCEEDED(g_app.context->Map(g_app.fxaaCB, 0, D3D11_MAP_WRITE_DISCARD, 0, &mapped)))
    {
        float* data = (float*)mapped.pData;
        data[0] = 1.0f / (float)width;
        data[1] = 1.0f / (float)height;
        data[2] = 0.08f; // threshold
        data[3] = 1.0f;  // strength
        data[4] = 0.0f;  // sharpness
        data[5] = 0.0f;  // debug
        data[6] = 0.0f;  // filter mode
        data[7] = 0.0f;  // padding
        g_app.context->Unmap(g_app.fxaaCB, 0);
    }

    g_app.context->OMSetRenderTargets(1, &outputRTV, nullptr);
    D3D11_VIEWPORT vp = {};
    vp.Width = (FLOAT)width;
    vp.Height = (FLOAT)height;
    vp.MaxDepth = 1.0f;
    g_app.context->RSSetViewports(1, &vp);

    g_app.context->IASetPrimitiveTopology(D3D11_PRIMITIVE_TOPOLOGY_TRIANGLELIST);
    g_app.context->VSSetShader(g_app.fxaaVS, nullptr, 0);
    g_app.context->PSSetShader(g_app.fxaaPS, nullptr, 0);
    g_app.context->PSSetShaderResources(0, 1, &inputSRV);
    g_app.context->PSSetSamplers(0, 1, &g_app.linearSampler);
    g_app.context->PSSetConstantBuffers(0, 1, &g_app.fxaaCB);
    g_app.context->Draw(3, 0);

    ID3D11ShaderResourceView* nullSRV = nullptr;
    g_app.context->PSSetShaderResources(0, 1, &nullSRV);
}

static void ApplySMAA(ID3D11RenderTargetView* outputRTV, ID3D11ShaderResourceView* inputSRV, UINT width, UINT height)
{
    D3D11_VIEWPORT vp = {};
    vp.Width = (FLOAT)width;
    vp.Height = (FLOAT)height;
    vp.MaxDepth = 1.0f;

    // Update constant buffer
    D3D11_MAPPED_SUBRESOURCE mapped = {};
    if (SUCCEEDED(g_app.context->Map(g_app.smaaCB, 0, D3D11_MAP_WRITE_DISCARD, 0, &mapped)))
    {
        float* data = (float*)mapped.pData;
        data[0] = 1.0f / (float)width;
        data[1] = 1.0f / (float)height;
        data[2] = 0.02f; // threshold (lowered for stronger edge detection)
        data[3] = 1.0f;  // strength
        data[4] = 0.0f;  // sharpness
        data[5] = 0.0f;  // debug
        data[6] = 0.0f;  // filter mode
        data[7] = 0.0f;
        g_app.context->Unmap(g_app.smaaCB, 0);
    }

    // Pass 0: Edge detection
    g_app.context->OMSetRenderTargets(1, &g_app.smaaEdgesRTV, nullptr);
    g_app.context->RSSetViewports(1, &vp);
    g_app.context->IASetPrimitiveTopology(D3D11_PRIMITIVE_TOPOLOGY_TRIANGLELIST);
    g_app.context->VSSetShader(g_app.smaaVS, nullptr, 0);
    g_app.context->PSSetShader(g_app.smaaEdgePS, nullptr, 0);
    g_app.context->PSSetShaderResources(0, 1, &inputSRV);
    g_app.context->PSSetSamplers(0, 1, &g_app.pointSampler);
    g_app.context->PSSetConstantBuffers(0, 1, &g_app.smaaCB);
    g_app.context->Draw(3, 0);

    ID3D11ShaderResourceView* nullSRV = nullptr;
    g_app.context->PSSetShaderResources(0, 1, &nullSRV);


    // Pass 1: Blending weights
    g_app.context->OMSetRenderTargets(1, &g_app.smaaWeightsRTV, nullptr);
    g_app.context->PSSetShader(g_app.smaaWeightsPS, nullptr, 0);
    ID3D11ShaderResourceView* edgesSRV = g_app.smaaEdgesSRV;
    g_app.context->PSSetShaderResources(1, 1, &edgesSRV);
    g_app.context->PSSetSamplers(0, 1, &g_app.pointSampler);
    g_app.context->PSSetConstantBuffers(0, 1, &g_app.smaaCB);
    g_app.context->Draw(3, 0);


    g_app.context->PSSetShaderResources(0, 1, &nullSRV);

    // Pass 2: Neighborhood blending
    g_app.context->OMSetRenderTargets(1, &outputRTV, nullptr);
    g_app.context->PSSetShader(g_app.smaaBlendPS, nullptr, 0);
    g_app.context->PSSetShaderResources(0, 1, &inputSRV);
    ID3D11ShaderResourceView* weightsSRV = g_app.smaaWeightsSRV;
    g_app.context->PSSetShaderResources(2, 1, &weightsSRV);
    g_app.context->PSSetSamplers(0, 1, &g_app.linearSampler);
    g_app.context->PSSetConstantBuffers(0, 1, &g_app.smaaCB);
    g_app.context->Draw(3, 0);


    ID3D11ShaderResourceView* nullSRV1 = nullptr;
    g_app.context->PSSetShaderResources(0, 1, &nullSRV1);
    ID3D11ShaderResourceView* nullSRV2 = nullptr;
    g_app.context->PSSetShaderResources(1, 1, &nullSRV2);
    ID3D11ShaderResourceView* nullSRV3 = nullptr;
    g_app.context->PSSetShaderResources(2, 1, &nullSRV3);
}

static void ApplyTAA(ID3D11RenderTargetView* outputRTV, ID3D11ShaderResourceView* inputSRV, UINT width, UINT height)
{
    // Blend factor: 0 on first frame (no history), 0.9 otherwise
    float blendFactor = (g_app.taaFrame == 0) ? 0.0f : 0.9f;

    // Update TAA constant buffer with jitter
    D3D11_MAPPED_SUBRESOURCE mapped = {};
    if (SUCCEEDED(g_app.context->Map(g_app.taaCB, 0, D3D11_MAP_WRITE_DISCARD, 0, &mapped)))
    {
        float* data = (float*)mapped.pData;
        data[0] = 1.0f / (float)width;
        data[1] = 1.0f / (float)height;
        data[2] = blendFactor;
        data[3] = 0.0f;
        data[4] = g_app.taaJitterX;
        data[5] = g_app.taaJitterY;
        data[6] = g_app.taaPrevJitterX;
        data[7] = g_app.taaPrevJitterY;
        g_app.context->Unmap(g_app.taaCB, 0);
    }

    D3D11_VIEWPORT vp = {};
    vp.Width = (FLOAT)width;
    vp.Height = (FLOAT)height;
    vp.MaxDepth = 1.0f;

    // Step 1: Generate motion vectors (render SceneMotion to taaMotion)
    g_app.context->OMSetRenderTargets(1, &g_app.taaMotionRTV, nullptr);
    g_app.context->RSSetViewports(1, &vp);
    g_app.context->IASetPrimitiveTopology(D3D11_PRIMITIVE_TOPOLOGY_TRIANGLELIST);
    g_app.context->VSSetShader(g_app.sceneVS, nullptr, 0);
    g_app.context->PSSetShader(g_app.sceneMotionPS, nullptr, 0);
    // Set scene CB for time
    g_app.context->PSSetConstantBuffers(0, 1, &g_app.sceneCB);
    g_app.context->Draw(3, 0);

    // Step 2: Generate depth (render SceneDepth to taaDepth)
    g_app.context->OMSetRenderTargets(1, &g_app.taaDepthRTV, nullptr);
    g_app.context->RSSetViewports(1, &vp);
    g_app.context->PSSetShader(g_app.sceneDepthPS, nullptr, 0);
    g_app.context->PSSetConstantBuffers(0, 1, &g_app.sceneCB);
    g_app.context->Draw(3, 0);

    ID3D11ShaderResourceView* nullSRV = nullptr;
    g_app.context->PSSetShaderResources(0, 1, &nullSRV);

    // Step 3: TAA pass
    g_app.context->OMSetRenderTargets(1, &g_app.taaOutputRTV, nullptr);
    float clearColor[4] = { 0.0f, 0.0f, 0.0f, 1.0f };
    g_app.context->ClearRenderTargetView(g_app.taaOutputRTV, clearColor);
    g_app.context->RSSetViewports(1, &vp);

    g_app.context->IASetPrimitiveTopology(D3D11_PRIMITIVE_TOPOLOGY_TRIANGLELIST);
    g_app.context->VSSetShader(g_app.taaVS, nullptr, 0);
    g_app.context->PSSetShader(g_app.taaPS, nullptr, 0);

    ID3D11ShaderResourceView* srvs[5] = { inputSRV, g_app.taaHistorySRV, g_app.taaMotionSRV, g_app.taaDepthSRV, g_app.taaHistoryDepthSRV };
    g_app.context->PSSetShaderResources(0, 5, srvs);
    g_app.context->PSSetSamplers(0, 1, &g_app.linearSampler);
    g_app.context->PSSetSamplers(1, 1, &g_app.pointSampler);
    g_app.context->PSSetConstantBuffers(0, 1, &g_app.taaCB);
    g_app.context->Draw(3, 0);

    // Unbind SRVs
    for (int k = 0; k < 5; ++k)
    {
        ID3D11ShaderResourceView* n = nullptr;
        g_app.context->PSSetShaderResources(k, 1, &n);
    }

    // Copy TAA output to back buffer
    g_app.context->CopyResource(g_app.backBuffer, g_app.taaOutput);

    // Update history buffers
    g_app.context->CopyResource(g_app.taaHistory, g_app.taaOutput);
    g_app.context->CopyResource(g_app.taaHistoryDepth, g_app.taaDepth);

    g_app.taaFrame++;
}

static void RenderFrame()
{
    auto frameStart = std::chrono::high_resolution_clock::now();

    // GPU timing: begin disjoint query and start timestamp
    if (g_app.disjointQuery && g_app.startQuery && g_app.endQuery)
    {
        g_app.context->Begin(g_app.disjointQuery);
        g_app.context->End(g_app.startQuery);
    }

    // Compute TAA jitter before rendering (so scene can use it)
    if (g_app.aaMode == AA_TAA)
    {
        g_app.taaPrevJitterX = g_app.taaJitterX;
        g_app.taaPrevJitterY = g_app.taaJitterY;
        int frame = g_app.taaFrame % 8;
        float h2 = 0.0f, f = 0.5f;
        int i = frame + 1;
        while (i > 0) { h2 += f * (i % 2); i /= 2; f *= 0.5f; }
        float h3 = 0.0f; f = 1.0f / 3.0f;
        i = frame + 1;
        while (i > 0) { h3 += f * (i % 3); i /= 3; f /= 3.0f; }
        g_app.taaJitterX = (h2 - 0.5f) / (float)kWidth;
        g_app.taaJitterY = (h3 - 0.5f) / (float)kHeight;
    }
    else
    {
        g_app.taaJitterX = 0.0f;
        g_app.taaJitterY = 0.0f;
    }

    // Clear
    float clearColor[4] = { 0.04f, 0.05f, 0.07f, 1.0f };
    g_app.context->ClearRenderTargetView(g_app.backBufferRTV, clearColor);

    // Render scene
    if (g_app.aaMode == AA_SSAA)
    {
        // Render at 2x resolution
        CreateIntermediateTarget(kWidth * kSSAAFactor, kHeight * kSSAAFactor);
        g_app.context->OMSetRenderTargets(1, &g_app.ssaaRTV, nullptr);
        D3D11_VIEWPORT vp = {};
        vp.Width = (FLOAT)(kWidth * kSSAAFactor);
        vp.Height = (FLOAT)(kHeight * kSSAAFactor);
        vp.MaxDepth = 1.0f;
        g_app.context->RSSetViewports(1, &vp);
        RenderScene(g_app.animate);

        // Downsample to back buffer
        g_app.context->OMSetRenderTargets(1, &g_app.backBufferRTV, nullptr);
        vp.Width = (FLOAT)kWidth;
        vp.Height = (FLOAT)kHeight;
        g_app.context->RSSetViewports(1, &vp);
        g_app.context->IASetPrimitiveTopology(D3D11_PRIMITIVE_TOPOLOGY_TRIANGLELIST);
        g_app.context->VSSetShader(g_app.downsampleVS, nullptr, 0);
        g_app.context->PSSetShader(g_app.downsamplePS, nullptr, 0);
        g_app.context->PSSetShaderResources(0, 1, &g_app.ssaaSRV);
        g_app.context->PSSetSamplers(0, 1, &g_app.pointSampler);
        g_app.context->Draw(3, 0);

        ID3D11ShaderResourceView* nullSRV = nullptr;
        g_app.context->PSSetShaderResources(0, 1, &nullSRV);
    }
    else
    {
        // Render scene to intermediate texture
        CreateIntermediateTarget(kWidth, kHeight);
        g_app.context->OMSetRenderTargets(1, &g_app.intermediateRTV, nullptr);
        D3D11_VIEWPORT vp = {};
        vp.Width = (FLOAT)kWidth;
        vp.Height = (FLOAT)kHeight;
        vp.MaxDepth = 1.0f;
        g_app.context->RSSetViewports(1, &vp);
        RenderScene(g_app.animate);

        // Apply AA
        switch (g_app.aaMode)
        {
            case AA_NONE:
                // Copy intermediate to back buffer
                g_app.context->CopyResource(g_app.backBuffer, g_app.intermediateTex);
                break;
            case AA_FXAA:
                ApplyFXAA(g_app.backBufferRTV, g_app.intermediateSRV, kWidth, kHeight);
                break;
            case AA_SMAA:
                ApplySMAA(g_app.backBufferRTV, g_app.intermediateSRV, kWidth, kHeight);
                break;
            case AA_TAA:
                ApplyTAA(g_app.backBufferRTV, g_app.intermediateSRV, kWidth, kHeight);
                break;
            default:
                g_app.context->CopyResource(g_app.backBuffer, g_app.intermediateTex);
                break;
        }
    }

    // GPU timing: end timestamp and end disjoint query
    if (g_app.disjointQuery && g_app.startQuery && g_app.endQuery)
    {
        g_app.context->End(g_app.endQuery);
        g_app.context->End(g_app.disjointQuery);
    }

    // Present
    g_app.swapChain->Present(0, 0);

    // Update timing
    auto frameEnd = std::chrono::high_resolution_clock::now();
    g_app.frameTimeMs = std::chrono::duration<double, std::milli>(frameEnd - frameStart).count();
    g_app.frameCount++;
    g_app.fpsAccum += g_app.frameTimeMs;

    // GPU timing: try to read results
    if (g_app.disjointQuery && g_app.startQuery && g_app.endQuery)
    {
        D3D11_QUERY_DATA_TIMESTAMP_DISJOINT disjointData = {};
        UINT64 startTime = 0, endTime = 0;
        HRESULT hrDisjoint = g_app.context->GetData(g_app.disjointQuery, &disjointData, sizeof(disjointData), 0);
        if (hrDisjoint == S_OK)
        {
            if (!disjointData.Disjoint)
            {
                HRESULT hrStart = g_app.context->GetData(g_app.startQuery, &startTime, sizeof(startTime), 0);
                HRESULT hrEnd = g_app.context->GetData(g_app.endQuery, &endTime, sizeof(endTime), 0);
                if (hrStart == S_OK && hrEnd == S_OK)
                {
                    double gpuMs = (double)(endTime - startTime) / (double)disjointData.Frequency * 1000.0;
                    // Write to GPU timing file (mode, gpu_ms, cpu_ms)
                    FILE* _gf = fopen("gpu_timing.csv", "a");
                    fprintf(_gf, "%d,%.6f,%.6f\n", g_app.aaMode, gpuMs, g_app.frameTimeMs);
                    fclose(_gf);
                }
            }
        }
    }
    if (g_app.frameCount >= 60)
    {
        g_app.fps = 1000.0 / (g_app.fpsAccum / g_app.frameCount);
        g_app.fpsAccum = 0.0;
        g_app.frameCount = 0;
    }

    if (g_app.animate)
        g_app.time += 0.016f;
}

// ============================================================================
// Window procedure
// ============================================================================

static LRESULT CALLBACK WndProc(HWND hwnd, UINT msg, WPARAM wParam, LPARAM lParam)
{
    switch (msg)
    {
        case WM_KEYDOWN:
            switch (wParam)
            {
                case VK_ESCAPE:
                    g_app.running = false;
                    PostQuitMessage(0);
                    break;
                case '0': case '1': case '2': case '3': case '4':
                    g_app.aaMode = (AAMode)(wParam - '0');
                    printf("AA Mode: %s\n", AAModeNames[g_app.aaMode]);
                    g_app.taaFrame = 0;
                    break;
                case VK_SPACE:
                    g_app.animate = !g_app.animate;
                    printf("Animation: %s\n", g_app.animate ? "ON" : "OFF");
                    break;
                case 'S':
                {
                    wchar_t filename[64];
                    swprintf(filename, 64, L"screenshot_%s_%d.bmp", AAModeNames[g_app.aaMode], (int)g_app.time * 100);
                    // Sanitize filename
                    for (int i = 0; filename[i]; i++)
                        if (filename[i] == ' ' || filename[i] == '(' || filename[i] == ')')
                            filename[i] = '_';
                    SaveScreenshot(filename);
                    break;
                }
                case 'P':
                    g_app.showPerf = !g_app.showPerf;
                    break;
            }
            break;
        case WM_DESTROY:
            g_app.running = false;
            PostQuitMessage(0);
            break;
    }
    return DefWindowProc(hwnd, msg, wParam, lParam);
}

// ============================================================================
// Main
// ============================================================================

int main(int argc, char** argv)
{
    bool autoMode = false;
    for (int i = 1; i < argc; ++i)
    {
        if (strcmp(argv[i], "--auto") == 0)
            autoMode = true;
    }

    // Register window class
    WNDCLASSA wc = {};
    wc.lpfnWndProc = WndProc;
    wc.hInstance = GetModuleHandleA(nullptr);
    wc.lpszClassName = "StandaloneAALab";
    wc.hCursor = LoadCursor(nullptr, IDC_ARROW);
    RegisterClassA(&wc);

    // Create window
    g_app.hwnd = CreateWindowA("StandaloneAALab", "Standalone AA Research Laboratory - Task 023",
                               WS_OVERLAPPEDWINDOW, 100, 100, kWidth, kHeight,
                               nullptr, nullptr, wc.hInstance, nullptr);
    if (!g_app.hwnd)
    {
        printf("Failed to create window\n");
        return 1;
    }

    ShowWindow(g_app.hwnd, SW_SHOW);
    UpdateWindow(g_app.hwnd);

    // Initialize D3D
    if (!InitD3D())
    {
        printf("D3D initialization failed\n");
        return 1;
    }

    // Initialize shaders
    if (!InitShaders())
    {
        printf("Shader initialization failed\n");
        return 1;
    }

    printf("Standalone AA Research Laboratory initialized.\n");
    printf("Controls:\n");
    printf("  0-4: Switch AA mode (0=None, 1=FXAA, 2=SMAA, 3=TAA, 4=SSAA 2x)\n");
    printf("  Space: Toggle animation\n");
    printf("  S: Save screenshot\n");
    printf("  P: Toggle performance display\n");
    printf("  Esc: Exit\n");
    printf("\nStarting in mode: %s\n", AAModeNames[g_app.aaMode]);

    g_app.lastFrameTime = std::chrono::high_resolution_clock::now();

    // Main loop
    MSG msg = {};
    int autoFrame = 0;
    int autoModeIdx = 0;
    while (g_app.running)
    {
        while (PeekMessage(&msg, nullptr, 0, 0, PM_REMOVE))
        {
            if (msg.message == WM_QUIT)
            {
                g_app.running = false;
                break;
            }
            TranslateMessage(&msg);
            DispatchMessage(&msg);
        }

        if (g_app.running)
        {
            RenderFrame();
            autoFrame++;

            if (autoMode)
            {
                // Cycle through modes: 30 frames warm-up per mode, then screenshot
                // Bench mode: more frames for GPU timing collection
                int warmup = 60;
                int measure = 240;
                int gap = 30;

                if (autoFrame == warmup)
                {
                    g_app.aaMode = AA_NONE;
                    g_app.taaFrame = 0;
                    g_app.time = 0.0f;
                }
                if (autoFrame == warmup + measure)
                    SaveScreenshot(L"auto_0_none.bmp");
                if (autoFrame == warmup + measure + gap)
                {
                    g_app.aaMode = AA_FXAA;
                    g_app.taaFrame = 0;
                    g_app.time = 0.0f;
                }
                if (autoFrame == warmup + measure + gap + measure)
                    SaveScreenshot(L"auto_1_fxaa.bmp");
                if (autoFrame == warmup + measure + gap + measure + gap)
                {
                    g_app.aaMode = AA_SMAA;
                    g_app.taaFrame = 0;
                    g_app.time = 0.0f;
                }
                if (autoFrame == warmup + measure + gap + measure + gap + measure)
                    SaveScreenshot(L"auto_2_smaa.bmp");
                if (autoFrame == warmup + measure + gap + measure + gap + measure + gap)
                {
                    g_app.aaMode = AA_TAA;
                    g_app.taaFrame = 0;
                    g_app.time = 0.0f;
                }
                if (autoFrame == warmup + measure + gap + measure + gap + measure + gap + measure)
                    SaveScreenshot(L"auto_3_taa.bmp");
                if (autoFrame == warmup + measure + gap + measure + gap + measure + gap + measure + gap)
                {
                    g_app.aaMode = AA_SSAA;
                    g_app.taaFrame = 0;
                    g_app.time = 0.0f;
                }
                if (autoFrame == warmup + measure + gap + measure + gap + measure + gap + measure + gap + measure)
                    SaveScreenshot(L"auto_4_ssaa.bmp");
                if (autoFrame >= warmup + measure + gap + measure + gap + measure + gap + measure + gap + measure + gap)
                    g_app.running = false;
            }
        }
    }

    // Cleanup
    SafeRelease(g_app.backBufferRTV);
    SafeRelease(g_app.backBuffer);
    SafeRelease(g_app.swapChain);
    SafeRelease(g_app.context);
    SafeRelease(g_app.device);

    // Release all other resources
    SafeRelease(g_app.sceneVS);
    SafeRelease(g_app.scenePS);
    SafeRelease(g_app.scenePSAnimated);
    SafeRelease(g_app.fxaaVS);
    SafeRelease(g_app.fxaaPS);
    SafeRelease(g_app.fxaaCB);
    SafeRelease(g_app.linearSampler);
    SafeRelease(g_app.smaaVS);
    SafeRelease(g_app.smaaEdgePS);
    SafeRelease(g_app.smaaWeightsPS);
    SafeRelease(g_app.smaaBlendPS);
    SafeRelease(g_app.smaaCB);
    SafeRelease(g_app.smaaEdges);
    SafeRelease(g_app.smaaEdgesRTV);
    SafeRelease(g_app.smaaEdgesSRV);
    SafeRelease(g_app.smaaWeights);
    SafeRelease(g_app.smaaWeightsRTV);
    SafeRelease(g_app.smaaWeightsSRV);
    SafeRelease(g_app.pointSampler);
    SafeRelease(g_app.taaVS);
    SafeRelease(g_app.taaPS);
    SafeRelease(g_app.taaCB);
    SafeRelease(g_app.taaHistory);
    SafeRelease(g_app.taaHistoryRTV);
    SafeRelease(g_app.taaHistorySRV);
    SafeRelease(g_app.taaMotion);
    SafeRelease(g_app.taaMotionSRV);
    SafeRelease(g_app.taaMotionRTV);
    SafeRelease(g_app.taaDepth);
    SafeRelease(g_app.taaDepthRTV);
    SafeRelease(g_app.taaDepthSRV);
    SafeRelease(g_app.taaHistoryDepth);
    SafeRelease(g_app.taaHistoryDepthSRV);
    SafeRelease(g_app.sceneCB);
    SafeRelease(g_app.sceneMotionPS);
    SafeRelease(g_app.sceneDepthPS);
    SafeRelease(g_app.ssaaTexture);
    SafeRelease(g_app.ssaaRTV);
    SafeRelease(g_app.ssaaSRV);
    SafeRelease(g_app.downsampleVS);
    SafeRelease(g_app.downsamplePS);
    SafeRelease(g_app.intermediateTex);
    SafeRelease(g_app.intermediateRTV);
    SafeRelease(g_app.intermediateSRV);

    printf("Standalone AA Research Laboratory shut down.\n");
    return 0;
}
