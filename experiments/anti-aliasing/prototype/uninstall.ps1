# Removes the prototype from a Fate/Samurai Remnant installation.
#
# It removes only what install.ps1 recorded in the manifest, and restores the
# files that install.ps1 had backed up. Without a manifest nothing is removed.
#
# Version 1 manifests only recorded file names, so they cannot prove which
# files existed before installation. Their files are moved to a preservation
# folder by default; -LegacyRemove deletes them instead.
#
# Usage:
#   .\uninstall.ps1 -GameDir '<path to Fate/Samurai Remnant>'
#   .\uninstall.ps1 -GameDir '<path to Fate/Samurai Remnant>' -RemoveLog
#   .\uninstall.ps1 -GameDir '<path to Fate/Samurai Remnant>' -LegacyRemove
param(
    [Parameter(Mandatory = $true)]
    [string]$GameDir,
    [switch]$RemoveLog,
    [switch]$LegacyRemove,
    [switch]$SkipProcessCheck
)

$ErrorActionPreference = 'Stop'

if (-not $SkipProcessCheck -and (Get-Process FateSamuraiRemnant -ErrorAction SilentlyContinue)) {
    throw 'Close Fate/Samurai Remnant before uninstalling.'
}

$manifestPath = Join-Path $GameDir '.fatesraa-install.json'
$backupDir = Join-Path $GameDir '.fatesraa-backup'
$allowed = @('dxgi.dll', 'dxgi_orig.dll', 'FateSRAA.ini', '.fatesraa-install.json')

if (-not (Test-Path -LiteralPath $manifestPath)) {
    Write-Host "No install manifest in $GameDir; nothing was removed (the log is kept even with -RemoveLog)."
    return
}

$manifest = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
$files = @($manifest.files)
if ($files.Count -eq 0) {
    throw "The install manifest at $manifestPath lists no files."
}

if ($files[0] -is [string]) {
    foreach ($name in $files) {
        if ([string]$name -notin $allowed) {
            throw "Refusing to touch unexpected file '$name' from the manifest."
        }
    }
    if ($LegacyRemove) {
        foreach ($name in $files) {
            $target = Join-Path $GameDir $name
            if (Test-Path -LiteralPath $target) {
                Remove-Item -LiteralPath $target -Force
                Write-Host "Removed $target (legacy manifest, -LegacyRemove)"
            }
        }
    }
    else {
        $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
        $archive = Join-Path $GameDir ".fatesraa-backup-legacy-$stamp"
        $suffix = 1
        while (Test-Path -LiteralPath $archive) {
            $archive = Join-Path $GameDir ".fatesraa-backup-legacy-$stamp-$suffix"
            $suffix++
        }
        New-Item -ItemType Directory -Path $archive | Out-Null
        foreach ($name in $files) {
            $target = Join-Path $GameDir $name
            if (Test-Path -LiteralPath $target) {
                Move-Item -LiteralPath $target -Destination (Join-Path $archive $name) -Force
                Write-Host "Preserved $target"
            }
        }
        Write-Host "A version 1 manifest cannot establish file ownership, so its files were moved to"
        Write-Host "$archive instead of being deleted. Delete that folder when satisfied, or re-run"
        Write-Host 'with -LegacyRemove to delete the files outright.'
    }
    Remove-Item -LiteralPath $manifestPath -Force
    return
}

$entries = [System.Collections.Generic.List[object]]::new()
foreach ($file in $files) {
    $entries.Add([pscustomobject]@{ name = [string]$file.name; action = [string]$file.action })
}

# Validate the whole manifest before touching any file, so a bad or
# incomplete manifest can never leave a half-uninstalled directory.
$actions = @('kept', 'created', 'replaced')
foreach ($entry in $entries) {
    if ($entry.name -notin $allowed) {
        throw "Refusing to touch unexpected file '$($entry.name)' from the manifest."
    }
    if ($entry.action -notin $actions) {
        throw "Unknown action '$($entry.action)' for $($entry.name) in the manifest."
    }
}

$missing = [System.Collections.Generic.List[object]]::new()
foreach ($entry in $entries) {
    if ($entry.action -eq 'replaced' -and -not (Test-Path -LiteralPath (Join-Path $backupDir $entry.name))) {
        $missing.Add($entry)
    }
}
if ($missing.Count -gt 0) {
    Write-Warning "Uninstall incomplete: $($missing.Count) required backup(s) are missing:"
    foreach ($entry in $missing) {
        Write-Warning "  missing: $(Join-Path $backupDir $entry.name)"
    }
    Write-Warning 'No files were changed. The manifest was kept so the installation can be recovered;'
    Write-Warning 'restore the missing backup(s) and run uninstall.ps1 again.'
    return
}

# Restore by copying each backup rather than moving it, so that a failure
# part way through (for example a file locked by another process) consumes
# nothing and the uninstall can simply be retried. Backups are deleted only
# after every restoration succeeded.
$failures = [System.Collections.Generic.List[object]]::new()
foreach ($entry in $entries) {
    if ($entry.name -eq '.fatesraa-install.json') {
        continue
    }
    $target = Join-Path $GameDir $entry.name
    try {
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
                if (Test-Path -LiteralPath $target) {
                    Remove-Item -LiteralPath $target -Force
                }
                Copy-Item -LiteralPath (Join-Path $backupDir $entry.name) -Destination $target -Force
                Write-Host "Restored $target"
            }
        }
    }
    catch {
        Write-Warning "Could not process $($entry.name): $($_.Exception.Message)"
        $failures.Add($entry)
    }
}

if ($failures.Count -gt 0) {
    Write-Warning "Uninstall incomplete: $($failures.Count) file(s) could not be processed:"
    foreach ($entry in $failures) {
        Write-Warning "  failed: $($entry.name)"
    }
    Write-Warning 'No backup was consumed. The manifest was kept; close anything using these files'
    Write-Warning 'and run uninstall.ps1 again to retry.'
    return
}

$manifestEntry = $entries | Where-Object { $_.name -eq '.fatesraa-install.json' } | Select-Object -First 1
try {
    if ($manifestEntry -and $manifestEntry.action -eq 'replaced') {
        Move-Item -LiteralPath (Join-Path $backupDir '.fatesraa-install.json') -Destination $manifestPath -Force
        Write-Host "Restored $manifestPath"
    }
    else {
        Remove-Item -LiteralPath $manifestPath -Force
    }
}
catch {
    Write-Warning "Could not update $($manifestPath): $($_.Exception.Message)"
    Write-Warning 'All files were restored, but the manifest and backups were kept; run uninstall.ps1 again.'
    return
}

# Only files this installation backed up are deleted; anything else in
# .fatesraa-backup belongs to someone else and is preserved.
foreach ($entry in $entries) {
    if ($entry.action -ne 'replaced') {
        continue
    }
    $backup = Join-Path $backupDir $entry.name
    if (Test-Path -LiteralPath $backup) {
        Remove-Item -LiteralPath $backup -Force
    }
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
