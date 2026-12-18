# Removes the prototype from a Fate/Samurai Remnant installation.
#
# Usage:
#   .\uninstall.ps1 -GameDir '<path to Fate/Samurai Remnant>'
#   .\uninstall.ps1 -GameDir '<path to Fate/Samurai Remnant>' -RemoveLog
param(
    [Parameter(Mandatory = $true)]
    [string]$GameDir,
    [switch]$RemoveLog,
    [switch]$SkipProcessCheck
)

$ErrorActionPreference = 'Stop'

if (-not $SkipProcessCheck -and (Get-Process FateSamuraiRemnant -ErrorAction SilentlyContinue)) {
    throw 'Close Fate/Samurai Remnant before uninstalling.'
}

$manifestPath = Join-Path $GameDir '.fatesraa-install.json'
$files = @('dxgi.dll', 'dxgi_orig.dll', 'FateSRAA.ini')

if (Test-Path $manifestPath) {
    $manifest = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
    $files = @($manifest.files)
}

foreach ($name in $files) {
    $path = Join-Path $GameDir $name
    if (Test-Path $path) {
        Remove-Item $path -Force
        Write-Host "Removed $path"
    }
}

if (Test-Path $manifestPath) {
    Remove-Item $manifestPath -Force
}

if ($RemoveLog) {
    $log = Join-Path $GameDir 'FateSRAA.log'
    if (Test-Path $log) {
        Remove-Item $log -Force
        Write-Host "Removed $log"
    }
}

Write-Host 'Uninstalled. No original game file was changed.'
