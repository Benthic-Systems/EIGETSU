# Removes the prototype from a Fate/Samurai Remnant installation.
#
# It removes only what install.ps1 recorded in the manifest, and restores the
# files that install.ps1 had backed up. Without a manifest nothing is removed.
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
$backupDir = Join-Path $GameDir '.fatesraa-backup'
$allowed = @('dxgi.dll', 'dxgi_orig.dll', 'FateSRAA.ini', '.fatesraa-install.json')

$entries = [System.Collections.Generic.List[object]]::new()
if (Test-Path -LiteralPath $manifestPath) {
    $manifest = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
    $files = @($manifest.files)
    if ($files.Count -eq 0) {
        throw "The install manifest at $manifestPath lists no files."
    }
    if ($files[0] -is [string]) {
        # Version 1 manifest: only names were recorded, so pre-existing files
        # from that era cannot be distinguished and are removed as before.
        foreach ($name in $files) {
            $entries.Add([pscustomobject]@{ name = [string]$name; action = 'created' })
        }
    }
    else {
        foreach ($file in $files) {
            $entries.Add([pscustomobject]@{ name = [string]$file.name; action = [string]$file.action })
        }
    }
}
else {
    Write-Host "No install manifest in $GameDir; nothing to remove."
}

foreach ($entry in $entries) {
    if ($entry.name -notin $allowed) {
        throw "Refusing to touch unexpected file '$($entry.name)' from the manifest."
    }
}

foreach ($entry in $entries) {
    if ($entry.name -eq '.fatesraa-install.json') {
        continue
    }
    $target = Join-Path $GameDir $entry.name
    switch ($entry.action) {
        'kept' {
            Write-Host "Kept $target (pre-existing file)"
        }
        'created' {
            if (Test-Path -LiteralPath $target) {
                Remove-Item -LiteralPath $target -Force
                Write-Host "Removed $target"
            }
        }
        'replaced' {
            $backup = Join-Path $backupDir $entry.name
            if (-not (Test-Path -LiteralPath $backup)) {
                Write-Warning "Backup for $($entry.name) is missing; leaving $target in place."
                continue
            }
            if (Test-Path -LiteralPath $target) {
                Remove-Item -LiteralPath $target -Force
            }
            Move-Item -LiteralPath $backup -Destination $target -Force
            Write-Host "Restored $target"
        }
        default {
            throw "Unknown action '$($entry.action)' for $($entry.name) in the manifest."
        }
    }
}

$manifestEntry = $entries | Where-Object { $_.name -eq '.fatesraa-install.json' } | Select-Object -First 1
$manifestBackup = Join-Path $backupDir '.fatesraa-install.json'
if ($manifestEntry -and $manifestEntry.action -eq 'replaced' -and (Test-Path -LiteralPath $manifestBackup)) {
    Move-Item -LiteralPath $manifestBackup -Destination $manifestPath -Force
    Write-Host "Restored $manifestPath"
}
elseif (Test-Path -LiteralPath $manifestPath) {
    if ($manifestEntry -and $manifestEntry.action -eq 'replaced') {
        Write-Warning "Backup of the previous manifest is missing; removing the current one."
    }
    Remove-Item -LiteralPath $manifestPath -Force
}

if (Test-Path -LiteralPath $backupDir) {
    if (Get-ChildItem -LiteralPath $backupDir -Force) {
        Write-Warning "Files remain in $backupDir; they were not created by this install."
    }
    else {
        Remove-Item -LiteralPath $backupDir -Force
    }
}

if ($RemoveLog) {
    $log = Join-Path $GameDir 'FateSRAA.log'
    if (Test-Path -LiteralPath $log) {
        Remove-Item -LiteralPath $log -Force
        Write-Host "Removed $log"
    }
}

Write-Host 'Uninstalled. No original game file was changed.'
