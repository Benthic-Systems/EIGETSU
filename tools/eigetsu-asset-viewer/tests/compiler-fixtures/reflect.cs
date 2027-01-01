// SPDX-License-Identifier: GPL-3.0-only
// Prints the resource bindings Microsoft's D3DReflect reads from DXBC files, as
// raw numbers. Independent oracle for the RDEF binding record; static metadata
// only, it creates no Direct3D device. Arguments: <d3dcompiler_47.dll> <blob>...
// Build: csc /nologo /platform:x64 /out:reflect.exe reflect.cs
using System;
using System.IO;
using System.Runtime.InteropServices;

static class Reflect {
  // D3D11_SHADER_INPUT_BIND_DESC, d3d11shader.h (Windows SDK 10.0.26100.0).
  [StructLayout(LayoutKind.Sequential)]
  struct BindDesc { public IntPtr Name; public uint Type, BindPoint, BindCount, Flags, ReturnType, Dimension, NumSamples; }
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr LoadLibraryW(string path);
  [DllImport("kernel32.dll", CharSet = CharSet.Ansi)] static extern IntPtr GetProcAddress(IntPtr module, string name);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int ReflectFn(byte[] data, UIntPtr size, ref Guid iid, out IntPtr reflection);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int BindingFn(IntPtr self, uint index, out BindDesc desc);

  static int Main(string[] args) {
    IntPtr module = LoadLibraryW(args[0]);
    if (module == IntPtr.Zero) { Console.Error.WriteLine("cannot load the compiler library"); return 2; }
    var reflect = (ReflectFn)Marshal.GetDelegateForFunctionPointer(GetProcAddress(module, "D3DReflect"), typeof(ReflectFn));
    for (int i = 1; i < args.Length; i++) {
      byte[] data = File.ReadAllBytes(args[i]);
      Guid iid = new Guid("8d536ca1-0cca-4956-a837-786963755584"); // ID3D11ShaderReflection
      IntPtr self;
      int hr = reflect(data, (UIntPtr)data.Length, ref iid, out self);
      if (hr < 0) { Console.Error.WriteLine("D3DReflect failed 0x" + hr.ToString("x8")); return 3; }
      // Vtable: IUnknown 0-2, GetDesc 3, two cbuffer getters 4-5, GetResourceBindingDesc 6.
      IntPtr slot = Marshal.ReadIntPtr(Marshal.ReadIntPtr(self), 6 * IntPtr.Size);
      var binding = (BindingFn)Marshal.GetDelegateForFunctionPointer(slot, typeof(BindingFn));
      Console.WriteLine("# " + Path.GetFileNameWithoutExtension(args[i]));
      BindDesc d;
      for (uint n = 0; binding(self, n, out d) >= 0; n++)
        Console.WriteLine(string.Join(" ", new object[] {Marshal.PtrToStringAnsi(d.Name), d.Type, d.ReturnType, d.Dimension, d.NumSamples, d.BindPoint, d.BindCount, d.Flags}));
      Marshal.Release(self);
    }
    return 0;
  }
}
