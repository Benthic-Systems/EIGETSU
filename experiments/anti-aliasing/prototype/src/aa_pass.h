#pragma once

// D3D11 post-process AA pass. It is deliberately self-contained: no external
// shader files, no third-party code, no depth or history buffers.

#include "common.h"

class AaPass
{
public:
    bool Initialize(IDXGISwapChain* swapChain);
    void Shutdown();
    void OnResizeBuffers();

    // Applies the filter to the swap chain back buffer in place. Returns true
    // when the back buffer was processed.
    bool Apply(IDXGISwapChain* swapChain, ID3D11Texture2D* backBuffer);

private:
    bool CompileShaders();
    bool CompileCmaa2();
    bool CreateCmaa2Resources();
    void ReleaseCmaa2Resources();
    void RunCmaa2();
    bool CreateStates();
    bool EnsureTargets(ID3D11Texture2D* backBuffer);
    void ReleaseTargets();
    void ReleaseAll();

    bool SaveTextureBmp(ID3D11Texture2D* texture, const wchar_t* path);
    bool ShouldCaptureFrame();

    ID3D11Device*        m_device = nullptr;
    ID3D11DeviceContext* m_context = nullptr;

    ID3D11VertexShader*  m_vertexShader = nullptr;
    ID3D11PixelShader*   m_pixelShader = nullptr;
    ID3D11Buffer*        m_constantBuffer = nullptr;
    ID3D11SamplerState*  m_sampler = nullptr;
    ID3D11RasterizerState* m_rasterizer = nullptr;
    ID3D11DepthStencilState* m_depthState = nullptr;
    ID3D11BlendState*    m_blendState = nullptr;

    ID3D11Texture2D*     m_source = nullptr;
    ID3D11ShaderResourceView* m_sourceSrv = nullptr;
    ID3D11UnorderedAccessView* m_sourceUav = nullptr;

    // CMAA2 (optional compute path, technique 4).
    ID3D11ComputeShader* m_cmaaEdgesCs = nullptr;
    ID3D11ComputeShader* m_cmaaProcessCs = nullptr;
    ID3D11ComputeShader* m_cmaaDeferredCs = nullptr;
    ID3D11ComputeShader* m_cmaaDispatchArgsCs = nullptr;
    ID3D11Texture2D*     m_cmaaEdges = nullptr;
    ID3D11UnorderedAccessView* m_cmaaEdgesUav = nullptr;
    ID3D11Texture2D*     m_cmaaHeads = nullptr;
    ID3D11UnorderedAccessView* m_cmaaHeadsUav = nullptr;
    ID3D11Buffer*        m_cmaaCandidates = nullptr;
    ID3D11UnorderedAccessView* m_cmaaCandidatesUav = nullptr;
    ID3D11Buffer*        m_cmaaLocations = nullptr;
    ID3D11UnorderedAccessView* m_cmaaLocationsUav = nullptr;
    ID3D11Buffer*        m_cmaaItems = nullptr;
    ID3D11UnorderedAccessView* m_cmaaItemsUav = nullptr;
    ID3D11Buffer*        m_cmaaControl = nullptr;
    ID3D11UnorderedAccessView* m_cmaaControlUav = nullptr;
    ID3D11Buffer*        m_cmaaIndirect = nullptr;
    ID3D11UnorderedAccessView* m_cmaaIndirectUav = nullptr;
    ID3D11SamplerState*  m_pointSampler = nullptr;
    D3D_FEATURE_LEVEL    m_featureLevel = D3D_FEATURE_LEVEL_10_0;
    bool                 m_cmaa2Ready = false;
    bool                 m_cmaa2Srgb = false;
    bool                 m_cmaa2Logged = false;
    ID3D11Texture2D*     m_intermediate = nullptr;
    ID3D11RenderTargetView* m_intermediateRtv = nullptr;

    UINT m_width = 0;
    UINT m_height = 0;
    DXGI_FORMAT m_format = DXGI_FORMAT_UNKNOWN;

    int m_captureSets = 0;
    int m_captureRemaining = 0;
    bool m_captureInitialized = false;

    LARGE_INTEGER m_frequency = {};
    LARGE_INTEGER m_lastTime = {};
    double m_accumulatedMs = 0.0;
    int m_frameCount = 0;
};

extern AaPass g_aaPass;
