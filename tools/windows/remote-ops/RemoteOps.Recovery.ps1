#Requires -Version 5.1
# One-shot SYSTEM recovery. No imports from user-writable locations. No host private keys copied.
[CmdletBinding()]
param([Parameter(Mandatory=$true)][string]$Transaction,[ValidateSet('Ready','Deadline','Rollback')][string]$Mode='Deadline')
Set-StrictMode -Version Latest
$ErrorActionPreference='Stop'
function Assert-Protected([string]$Path) {
    $p=$Path
    while ($p) {
        if ((Get-Item -LiteralPath $p -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Linked recovery path refused' }
        $parent=Split-Path -Parent $p; if ($parent -eq $p) { break };$p=$parent
    }
    $a=Get-Acl -LiteralPath $Path
    if (-not $a.AreAccessRulesProtected -or $a.GetOwner([Security.Principal.SecurityIdentifier]).Value -notin @('S-1-5-18','S-1-5-32-544')) { throw 'Untrusted recovery owner/inheritance' }
    $rules=@($a.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier]))
    if ($rules.Count -ne 2) { throw 'Unexpected recovery ACL' }
    foreach ($r in $rules) {
        if ($r.IdentityReference.Value -notin @('S-1-5-18','S-1-5-32-544') -or $r.AccessControlType -ne 'Allow' -or $r.FileSystemRights -ne 'FullControl' -or $r.IsInherited) { throw 'Untrusted recovery ACL entry' }
    }
}
function Save-Outcome([string]$Name,$Value) {
    $path=Join-Path $Transaction $Name
    # Directory inheritance grants Admin/SYSTEM only. Writes are atomic against interruption.
    $tmp=Join-Path $Transaction ([guid]::NewGuid().ToString('N')+'.tmp')
    [IO.File]::WriteAllText($tmp,($Value | ConvertTo-Json -Depth 8),(New-Object Text.UTF8Encoding($false)))
    Move-Item -LiteralPath $tmp -Destination $path -Force
}
function Restore-SshSnapshot($s,[string]$Transaction) {
    Stop-Service sshd -Force -ErrorAction Stop
    foreach ($f in @($s.Files)) {
        if ($f.Existed) {
            [IO.File]::WriteAllBytes($f.Path,[IO.File]::ReadAllBytes((Join-Path $Transaction $f.Backup)))
            $acl=New-Object Security.AccessControl.FileSecurity
            $acl.SetSecurityDescriptorSddlForm($f.SDDL)
            Set-Acl -LiteralPath $f.Path -AclObject $acl
            if ((Get-FileHash -LiteralPath $f.Path -Algorithm SHA256).Hash -cne $f.SHA256 -or (Get-Acl -LiteralPath $f.Path).Sddl -cne $f.SDDL) { throw 'Restore verification failed' }
        } elseif (Test-Path -LiteralPath $f.Path) { Remove-Item -LiteralPath $f.Path -Force }
    }
    $startup=switch ($s.Service.StartMode) { 'Auto' {'Automatic'}; 'Manual' {'Manual'}; 'Disabled' {'Disabled'};default {throw 'Unknown original startup mode'} }
    if ($s.Service.State -eq 'Running') {
        Set-Service sshd -StartupType Manual
        Start-Service sshd
        (Get-Service sshd).WaitForStatus('Running',[TimeSpan]::FromSeconds(30))
    }
    Set-Service sshd -StartupType $startup
}
$mutex=New-Object Threading.Mutex($false,'Global\EShopRemoteOpsV2Transaction')
$locked=$false
try {
    $locked=$mutex.WaitOne(60000)
    if (-not $locked) { throw 'Recovery transaction busy' }
    $expectedRoot=Join-Path $env:ProgramData 'EShop-RemoteOps'
    if ($Transaction -notmatch '\\tx-[a-f0-9]{32}$' -or (Split-Path -Parent $Transaction) -ine $expectedRoot) { throw 'Unexpected recovery transaction path' }
    Assert-Protected $expectedRoot;Assert-Protected $Transaction
    $snapshotFile=Join-Path $Transaction 'snapshot.json'; Assert-Protected $snapshotFile
    $hashFile=Join-Path $Transaction 'snapshot.sha256';Assert-Protected $hashFile
    if ((Get-FileHash -LiteralPath $snapshotFile -Algorithm SHA256).Hash -cne ([IO.File]::ReadAllText($hashFile).Trim())) { throw 'Snapshot checksum mismatch' }
    $s=[IO.File]::ReadAllText($snapshotFile) | ConvertFrom-Json
    if ($s.SchemaVersion -ne 2 -or $s.Transaction -cne (Split-Path -Leaf $Transaction) -or $s.Computer -ine $env:COMPUTERNAME -or $s.MachineUUID -ine (Get-CimInstance Win32_ComputerSystemProduct).UUID) { throw 'Recovery target/schema mismatch' }
    if ((Get-FileHash -LiteralPath $PSCommandPath -Algorithm SHA256).Hash -cne $s.RecoverySHA256) { throw 'Recovery script integrity mismatch' }
    foreach ($f in @($s.Files)) {
        $allowed=@((Join-Path $env:ProgramData 'ssh\sshd_config'),(Join-Path $expectedRoot 'sshd_config'),(Join-Path $expectedRoot 'authorized_keys'),(Join-Path $env:ProgramData 'ssh\administrators_authorized_keys'),(Join-Path $s.Profile '.ssh\authorized_keys'))
        if ($f.Path -notin $allowed) { throw 'Recovery file outside scope' }
        $p=$f.Path
        while ($p) {
            if ((Test-Path -LiteralPath $p) -and ((Get-Item -LiteralPath $p -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Linked restore target' }
            $parent=Split-Path -Parent $p;if ($parent -eq $p) { break };$p=$parent
        }
        if ($f.Existed) {
            if ($f.Backup -notmatch '^file-[0-9]+\.bin$') { throw 'Unsafe backup name' }
            $b=Join-Path $Transaction $f.Backup; Assert-Protected $b
            if ((Get-FileHash -LiteralPath $b -Algorithm SHA256).Hash -cne $f.SHA256) { throw 'Backup integrity mismatch' }
        }
    }
    $svc=Get-CimInstance Win32_Service -Filter "Name='sshd'"
    if (-not $svc -or $svc.PathName -cne $s.Service.PathName) { throw 'SSH service ownership changed; preserve and stop' }
    if ($Mode -eq 'Ready') {
        if ([Security.Principal.WindowsIdentity]::GetCurrent().User.Value -ne 'S-1-5-18') { throw 'Readiness must execute as SYSTEM' }
        Save-Outcome 'ready.json' @{Transaction=$s.Transaction;Status='SYSTEM_READY';UTC=[DateTime]::UtcNow.ToString('o');SID='S-1-5-18'}
        exit 0
    }
    if (Test-Path -LiteralPath (Join-Path $Transaction 'cancelled.json')) {
        $cancel=[IO.File]::ReadAllText((Join-Path $Transaction 'cancelled.json')) | ConvertFrom-Json
        if ($cancel.Transaction -cne $s.Transaction -or $cancel.Status -cne 'CANCELLED_UNCHANGED') { throw 'Ambiguous cancellation marker' }
        exit 0
    }
    if (Test-Path -LiteralPath (Join-Path $Transaction 'committed.json')) {
        $commit=[IO.File]::ReadAllText((Join-Path $Transaction 'committed.json')) | ConvertFrom-Json
        if ($commit.Transaction -cne $s.Transaction -or $commit.Status -cne 'REMOTE_SSH_CONFIRMED') { throw 'Ambiguous commit marker; preserve and inspect locally' }
        exit 0
    }
    if (Test-Path -LiteralPath (Join-Path $Transaction 'rolled-back.json')) { exit 0 }
    if ($Mode -eq 'Deadline' -and [DateTime]::UtcNow -lt [DateTime]::Parse($s.DeadlineUTC).ToUniversalTime()) { throw 'Deadline has not arrived' }
    Restore-SshSnapshot $s $Transaction
    # Deliberately retain independently enforced source/destination/peer blocks.
    # Never reopen LAN/other peers or re-enable the historical unconditional SetupLock.
    Save-Outcome 'rolled-back.json' @{Transaction=$s.Transaction;Status='SSH_RESTORED_SECURITY_ENVELOPE_RETAINED';UTC=[DateTime]::UtcNow.ToString('o')}
    Unregister-ScheduledTask -TaskName $s.TaskName -Confirm:$false -ErrorAction Stop
    exit 0
} catch {
    # Do not claim recovery if restoration/startup/integrity failed. Keep task for retries.
    Write-Error ('RECOVERY_FAILED: '+$_.Exception.Message) -ErrorAction Continue
    exit 1
} finally { if ($locked) { $mutex.ReleaseMutex() };$mutex.Dispose() }
