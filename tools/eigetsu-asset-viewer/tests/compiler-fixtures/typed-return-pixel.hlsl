// SPDX-License-Identifier: GPL-3.0-only
// Original synthetic pixel shader: every comparable typed return and width.
Texture2D<unorm float4> UnormImage : register(t0);
Texture2D<snorm float2> SnormImage : register(t1);
Texture2D<int3> SintImage : register(t2);
Texture2D<uint> UintImage : register(t3);
Buffer<float3> FloatItems : register(t4);
Buffer<unorm float> UnormItems : register(t5);
float4 main(float4 position : SV_Position) : SV_Target0 {
    int3 p = int3(position.xy, 0);
    return UnormImage.Load(p) + float4(SnormImage.Load(p), 0, 0) + float4(SintImage.Load(p), 0)
         + UintImage.Load(p) + float4(FloatItems.Load(p.x), 0) + UnormItems.Load(p.y);
}
