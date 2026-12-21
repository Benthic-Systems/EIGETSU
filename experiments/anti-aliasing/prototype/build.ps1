# Builds the FateSR AA prototype with the MinGW-w64 toolchain.
#
# Usage:
#   .\build.ps1                 # proxy DLL only
#   .\build.ps1 -WithHarness    # proxy DLL plus the offline D3D11 harness
#   .\build.ps1 -MinGW C:\path\to\mingw64
param(
    [string]$MinGW = '',
    [switch]$WithHarness
)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$src = Join-Path $root 'src'
$build = Join-Path $root 'build'
$testBuild = Join-Path $build 'test'

function Find-MinGW {
    param([string]$Requested)
    if ($Requested) {
        if (Test-Path (Join-Path $Requested 'bin\g++.exe')) { return $Requested }
        throw "No g++.exe under $Requested"
    }

    $command = Get-Command g++ -ErrorAction SilentlyContinue
    if ($command) { return (Split-Path (Split-Path $command.Source -Parent) -Parent) }

    $winget = Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Packages'
    if (Test-Path $winget) {
        $found = Get-ChildItem $winget -Directory -Filter 'BrechtSanders.WinLibs*' -ErrorAction SilentlyContinue |
            ForEach-Object { Get-ChildItem $_.FullName -Directory -Filter 'mingw64' -ErrorAction SilentlyContinue } |
            Select-Object -First 1
        if ($found) { return $found.FullName }
    }

    throw 'MinGW-w64 was not found. Pass -MinGW <path to mingw64>.'
}

$mingw = Find-MinGW -Requested $MinGW
$gpp = Join-Path $mingw 'bin\g++.exe'
Write-Host "Using $gpp"

New-Item -ItemType Directory -Force $build | Out-Null

$sources = @(
    (Join-Path $src 'dxgi_proxy.cpp'),
    (Join-Path $src 'aa_pass.cpp'),
    (Join-Path $src 'config.cpp'),
    (Join-Path $src 'log.cpp'),
    (Join-Path $src 'dxgi_proxy.def')
)

# Embed the official CMAA2 HLSL as a raw string so the proxy stays a single DLL.
$cmaa2Hlsl = Get-Content (Join-Path $src 'CMAA2.hlsl') -Raw
$cmaa2Header = Join-Path $build 'cmaa2_shader.h'
$cmaa2Content = "#pragma once" + [Environment]::NewLine +
    "static const char kCmaa2ShaderSource[] = R`"CMAA2_HLSL(" + [Environment]::NewLine +
    $cmaa2Hlsl + [Environment]::NewLine + ")CMAA2_HLSL`";" + [Environment]::NewLine
Set-Content -Path $cmaa2Header -Value $cmaa2Content -Encoding Ascii

$proxy = Join-Path $build 'dxgi.dll'
& $gpp -std=c++17 -O2 -shared -o $proxy @sources -I $build -static -ldxguid -lkernel32 -luser32
if ($LASTEXITCODE -ne 0) { throw "Proxy build failed with exit code $LASTEXITCODE" }
Write-Host "Built $proxy"

if ($WithHarness) {
    New-Item -ItemType Directory -Force $testBuild | Out-Null
    Copy-Item $proxy $testBuild -Force
    Copy-Item (Join-Path $env:SystemRoot 'System32\dxgi.dll') (Join-Path $testBuild 'dxgi_orig.dll') -Force
    Copy-Item (Join-Path $root 'FateSRAA.ini') $testBuild -Force

    $harness = Join-Path $testBuild 'harness.exe'
    & $gpp -std=c++17 -O2 -o $harness (Join-Path $root 'test\harness.cpp') `
        -I $src -static -ld3d11 -ldxgi -ldxguid -ld3dcompiler_47 -lgdi32 -luser32
    if ($LASTEXITCODE -ne 0) { throw "Harness build failed with exit code $LASTEXITCODE" }
    Write-Host "Built $harness"
    Write-Host "Run it from $testBuild so the local dxgi.dll is loaded."
}
