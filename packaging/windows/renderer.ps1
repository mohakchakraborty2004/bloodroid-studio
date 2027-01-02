# Only the extracted web directory changes. Never stage historical workers,
# Electron entry points or dependencies in the renderer comparison.
param([string]$Work, [string]$Root, [string]$Current, [string]$Repo, [string]$Origin)
$ErrorActionPreference = 'Stop'

function Get-HostManifest {
    Get-ChildItem -LiteralPath $Current -File -Recurse | Sort-Object FullName | ForEach-Object {
        $relative = [IO.Path]::GetRelativePath($Current, $_.FullName)
        if (!$relative.StartsWith('resources\app\web\')) {
            "$relative $((Get-FileHash -LiteralPath $_.FullName).Hash)"
        }
    }
}

# The reference was checked out and verified by startup.ps1. Compare the
# two parents of the integration merge independently against their merge base.
$revisions = [ordered]@{
    base = 'bb66d8a5f89d53017ebf11a6b46832e397782a7c'
    tests = '1ab9eb9356b72c952e82a26df15b5485c4850a26'
    variants = '1e250ad33f61f57bcc0799226f1b0eda0aad79d8'
    combined = '948d570ccd6837e1087ec9bfa84150d9aa08c6fd'
}
$copies = Join-Path $Work 'renderers'
New-Item -Path $copies -ItemType Directory | Out-Null
Copy-Item -LiteralPath "$Repo/web" -Destination "$copies/reference" -Recurse
$commits = @($revisions.Values)
git -C $Repo fetch --quiet --no-tags --depth=1 $Origin @commits
if ($LASTEXITCODE) { throw 'Cannot fetch pinned renderer revisions' }
foreach ($label in $revisions.Keys) {
    $revision = $revisions[$label]
    git -C $Repo restore --source=$revision --worktree --staged -- web
    if ($LASTEXITCODE) { throw "Cannot restore web from $revision" }
    Copy-Item -LiteralPath "$Repo/web" -Destination "$copies/$label" -Recurse
    Write-Host "Renderer $label $revision"
}

$web = Join-Path $Current 'resources/app/web'
$manifest = @(Get-HostManifest)
# Separate the two changes exercised while opening a project. The Tests
# module itself loads on demand. These copies never enter the original ZIP.
foreach ($name in 'toolbar','diagnostics') {
    Copy-Item -LiteralPath "$copies/base" -Destination "$copies/$name" -Recurse
}
foreach ($file in 'index.html','icons.js') {
    Copy-Item -LiteralPath "$copies/tests/$file" -Destination "$copies/toolbar"
}
Copy-Item -LiteralPath "$copies/tests/intelligence.js" -Destination "$copies/diagnostics"

# Evaluate the no-op redraw guard against the complete Windows renderer.
# setText and edits both clear the previous diagnostics before changed().
Copy-Item -LiteralPath $web -Destination "$copies/guard" -Recurse
$file = "$copies/guard/intelligence.js"
$code = [IO.File]::ReadAllText($file)
$pattern = '        refresh\(\)(?=\r?\n        if \(!supported\(file\.path\)\))'
if ([regex]::Matches($code, $pattern).Count -ne 1) { throw 'Unexpected diagnostics source' }
$change = "        const initial = lint(file.path)`n        if (initial.length) editor.setDiagnostics(initial)"
[IO.File]::WriteAllText($file, [regex]::Replace($code, $pattern, $change))
$labels = @('current','reference','base','toolbar','diagnostics','guard')
$results = @()
[IO.Directory]::Move($web, "$copies/current")
try {
    foreach ($pair in 0..12) {
        # Williams design, two complete cycles. Every renderer occurs twice
        # in each position and follows every other renderer twice.
        $order = if (!$pair) { 0..5 } else { 0,1,5,2,4,3 }
        foreach ($offset in $order) {
            $label = $labels[($offset + $pair) % $labels.Count]
            $source = "$copies/$label"
            [IO.Directory]::Move($source, $web)
            try {
                $sample = Measure-StudioLaunch $Current $label $pair
                if ($pair) { $results += $sample }
            } finally {
                [IO.Directory]::Move($web, $source)
            }
        }
    }
} finally {
    [IO.Directory]::Move("$copies/current", $web)
}
if (Compare-Object $manifest @(Get-HostManifest)) { throw 'Host or worker changed during comparison' }
Write-Host "Verified $($manifest.Count) fixed package files across $($results.Count) measured launches"
foreach ($label in $labels) {
    $rows = @($results | Where-Object build -eq $label)
    $medians = [ordered]@{ build = $label; launches = $rows.Count }
    foreach ($metric in 'startupMs','rendererKiB','idleKiB','peakKiB','privateResidentKiB') {
        $medians[$metric] = Get-Median $rows.$metric
    }
    Write-Host "Renderer medians $($medians | ConvertTo-Json -Compress)"
}
