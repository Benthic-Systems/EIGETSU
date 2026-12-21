#pragma once

// Small INI reader. Only flat key=value pairs are needed, so this avoids a
// third-party dependency.

struct AaConfig
{
    bool Enabled = true;
    int Technique = 2; // 0 = directional edge blend, 1 = morphological, 2 = step-adaptive cross blend
    float Strength = 1.0f;
    float Threshold = 0.08f;
    float Sharpness = 0.0f;
    int DebugMode = 0;

    // Capture controls. CaptureFrames > 0 captures that many frames at start.
    // CaptureKey is a virtual-key code, 0 disables the hotkey.
    int CaptureFrames = 0;
    int CaptureKey = 0;
    int ToggleKey = 0;
    int MaxCaptureSets = 4;

    bool CaptureBefore = true;
    bool CaptureAfter = true;
    bool LogFrameTimes = false;
};

extern AaConfig g_config;

void ConfigLoad();
bool ConfigKeyDown(int virtualKey);
