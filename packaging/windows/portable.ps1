# CI only. Install into a fresh path by extracting the experimental ZIP,
# then launch the unmodified production entry point in a clean profile.
param([string]$Work, [string]$Root, [string]$SdkTools, [switch]$CompareStartup, [switch]$ReferenceFirst, [switch]$CompareRenderer)
$ErrorActionPreference = 'Stop'
function Expand-StudioPackage($Packaging, $BuildRoot, $Folder) {
    $stage = Join-Path $Folder 'staged'
    $archive = Join-Path $Folder 'experimental.zip'
    $dest = Join-Path $Folder 'Portable Studio'
    & node "$Packaging/stage.cjs" "$BuildRoot/build" "$Work/toolchain" $stage
    if ($LASTEXITCODE -ne 0) { throw 'Windows staging failed' }
    [IO.Compression.ZipFile]::CreateFromDirectory($stage, $archive, 'Optimal', $false)
    $digest = (Get-FileHash -Algorithm SHA256 -LiteralPath $archive).Hash.ToLowerInvariant()
    [IO.File]::WriteAllText("$archive.sha256", $digest)
    Write-Host "ZIP SHA-256 $digest"
    [IO.Compression.ZipFile]::ExtractToDirectory($archive, $dest)
    $bytes = (Get-ChildItem -LiteralPath $dest -File -Recurse | Measure-Object Length -Sum).Sum
    Write-Host "Experimental ZIP $((Get-Item -LiteralPath $archive).Length) bytes, extracted $bytes bytes"
}

Expand-StudioPackage $PSScriptRoot $Root $Work
$dest = Join-Path $Work 'Portable Studio'
$env:STUDIO_SMOKE_APP = Join-Path $dest 'resources/app'
& node node_modules/electron/cli.js "$PSScriptRoot/desktop-smoke.cjs"
if ($LASTEXITCODE -ne 0) { throw 'Desktop smoke failed' }
$apk = Join-Path $env:BS_PROJECT 'app/build/outputs/apk/debug/app-debug.apk'
& "$SdkTools/zipalign.exe" -c 4 $apk
if ($LASTEXITCODE -ne 0) { throw 'Misaligned IDE APK' }
& "$env:JAVA_HOME/bin/java.exe" -jar "$SdkTools/lib/apksigner.jar" verify --verbose $apk
if ($LASTEXITCODE -ne 0) { throw 'IDE APK signature check failed' }
Write-Host "Verified IDE debug APK $((Get-FileHash -LiteralPath $apk).Hash)"

if ($CompareStartup -or $CompareRenderer -or $env:GITHUB_ACTIONS) {
    & "$PSScriptRoot/startup.ps1" -Work $Work -Root $Root -Current $dest -CompareStartup:$CompareStartup -ReferenceFirst:$ReferenceFirst -CompareRenderer:$CompareRenderer
    return
}

$env:APPDATA = Join-Path $Work 'clean-profile'
New-Item -ItemType Directory -Path $env:APPDATA | Out-Null
$timer = [Diagnostics.Stopwatch]::StartNew()
$studio = Start-Process -FilePath "$dest/Bloodroid Studio.exe" -WorkingDirectory $dest -PassThru -ArgumentList "--project `"$Root\Orbit Project`""
try {
    do {
        Start-Sleep -Milliseconds 100
        $studio.Refresh()
        if ($studio.HasExited -or $timer.Elapsed.TotalSeconds -gt 40) { throw "Packaged startup failed: $($studio.MainWindowTitle)" }
    } until ($studio.MainWindowTitle -like '*Orbit Project*')
    Write-Host "Extracted Studio project window in $($timer.ElapsedMilliseconds) ms"
    if (!$studio.CloseMainWindow() -or !$studio.WaitForExit(20000) -or $studio.ExitCode -ne 0) {
        throw 'Packaged Studio did not exit cleanly'
    }
} finally {
    if (!$studio.HasExited) { $studio.Kill($true); $studio.WaitForExit() }
}
