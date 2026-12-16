# Installs the prototype into a Fate/Samurai Remnant installation.
#
# The game's own files are never modified. Two files are added next to the
# executable (a DXGI proxy and a local copy of the system DXGI), plus an INI.
# uninstall.ps1 removes exactly what this script records.
#
# Usage:
#   .\install.ps1
#   .\install.ps1 -GameDir 'D:\SteamLibrary\steamapps\common\FateSamuraiRemnant'
param(
    [string]$GameDir = 'E:\SteamLibrary\steamapps\common\FateSamuraiRemnant',
    [string]$BuildDir = (Join-Path $PSScriptRoot 'build'),
    [switch]$Force,
    [switch]$SkipProcessCheck
)

$ErrorActionPreference = 'Stop'

$exe = Join-Path $GameDir 'FateSamuraiRemnant.exe'
if (-not (Test-Path $exe)) {
    throw "FateSamuraiRemnant.exe was not found in $GameDir"
}
if (-not $SkipProcessCheck -and (Get-Process FateSamuraiRemnant -ErrorAction SilentlyContinue)) {
    throw 'Close Fate/Samurai Remnant before installing.'
}

$proxy = Join-Path $BuildDir 'dxgi.dll'
if (-not (Test-Path $proxy)) {
    throw "dxgi.dll was not found in $BuildDir. Run build.ps1 first."
}

$targetProxy = Join-Path $GameDir 'dxgi.dll'
$targetOriginal = Join-Path $GameDir 'dxgi_orig.dll'
$targetIni = Join-Path $GameDir 'FateSRAA.ini'
$manifestPath = Join-Path $GameDir '.fatesraa-install.json'

if ((Test-Path $targetProxy) -and -not $Force) {
    throw "$targetProxy already exists. Use -Force to overwrite."
}

Copy-Item $proxy $targetProxy -Force
Copy-Item (Join-Path $env:SystemRoot 'System32\dxgi.dll') $targetOriginal -Force
if (-not (Test-Path $targetIni)) {
    Copy-Item (Join-Path $PSScriptRoot 'FateSRAA.ini') $targetIni
}

$manifest = [pscustomobject]@{
    installed_at = (Get-Date).ToString('o')
    game_dir = $GameDir
    files = @('dxgi.dll', 'dxgi_orig.dll', 'FateSRAA.ini')
}
$manifest | ConvertTo-Json | Set-Content -LiteralPath $manifestPath -Encoding utf8

Write-Host "Installed into $GameDir"
Write-Host 'Launch the game through Steam. F7 toggles the filter, F8 captures the next frame.'
Write-Host "The log is written to $(Join-Path $GameDir 'FateSRAA.log')."
