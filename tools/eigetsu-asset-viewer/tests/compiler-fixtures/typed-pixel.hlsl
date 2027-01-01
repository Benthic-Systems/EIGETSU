// SPDX-License-Identifier: GPL-3.0-only
// Original synthetic pixel shader: explicit bindings, independent of EIGETSU.
cbuffer Params : register(b3) {
    float4 tint : packoffset(c0);
    float scale : packoffset(c1.x);
};
Texture2D<float4> ColorImage : register(t5);
SamplerState LinearSampler : register(s2);
float4 main(float2 uv : TEXCOORD0) : SV_Target0 {
    return ColorImage.Sample(LinearSampler, uv) * tint * scale;
}
