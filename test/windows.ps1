# Stub Windows services in this test scope. No processes or shortcuts are launched.
$ErrorActionPreference = 'Stop'
$script:creation = @{ ReturnValue = 0; ProcessId = 1234 }
function Invoke-CimMethod { return $script:creation }
function Start-Process {
    param($FilePath, $ArgumentList, $WorkingDirectory, $ErrorAction)
    return @{ Path = $FilePath; Argument = $ArgumentList }
}

$helper = Join-Path $PSScriptRoot '..\sidecars\restart_btn\relaunch.ps1'
$started = . $helper -Port 9222 -StateDir $PSScriptRoot -TimeoutMs 20000
if ($started -ne 1234) { throw 'Bootstrap did not return the helper PID' }
foreach ($failure in @(@{ ReturnValue = 9; ProcessId = 1234 }, @{ ReturnValue = 0; ProcessId = 0 }, $null)) {
    $script:creation = $failure
    $rejected = $false
    try { Start-AgyWatcher } catch { $rejected = $_.Exception.Message -like 'Cannot start restart helper*' }
    if (-not $rejected) { throw 'Accepted an invalid WMI result' }
}

function Get-NetTCPConnection { return [pscustomobject]@{ OwningProcess = 5678 } }
function Get-Process {
    param($Id)
    return [pscustomobject]@{
        Id = $Id; Handle = 1; ProcessName = 'Antigravity'; SessionId = 1
        Path = 'C:\Test Programs\Antigravity.exe'; HasExited = $false
    }
}
function Get-CimInstance { return @{ CommandLine = '"C:\Test Programs\Antigravity.exe" --remote-debugging-port=9222' } }
function Test-Path { return $script:exists }
$script:exists = $false
$missing = $false
try { Get-AgyTarget } catch {
    if ($_.Exception.Message -ne 'Antigravity executable missing') { throw }
    $missing = $true
}
if (-not $missing) { throw 'Accepted a missing application' }

$script:exists = $true
$target = Get-AgyTarget
if ($target.Argument -ne '--remote-debugging-port=9222') { throw 'Lost original debug argument' }
function New-Object {
    $shell = [pscustomobject]@{}
    Add-Member -InputObject $shell -MemberType ScriptMethod -Name CreateShortcut -Value { return $script:shortcut }
    return $shell
}
foreach ($link in @(
    @{ TargetPath = $target.Exe; Arguments = '--remote-debugging-port=0' },
    @{ TargetPath = 'C:\Other\Antigravity.exe'; Arguments = $target.Argument },
    @{ TargetPath = $target.Exe; Arguments = "$($target.Argument) --other-setting" }
)) {
    $script:shortcut = $link
    $launch = Start-AgyApplication $target
    if ($launch.Path -ne $target.Exe -or $launch.Argument -ne $target.Argument) {
        throw 'A mismatched shortcut changed the launch'
    }
}
$script:shortcut = @{ TargetPath = $target.Exe; Arguments = $target.Argument }
if ((Start-AgyApplication $target).Path -ne 'explorer.exe') { throw 'Matching shortcut was ignored' }
