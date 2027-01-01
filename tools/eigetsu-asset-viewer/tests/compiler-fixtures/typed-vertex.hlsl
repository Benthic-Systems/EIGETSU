// SPDX-License-Identifier: GPL-3.0-only
// Original synthetic vertex shader: explicit static register declarations.
cbuffer VertexParams : register(b6) {
    float4 offset : packoffset(c0);
};
Texture2D<float4> HeightImage : register(t9);
float4 main(float4 position : POSITION) : SV_Position {
    return position + HeightImage.Load(int3(1, 2, 0)) + offset;
}
