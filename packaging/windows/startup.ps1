# Invoked by portable.ps1 after staging the candidate. No prebuilt workers.
param([string]$Work, [string]$Root, [string]$Current, [switch]$CompareStartup, [switch]$ReferenceFirst, [switch]$CompareRenderer)
$ErrorActionPreference = 'Stop'
# PowerShell interop only, never staged. PROCESS_MEMORY_COUNTERS_EX2 separates
# private resident bytes from the private commit charge, which includes paged data.
Add-Type -Name StudioCounters -Namespace Probe -MemberDefinition @'
    [StructLayout(LayoutKind.Sequential)]
    public struct Counters {
        public uint Size, Faults;
        public ulong PeakWS, WS, PeakPaged, Paged, PeakNonPaged, NonPaged;
        public ulong Pagefile, PeakPagefile, PrivateCommit, PrivateWS, SharedCommit;
    }
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern Microsoft.Win32.SafeHandles.SafeProcessHandle OpenProcess(uint access, bool inherit, int id);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern bool K32GetProcessMemoryInfo(Microsoft.Win32.SafeHandles.SafeProcessHandle handle,
        ref Counters counters, uint size);
    public static Counters Read(int id) {
        using (var handle = OpenProcess(0x1000, false, id)) { // PROCESS_QUERY_LIMITED_INFORMATION
            var counters = new Counters { Size = (uint)Marshal.SizeOf<Counters>() };
            if (handle.IsInvalid || !K32GetProcessMemoryInfo(handle, ref counters, counters.Size))
                throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
            return counters;
        }
    }
'@
if (![Probe.StudioCounters]::Read($PID).PrivateWS) { throw 'Private working set counters unavailable' }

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
    $privateResident = @()
    $nonPrivateResident = @()
    $peakPrivate = 0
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
            [long]$privateWS = 0
            $count = 0
            foreach ($proc in [Diagnostics.Process]::GetProcessesByName('Bloodroid Studio')) {
                try {
                    $sample = [Probe.StudioCounters]::Read($proc.Id)
                    $privateBytes += $sample.PrivateCommit
                    $privateWS += $sample.PrivateWS
                    $bytes += $sample.WS
                    $count++
                } catch {
                    # A transient child can exit between enumeration and sampling.
                    if (!$proc.HasExited) { throw }
                } finally { $proc.Dispose() }
            }
            if ($bytes -gt $peak) {
                $peak = $bytes
                $peakPrivate = $privateWS
            }
            if ($ready -and $clock.ElapsedMilliseconds -ge $ready + 3000) {
                if ($count -lt 3) { throw 'Incomplete idle Electron process sample' }
                $idle += $bytes
                $privateIdle += $privateBytes
                $privateResident += $privateWS
                $nonPrivateResident += ($bytes - $privateWS)
            }
        } until ($ready -and $clock.ElapsedMilliseconds -ge $ready + 4000)
        if (!$window -or $idle.Count -lt 5) { throw 'Insufficient startup or memory observations' }
        # Attribute a final snapshot to Electron roles outside the timing loop.
        $roles = @{}
        foreach ($child in Get-CimInstance Win32_Process -Filter "Name='Bloodroid Studio.exe'") {
            $role = if ($child.ProcessId -eq $studio.Id) { 'browser' }
                elseif ($child.CommandLine -match '--type=([a-z-]+)') { $Matches[1] } else { 'other' }
            $roles[$role] += [Probe.StudioCounters]::Read($child.ProcessId).PrivateWS / 1KB
        }
        if (!$roles.browser -or !$roles.renderer) { throw 'Incomplete process attribution' }
        if (!$studio.CloseMainWindow() -or !$studio.WaitForExit(20000) -or $studio.ExitCode -ne 0) {
            throw 'Packaged Studio did not exit cleanly'
        }
        $sample = [pscustomobject]@{
            pair = $Pair; build = $Label; windowMs = $window; startupMs = $ready
            idleKiB = [math]::Round((Get-Median $idle) / 1KB)
            privateIdleKiB = [math]::Round((Get-Median $privateIdle) / 1KB)
            privateResidentKiB = [math]::Round((Get-Median $privateResident) / 1KB)
            otherResidentKiB = [math]::Round((Get-Median $nonPrivateResident) / 1KB)
            rolesKiB = $roles
            rendererKiB = $roles.renderer
            privateAtPeakKiB = [math]::Round($peakPrivate / 1KB)
            peakKiB = [math]::Round($peak / 1KB)
        }
        Write-Host "Studio launch $($sample | ConvertTo-Json -Compress)"
        return $sample
    } finally {
        if (!$studio.HasExited) { $studio.Kill($true); $studio.WaitForExit() }
        $studio.Dispose()
    }
}

