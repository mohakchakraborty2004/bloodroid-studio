# Exercise Studio's Java template and migrated direct APK stages. Use only
# the runner's existing SDK/JDK. No downloads, Gradle or shell launchers.
param([string]$Root)
$ErrorActionPreference = 'Stop'
$tools = Get-ChildItem -LiteralPath "$env:ANDROID_HOME/build-tools" -Directory |
    Where-Object { $_.Name -match '^\d+\.\d+\.\d+$' } |
    Sort-Object { [version]$_.Name } -Descending |
    Where-Object {
        $dir = $_.FullName
        !('aapt.exe','zipalign.exe','apksigner.bat','d8.bat','lib/apksigner.jar','lib/d8.jar' |
            Where-Object { !(Test-Path -LiteralPath "$dir/$_" -PathType Leaf) })
    } | Select-Object -First 1
if (!$tools) { throw 'No complete Android Build Tools installation' }
$env:BS_WIN_BUILD_TOOLS = $tools.FullName
$env:BS_ANDROID_JAR = Join-Path $env:ANDROID_HOME 'platforms/android-35/android.jar'
$env:HOME = Join-Path $Root 'profile'
$env:BS_R8 = ''
Write-Host "Android $env:BS_ANDROID_JAR, Build Tools $env:BS_WIN_BUILD_TOOLS, JDK $env:JAVA_HOME"

Copy-Item -LiteralPath "$PSScriptRoot/../../template" -Destination "$Root/template" -Recurse
$env:BS_APP = $Root
$env:BS_BIN = Join-Path $Root 'build'
$env:BS_DATA = Join-Path $Root 'data'
$env:BS_PROJECT = Join-Path $Root 'Orbit Project'
$builder = "$Root/build/builder.exe"
$request = @{root=$env:BS_PROJECT; name='Orbit'; package='com.example.orbit'; language='java'} | ConvertTo-Json -Compress
$created = $request | & $builder create
if ($LASTEXITCODE -ne 0 -or !($created | ConvertFrom-Json).ok) { throw "Project creation failed: $created" }
$denied = '{}' | & $builder build
if ($LASTEXITCODE -ne 0 -or ($denied | ConvertFrom-Json).log -notmatch 'trust') { throw "Missing trust guard: $denied" }
$timer = [Diagnostics.Stopwatch]::StartNew()
$result = '{"trust":true}' | & $builder build
Write-Host "Studio builder APK in $($timer.ElapsedMilliseconds) ms, receipt $result"
if ($LASTEXITCODE -ne 0) { throw 'Builder failed' }
$receipt = $result | ConvertFrom-Json
$apk = Join-Path $env:BS_PROJECT 'app/build/outputs/apk/debug/app-debug.apk'
if (!$receipt.ok -or $receipt.package -ne 'com.example.orbit' -or
    $receipt.activity -ne 'com.example.orbit.MainActivity' -or $receipt.apk -ne $apk -or
    $receipt.sha256 -ne (Get-FileHash -Algorithm SHA256 -LiteralPath $apk).Hash) {
    throw 'Incorrect debug APK receipt'
}
& "$env:BS_WIN_BUILD_TOOLS/zipalign.exe" -c 4 $apk
if ($LASTEXITCODE -ne 0) { throw 'Misaligned APK' }
$zip = [IO.Compression.ZipFile]::OpenRead($apk)
try {
    if (!$zip.GetEntry('classes.dex') -or !$zip.GetEntry('AndroidManifest.xml')) { throw 'Incomplete APK' }
} finally {
    $zip.Dispose()
}
Write-Host "Verified template debug APK: $((Get-Item -LiteralPath $apk).Length) bytes"
