#pragma once

// Shared includes and small utilities for the FateSR AA prototype.
// The prototype is a DXGI proxy DLL: it forwards the system DXGI exports to
// dxgi_orig.dll and installs a post-process pass on the game's swap chain.

#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif

#include <windows.h>
#include <d3d11.h>
#include <dxgi.h>
#include <dxgi1_2.h>
#include <d3dcompiler.h>

#include <cstdarg>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <mutex>
#include <string>
#include <vector>

// Directory that contains this DLL (the game directory when installed).
extern std::wstring g_moduleDir;
extern std::wstring g_modulePath;
