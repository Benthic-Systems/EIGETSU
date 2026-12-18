# Builds the Standalone AA Research Laboratory
# Task 023 — Fate/Samurai Remnant AA Research
#
# Usage:
#   .\build.ps1
#   .\build.ps1 -MinGW C:\path\to\mingw64
param(
    [string]$MinGW = ''
)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$src = Join-Path $root 'src'
$build = Join-Path $root 'build'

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
$include = Join-Path $mingw 'x86_64-w64-mingw32\include'
$lib = Join-Path $mingw 'x86_64-w64-mingw32\lib'
Write-Host "Using $gpp"

New-Item -ItemType Directory -Force $build | Out-Null

$exe = Join-Path $build 'standalone-aa-lab.exe'
& $gpp -std=c++17 -O2 -o $exe (Join-Path $src 'main.cpp') `
    -I $include `
    -L $lib `
    -static -ld3d11 -ldxgi -ld3dcompiler -ldxguid -lgdi32 -luser32 -lkernel32
if ($LASTEXITCODE -ne 0) { throw "Build failed with exit code $LASTEXITCODE" }
Write-Host "Built $exe"
Write-Host "Run: $exe"