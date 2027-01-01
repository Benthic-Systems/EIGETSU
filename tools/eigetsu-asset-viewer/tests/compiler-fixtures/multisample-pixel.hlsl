// SPDX-License-Identifier: GPL-3.0-only
// Original synthetic pixel shader: unspecified and fixed sample counts.
Texture2DMS<float4> AnyCount : register(t2);
Texture2DMS<uint2, 8> EightCount : register(t3);
Texture2DMSArray<float4, 2> TwoCountLayers : register(t5);
Texture2DMSArray<int> AnyCountLayers : register(t6);
float4 main(float4 position : SV_Position, uint sampleIndex : SV_SampleIndex) : SV_Target0 {
    int2 p = int2(position.xy);
    return AnyCount.Load(p, sampleIndex) + float4(EightCount.Load(p, 1), 0, 0)
         + TwoCountLayers.Load(int3(p, 1), 1) + AnyCountLayers.Load(int3(p, 2), sampleIndex);
}
