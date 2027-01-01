// SPDX-License-Identifier: GPL-3.0-only
// Original synthetic compute shader, held out: written with its expectations
// before the decoder was run on it. Different slots, strides and dimensions.
struct Wide { float4x4 transform; uint3 ids; };
Texture2DArray<snorm float4> LayersIn : register(t11);
StructuredBuffer<Wide> WideIn : register(t13);
RWTexture2D<uint2> PairOut : register(u3);
RWTexture1DArray<float> RowsOut : register(u6);
globallycoherent RWByteAddressBuffer SharedBytes : register(u1);
RWStructuredBuffer<Wide> WideOut : register(u4);
[numthreads(2, 3, 5)]
void main(uint3 id : SV_DispatchThreadID) {
    WideOut[id.z] = WideIn[id.x];
    uint old;
    SharedBytes.InterlockedMax(id.y * 4, id.x, old);
    PairOut[id.xy] = uint2(old, id.z);
    RowsOut[id.xy] = LayersIn.Load(int4(id, 0)).y;
}
