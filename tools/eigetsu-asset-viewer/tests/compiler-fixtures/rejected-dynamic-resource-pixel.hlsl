// SPDX-License-Identifier: GPL-3.0-only
// Original synthetic source that fxc must REJECT (X3512): an SM5.0 resource
// array needs a literal index, so a relative t# operand has no compiler evidence.
cbuffer Select : register(b1) { uint pick; };
Texture2D<float4> Maps[4] : register(t8);
float4 main(float4 position : SV_Position) : SV_Target0 {
    return Maps[pick].Load(int3(position.xy, 0));
}
