#pragma once

#include <cstdint>

// Dispatch size math for the CMAA2 passes. Kept in a header without D3D
// dependencies so the offline harness can test the boundary calculations.
namespace aa_dispatch
{
    // D3D11_CS_DISPATCH_MAX_THREAD_GROUPS_PER_DIMENSION for feature level 11.0.
    constexpr std::uint32_t kMaxGroupsPerDimension = 65535;

    struct Cmaa2Dispatch
    {
        std::uint32_t edgesX;
        std::uint32_t edgesY;
        std::uint32_t processGroups;
        std::uint32_t deferredGroups;
    };

    // Edges: one 28x28 tile per group. Process: 128 candidate entries per
    // group. Deferred: 32 blend locations per group (4x32 threads).
    inline Cmaa2Dispatch ComputeCmaa2Dispatch(std::uint32_t width, std::uint32_t height)
    {
        const std::uint64_t pixels = static_cast<std::uint64_t>(width) * height;
        Cmaa2Dispatch dispatch = {};
        dispatch.edgesX = (width + 27) / 28;
        dispatch.edgesY = (height + 27) / 28;
        dispatch.processGroups = static_cast<std::uint32_t>((pixels / 4 + 127) / 128);
        dispatch.deferredGroups = static_cast<std::uint32_t>(((pixels + 3) / 6 + 31) / 32);
        return dispatch;
    }

    inline bool FitsD3d11(const Cmaa2Dispatch& dispatch)
    {
        return dispatch.edgesX <= kMaxGroupsPerDimension &&
               dispatch.edgesY <= kMaxGroupsPerDimension &&
               dispatch.processGroups <= kMaxGroupsPerDimension &&
               dispatch.deferredGroups <= kMaxGroupsPerDimension;
    }
}
