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
    Copy-Item -LiteralPath "$PSScriptRoot/apk/system.blood" -Destination "$work/src"
    foreach ($file in 'router','json','device_text','builder','forge_res','build_cache','files','forge_manifest','gradle_model','forge_dex','apk','artifact_digest','scaffold','mem','forge_pack','gradle_toml','project_model','forge_helper','text','forge_graph','gradle_syntax','forge_code','forge_zip','model_store','forge_abi','host_path','tree','workspace_worker','kotlin_jars','deps','deps_aar','deps_catalog','deps_data','deps_dex','deps_fetch','deps_graph','deps_model','deps_module','deps_pom','deps_pool','deps_sig','deps_version','model','analysis','code_actions','code_index','code_model','code_navigation','code_resolve','code_scan','code_store','compose','coordinates','index_link','index_store','lexer','project_index','project_search','resources','xml_check','device','device_target','deploy','avd','wireless','qr') {
        Copy-Item -LiteralPath "$source/$file.blood" -Destination "$work/src"
    }
    Push-Location "$work/src"
    try {
        foreach ($worker in 'router','tools','builder','workspace','terminal','model','deps','analysis','device') {
            $timer = [Diagnostics.Stopwatch]::StartNew()
            & $blood build "bs.$worker.main" --offline -o "$root/build/$worker.exe"
            if ($LASTEXITCODE -ne 0) { throw "Cannot build Windows $worker" }
            $bytes = (Get-Item -LiteralPath "$root/build/$worker.exe").Length
            Write-Host "$worker compiled in $($timer.ElapsedMilliseconds) ms, $bytes bytes"
        }
    } finally {
        Pop-Location
    }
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
    Copy-Item -LiteralPath "$PSScriptRoot/../../web" -Destination "$root/web" -Recurse
    $env:STUDIO_SMOKE_ROOT = $root
    & node node_modules/electron/cli.js "$PSScriptRoot/desktop-smoke.cjs"
    if ($LASTEXITCODE -ne 0) { throw 'Desktop smoke failed' }
    $apk = Join-Path $env:BS_PROJECT 'app/build/outputs/apk/debug/app-debug.apk'
    & "$sdkTools/zipalign.exe" -c 4 $apk
    if ($LASTEXITCODE -ne 0) { throw 'Misaligned IDE APK' }
    & "$env:JAVA_HOME/bin/java.exe" -jar "$sdkTools/lib/apksigner.jar" verify --verbose $apk
    if ($LASTEXITCODE -ne 0) { throw 'IDE APK signature check failed' }
    Write-Host "Verified IDE debug APK $((Get-FileHash -LiteralPath $apk).Hash)"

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
    & "$PSScriptRoot/portable.ps1" -Work $work.FullName -Root $root
    $env:APPDATA = $roaming
    & node "$PSScriptRoot/kotlin-smoke.cjs" $root $sdkTools
    if ($LASTEXITCODE -ne 0) { throw "Kotlin setup or APK failed" }
    & node "$PSScriptRoot/graph-smoke.cjs" $root $sdkTools
    if ($LASTEXITCODE -ne 0) { throw "Windows module graph failed" }
    if ($analysisExit -ne 0) { throw "Windows analysis failed" }
} finally {
    Remove-Item -LiteralPath $work.FullName -Recurse -Force
}
exit 0
