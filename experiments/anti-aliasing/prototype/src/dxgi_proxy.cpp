#include "common.h"
#include "aa_pass.h"
#include "config.h"
#include "log.h"

// This DLL is a DXGI proxy. Every DXGI export except the factory creators is
// forwarded to dxgi_orig.dll (a local copy of the system DXGI made by the
// install script). The factory creators are implemented here so the swap chain
// vtable can be patched with the AA hooks.

namespace
{
    HMODULE g_realDxgi = nullptr;
    HINSTANCE g_instance = nullptr;
    INIT_ONCE g_realDxgiOnce = INIT_ONCE_STATIC_INIT;
    INIT_ONCE g_logOnce = INIT_ONCE_STATIC_INIT;
    SRWLOCK g_patchLock = SRWLOCK_INIT;
    SRWLOCK g_presentLock = SRWLOCK_INIT;
    bool g_configLoaded = false;

    void EnsureLog();

    using CreateDXGIFactoryFn = HRESULT(WINAPI*)(REFIID, void**);
    using CreateDXGIFactory2Fn = HRESULT(WINAPI*)(UINT, REFIID, void**);

    CreateDXGIFactoryFn g_realCreateDXGIFactory = nullptr;
    CreateDXGIFactoryFn g_realCreateDXGIFactory1 = nullptr;
    CreateDXGIFactory2Fn g_realCreateDXGIFactory2 = nullptr;

    using CreateSwapChainFn = HRESULT(STDMETHODCALLTYPE*)(IDXGIFactory*, IUnknown*, DXGI_SWAP_CHAIN_DESC*, IDXGISwapChain**);
    using CreateSwapChainForHwndFn = HRESULT(STDMETHODCALLTYPE*)(IDXGIFactory2*, IUnknown*, HWND, const DXGI_SWAP_CHAIN_DESC1*, const DXGI_SWAP_CHAIN_FULLSCREEN_DESC*, IDXGIOutput*, IDXGISwapChain1**);
    using CreateSwapChainForCoreWindowFn = HRESULT(STDMETHODCALLTYPE*)(IDXGIFactory2*, IUnknown*, IUnknown*, const DXGI_SWAP_CHAIN_DESC1*, IDXGIOutput*, IDXGISwapChain1**);
    using CreateSwapChainForCompositionFn = HRESULT(STDMETHODCALLTYPE*)(IDXGIFactory2*, IUnknown*, const DXGI_SWAP_CHAIN_DESC1*, IDXGIOutput*, IDXGISwapChain1**);

    CreateSwapChainFn g_origCreateSwapChain = nullptr;
    CreateSwapChainForHwndFn g_origCreateSwapChainForHwnd = nullptr;
    CreateSwapChainForCoreWindowFn g_origCreateSwapChainForCoreWindow = nullptr;
    CreateSwapChainForCompositionFn g_origCreateSwapChainForComposition = nullptr;

    using PresentFn = HRESULT(STDMETHODCALLTYPE*)(IDXGISwapChain*, UINT, UINT);
    using Present1Fn = HRESULT(STDMETHODCALLTYPE*)(IDXGISwapChain1*, UINT, UINT, const DXGI_PRESENT_PARAMETERS*);
    using ResizeBuffersFn = HRESULT(STDMETHODCALLTYPE*)(IDXGISwapChain*, UINT, UINT, UINT, DXGI_FORMAT, UINT);

    PresentFn g_origPresent = nullptr;
    Present1Fn g_origPresent1 = nullptr;
    ResizeBuffersFn g_origResizeBuffers = nullptr;

    void LoadConfigOnce()
    {
        if (!g_configLoaded)
        {
            EnsureLog();
            ConfigLoad();
            g_configLoaded = true;
        }
    }

    BOOL CALLBACK InitLogOnce(PINIT_ONCE, PVOID, PVOID*)
    {
        LogInit(g_instance);
        return TRUE;
    }

