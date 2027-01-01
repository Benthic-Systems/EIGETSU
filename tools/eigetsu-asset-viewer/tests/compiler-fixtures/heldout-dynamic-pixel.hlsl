// SPDX-License-Identifier: GPL-3.0-only
// Original synthetic pixel shader, held out: written with its expectations
// before the decoder was run on it.
cbuffer Table : register(b9) { uint2 which : packoffset(c0.z); int4 offsets[3] : packoffset(c4); };
Texture2DArray<uint4> Sets[3] : register(t21);
Texture2DMS<snorm float4, 4> Resolve : register(t30);
Texture2D<float> Depths[2] : register(t40);
SamplerComparisonState DepthSmp : register(s11);
float4 main(float3 uv : TEXCOORD0, nointerpolation uint row : ROW) : SV_Target0 {
    int4 at = int4(int2(uv.xy), 1, 0) + offsets[row + which.y];
    return float4(Sets[2].Load(at)) + Resolve.Load(at.xy, 3)
         + Depths[1].SampleCmpLevelZero(DepthSmp, uv.xy, uv.z) + Depths[0].SampleCmpLevelZero(DepthSmp, uv.yx, 0.5);
}