# Integration CI measures only the installed candidate. Fetch historical
# sources solely for an explicitly requested comparison.
if (!$CompareStartup -and !$CompareRenderer) {
    foreach ($round in 0..3) {
        $null = Measure-StudioLaunch $Current 'current' $round
    }
    return
}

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

if ($CompareRenderer) {
    & "$PSScriptRoot/renderer.ps1" -Work $Work -Root $Root -Current $Current -Repo $repo -Origin $origin
    return
}

Build-StudioWorkers "$Work/toolchain/bin/blood.exe" "$repo/native" "$repo/packaging/windows" $reference "$reference/src"
$previous = $env:NODE_PATH
try {
    # Both versions use the runtime from the same clean npm install.
    $env:NODE_PATH = (Resolve-Path "$PSScriptRoot/../../node_modules").Path
    Expand-StudioPackage "$repo/packaging/windows" $reference $reference
} finally {
    $env:NODE_PATH = $previous
}

# Isolate the compiler setting from the source changes since the reference.
$control = Join-Path $Work 'control'
Write-Host 'Control: current sources, default compiler optimization'
Build-StudioWorkers "$Work/toolchain/bin/blood.exe" "$PSScriptRoot/../../native" $PSScriptRoot $control "$control/src"
Expand-StudioPackage $PSScriptRoot $control $control

$packages = @{
    reference = "$reference/Portable Studio"
    control = "$control/Portable Studio"
    current = $Current
}
foreach ($label in $packages.Keys) {
    foreach ($worker in 'builder','model') {
        $file = [IO.File]::OpenRead("$($packages[$label])/resources/app/build/$worker.exe")
        try {
            $reader = [Reflection.PortableExecutable.PEReader]::new($file)
            try {
                $sections = [ordered]@{}
                foreach ($section in $reader.PEHeaders.SectionHeaders) {
                    $sections[$section.Name] = $section.SizeOfRawData
                }
                Write-Host "PE bytes $label $worker $($sections | ConvertTo-Json -Compress)"
            } finally { $reader.Dispose() }
        } finally { $file.Dispose() }
    }
}

# Discard one primer per build. Rotate the control, and reverse the order
# every other round so each pair runs in both orders equally often.
$results = @()
foreach ($pair in 0..8) {
    $schedule = @('current','reference','control')
    if ($pair -in 1,2,7,8) { $schedule = @('current','control','reference') }
    if ($pair -in 5,6) { $schedule = @('control','current','reference') }
    if (!$pair -and $ReferenceFirst) { $schedule = @('control','current','reference') }
    if ($ReferenceFirst -xor ($pair % 2)) { [array]::Reverse($schedule) }
    foreach ($label in $schedule) {
        $sample = Measure-StudioLaunch $packages[$label] $label $pair
        if ($pair) { $results += $sample }
    }
}
foreach ($label in 'reference','control','current') {
    $rows = @($results | Where-Object build -eq $label)
    $medians = [ordered]@{ build = $label; launches = $rows.Count }
    foreach ($metric in 'windowMs','startupMs','idleKiB','peakKiB','privateIdleKiB',
                        'privateResidentKiB','otherResidentKiB','privateAtPeakKiB') {
        $medians[$metric] = Get-Median $rows.$metric
    }
    Write-Host "Studio medians $($medians | ConvertTo-Json -Compress)"
}
