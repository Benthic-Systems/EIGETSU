// SPDX-License-Identifier: GPL-3.0-only
// Original synthetic pixel shader: UAVs in an audited stage stay UNSUPPORTED.
Texture2D<float4> Source : register(t2);
RWByteAddressBuffer Log : register(u1);
RWTexture2D<uint> Marks : register(u3);
float4 main(float4 position : SV_Position) : SV_Target0 {
    Log.Store(4, asuint(position.x));
    Marks[uint2(position.xy)] = 7;
    return Source.Load(int3(position.xy, 0));
}
