# Both trees use the same verified compiler and their own Windows source manifests.
function Build-StudioWorkers($blood, $source, $packaging, $root, $src, [switch]$OptimizeSize) {
    if (!(Select-String -Quiet -LiteralPath "$source/package.blood" -Pattern 'toolchain: "0\.0\.30"')) {
        throw 'Expected migrated Studio sources pinned to Anomaly Blood 0.0.30'
    }
    # Select the Windows system layer without modifying the Unix package.
    New-Item -ItemType Directory -Path "$root/build" | Out-Null
    Copy-Item -LiteralPath "$packaging/router" -Destination "$src" -Recurse
    Copy-Item -LiteralPath "$packaging/apk/system.blood" -Destination "$src"
    foreach ($file in (Get-Content -LiteralPath "$packaging/sources.list")) {
        Copy-Item -LiteralPath "$source/$file.blood" -Destination "$src"
    }
    # The integrated resolver includes the release dependency report.
    # Earlier migrated checkouts do not have this module.
    if (Test-Path -LiteralPath "$source/deps_report.blood" -PathType Leaf) {
        Copy-Item -LiteralPath "$source/deps_report.blood" -Destination "$src"
    }
    $options = @('--offline')
    if ($OptimizeSize) { $options += '--opt=z' }
    Push-Location "$src"
    try {
        foreach ($worker in (Get-Content -LiteralPath "$packaging/native.list")) {
            $timer = [Diagnostics.Stopwatch]::StartNew()
            & $blood build "bs.$worker.main" @options -o "$root/build/$worker.exe"
            if ($LASTEXITCODE -ne 0) { throw "Cannot build Windows $worker" }
            $bytes = (Get-Item -LiteralPath "$root/build/$worker.exe").Length
            Write-Host "$worker compiled in $($timer.ElapsedMilliseconds) ms, $bytes bytes"
        }
    } finally {
        Pop-Location
    }
}
