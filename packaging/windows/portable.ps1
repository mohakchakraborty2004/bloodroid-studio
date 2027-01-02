# CI only. Install into a fresh path by extracting the experimental ZIP,
# then launch the unmodified production entry point in a clean profile.
param([string]$Work, [string]$Root)
$ErrorActionPreference = 'Stop'
$stage = Join-Path $Work 'staged'
$archive = Join-Path $Work 'experimental.zip'
$dest = Join-Path $Work 'Portable Studio'
& node "$PSScriptRoot/stage.cjs" "$Root/build" "$Work/toolchain" $stage
if ($LASTEXITCODE -ne 0) { throw 'Windows staging failed' }
[IO.Compression.ZipFile]::CreateFromDirectory($stage, $archive, 'Fastest', $false)
[IO.Compression.ZipFile]::ExtractToDirectory($archive, $dest)
$bytes = (Get-ChildItem -LiteralPath $dest -File -Recurse | Measure-Object Length -Sum).Sum
Write-Host "Experimental ZIP $((Get-Item -LiteralPath $archive).Length) bytes, extracted $bytes bytes"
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
