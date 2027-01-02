#Requires -Version 7
# Disposable feasibility check. Never stage, publish or run a Studio worker.
$ErrorActionPreference = 'Stop'
if (!$IsWindows -or [Runtime.InteropServices.RuntimeInformation]::OSArchitecture -ne 'X64') {
    throw 'Requires Windows x64'
}
$source = Resolve-Path "$PSScriptRoot/../../native"
$archive = 'blood-0.0.30-windows-x86_64.zip'
$expected = 'cd2afe5aeeb4a63d72cf7800b27bb349a99b069ddbae7592852778dbf9fddbec'
$release = 'https://github.com/anomalyco/blood/releases/download/v0.0.30'
$work = New-Item -ItemType Directory -Path (Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid()))
try {
    Invoke-WebRequest "$release/$archive" -OutFile "$work/$archive"
    $hash = (Get-FileHash -Algorithm SHA256 -LiteralPath "$work/$archive").Hash
    if ($hash -ne $expected) { throw "Unexpected SHA-256 for $archive ($hash)" }
    Write-Host "$archive SHA-256 $hash"
    Expand-Archive -LiteralPath "$work/$archive" -DestinationPath "$work/toolchain"
    $blood = "$work/toolchain/bin/blood.exe"
    foreach ($name in 'BLOOD_DB','BLOOD_STD_STORE','BLOOD_PKG_CACHE','BLOOD_TOOLCHAIN_REPO','BLOOD_ROOT') {
        Remove-Item "Env:$name" -ErrorAction SilentlyContinue
    }
    $env:BLOOD_TOOLCHAIN = 'local'
    $env:BLOOD_OFFLINE = '1'
    $env:BLOOD_CPU = 'generic'
    $env:BLOOD_CC = (Get-Command clang.exe -CommandType Application).Source
    Get-Command lld-link.exe -CommandType Application
    $version = & $blood --version
    if ($LASTEXITCODE -ne 0 -or $version -notmatch '^blood 0\.0\.30 \(') { throw "Unexpected compiler: $version" }
    Write-Host $version

    # Exercise the official template first to separate SDK or linker setup
    # problems from unsupported symbols in the Studio workers.
    Push-Location $work
    try {
        & $blood new hello
        if ($LASTEXITCODE -ne 0) { throw 'Cannot create compiler smoke project' }
        Set-Location -LiteralPath "$work/hello"
        & $blood build hello.main --offline -o hello.exe
        if ($LASTEXITCODE -ne 0) { throw 'Cannot build compiler smoke project' }
        $result = & ./hello.exe
        if ($LASTEXITCODE -ne 0 -or $result -notmatch 'hello from hello') { throw 'Compiler smoke project failed' }
        Write-Host "Compiler smoke passed: $result"
    } finally {
        Pop-Location
    }

    Write-Host "Studio sources: $(git rev-parse HEAD)"
    if (!(Select-String -Quiet -LiteralPath "$source/package.blood" -Pattern 'toolchain: "0\.0\.30"')) {
        throw 'Expected migrated Studio sources pinned to Anomaly Blood 0.0.30'
    }
    Push-Location $source
    try {
        $failed = @()
        foreach ($worker in 'router','builder') {
            Write-Host "Compiling bs.$worker.main"
            $timer = [Diagnostics.Stopwatch]::StartNew()
            & $blood build "bs.$worker.main" --offline -o "$work/$worker.exe"
            Write-Host "$worker compiler exit $LASTEXITCODE after $($timer.ElapsedMilliseconds) ms"
            if ($LASTEXITCODE -ne 0 -or !(Test-Path -LiteralPath "$work/$worker.exe")) {
                $failed += $worker
            }
        }
        if ($failed.Count) {
            $message = "Windows native build blocked: $($failed -join ', '). No Studio package, APK or app benchmarks."
            Write-Host "::warning::$message"
            if ($env:GITHUB_STEP_SUMMARY) { Add-Content -LiteralPath $env:GITHUB_STEP_SUMMARY -Value $message }
        }
    } finally {
        Pop-Location
    }
} finally {
    Remove-Item -LiteralPath $work.FullName -Recurse -Force
}
