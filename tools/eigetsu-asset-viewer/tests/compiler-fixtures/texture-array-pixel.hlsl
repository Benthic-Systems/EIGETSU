// SPDX-License-Identifier: GPL-3.0-only
// Original synthetic pixel shader: array, cube and volume texture dimensions.
Texture1D<float4> Line : register(t1);
Texture1DArray<float4> Lines : register(t2);
Texture2DArray<float4> Layers : register(t4);
Texture3D<float4> Volume : register(t6);
TextureCube<float4> Cube : register(t7);
TextureCubeArray<float4> Cubes : register(t9);
SamplerState Smp : register(s3);
float4 main(float4 uv : TEXCOORD0) : SV_Target0 {
    return Line.Sample(Smp, uv.x) + Lines.Sample(Smp, uv.xy) + Layers.Sample(Smp, uv.xyz)
         + Volume.Sample(Smp, uv.xyz) + Cube.Sample(Smp, uv.xyz) + Cubes.Sample(Smp, uv);
}
