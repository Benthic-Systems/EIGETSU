// SPDX-License-Identifier: GPL-3.0-only
// Original synthetic pixel shader: register ranges and relative constant indices.
cbuffer Select : register(b1) {
    uint pick : packoffset(c0.x);
    float4 weights[6] : packoffset(c2);
};
Texture2D<float4> Maps[4] : register(t8);
SamplerState Samplers[2] : register(s5);
float4 main(float2 uv : TEXCOORD0, nointerpolation uint row : ROW) : SV_Target0 {
    return Maps[0].Sample(Samplers[1], uv) * weights[row + pick] + Maps[2].Sample(Samplers[0], uv) * weights[3];
}