    void EnsureLog()
    {
        InitOnceExecuteOnce(&g_logOnce, InitLogOnce, nullptr, nullptr);
    }

    BOOL CALLBACK LoadRealDxgiOnce(PINIT_ONCE, PVOID, PVOID*)
    {
        std::wstring realPath = g_moduleDir + L"\\dxgi_orig.dll";
        g_realDxgi = LoadLibraryW(realPath.c_str());
        if (!g_realDxgi)
        {
            LogMessage("Proxy: could not load %ls (error %lu)", realPath.c_str(), GetLastError());
            return TRUE;
        }
        g_realCreateDXGIFactory = reinterpret_cast<CreateDXGIFactoryFn>(GetProcAddress(g_realDxgi, "CreateDXGIFactory"));
        g_realCreateDXGIFactory1 = reinterpret_cast<CreateDXGIFactoryFn>(GetProcAddress(g_realDxgi, "CreateDXGIFactory1"));
        g_realCreateDXGIFactory2 = reinterpret_cast<CreateDXGIFactory2Fn>(GetProcAddress(g_realDxgi, "CreateDXGIFactory2"));
        LogMessage("Proxy: dxgi_orig.dll loaded at %p", g_realDxgi);
        return TRUE;
    }

    bool EnsureRealDxgi()
    {
        EnsureLog();
        InitOnceExecuteOnce(&g_realDxgiOnce, LoadRealDxgiOnce, nullptr, nullptr);
        return g_realDxgi != nullptr;
    }

    bool PatchEntry(void** vtable, int index, void* hook, void** original)
    {
        if (!vtable || index < 0)
            return false;

        AcquireSRWLockExclusive(&g_patchLock);
        void* current = vtable[index];
        if (current == hook)
        {
            ReleaseSRWLockExclusive(&g_patchLock);
            return true;
        }

        if (original && *original == nullptr)
            *original = current;

        DWORD oldProtect = 0;
        if (!VirtualProtect(&vtable[index], sizeof(void*), PAGE_READWRITE, &oldProtect))
        {
            ReleaseSRWLockExclusive(&g_patchLock);
            LogMessage("Proxy: VirtualProtect failed for vtable %p index %d (error %lu)", vtable, index, GetLastError());
            return false;
        }
        vtable[index] = hook;
        DWORD ignored = 0;
        VirtualProtect(&vtable[index], sizeof(void*), oldProtect, &ignored);
        FlushInstructionCache(GetCurrentProcess(), &vtable[index], sizeof(void*));
        ReleaseSRWLockExclusive(&g_patchLock);
        return true;
    }

    HRESULT STDMETHODCALLTYPE HookPresent(IDXGISwapChain* self, UINT syncInterval, UINT flags);
    HRESULT STDMETHODCALLTYPE HookPresent1(IDXGISwapChain1* self, UINT syncInterval, UINT flags, const DXGI_PRESENT_PARAMETERS* parameters);
    HRESULT STDMETHODCALLTYPE HookResizeBuffers(IDXGISwapChain* self, UINT bufferCount, UINT width, UINT height, DXGI_FORMAT format, UINT flags);

    void HookSwapChain(IDXGISwapChain* swapChain)
    {
        if (!swapChain)
            return;

        void** vtable = *reinterpret_cast<void***>(swapChain);
        PatchEntry(vtable, 8, reinterpret_cast<void*>(&HookPresent), reinterpret_cast<void**>(&g_origPresent));
        PatchEntry(vtable, 13, reinterpret_cast<void*>(&HookResizeBuffers), reinterpret_cast<void**>(&g_origResizeBuffers));

        IDXGISwapChain1* swapChain1 = nullptr;
        if (SUCCEEDED(swapChain->QueryInterface(IID_IDXGISwapChain1, reinterpret_cast<void**>(&swapChain1))) && swapChain1)
        {
            void** vtable1 = *reinterpret_cast<void***>(swapChain1);
            PatchEntry(vtable1, 22, reinterpret_cast<void*>(&HookPresent1), reinterpret_cast<void**>(&g_origPresent1));
            swapChain1->Release();
        }

        LogMessage("Proxy: swap chain hooked (vtable %p)", vtable);
    }

