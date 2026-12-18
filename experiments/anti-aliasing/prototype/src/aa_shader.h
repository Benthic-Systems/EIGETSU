#pragma once

// Original HLSL for the prototype. Two spatial filters are provided:
//
// Technique 0: a luma-directed edge blend in the FXAA family. It finds the
// dominant edge, walks along it, and blends along the edge.
//
// Technique 1: a morphological reconstruction. It finds a run of the same edge,
// determines where the run turns at each end, and reconstructs how much of the
// current pixel belongs to the other side of the edge. This approximates the
// coverage a multisampled or supersampled render would produce.
//
// Both are purely spatial and keep no history, so neither can ghost.

static const char* kAaShaderSource = R"HLSL(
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

struct VSOut
{
    float4 Position : SV_Position;
    float2 Uv       : TEXCOORD0;
};

float Luma(float3 c)
{
    return dot(c, float3(0.299, 0.587, 0.114));
}

float3 Fetch(float2 uv)
{
    return ColorTexture.SampleLevel(LinearSampler, uv, 0).rgb;
}

VSOut VS(uint id : SV_VertexID)
{
    VSOut o;
    float2 p = float2((id << 1) & 2, id & 2);
    o.Uv = p;
    o.Position = float4(p * float2(2.0, -2.0) + float2(-1.0, 1.0), 0.0, 1.0);
    return o;
}

// Technique 0: blend along the dominant edge.
float3 DirectionalBlend(float2 uv, float3 center, float lC, float lMin, float lMax, float contrast)
{
    float2 texel = TexelSize;
    float ln = Luma(Fetch(uv + float2(0.0, -1.0) * texel));
    float ls = Luma(Fetch(uv + float2(0.0,  1.0) * texel));
    float le = Luma(Fetch(uv + float2(1.0,  0.0) * texel));
    float lw = Luma(Fetch(uv + float2(-1.0, 0.0) * texel));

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
    return (lw2 < lMin || lw2 > lMax) ? narrow : wide;
}

// Technique 1: reconstruct the edge run and estimate pixel coverage.
float3 MorphologicalReconstruct(float2 uv, float3 center, float lC)
{
    float2 texel = TexelSize;
    float ln = Luma(Fetch(uv + float2(0.0, -1.0) * texel));
    float ls = Luma(Fetch(uv + float2(0.0,  1.0) * texel));
    float le = Luma(Fetch(uv + float2(1.0,  0.0) * texel));
    float lw = Luma(Fetch(uv + float2(-1.0, 0.0) * texel));

    float dn = abs(lC - ln);
    float ds = abs(lC - ls);
    float de = abs(lC - le);
    float dw = abs(lC - lw);
    float best = max(max(dn, ds), max(de, dw));
    if (best < Threshold)
        return center;

    float2 along;
    float2 across;
    if (best == dn)       { along = float2(1.0, 0.0); across = float2(0.0, -1.0); }
    else if (best == ds)  { along = float2(1.0, 0.0); across = float2(0.0,  1.0); }
    else if (best == de)  { along = float2(0.0, 1.0); across = float2(1.0,  0.0); }
    else                  { along = float2(0.0, 1.0); across = float2(-1.0, 0.0); }

    const int kMax = 8;
    int negLen = 0;
    int posLen = 0;
    bool negFound = false;
    bool posFound = false;

    [loop] for (int a = 1; a <= kMax; ++a)
    {
        float2 p = uv + along * (-(float)a) * texel;
        if (abs(Luma(Fetch(p)) - Luma(Fetch(p + across * texel))) > Threshold)
            negLen = a;
        else { negFound = true; break; }
    }
    [loop] for (int b = 1; b <= kMax; ++b)
    {
        float2 p = uv + along * ((float)b) * texel;
        if (abs(Luma(Fetch(p)) - Luma(Fetch(p + across * texel))) > Threshold)
            posLen = b;
        else { posFound = true; break; }
    }

    if (!negFound && !posFound)
        return center;

    float negCoverage = 0.0;
    float posCoverage = 0.0;
    {
        float2 p = uv + along * (-(float)negLen) * texel;
        float nearDiff = abs(Luma(Fetch(p - across * texel)) - Luma(Fetch(p)));
        float farDiff  = abs(Luma(Fetch(p + across * texel)) - Luma(Fetch(p + across * 2.0 * texel)));
        negCoverage = (nearDiff > farDiff) ? 1.0 : 0.0;
    }
    {
        float2 p = uv + along * ((float)posLen) * texel;
        float nearDiff = abs(Luma(Fetch(p - across * texel)) - Luma(Fetch(p)));
        float farDiff  = abs(Luma(Fetch(p + across * texel)) - Luma(Fetch(p + across * 2.0 * texel)));
        posCoverage = (nearDiff > farDiff) ? 1.0 : 0.0;
    }

    if (!negFound) negCoverage = 1.0 - posCoverage;
    if (!posFound) posCoverage = 1.0 - negCoverage;

    float span = (float)(negLen + posLen + 1);
    if (span < 2.0)
        return center;

    float t = ((float)negLen + 0.5) / span;
    float coverage;
    if (abs(negCoverage - posCoverage) > 0.5)
    {
        float fromZero = (negCoverage < 0.5) ? t : (1.0 - t);
        coverage = fromZero;
    }
    else if (negCoverage > 0.5)
    {
        coverage = abs(2.0 * t - 1.0);
    }
    else
    {
        coverage = 1.0 - abs(2.0 * t - 1.0);
    }

    // Keep the blend conservative. A reconstructed edge can at most cover
    // half of a pixel in the single-edge model, and a wrong run estimate
    // must not be allowed to erase fine features.
    coverage = min(saturate(coverage), 0.5);

    float3 neighbor = Fetch(uv + across * texel);
    if (DebugMode > 1.5 && DebugMode < 2.5)
        return float3(coverage, coverage, coverage);
    return lerp(center, neighbor, saturate(coverage));
}

