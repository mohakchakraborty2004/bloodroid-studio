#Requires -Version 7
# Keep a local copy only on request and after all checks pass.
param([switch]$CompareStartup, [switch]$ReferenceFirst, [switch]$CompareRenderer, [string]$OutputDirectory)
$ErrorActionPreference = 'Stop'
if (!$IsWindows -or [Runtime.InteropServices.RuntimeInformation]::OSArchitecture -ne 'X64') {
    throw 'Requires Windows x64'
}
$commit = git rev-parse HEAD
if ($LASTEXITCODE) { throw 'Cannot identify Studio sources' }
if ($OutputDirectory) {
    $changes = git status --porcelain
    if ($LASTEXITCODE -or $changes) { throw 'Retain packages only from a clean checkout' }
    if (Test-Path -LiteralPath $OutputDirectory) { throw 'Use a new Windows output directory' }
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

    Write-Host "Studio sources: $commit"
    . "$PSScriptRoot/workers.ps1"
    $root = Join-Path $work 'Studio probe'
    New-Item -ItemType Directory -Path "$root/profile" | Out-Null
    $env:STUDIO_SMOKE_ROOT = $root
    Build-StudioWorkers $blood $source $PSScriptRoot $root "$work/src" -OptimizeSize
    & "$PSScriptRoot/apk.ps1" -Root $root
    $sdkTools = $env:BS_WIN_BUILD_TOOLS
    Remove-Item Env:BS_WIN_BUILD_TOOLS,Env:BS_ANDROID_JAR
    $env:APPDATA = Join-Path $root 'roaming'
    New-Item -ItemType Directory -Path $env:APPDATA | Out-Null
    & node "$PSScriptRoot/relay-smoke.cjs" $root
    if ($LASTEXITCODE -ne 0) { throw "ConPTY protocol check failed" }
    New-Item -ItemType Directory -Path "$root/native" -Force | Out-Null
    Copy-Item -LiteralPath "$PSScriptRoot/../../native/analysis.test.cjs" -Destination "$root/native/"
    $env:BS_DATA = ""
    & node --test "$root/native/analysis.test.cjs"
    $analysisExit = $LASTEXITCODE
    & node "$PSScriptRoot/native-smoke.cjs" $root
    if ($LASTEXITCODE -ne 0) { throw 'Native smoke failed' }
    & npm ci
    if ($LASTEXITCODE -ne 0) { throw 'Clean install failed' }
    Push-Location "$work/src"
    try {
        & $blood build bs.lifecycle.main --offline -o "$root/lifecycle.exe"
        if ($LASTEXITCODE -ne 0) { throw 'Cannot compile process lifecycle test' }
        & "$root/lifecycle.exe"
        if ($LASTEXITCODE -ne 0) { throw "Process lifecycle failed at step $LASTEXITCODE" }
        Write-Host 'Native lock contention, release, output cap and timeout passed'
    } finally {
        Pop-Location
    }
    Copy-Item -LiteralPath "$PSScriptRoot/console" -Destination "$work/console" -Recurse
    Push-Location "$work/console"
    try {
        & $blood build console.main --offline -o "$work/conpty.exe"
        if ($LASTEXITCODE -ne 0) { throw 'Cannot compile ConPTY probe' }
        & "$work/conpty.exe"
        if ($LASTEXITCODE -ne 0) { throw "ConPTY failed at step $LASTEXITCODE" }
        Write-Host 'ConPTY create, resize and close passed'
    } finally {
        Pop-Location
    }

    $roaming = $env:APPDATA
    & "$PSScriptRoot/portable.ps1" -Work $work.FullName -Root $root -SdkTools $sdkTools -CompareStartup:$CompareStartup -ReferenceFirst:$ReferenceFirst -CompareRenderer:$CompareRenderer
    $env:APPDATA = $roaming
    & node "$PSScriptRoot/kotlin-smoke.cjs" $root $sdkTools
    if ($LASTEXITCODE -ne 0) { throw "Kotlin setup or APK failed" }
    & node "$PSScriptRoot/graph-smoke.cjs" $root $sdkTools
    if ($LASTEXITCODE -ne 0) { throw "Windows module graph failed" }
    & node "$PSScriptRoot/diagnostics-smoke.cjs" $root
    if ($LASTEXITCODE -ne 0) { throw "Windows editor diagnostics failed" }
    if ($analysisExit -ne 0) { throw "Windows analysis failed" }
    if ($OutputDirectory) {
        & node "$PSScriptRoot/retain.cjs" "$work/experimental.zip" $OutputDirectory $commit $hash
        if ($LASTEXITCODE) { throw 'Cannot retain the verified Windows ZIP' }
    }
} finally {
    Remove-Item -LiteralPath $work.FullName -Recurse -Force
}
exit 0
