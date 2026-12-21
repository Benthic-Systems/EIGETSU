# Installs the prototype into a Fate/Samurai Remnant installation.
#
# The game's own files are never modified. A DXGI proxy, a local copy of the
# system DXGI, an INI and an install manifest are added next to the executable.
# Anything already at those paths is moved to .fatesraa-backup first and is
# restored by uninstall.ps1, or by this script if the installation fails part
# way. An existing FateSRAA.ini is kept as it is.
#
# Usage:
#   .\install.ps1 -GameDir '<path to Fate/Samurai Remnant>'
param(
    [Parameter(Mandatory = $true)]
    [string]$GameDir,
    [string]$BuildDir = (Join-Path $PSScriptRoot 'build'),
    [switch]$Force,
    [switch]$SkipProcessCheck
)

$ErrorActionPreference = 'Stop'

$exe = Join-Path $GameDir 'FateSamuraiRemnant.exe'
if (-not (Test-Path -LiteralPath $exe)) {
    throw "FateSamuraiRemnant.exe was not found in $GameDir"
}
if (-not $SkipProcessCheck -and (Get-Process FateSamuraiRemnant -ErrorAction SilentlyContinue)) {
    throw 'Close Fate/Samurai Remnant before installing.'
}

$proxy = Join-Path $BuildDir 'dxgi.dll'
if (-not (Test-Path -LiteralPath $proxy)) {
    throw "dxgi.dll was not found in $BuildDir. Run build.ps1 first."
}

$targetProxy = Join-Path $GameDir 'dxgi.dll'
$targetOriginal = Join-Path $GameDir 'dxgi_orig.dll'
$targetIni = Join-Path $GameDir 'FateSRAA.ini'
$manifestPath = Join-Path $GameDir '.fatesraa-install.json'
$backupDir = Join-Path $GameDir '.fatesraa-backup'

if ((Test-Path -LiteralPath $targetProxy) -and -not $Force) {
    throw "$targetProxy already exists. Use -Force to overwrite; the existing file is backed up and restored on uninstall."
}

# One entry per managed file. action is created, replaced or kept.
$entries = [System.Collections.Generic.List[object]]::new()

function Backup-Target([string]$name) {
    if (-not (Test-Path -LiteralPath $backupDir)) {
        New-Item -ItemType Directory -Path $backupDir | Out-Null
    }
    $backup = Join-Path $backupDir $name
    if (Test-Path -LiteralPath $backup) {
        throw "A backup already exists at $backup. Run uninstall.ps1 before installing again."
    }
    Move-Item -LiteralPath (Join-Path $GameDir $name) -Destination $backup -Force
}

try {
    $plan = @(
        @{ name = 'dxgi.dll'; kind = 'replace' },
        @{ name = 'dxgi_orig.dll'; kind = 'replace' },
        @{ name = 'FateSRAA.ini'; kind = 'keep-if-exists' },
        @{ name = '.fatesraa-install.json'; kind = 'replace' }
    )
    foreach ($item in $plan) {
        $target = Join-Path $GameDir $item.name
        if (-not (Test-Path -LiteralPath $target)) {
            $entries.Add([pscustomobject]@{ name = $item.name; action = 'created' })
        }
        elseif ($item.kind -eq 'keep-if-exists') {
            $entries.Add([pscustomobject]@{ name = $item.name; action = 'kept' })
        }
        else {
            Backup-Target $item.name
            $entries.Add([pscustomobject]@{ name = $item.name; action = 'replaced' })
        }
    }

    Copy-Item -LiteralPath $proxy -Destination $targetProxy -Force
    Copy-Item -LiteralPath (Join-Path $env:SystemRoot 'System32\dxgi.dll') -Destination $targetOriginal -Force
    if (-not (Test-Path -LiteralPath $targetIni)) {
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'FateSRAA.ini') -Destination $targetIni
    }

    $manifest = [pscustomobject]@{
        version = 2
        installed_at = (Get-Date).ToString('o')
        game_dir = $GameDir
        files = @($entries)
    }
    $manifest | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $manifestPath -Encoding utf8
}
catch {
    $failure = $_
    Write-Warning "Installation failed; rolling back: $failure"
    for ($i = $entries.Count - 1; $i -ge 0; $i--) {
        $entry = $entries[$i]
        $target = Join-Path $GameDir $entry.name
        try {
            if ($entry.action -eq 'replaced') {
                if (Test-Path -LiteralPath $target) {
                    Remove-Item -LiteralPath $target -Force -Recurse
                }
                Move-Item -LiteralPath (Join-Path $backupDir $entry.name) -Destination $target -Force
            }
            elseif ($entry.action -eq 'created' -and (Test-Path -LiteralPath $target)) {
                Remove-Item -LiteralPath $target -Force -Recurse
            }
        }
        catch {
            Write-Warning "Rollback of $($entry.name) failed: $_"
        }
    }
    if ((Test-Path -LiteralPath $backupDir) -and -not (Get-ChildItem -LiteralPath $backupDir -Force)) {
        Remove-Item -LiteralPath $backupDir -Force
    }
    throw $failure
}

Write-Host "Installed into $GameDir"
Write-Host 'Launch the game through Steam. F7 toggles the filter, F8 captures the next frame.'
Write-Host "The log is written to $(Join-Path $GameDir 'FateSRAA.log')."
Write-Host 'uninstall.ps1 removes what was installed and restores any backed-up files.'
