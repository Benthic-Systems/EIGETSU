#include "common.h"
#include "log.h"

static FILE* g_logFile = nullptr;
static SRWLOCK g_logLock = SRWLOCK_INIT;

std::wstring g_moduleDir;
std::wstring g_modulePath;

void LogInit(HMODULE self)
{
    wchar_t path[MAX_PATH] = {};
    GetModuleFileNameW(self, path, MAX_PATH);
    g_modulePath = path;

    size_t slash = g_modulePath.find_last_of(L"\\/");
    g_moduleDir = (slash == std::wstring::npos) ? L"." : g_modulePath.substr(0, slash);

    std::wstring logPath = g_moduleDir + L"\\FateSRAA.log";
    _wfopen_s(&g_logFile, logPath.c_str(), L"a");
    if (g_logFile)
    {
        SYSTEMTIME st;
        GetLocalTime(&st);
        fprintf(g_logFile, "\n[%04u-%02u-%02u %02u:%02u:%02u] FateSR AA prototype starting\n",
                st.wYear, st.wMonth, st.wDay, st.wHour, st.wMinute, st.wSecond);
        fflush(g_logFile);
    }
}

void LogShutdown()
{
    AcquireSRWLockExclusive(&g_logLock);
    if (g_logFile)
    {
        fclose(g_logFile);
        g_logFile = nullptr;
    }
    ReleaseSRWLockExclusive(&g_logLock);
}

void LogMessage(const char* format, ...)
{
    AcquireSRWLockExclusive(&g_logLock);
    if (!g_logFile)
    {
        ReleaseSRWLockExclusive(&g_logLock);
        return;
    }

    va_list args;
    va_start(args, format);
    vfprintf(g_logFile, format, args);
    va_end(args);
    fputc('\n', g_logFile);
    fflush(g_logFile);
    ReleaseSRWLockExclusive(&g_logLock);
}
