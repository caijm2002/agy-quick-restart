# Bootstrap in the sidecar, then watch the one desktop process outside its job.
param(
    [Parameter(Mandatory)][ValidateRange(1, 65535)][int]$Port,
    [Parameter(Mandatory)][string]$StateDir,
    [Parameter(Mandatory)][ValidateRange(100, 120000)][int]$TimeoutMs,
    [switch]$Watch
)
$ErrorActionPreference = 'Stop'

function Start-AgyWatcher {
    $command = '"{0}\powershell.exe" -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "{1}" -Watch -Port {2} -StateDir "{3}" -TimeoutMs {4}' -f $PSHOME, $PSCommandPath, $Port, $StateDir, $TimeoutMs
    $result = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = $command }
    if ($null -eq $result -or $result.ReturnValue -ne 0 -or $result.ProcessId -le 1) {
        throw "Cannot start restart helper (WMI result $($result.ReturnValue))"
    }
    return $result.ProcessId
}

function Get-AgyTarget {
    $owners = @(Get-NetTCPConnection -State Listen -LocalAddress '127.0.0.1' -LocalPort $Port |
        Select-Object -ExpandProperty OwningProcess -Unique)
    if ($owners.Count -ne 1) { throw 'Cannot identify the Antigravity window' }
    $app = Get-Process -Id $owners[0]
    # Pin a handle to the original instance, even if the PID is later reused.
    $null = $app.Handle
    if ($app.ProcessName -ine 'Antigravity' -or $app.SessionId -ne (Get-Process -Id $PID).SessionId) {
        throw 'Unexpected application or desktop session'
    }
    $exe = $app.Path
    if (-not $exe -or -not (Test-Path -LiteralPath $exe -PathType Leaf)) { throw 'Antigravity executable missing' }
    $info = Get-CimInstance Win32_Process -Filter "ProcessId=$($app.Id)"
    $flags = [regex]::Matches($info.CommandLine, '(?:^|\s)"?(--remote-debugging-port=(\d+))"?(?=\s|$)')
    if ($flags.Count -ne 1 -or $flags[0].Groups[2].Value -notin @('0', [string]$Port) -or $app.HasExited) {
        throw 'Cannot verify the original Antigravity launch arguments'
    }
    return @{ Process = $app; Exe = $exe; Argument = $flags[0].Groups[1].Value }
}

function Start-AgyApplication($Target) {
    $env:ELECTRON_RUN_AS_NODE = $null
    $link = Join-Path ([Environment]::GetFolderPath('Programs')) 'Antigravity.lnk'
    if (Test-Path -LiteralPath $link -PathType Leaf) {
        try {
            $shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($link)
            if ($shortcut.TargetPath -ieq $Target.Exe -and $shortcut.Arguments.Trim() -ceq $Target.Argument) {
                Start-Process -FilePath 'explorer.exe' -ArgumentList ('"{0}"' -f $link) -ErrorAction Stop
                return
            }
        } catch {
            # A missing or stale shortcut must not override the verified target.
        }
    }
    Start-Process -FilePath $Target.Exe -ArgumentList $Target.Argument -WorkingDirectory ([IO.Path]::GetDirectoryName($Target.Exe)) -ErrorAction Stop
}

if (-not $Watch) {
    Start-AgyWatcher
    return
}

$ready = Join-Path $StateDir "ready-$PID"
$armed = Join-Path $StateDir 'armed'
try {
    $target = Get-AgyTarget
    [IO.File]::WriteAllText($ready, '')
} catch {
    if ([IO.Directory]::Exists($StateDir)) {
        [IO.File]::WriteAllText((Join-Path $StateDir 'failed'), $_.Exception.Message)
    }
    exit 1
}

try {
    if ($target.Process.WaitForExit($TimeoutMs) -and [IO.File]::Exists($armed)) {
        Start-AgyApplication $target
    }
} catch {
    $userHome = [Environment]::GetFolderPath('UserProfile')
    if (-not $userHome) { $userHome = $HOME }
    $logDir = Join-Path $userHome '.gemini\antigravity\sidecar_data\agy-quick-restart\restart_btn\logs'
    $null = [IO.Directory]::CreateDirectory($logDir)
    Add-Content -LiteralPath (Join-Path $logDir 'relaunch.log') -Encoding UTF8 -Value "$(Get-Date -Format o) $($_.Exception.Message)"
} finally {
    $target.Process.Dispose()
    [IO.File]::Delete($armed)
    [IO.File]::Delete($ready)
    if ([IO.Directory]::Exists($StateDir)) { [IO.Directory]::Delete($StateDir) }
}
