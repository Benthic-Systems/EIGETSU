// SPDX-License-Identifier: GPL-3.0-only
// Original synthetic pixel shader: rasterizer-ordered UAVs beside plain and
// coherent ones, so that neither flag can stand in for the other. fxc does not
// mark OrderedCounted as ordered, because its counter is used.
RWTexture2D<float4> Plain : register(u1);
RasterizerOrderedTexture2D<float4> OrderedImage : register(u2);
RasterizerOrderedByteAddressBuffer OrderedBytes : register(u3);
globallycoherent RasterizerOrderedBuffer<uint> OrderedCoherent : register(u4);
RasterizerOrderedStructuredBuffer<uint2> OrderedCells : register(u5);
globallycoherent RWTexture2D<float4> Coherent : register(u6);
RasterizerOrderedStructuredBuffer<uint> OrderedCounted : register(u7);
float4 main(float4 position : SV_Position) : SV_Target0 {
    Plain[uint2(position.xy)] = 1;
    OrderedImage[uint2(position.xy)] = 2;
    OrderedBytes.Store(0, 1);
    OrderedCoherent[2] = 3;
    OrderedCells[1] = uint2(1, 2);
    Coherent[uint2(position.xy)] = 4;
    OrderedCounted[OrderedCounted.IncrementCounter()] = 5;
    return 0;
}