    HRESULT STDMETHODCALLTYPE HookCreateSwapChain(IDXGIFactory* self, IUnknown* device, DXGI_SWAP_CHAIN_DESC* desc, IDXGISwapChain** swapChain)
    {
        HRESULT hr = g_origCreateSwapChain ? g_origCreateSwapChain(self, device, desc, swapChain) : E_FAIL;
        if (SUCCEEDED(hr) && swapChain && *swapChain)
            HookSwapChain(*swapChain);
        return hr;
    }

    HRESULT STDMETHODCALLTYPE HookCreateSwapChainForHwnd(IDXGIFactory2* self, IUnknown* device, HWND hwnd, const DXGI_SWAP_CHAIN_DESC1* desc, const DXGI_SWAP_CHAIN_FULLSCREEN_DESC* fullscreen, IDXGIOutput* restrictTo, IDXGISwapChain1** swapChain)
    {
        HRESULT hr = g_origCreateSwapChainForHwnd ? g_origCreateSwapChainForHwnd(self, device, hwnd, desc, fullscreen, restrictTo, swapChain) : E_FAIL;
        if (SUCCEEDED(hr) && swapChain && *swapChain)
            HookSwapChain(*swapChain);
        return hr;
    }

    HRESULT STDMETHODCALLTYPE HookCreateSwapChainForCoreWindow(IDXGIFactory2* self, IUnknown* device, IUnknown* window, const DXGI_SWAP_CHAIN_DESC1* desc, IDXGIOutput* restrictTo, IDXGISwapChain1** swapChain)
    {
        HRESULT hr = g_origCreateSwapChainForCoreWindow ? g_origCreateSwapChainForCoreWindow(self, device, window, desc, restrictTo, swapChain) : E_FAIL;
        if (SUCCEEDED(hr) && swapChain && *swapChain)
            HookSwapChain(*swapChain);
        return hr;
    }

    HRESULT STDMETHODCALLTYPE HookCreateSwapChainForComposition(IDXGIFactory2* self, IUnknown* device, const DXGI_SWAP_CHAIN_DESC1* desc, IDXGIOutput* restrictTo, IDXGISwapChain1** swapChain)
    {
        HRESULT hr = g_origCreateSwapChainForComposition ? g_origCreateSwapChainForComposition(self, device, desc, restrictTo, swapChain) : E_FAIL;
        if (SUCCEEDED(hr) && swapChain && *swapChain)
            HookSwapChain(*swapChain);
        return hr;
    }

    void HookFactory(IDXGIFactory* factory)
    {
        if (!factory)
            return;

        void** vtable = *reinterpret_cast<void***>(factory);
        PatchEntry(vtable, 10, reinterpret_cast<void*>(&HookCreateSwapChain), reinterpret_cast<void**>(&g_origCreateSwapChain));

        IDXGIFactory2* factory2 = nullptr;
        if (SUCCEEDED(factory->QueryInterface(IID_IDXGIFactory2, reinterpret_cast<void**>(&factory2))) && factory2)
        {
            void** vtable2 = *reinterpret_cast<void***>(factory2);
            PatchEntry(vtable2, 15, reinterpret_cast<void*>(&HookCreateSwapChainForHwnd), reinterpret_cast<void**>(&g_origCreateSwapChainForHwnd));
            PatchEntry(vtable2, 16, reinterpret_cast<void*>(&HookCreateSwapChainForCoreWindow), reinterpret_cast<void**>(&g_origCreateSwapChainForCoreWindow));
            PatchEntry(vtable2, 24, reinterpret_cast<void*>(&HookCreateSwapChainForComposition), reinterpret_cast<void**>(&g_origCreateSwapChainForComposition));
            factory2->Release();
        }

        LogMessage("Proxy: factory hooked (vtable %p)", vtable);
    }

