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

# All snapshots are pinned to migrated sources. The reference checkout
# was verified by startup.ps1. Only web assets are copied out of the repo.
$revisions = [ordered]@{
    base = 'bb66d8a5f89d53017ebf11a6b46832e397782a7c'
    tests = '1ab9eb9356b72c952e82a26df15b5485c4850a26'
    patched = 'd11f2a43569a025347f2509b84b877db7acfcd54'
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
$labels = @('current','reference','base','patched')
# Overlay the shared fix only while Windows has the exact pre-fix source.
# Keep newer Windows code intact if the diagnostics file changes upstream.
$before = [IO.File]::ReadAllText("$copies/tests/intelligence.js")
$live = [IO.File]::ReadAllText("$web/intelligence.js")
if ($before.Replace("`r`n", "`n") -ceq $live.Replace("`r`n", "`n")) {
    Copy-Item -LiteralPath $web -Destination "$copies/candidate" -Recurse
    Copy-Item -LiteralPath "$copies/patched/intelligence.js" -Destination "$copies/candidate/intelligence.js" -Force
    $labels = @('current','reference','base','tests','candidate','patched')
    Write-Host "Renderer candidate uses Windows with intelligence.js from $($revisions.patched)"
}
$results = @()
[IO.Directory]::Move($web, "$copies/current")
try {
    foreach ($pair in 0..12) {
        # Williams design. Twelve rounds balance both positions and
        # immediately preceding renderers for four or six participants.
        $order = if (!$pair) { 0..($labels.Count - 1) }
            elseif ($labels.Count -eq 6) { 0,1,5,2,4,3 } else { 0,1,3,2 }
        foreach ($offset in $order) {
            $label = $labels[($offset + $pair) % $labels.Count]
            $source = "$copies/$label"
            [IO.Directory]::Move($source, $web)
            try {
                $sample = Measure-StudioLaunch $Current $label $pair
                if ($pair) { $results += $sample }

                # Keep interaction and fixture instrumentation out of startup
                # and working set measurements. Never reuse a measured profile.
                if ($label -in 'reference','current','candidate') {
                    $ui = Join-Path $Work "ui-$pair-$label"
                    New-Item -ItemType Directory -Path $ui | Out-Null
                    $roaming = $env:APPDATA
                    try {
                        $env:APPDATA = $ui
                        & node node_modules/electron/cli.js "$PSScriptRoot/first-use.cjs" "$Current/resources/app" $ui $label $pair --project "$Root/Orbit Project"
                        if ($LASTEXITCODE) { throw "First use failed for $label round $pair" }
                    } finally { $env:APPDATA = $roaming }
                }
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
