// SPDX-License-Identifier: GPL-3.0-only
// Original synthetic pixel shader: raw, structured and typed buffers.
struct Item { float4 color; uint4 index; };
StructuredBuffer<Item> Items : register(t10);
ByteAddressBuffer RawData : register(t16);
Buffer<uint4> TypedData : register(t20);
float4 main(float2 uv : TEXCOORD0) : SV_Target0 {
    return Items[1].color + asfloat(RawData.Load4(4)) + float4(TypedData.Load(2));
}
