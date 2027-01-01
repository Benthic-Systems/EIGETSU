// SPDX-License-Identifier: GPL-3.0-only
// Original synthetic pixel shader: comparison sampler and fixed MSAA sample count.
Texture2D<float> ShadowImage : register(t7);
Texture2DMS<float4, 4> MsImage : register(t12);
SamplerComparisonState CompareSampler : register(s4);
float4 main(float2 uv : TEXCOORD0) : SV_Target0 {
    return MsImage.Load(int2(2,3),0) + ShadowImage.SampleCmpLevelZero(CompareSampler, uv, 0.4);
}