// Technique 2: blend across the edge, but only where the along-edge
// neighbourhood indicates a step or corner rather than a straight edge.
float3 CrossBlend(float2 uv, float3 center, float lC)
{
    float2 texel = TexelSize;
    float ln = Luma(Fetch(uv + float2(0.0, -1.0) * texel));
    float ls = Luma(Fetch(uv + float2(0.0,  1.0) * texel));
    float le = Luma(Fetch(uv + float2(1.0,  0.0) * texel));
    float lw = Luma(Fetch(uv + float2(-1.0, 0.0) * texel));

    float dn = abs(lC - ln);
    float ds = abs(lC - ls);
    float de = abs(lC - le);
    float dw = abs(lC - lw);
    float best = max(max(dn, ds), max(de, dw));
    if (best < Threshold)
        return center;

    float2 across;
    if (best == dn)      across = float2(0.0, -1.0);
    else if (best == ds) across = float2(0.0, 1.0);
    else if (best == de) across = float2(1.0, 0.0);
    else                 across = float2(-1.0, 0.0);

    float2 along = float2(across.y, across.x);
    float l1 = Luma(Fetch(uv + along * texel));
    float l2 = Luma(Fetch(uv - along * texel));
    float side = 0.5 * (l1 + l2);

    // If the two along-edge neighbours agree with the center, the edge is
    // straight and needs no cross-edge blend. If they disagree, the pixel sits
    // on a step and a half-coverage blend is a good estimate.
    float stepness = saturate(abs(lC - side) / (best + 1e-4));
    if (FilterMode > 2.5)
        stepness = 1.0;
    float3 neighbor = Fetch(uv + across * texel);
    return lerp(center, neighbor, 0.5 * stepness);
}

float4 PS(VSOut i) : SV_Target
{
    float2 uv    = i.Uv;
    float2 texel = TexelSize;

    float3 m  = Fetch(uv);
    float lm  = Luma(m);
    float ln  = Luma(Fetch(uv + float2(0.0, -1.0) * texel));
    float ls  = Luma(Fetch(uv + float2(0.0,  1.0) * texel));
    float le  = Luma(Fetch(uv + float2(1.0,  0.0) * texel));
    float lw  = Luma(Fetch(uv + float2(-1.0, 0.0) * texel));

    float lmin = min(lm, min(min(ln, ls), min(le, lw)));
    float lmax = max(lm, max(max(ln, ls), max(le, lw)));
    float contrast = lmax - lmin;

    if (DebugMode > 0.5)
        return float4(contrast, contrast, contrast, 1.0);

    if (contrast < Threshold)
        return float4(m, 1.0);

    float3 result;
    if (FilterMode < 0.5)
        result = DirectionalBlend(uv, m, lm, lmin, lmax, contrast);
    else if (FilterMode < 1.5)
        result = MorphologicalReconstruct(uv, m, lm);
    else
        result = CrossBlend(uv, m, lm);

    // Optional detail restoration.
    float3 cross = (Fetch(uv + float2(0.0, -1.0) * texel) +
                    Fetch(uv + float2(0.0,  1.0) * texel) +
                    Fetch(uv + float2(-1.0, 0.0) * texel) +
                    Fetch(uv + float2(1.0,  0.0) * texel) + m) / 5.0;
    result += (m - cross) * Sharpness;

    result = lerp(m, result, saturate(Strength));
    return float4(saturate(result), 1.0);
}
)HLSL";