    HRESULT STDMETHODCALLTYPE HookPresent(IDXGISwapChain* self, UINT syncInterval, UINT flags)
    {
        if (!(flags & DXGI_PRESENT_TEST))
        {
            AcquireSRWLockExclusive(&g_presentLock);
            LoadConfigOnce();
            if (g_aaPass.Initialize(self))
            {
                ID3D11Texture2D* backBuffer = nullptr;
                if (SUCCEEDED(self->GetBuffer(0, IID_ID3D11Texture2D, reinterpret_cast<void**>(&backBuffer))) && backBuffer)
                {
                    g_aaPass.Apply(self, backBuffer);
                    backBuffer->Release();
                }
            }
            ReleaseSRWLockExclusive(&g_presentLock);
        }
        return g_origPresent ? g_origPresent(self, syncInterval, flags) : E_FAIL;
    }

    HRESULT STDMETHODCALLTYPE HookPresent1(IDXGISwapChain1* self, UINT syncInterval, UINT flags, const DXGI_PRESENT_PARAMETERS* parameters)
    {
        if (!(flags & DXGI_PRESENT_TEST))
        {
            AcquireSRWLockExclusive(&g_presentLock);
            LoadConfigOnce();
            if (g_aaPass.Initialize(self))
            {
                ID3D11Texture2D* backBuffer = nullptr;
                if (SUCCEEDED(self->GetBuffer(0, IID_ID3D11Texture2D, reinterpret_cast<void**>(&backBuffer))) && backBuffer)
                {
                    g_aaPass.Apply(self, backBuffer);
                    backBuffer->Release();
                }
            }
            ReleaseSRWLockExclusive(&g_presentLock);
        }
        return g_origPresent1 ? g_origPresent1(self, syncInterval, flags, parameters) : E_FAIL;
    }

    HRESULT STDMETHODCALLTYPE HookResizeBuffers(IDXGISwapChain* self, UINT bufferCount, UINT width, UINT height, DXGI_FORMAT format, UINT flags)
    {
        g_aaPass.OnResizeBuffers();
        return g_origResizeBuffers ? g_origResizeBuffers(self, bufferCount, width, height, format, flags) : E_FAIL;
    }
}

extern "C" HRESULT WINAPI CreateDXGIFactory(REFIID riid, void** factory)
{
    if (!EnsureRealDxgi() || !g_realCreateDXGIFactory)
        return E_FAIL;
    HRESULT hr = g_realCreateDXGIFactory(riid, factory);
    if (SUCCEEDED(hr) && factory && *factory)
        HookFactory(static_cast<IDXGIFactory*>(*factory));
    return hr;
}

extern "C" HRESULT WINAPI CreateDXGIFactory1(REFIID riid, void** factory)
{
    if (!EnsureRealDxgi() || !g_realCreateDXGIFactory1)
        return E_FAIL;
    HRESULT hr = g_realCreateDXGIFactory1(riid, factory);
    if (SUCCEEDED(hr) && factory && *factory)
        HookFactory(static_cast<IDXGIFactory*>(*factory));
    return hr;
}

extern "C" HRESULT WINAPI CreateDXGIFactory2(UINT flags, REFIID riid, void** factory)
{
    if (!EnsureRealDxgi() || !g_realCreateDXGIFactory2)
        return E_FAIL;
    HRESULT hr = g_realCreateDXGIFactory2(flags, riid, factory);
    if (SUCCEEDED(hr) && factory && *factory)
        HookFactory(static_cast<IDXGIFactory*>(*factory));
    return hr;
}

BOOL WINAPI DllMain(HINSTANCE instance, DWORD reason, LPVOID)
{
    if (reason == DLL_PROCESS_ATTACH)
    {
        g_instance = instance;
        DisableThreadLibraryCalls(instance);
    }
    else if (reason == DLL_PROCESS_DETACH)
    {
        LogMessage("Proxy: unloading");
        LogShutdown();
    }
    return TRUE;
}
