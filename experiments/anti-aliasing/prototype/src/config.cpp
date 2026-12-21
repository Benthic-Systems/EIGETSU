#include "common.h"
#include "config.h"
#include "log.h"

AaConfig g_config;

static std::string Trim(const std::string& value)
{
    size_t first = value.find_first_not_of(" \t\r\n");
    if (first == std::string::npos)
        return std::string();
    size_t last = value.find_last_not_of(" \t\r\n");
    return value.substr(first, last - first + 1);
}

static bool ParseBool(const std::string& value)
{
    return value == "1" || value == "true" || value == "TRUE" || value == "yes" || value == "on";
}

static int ParseInt(const std::string& value)
{
    // Accept decimal and 0x-prefixed values so hotkeys can be written as hex.
    return static_cast<int>(strtol(value.c_str(), nullptr, 0));
}

static float ParseFloat(const std::string& value)
{
    return static_cast<float>(atof(value.c_str()));
}

void ConfigLoad()
{
    std::wstring iniPath = g_moduleDir + L"\\FateSRAA.ini";
    FILE* file = nullptr;
    _wfopen_s(&file, iniPath.c_str(), L"r");
    if (!file)
    {
        LogMessage("Config: FateSRAA.ini not found, using defaults");
        return;
    }

    char line[512];
    while (fgets(line, sizeof(line), file))
    {
        std::string text = Trim(line);
        if (text.empty() || text[0] == ';' || text[0] == '#' || text[0] == '[')
            continue;

        size_t equals = text.find('=');
        if (equals == std::string::npos)
            continue;

        std::string key = Trim(text.substr(0, equals));
        std::string value = Trim(text.substr(equals + 1));

        if (key == "Enabled") g_config.Enabled = ParseBool(value);
        else if (key == "Technique") g_config.Technique = ParseInt(value);
        else if (key == "Strength") g_config.Strength = ParseFloat(value);
        else if (key == "Threshold") g_config.Threshold = ParseFloat(value);
        else if (key == "Sharpness") g_config.Sharpness = ParseFloat(value);
        else if (key == "DebugMode") g_config.DebugMode = ParseInt(value);
        else if (key == "CaptureFrames") g_config.CaptureFrames = ParseInt(value);
        else if (key == "CaptureKey") g_config.CaptureKey = ParseInt(value);
        else if (key == "ToggleKey") g_config.ToggleKey = ParseInt(value);
        else if (key == "MaxCaptureSets") g_config.MaxCaptureSets = ParseInt(value);
        else if (key == "CaptureBefore") g_config.CaptureBefore = ParseBool(value);
        else if (key == "CaptureAfter") g_config.CaptureAfter = ParseBool(value);
        else if (key == "LogFrameTimes") g_config.LogFrameTimes = ParseBool(value);
        else LogMessage("Config: unknown key '%s'", key.c_str());
    }
    fclose(file);

    LogMessage("Config: enabled=%d strength=%.2f threshold=%.3f sharpness=%.2f captureFrames=%d",
               g_config.Enabled ? 1 : 0, g_config.Strength, g_config.Threshold,
               g_config.Sharpness, g_config.CaptureFrames);
}

// Returns true once for each key press (edge detection).
bool ConfigKeyDown(int virtualKey)
{
    static bool previous[256] = {};
    if (virtualKey <= 0 || virtualKey > 255)
        return false;

    bool down = (GetAsyncKeyState(virtualKey) & 0x8000) != 0;
    bool pressed = down && !previous[virtualKey];
    previous[virtualKey] = down;
    return pressed;
}
