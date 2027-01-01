// SPDX-License-Identifier: GPL-3.0-only
// Original synthetic compute shader: every structured and raw UAV form.
struct Cell { float3 position; uint tag; float2 extra; };
StructuredBuffer<Cell> CellsIn : register(t1);
ByteAddressBuffer BytesIn : register(t6);
RWStructuredBuffer<Cell> CellsOut : register(u0);
RWByteAddressBuffer BytesOut : register(u2);
AppendStructuredBuffer<uint2> Appended : register(u3);
ConsumeStructuredBuffer<float4> Consumed : register(u5);
RWStructuredBuffer<uint> Counted : register(u7);
groupshared uint scratch[16];
[numthreads(16, 1, 1)]
void main(uint3 id : SV_DispatchThreadID, uint slot : SV_GroupIndex) {
    scratch[slot] = id.x;
    GroupMemoryBarrierWithGroupSync();
    CellsOut[id.x] = CellsIn[id.y];
    BytesOut.Store2(id.x * 8, BytesIn.Load2(id.y * 8) + scratch[slot ^ 1]);
    Appended.Append(id.xy);
    Counted[Counted.IncrementCounter()] = asuint(Consumed.Consume().x);
}
