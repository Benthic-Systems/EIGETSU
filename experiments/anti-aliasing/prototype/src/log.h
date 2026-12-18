#pragma once

// Minimal file logger. The log stays next to the DLL so it can be inspected
// without any external tooling.

void LogInit(HMODULE self);
void LogShutdown();
void LogMessage(const char* format, ...);
