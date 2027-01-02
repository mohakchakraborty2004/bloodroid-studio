# Invoked by portable.ps1 after staging the candidate. No prebuilt workers.
param([string]$Work, [string]$Root, [string]$Current, [switch]$ReferenceFirst)
$ErrorActionPreference = 'Stop'
$commit = '1fef5f92cc776344a5da084bbc7444adccb0c82a'
$reference = Join-Path $Work 'reference'
$repo = Join-Path $reference 'repo'
$origin = 'https://github.com/mohakchakraborty2004/bloodroid-studio.git'
git init --quiet $repo
if ($LASTEXITCODE) { throw 'Cannot initialize reference checkout' }
git -C $repo fetch --quiet --depth=1 --no-tags $origin $commit
if ($LASTEXITCODE) { throw 'Cannot fetch migrated reference sources' }
$tree = git -C $repo rev-parse "$commit^{tree}"
if ($LASTEXITCODE -or $tree -ne '103bdbc293688b3640c73576d7655724aba99e36') {
    throw 'Unexpected Windows reference tree'
}
git -C $repo checkout --quiet --detach $commit
if ($LASTEXITCODE) { throw 'Cannot check out reference' }
Write-Host "Startup reference $commit tree $tree"
Build-StudioWorkers "$Work/toolchain/bin/blood.exe" "$repo/native" "$repo/packaging/windows" $reference "$reference/src"
$previous = $env:NODE_PATH
try {
    # Both versions use the runtime from the same clean npm install.
    $env:NODE_PATH = (Resolve-Path "$PSScriptRoot/../../node_modules").Path
    Expand-StudioPackage "$repo/packaging/windows" $reference $reference
} finally {
    $env:NODE_PATH = $previous
}

function Get-Median($Values) {
    $sorted = @($Values | Sort-Object)
    $mid = [int][math]::Floor($sorted.Count / 2)
    if ($sorted.Count % 2) { return $sorted[$mid] }
    return ($sorted[$mid-1] + $sorted[$mid]) / 2
}

function Measure-StudioLaunch($Package, $Label, $Pair) {
    # Require a disposable, otherwise idle host. Do not count an existing app.
    if ([Diagnostics.Process]::GetProcessesByName('Bloodroid Studio').Length) {
        throw 'An existing Studio process would invalidate memory samples'
    }
    $profile = Join-Path $Work "profile-$Pair-$Label"
    New-Item -ItemType Directory -Path $profile | Out-Null
    $start = [Diagnostics.ProcessStartInfo]::new("$Package/Bloodroid Studio.exe")
    $start.UseShellExecute = $false
    $start.WorkingDirectory = $Package
    $start.Environment['APPDATA'] = $profile
    $start.ArgumentList.Add("--user-data-dir=$profile\electron")
    $start.ArgumentList.Add('--project')
    $start.ArgumentList.Add("$Root\Orbit Project")
    $idle = @()
    $privateIdle = @()
    $peak = 0
    $ready = 0
    $window = 0
    $clock = [Diagnostics.Stopwatch]::StartNew()
    $studio = [Diagnostics.Process]::Start($start)
    try {
        do {
            Start-Sleep -Milliseconds 50
            $studio.Refresh()
            if ($studio.HasExited -or $clock.ElapsedMilliseconds -gt 45000) { throw "Startup failed for $Label" }
            if (!$window -and $studio.MainWindowHandle -ne 0) { $window = $clock.ElapsedMilliseconds }
            if (!$ready -and $studio.MainWindowTitle -like '*Orbit Project*') { $ready = $clock.ElapsedMilliseconds }
            # Use concurrent samples, never the sum of each process's historical peak.
            [long]$bytes = 0
            [long]$privateBytes = 0
            $count = 0
            foreach ($proc in [Diagnostics.Process]::GetProcessesByName('Bloodroid Studio')) {
                try {
                    $resident = $proc.WorkingSet64
                    $privateBytes += $proc.PrivateMemorySize64
                    $bytes += $resident
                    $count++
                } catch [InvalidOperationException] {
                    # A transient child can exit between enumeration and sampling.
                    if (!$proc.HasExited) { throw }
                } finally { $proc.Dispose() }
            }
            $peak = [math]::Max([long]$peak, $bytes)
            if ($ready -and $clock.ElapsedMilliseconds -ge $ready + 3000) {
                if ($count -lt 3) { throw 'Incomplete idle Electron process sample' }
                $idle += $bytes
                $privateIdle += $privateBytes
            }
        } until ($ready -and $clock.ElapsedMilliseconds -ge $ready + 4000)
        if (!$window -or $idle.Count -lt 5) { throw 'Insufficient startup or memory observations' }
        if (!$studio.CloseMainWindow() -or !$studio.WaitForExit(20000) -or $studio.ExitCode -ne 0) {
            throw 'Packaged Studio did not exit cleanly'
        }
        $sample = [pscustomobject]@{
            pair = $Pair; build = $Label; windowMs = $window; startupMs = $ready
            idleKiB = [math]::Round((Get-Median $idle) / 1KB)
            privateIdleKiB = [math]::Round((Get-Median $privateIdle) / 1KB)
            peakKiB = [math]::Round($peak / 1KB)
        }
        Write-Host "Studio launch $($sample | ConvertTo-Json -Compress)"
        return $sample
    } finally {
        if (!$studio.HasExited) { $studio.Kill($true); $studio.WaitForExit() }
        $studio.Dispose()
    }
}

# Separate the first use of each executable from repeated fresh-profile
# launches. Reverse the order each pair to balance drift on a hosted VM.
$packages = @{ reference = "$reference/Portable Studio"; current = $Current }
$results = @()
foreach ($pair in 0..8) {
    $order = if ($ReferenceFirst -xor ($pair % 2)) { 'reference','current' } else { 'current','reference' }
    foreach ($label in $order) {
        $sample = Measure-StudioLaunch $packages[$label] $label $pair
        if ($pair) { $results += $sample }
    }
}
foreach ($label in 'reference','current') {
    $rows = @($results | Where-Object build -eq $label)
    $medians = [ordered]@{ build = $label; launches = $rows.Count }
    foreach ($metric in 'windowMs','startupMs','idleKiB','peakKiB','privateIdleKiB') {
        $medians[$metric] = Get-Median $rows.$metric
    }
    Write-Host "Studio medians $($medians | ConvertTo-Json -Compress)"
}
