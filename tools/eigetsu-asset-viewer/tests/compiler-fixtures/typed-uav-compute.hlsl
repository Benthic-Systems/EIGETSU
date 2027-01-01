// SPDX-License-Identifier: GPL-3.0-only
// Original synthetic compute shader: typed UAV dimensions and return types.
cbuffer Dispatch : register(b2) { uint4 extent : packoffset(c0); };
Texture2D<uint4> Source : register(t3);
RWTexture2D<float4> ColorOut : register(u1);
RWTexture2DArray<unorm float4> LayerOut : register(u2);
RWTexture3D<snorm float2> VolumeOut : register(u4);
RWBuffer<uint> Counts : register(u5);
globallycoherent RWTexture1D<int> LineOut : register(u6);
[numthreads(8, 4, 1)]
void main(uint3 id : SV_DispatchThreadID) {
    uint4 value = Source.Load(int3(id.xy, 0)) + extent;
    ColorOut[id.xy] = float4(value);
    LayerOut[id] = float4(0.25, 0.5, 0.75, 1);
    VolumeOut[id] = float2(0.5, -0.5);
    uint previous;
    InterlockedAdd(Counts[id.x], 1, previous);
    LineOut[id.x] = (int)previous + LineOut[id.y];
}
