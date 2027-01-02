# Exercise Studio's Java template and migrated direct APK stages. Use only
# the runner's existing SDK/JDK. No downloads, Gradle or shell launchers.
param([string]$Blood, [string]$Work, [string]$Root, [string]$Source)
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

foreach ($relative in 'AndroidManifest.xml','MainActivity.java','res/layout/activity_main.xml',
         'res/values/strings.xml','res/drawable/button.xml','res/drawable/panel.xml') {
    $file = Split-Path $relative -Leaf
    $contents = Get-Content -LiteralPath "$PSScriptRoot/../../template/$file" -Raw
    $dest = "$Root/main/$relative"
    New-Item -ItemType Directory -Force -Path (Split-Path $dest) | Out-Null
    [IO.File]::WriteAllText($dest, $contents.Replace('{package}','com.example.orbit').Replace('{name}','Orbit'))
}
Copy-Item "$PSScriptRoot/apk/*.blood" -Destination "$Work/src"
foreach ($name in 'apk','scaffold') {
    Copy-Item -LiteralPath "$Source/$name.blood" -Destination "$Work/src"
}
Push-Location "$Work/src"
try {
    & $Blood build bs.template.main --offline -o "$Work/template.exe"
    if ($LASTEXITCODE -ne 0) { throw 'Cannot compile native APK probe' }
    $timer = [Diagnostics.Stopwatch]::StartNew()
    $result = & "$Work/template.exe"
    Write-Host "Direct template APK in $($timer.ElapsedMilliseconds) ms, receipt $result"
    if ($LASTEXITCODE -ne 0) { throw 'Direct APK probe failed' }
    $receipt = $result | ConvertFrom-Json
    $apk = Join-Path $Root 'output/signed.apk'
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
} finally {
    Pop-Location
}
