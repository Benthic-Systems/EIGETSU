# Disposable regression tests for install.ps1 and uninstall.ps1.
#
# Every case uses a throwaway directory under the system temp folder; no game
# installation is touched. Run:
#   pwsh -NoProfile -File test\install-tests.ps1
$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$install = Join-Path $root 'install.ps1'
$uninstall = Join-Path $root 'uninstall.ps1'
$iniSource = Join-Path $root 'FateSRAA.ini'

$script:failures = 0
function Check([string]$name, [scriptblock]$body) {
    try {
        & $body
        Write-Host "PASS $name"
    }
    catch {
        Write-Host "FAIL $name"
        Write-Host "     $_"
        $script:failures++
    }
}
function Assert-Equal($expected, $actual, [string]$what) {
    if ("$expected" -ne "$actual") {
        throw "$what : expected '$expected', got '$actual'"
    }
}
function Assert-True([bool]$condition, [string]$what) {
    if (-not $condition) { throw $what }
}

$work = Join-Path ([System.IO.Path]::GetTempPath()) ('fatesraa-install-test-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $work | Out-Null

function New-GameDir([string]$name, [hashtable]$files = @{}) {
    $game = Join-Path $work $name
    New-Item -ItemType Directory -Path $game | Out-Null
    Set-Content -LiteralPath (Join-Path $game 'FateSamuraiRemnant.exe') -Value 'stub'
    foreach ($key in $files.Keys) {
        $path = Join-Path $game $key
        New-Item -ItemType Directory -Force -Path (Split-Path $path -Parent) | Out-Null
        Set-Content -LiteralPath $path -Value $files[$key]
    }
    return $game
}

function New-BuildDir([string]$name, [string]$proxyContent = 'NEW-PROXY') {
    $build = Join-Path $work $name
    New-Item -ItemType Directory -Path $build | Out-Null
    Set-Content -LiteralPath (Join-Path $build 'dxgi.dll') -Value $proxyContent
    return $build
}

try {
    $build = New-BuildDir 'build'

    Check 'fresh install and uninstall' {
        $game = New-GameDir 'fresh'
        & $install -GameDir $game -BuildDir $build -SkipProcessCheck | Out-Null
        Assert-Equal 'NEW-PROXY' (Get-Content -LiteralPath (Join-Path $game 'dxgi.dll')) 'proxy content'
        Assert-True (Test-Path -LiteralPath (Join-Path $game 'dxgi_orig.dll')) 'original dll copied'
        Assert-Equal (Get-Content -LiteralPath $iniSource -Raw) (Get-Content -LiteralPath (Join-Path $game 'FateSRAA.ini') -Raw) 'ini copied'
        $manifest = Get-Content -LiteralPath (Join-Path $game '.fatesraa-install.json') -Raw | ConvertFrom-Json
        Assert-Equal 2 $manifest.version 'manifest version'
        Assert-Equal 'created' (@($manifest.files | Where-Object name -eq 'dxgi.dll').action) 'proxy action'
        & $uninstall -GameDir $game -SkipProcessCheck | Out-Null
        foreach ($name in 'dxgi.dll', 'dxgi_orig.dll', 'FateSRAA.ini', '.fatesraa-install.json', '.fatesraa-backup') {
            Assert-True (-not (Test-Path -LiteralPath (Join-Path $game $name))) "$name removed"
        }
    }

    Check 'pre-existing files are preserved and restored' {
        $game = New-GameDir 'replace' @{
            'dxgi.dll' = 'OLD-PROXY'
            'dxgi_orig.dll' = 'OLD-ORIG'
            'FateSRAA.ini' = 'OLD-INI'
            '.fatesraa-install.json' = 'OLD-MANIFEST'
        }
        & $install -GameDir $game -BuildDir $build -SkipProcessCheck -Force | Out-Null
        Assert-Equal 'NEW-PROXY' (Get-Content -LiteralPath (Join-Path $game 'dxgi.dll')) 'proxy replaced'
        Assert-Equal 'OLD-INI' (Get-Content -LiteralPath (Join-Path $game 'FateSRAA.ini')) 'ini kept'
        $backup = Join-Path $game '.fatesraa-backup'
        Assert-Equal 'OLD-PROXY' (Get-Content -LiteralPath (Join-Path $backup 'dxgi.dll')) 'proxy backed up'
        Assert-Equal 'OLD-ORIG' (Get-Content -LiteralPath (Join-Path $backup 'dxgi_orig.dll')) 'original backed up'
        Assert-Equal 'OLD-MANIFEST' (Get-Content -LiteralPath (Join-Path $backup '.fatesraa-install.json')) 'manifest backed up'
        & $uninstall -GameDir $game -SkipProcessCheck | Out-Null
        Assert-Equal 'OLD-PROXY' (Get-Content -LiteralPath (Join-Path $game 'dxgi.dll')) 'proxy restored'
        Assert-Equal 'OLD-ORIG' (Get-Content -LiteralPath (Join-Path $game 'dxgi_orig.dll')) 'original restored'
        Assert-Equal 'OLD-INI' (Get-Content -LiteralPath (Join-Path $game 'FateSRAA.ini')) 'ini untouched'
        Assert-Equal 'OLD-MANIFEST' (Get-Content -LiteralPath (Join-Path $game '.fatesraa-install.json')) 'manifest restored'
        Assert-True (-not (Test-Path -LiteralPath $backup)) 'backup dir removed'
    }

    Check 'install refuses to overwrite without -Force' {
        $game = New-GameDir 'refuse' @{ 'dxgi.dll' = 'OLD-PROXY' }
        $refused = $false
        try { & $install -GameDir $game -BuildDir $build -SkipProcessCheck | Out-Null } catch { $refused = $true }
        Assert-True $refused 'expected a refusal'
        Assert-Equal 'OLD-PROXY' (Get-Content -LiteralPath (Join-Path $game 'dxgi.dll')) 'proxy untouched'
        Assert-True (-not (Test-Path -LiteralPath (Join-Path $game '.fatesraa-install.json'))) 'no manifest written'
    }

    Check 'failure while backing up rolls back the files already moved' {
        $game = New-GameDir 'rollback-plan' @{ 'dxgi.dll' = 'OLD-PROXY'; 'dxgi_orig.dll' = 'OLD-ORIG' }
        $manifestPath = Join-Path $game '.fatesraa-install.json'
        Set-Content -LiteralPath $manifestPath -Value 'OLD-MANIFEST'
        $lock = [System.IO.File]::Open($manifestPath, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, [System.IO.FileShare]::None)
        try {
            $failed = $false
            try { & $install -GameDir $game -BuildDir $build -SkipProcessCheck -Force | Out-Null } catch { $failed = $true }
            Assert-True $failed 'expected a failure'
        }
        finally { $lock.Dispose() }
        Assert-Equal 'OLD-PROXY' (Get-Content -LiteralPath (Join-Path $game 'dxgi.dll')) 'proxy restored'
        Assert-Equal 'OLD-ORIG' (Get-Content -LiteralPath (Join-Path $game 'dxgi_orig.dll')) 'original restored'
        Assert-Equal 'OLD-MANIFEST' (Get-Content -LiteralPath $manifestPath) 'manifest restored'
        Assert-True (-not (Test-Path -LiteralPath (Join-Path $game 'FateSRAA.ini'))) 'no ini left'
        Assert-True (-not (Test-Path -LiteralPath (Join-Path $game '.fatesraa-backup'))) 'no backup dir left'
    }

    Check 'failure while copying rolls back the files already moved' {
        $game = New-GameDir 'rollback-copy' @{ 'dxgi.dll' = 'OLD-PROXY' }
        $lockedBuild = New-BuildDir 'build-locked'
        $lock = [System.IO.File]::Open((Join-Path $lockedBuild 'dxgi.dll'), [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, [System.IO.FileShare]::None)
        try {
            $failed = $false
            try { & $install -GameDir $game -BuildDir $lockedBuild -SkipProcessCheck -Force | Out-Null } catch { $failed = $true }
            Assert-True $failed 'expected a failure'
        }
        finally { $lock.Dispose() }
        Assert-Equal 'OLD-PROXY' (Get-Content -LiteralPath (Join-Path $game 'dxgi.dll')) 'proxy restored'
        Assert-True (-not (Test-Path -LiteralPath (Join-Path $game '.fatesraa-install.json'))) 'no manifest left'
        Assert-True (-not (Test-Path -LiteralPath (Join-Path $game '.fatesraa-backup'))) 'no backup dir left'
    }

    Check 'legacy version 1 manifest preserves files by default' {
        $game = New-GameDir 'legacy-preserve' @{
            'dxgi.dll' = 'OLD'
            'dxgi_orig.dll' = 'OLD2'
            'FateSRAA.ini' = 'OLD3'
            '.fatesraa-install.json' = '{"installed_at":"x","files":["dxgi.dll","dxgi_orig.dll","FateSRAA.ini"]}'
        }
        & $uninstall -GameDir $game -SkipProcessCheck | Out-Null
        foreach ($name in 'dxgi.dll', 'dxgi_orig.dll', 'FateSRAA.ini', '.fatesraa-install.json') {
            Assert-True (-not (Test-Path -LiteralPath (Join-Path $game $name))) "$name removed from the game directory"
        }
        $archive = Get-ChildItem -LiteralPath $game -Directory -Filter '.fatesraa-backup-legacy-*' | Select-Object -First 1
        Assert-True ($null -ne $archive) 'preservation folder created'
        Assert-Equal 'OLD' (Get-Content -LiteralPath (Join-Path $archive.FullName 'dxgi.dll')) 'proxy preserved'
        Assert-Equal 'OLD2' (Get-Content -LiteralPath (Join-Path $archive.FullName 'dxgi_orig.dll')) 'original preserved'
        Assert-Equal 'OLD3' (Get-Content -LiteralPath (Join-Path $archive.FullName 'FateSRAA.ini')) 'ini preserved'
    }

    Check 'legacy version 1 manifest deletes only with -LegacyRemove' {
        $game = New-GameDir 'legacy' @{
            'dxgi.dll' = 'OLD'
            'dxgi_orig.dll' = 'OLD2'
            'FateSRAA.ini' = 'OLD3'
            '.fatesraa-install.json' = '{"installed_at":"x","files":["dxgi.dll","dxgi_orig.dll","FateSRAA.ini"]}'
        }
        & $uninstall -GameDir $game -SkipProcessCheck -LegacyRemove | Out-Null
        foreach ($name in 'dxgi.dll', 'dxgi_orig.dll', 'FateSRAA.ini', '.fatesraa-install.json') {
            Assert-True (-not (Test-Path -LiteralPath (Join-Path $game $name))) "$name removed"
        }
        Assert-True ($null -eq (Get-ChildItem -LiteralPath $game -Directory -Filter '.fatesraa-backup-legacy-*' | Select-Object -First 1)) 'nothing preserved'
    }

    Check 'uninstall without a manifest removes nothing' {
        $game = New-GameDir 'no-manifest' @{ 'dxgi.dll' = 'USER-PROXY'; 'FateSRAA.ini' = 'USER-INI' }
        & $uninstall -GameDir $game -SkipProcessCheck | Out-Null
        Assert-Equal 'USER-PROXY' (Get-Content -LiteralPath (Join-Path $game 'dxgi.dll')) 'proxy kept'
        Assert-Equal 'USER-INI' (Get-Content -LiteralPath (Join-Path $game 'FateSRAA.ini')) 'ini kept'
    }

    Check 'uninstall without a manifest keeps the log even with -RemoveLog' {
        $game = New-GameDir 'no-manifest-log' @{ 'FateSRAA.log' = 'log line' }
        & $uninstall -GameDir $game -SkipProcessCheck -RemoveLog | Out-Null
        Assert-True (Test-Path -LiteralPath (Join-Path $game 'FateSRAA.log')) 'log kept'
    }

    Check 'a missing backup preserves the manifest and reports it' {
        $game = New-GameDir 'missing-backup' @{ 'dxgi_orig.dll' = 'OLD-ORIG' }
        & $install -GameDir $game -BuildDir $build -SkipProcessCheck -Force | Out-Null
        Remove-Item -LiteralPath (Join-Path $game '.fatesraa-backup\dxgi_orig.dll') -Force
        $output = & $uninstall -GameDir $game -SkipProcessCheck 3>&1 | Out-String
        Assert-True (Test-Path -LiteralPath (Join-Path $game '.fatesraa-install.json')) 'manifest kept'
        Assert-True (Test-Path -LiteralPath (Join-Path $game 'dxgi_orig.dll')) 'unrestorable file left in place'
        Assert-True (-not (Test-Path -LiteralPath (Join-Path $game 'dxgi.dll'))) 'created proxy removed'
        Assert-True (-not (Test-Path -LiteralPath (Join-Path $game 'FateSRAA.ini'))) 'created ini removed'
        Assert-True ($output -match 'Backup for dxgi_orig.dll is missing') 'warning names the missing backup'
        Assert-True ($output -match 'Uninstall incomplete') 'warning reports an incomplete uninstall'
    }

    Check 'uninstall -RemoveLog deletes the log' {
        $game = New-GameDir 'log'
        & $install -GameDir $game -BuildDir $build -SkipProcessCheck | Out-Null
        Add-Content -LiteralPath (Join-Path $game 'FateSRAA.log') -Value 'log line'
        & $uninstall -GameDir $game -SkipProcessCheck -RemoveLog | Out-Null
        Assert-True (-not (Test-Path -LiteralPath (Join-Path $game 'FateSRAA.log'))) 'log removed'
    }
}
finally {
    Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue
}

if ($script:failures -gt 0) {
    Write-Host "$($script:failures) test(s) failed"
    exit 1
}
Write-Host 'All install/uninstall tests passed'
