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

# Both snapshots are pinned to migrated sources. The reference checkout
# was verified by startup.ps1. Only web assets are copied out of the repo.
$revisions = [ordered]@{
    base = 'bb66d8a5f89d53017ebf11a6b46832e397782a7c'
    tests = '1ab9eb9356b72c952e82a26df15b5485c4850a26'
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
$labels = @('current','reference','base','tests')
# Only test the proposed guard while the app has the original #62 code.
# Once upstream changes, compare the actual renderer without rewriting it.
$original = "$copies/tests/intelligence.js"
$code = [IO.File]::ReadAllText($original)
$live = [IO.File]::ReadAllText("$web/intelligence.js")
if ($code.Replace("`r`n", "`n") -ceq $live.Replace("`r`n", "`n")) {
    # setText and edits clear previous diagnostics before changed(). Keep
    # later refreshes intact so empty results still clear previously shown lint.
    $pattern = '        refresh\(\)(?=\r?\n        if \(!supported\(file\.path\)\))'
    if ([regex]::Matches($code, $pattern).Count -ne 1) { throw 'Unexpected pinned diagnostics source' }
    $change = "        const initial = lint(file.path)`n        if (initial.length) editor.setDiagnostics(initial)"
    $guarded = [regex]::Replace($code, $pattern, $change)
    Copy-Item -LiteralPath $web -Destination "$copies/guard" -Recurse
    Copy-Item -LiteralPath "$copies/tests" -Destination "$copies/testsGuard" -Recurse
    foreach ($name in 'guard','testsGuard') {
        [IO.File]::WriteAllText("$copies/$name/intelligence.js", $guarded)
    }
    $labels += 'guard','testsGuard'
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
                if ($label -in 'reference','current','guard') {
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
