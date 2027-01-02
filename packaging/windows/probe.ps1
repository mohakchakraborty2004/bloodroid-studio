#Requires -Version 7
# Disposable feasibility check. No distribution or published artifacts.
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
    # Select the Windows system layer without modifying the Unix package.
    $root = Join-Path $work 'Studio probe'
    New-Item -ItemType Directory -Path "$root/build","$root/profile" | Out-Null
    Copy-Item -LiteralPath "$PSScriptRoot/router" -Destination "$work/src" -Recurse
    foreach ($file in 'router','json','device_text') {
        Copy-Item -LiteralPath "$source/$file.blood" -Destination "$work/src"
    }
    Push-Location "$work/src"
    try {
        foreach ($worker in 'router','tools') {
            $timer = [Diagnostics.Stopwatch]::StartNew()
            & $blood build "bs.$worker.main" --offline -o "$root/build/$worker.exe"
            if ($LASTEXITCODE -ne 0) { throw "Cannot build Windows $worker" }
            $bytes = (Get-Item -LiteralPath "$root/build/$worker.exe").Length
            Write-Host "$worker compiled in $($timer.ElapsedMilliseconds) ms, $bytes bytes"
        }
    } finally {
        Pop-Location
    }
    & node "$PSScriptRoot/native-smoke.cjs" $root
    if ($LASTEXITCODE -ne 0) { throw 'Native smoke failed' }
    & npm ci
    if ($LASTEXITCODE -ne 0) { throw 'Clean install failed' }
    Copy-Item -LiteralPath "$PSScriptRoot/../../web" -Destination "$root/web" -Recurse
    $env:STUDIO_SMOKE_ROOT = $root
    & node node_modules/electron/cli.js "$PSScriptRoot/desktop-smoke.cjs"
    if ($LASTEXITCODE -ne 0) { throw 'Desktop startup failed' }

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

    # Probe the unported builder independently. Surface any new failure.
    Push-Location $source
    try {
        $log = & $blood build bs.builder.main --offline -o "$work/builder.exe" 2>&1
        $code = $LASTEXITCODE
        if ($code -ne 0) {
            $log | ForEach-Object { Write-Host $_ }
            $symbols = [regex]::Matches(($log -join "`n"), 'undefined symbol: (\w+)') |
                ForEach-Object { $_.Groups[1].Value }
            $known = 'mkdtemp','mkstemp','waitpid','kill','usleep','syscall','getdtablesize','fork','setsid','lstat','flock','setenv','poll','pipe','link'
            if (!$symbols -or ($symbols | Where-Object { $_ -notin $known })) { throw 'Unexpected builder failure' }
            $message = "Full Studio builder blocked by POSIX symbols: $($symbols -join ', '). No Windows package."
            Write-Host "::warning::$message"
            if ($env:GITHUB_STEP_SUMMARY) { Add-Content -LiteralPath $env:GITHUB_STEP_SUMMARY -Value $message }
        } else {
            Write-Host 'Builder linked. APK validation and packaging still required.'
        }
    } finally {
        Pop-Location
    }
    & "$PSScriptRoot/apk.ps1" -Blood $blood -Work $work -Root $root -Source $source
} finally {
    Remove-Item -LiteralPath $work.FullName -Recurse -Force
}
exit 0
