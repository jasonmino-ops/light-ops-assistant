# Transaction creation and task readback. Loaded only by the privileged setup entry.
function New-SshTransaction($Context,[string]$KeyPath,[string]$Profile) {
    $tx=Join-Path $script:root ('tx-'+[guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $tx | Out-Null;Protect-Path $tx -Directory
    $recovery=Join-Path $tx 'recovery.ps1'
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'RemoteOps.Recovery.ps1') -Destination $recovery
    Protect-Path $recovery
    $files=@();$index=0
    foreach ($path in @($Context.Config,$KeyPath)) {
        Assert-NoReparse $path
        $exists=Test-Path -LiteralPath $path -PathType Leaf
        $item=[ordered]@{Path=$path;Existed=$exists;Backup=$null;SHA256=$null;SDDL=$null}
        if ($exists) {
            $item.Backup='file-'+$index+'.bin';$index++
            Copy-Item -LiteralPath $path -Destination (Join-Path $tx $item.Backup)
            Protect-Path (Join-Path $tx $item.Backup)
            $item.SHA256=(Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash
            $item.SDDL=(Get-Acl -LiteralPath $path).Sddl
        };$files+=,[pscustomobject]$item
    }
    $s=[ordered]@{SchemaVersion=2;Transaction=(Split-Path -Leaf $tx);Computer=$env:COMPUTERNAME;
        MachineUUID=(Get-CimInstance Win32_ComputerSystemProduct).UUID;Profile=$Profile;
        DeadlineUTC=[DateTime]::UtcNow.AddMinutes(15).ToString('o');TaskName=('EShop-RemoteOps-V2-'+(Split-Path -Leaf $tx));
        RecoverySHA256=(Get-FileHash -LiteralPath $recovery -Algorithm SHA256).Hash;
        Service=@{PathName=$Context.Service.PathName;StartMode=$Context.Service.StartMode;State=$Context.Service.State};Files=$files}
    Write-SafeText (Join-Path $tx 'snapshot.json') ($s | ConvertTo-Json -Depth 8)
    Write-SafeText (Join-Path $tx 'snapshot.sha256') (Get-FileHash -LiteralPath (Join-Path $tx 'snapshot.json') -Algorithm SHA256).Hash
    try {
    $powershell=Join-Path $env:WINDIR 'System32\WindowsPowerShell\v1.0\powershell.exe'
    $settings=New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit (New-TimeSpan -Minutes 3)
    $principal=New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
    $readyName=$s.TaskName+'-Ready'
    $args='-NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "'+$recovery+'" -Transaction "'+$tx+'" -Mode Ready'
    try {
        $action=New-ScheduledTaskAction -Execute $powershell -Argument $args
        Register-ScheduledTask -TaskName $readyName -Action $action -Settings $settings -Principal $principal | Out-Null
        $registered=Get-ScheduledTask -TaskName $readyName -ErrorAction Stop
        if ($registered.Principal.UserId -notin @('SYSTEM','S-1-5-18') -or $registered.Actions.Arguments -cne $args) { throw 'Readiness task registration mismatch' }
        Start-ScheduledTask -TaskName $readyName
        $deadline=[DateTime]::UtcNow.AddSeconds(45);$ready=Join-Path $tx 'ready.json'
        while (-not (Test-Path -LiteralPath $ready) -and [DateTime]::UtcNow -lt $deadline) { Start-Sleep -Milliseconds 250 }
        if (-not (Test-Path -LiteralPath $ready)) { throw 'SYSTEM readiness timed out; no SSH changes attempted' }
        $check=Read-StrictText $ready | ConvertFrom-Json
        if ($check.Status -ne 'SYSTEM_READY' -or $check.SID -ne 'S-1-5-18' -or $check.Transaction -cne $s.Transaction) { throw 'SYSTEM readiness evidence mismatch' }
    } finally { Unregister-ScheduledTask -TaskName $readyName -Confirm:$false -ErrorAction SilentlyContinue }
    $args=$args.Replace('-Mode Ready','-Mode Deadline')
    $action=New-ScheduledTaskAction -Execute $powershell -Argument $args
    $trigger=New-ScheduledTaskTrigger -Once -At ([DateTime]::Parse($s.DeadlineUTC).ToLocalTime())
    Register-ScheduledTask -TaskName $s.TaskName -Action $action -Trigger $trigger -Settings $settings -Principal $principal | Out-Null
    $registered=Get-ScheduledTask -TaskName $s.TaskName -ErrorAction Stop
    if ($registered.Principal.UserId -notin @('SYSTEM','S-1-5-18') -or $registered.Actions.Arguments -cne $args -or $registered.State -eq 'Disabled') { throw 'Rollback task registration mismatch' }
    Write-SafeText (Join-Path $script:root 'pending.json') (@{Transaction=$s.Transaction;DeadlineUTC=$s.DeadlineUTC;State='ARMED'} | ConvertTo-Json)
    return $tx
    } catch {
        $failure=$_.Exception.Message
        foreach ($name in @($s.TaskName,($s.TaskName+'-Ready'))) {
            try {
                if (Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue) { Unregister-ScheduledTask -TaskName $name -Confirm:$false -ErrorAction Stop }
            } catch { throw 'ARM_CLEANUP_FAILED: inspect local Task Scheduler before retry; SSH files were not changed' }
        }
        throw $failure
    }

}
function Cancel-UnchangedTransaction([string]$Transaction) {
    Assert-NoReparse $Transaction;Assert-TrustedRoot $Transaction
    $s=Read-StrictText (Join-Path $Transaction 'snapshot.json') | ConvertFrom-Json
    if ($s.Transaction -cne (Split-Path -Leaf $Transaction) -or $s.Computer -ine $env:COMPUTERNAME -or $s.MachineUUID -ine (Get-CimInstance Win32_ComputerSystemProduct).UUID) { throw 'Cancellation target mismatch' }
    Write-SafeText (Join-Path $Transaction 'cancelled.json') (@{Transaction=$s.Transaction;Status='CANCELLED_UNCHANGED'} | ConvertTo-Json)
    Unregister-ScheduledTask -TaskName $s.TaskName -Confirm:$false -ErrorAction Stop
    Write-SafeText (Join-Path $script:root 'pending.json') (@{Transaction=$s.Transaction;State='ABORTED_UNCHANGED'} | ConvertTo-Json)
}
function Invoke-SshRollback([string]$Transaction) {
    $p=Join-Path $env:WINDIR 'System32\WindowsPowerShell\v1.0\powershell.exe'
    & $p -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File (Join-Path $Transaction 'recovery.ps1') -Transaction $Transaction -Mode Rollback
    if ($LASTEXITCODE -ne 0) { throw 'ROLLBACK_FAILED: use local AnyDesk/console; backup and scheduled retry retained' }
}
function Complete-SshTransaction([string]$TransactionID) {
    if ($TransactionID -notmatch '^tx-[a-f0-9]{32}$') { throw 'Invalid transaction ID' }
    $tx=Join-Path $script:root $TransactionID
    Assert-NoReparse $tx;Assert-TrustedRoot $tx
    $mutex=New-Object Threading.Mutex($false,'Global\EShopRemoteOpsV2Transaction');$locked=$false
    try {
        $locked=$mutex.WaitOne(10000);if (-not $locked) { throw 'Transaction busy' }
        $snapshot=Join-Path $tx 'snapshot.json';$checksum=Join-Path $tx 'snapshot.sha256'
        Assert-NoReparse $snapshot;Assert-NoReparse $checksum;Assert-TrustedRoot $snapshot;Assert-TrustedRoot $checksum
        if ((Get-FileHash -LiteralPath $snapshot -Algorithm SHA256).Hash -cne (Read-StrictText $checksum).Trim()) { throw 'Transaction snapshot checksum mismatch' }
        $s=Read-StrictText $snapshot | ConvertFrom-Json
        if ($s.SchemaVersion -ne 2 -or $s.TaskName -cne ('EShop-RemoteOps-V2-'+$TransactionID)) { throw 'Transaction/task schema mismatch' }
        if ($s.Transaction -cne $TransactionID -or $s.Computer -ine $env:COMPUTERNAME -or $s.MachineUUID -ine (Get-CimInstance Win32_ComputerSystemProduct).UUID) { throw 'Commit target mismatch' }
        if (Test-Path -LiteralPath (Join-Path $tx 'rolled-back.json')) { throw 'Transaction already rolled back; rerun Repair locally' }
        if (Test-Path -LiteralPath (Join-Path $tx 'committed.json')) {
            if (Get-ScheduledTask -TaskName $s.TaskName -ErrorAction SilentlyContinue) { Unregister-ScheduledTask -TaskName $s.TaskName -Confirm:$false -ErrorAction Stop }
            return @{Status='REMOTE_SSH_CONFIRMED';Transaction=$TransactionID;FIELD='PENDING'}
        }
        if ([DateTime]::UtcNow -ge [DateTime]::Parse($s.DeadlineUTC).ToUniversalTime()) { throw 'Acceptance deadline expired; recovery required' }
        # This branch must be invoked through a new authenticated SSH session from the approved manager.
        $parts=@($env:SSH_CONNECTION -split '\s+')
        if ($parts.Count -ne 4 -or $parts[0] -ne '100.90.209.71' -or $parts[3] -ne '22') { throw 'Remote confirmation must come from the approved manager SSH session' }
        $local=Read-StrictText (Join-Path $tx 'local-pass.json') | ConvertFrom-Json
        if ($local.Transaction -cne $TransactionID -or $local.IP -ne $parts[2]) { throw 'Local/remote evidence target mismatch' }
        foreach ($f in @($local.FileHashes)) {
            Assert-NoReparse $f.Path
            if ((Get-FileHash -LiteralPath $f.Path -Algorithm SHA256).Hash -cne $f.SHA256 -or (Get-Acl -LiteralPath $f.Path).Sddl -cne $f.SDDL) { throw 'Candidate file/ACL drift; cannot commit' }
        }
        $ctx=Get-SshContext
        if ($ctx.Service.PathName -cne $s.Service.PathName) { throw 'SSH service command changed' }
        if ([Security.Principal.WindowsIdentity]::GetCurrent().Name.Split('\')[-1].ToLowerInvariant() -cne $local.User) { throw 'Authenticated SSH user differs from transaction' }
        if ($ctx.Service.State -ne 'Running' -or $ctx.Service.StartMode -ne 'Auto') { throw 'SSH service drift' }
        $null=Assert-SecureEffective (Get-EffectiveSsh $ctx $ctx.Config $local.User $local.IP)
        $plan=ConvertTo-PolicyPlan (Read-StrictText (Join-Path $tx 'plan.json') | ConvertFrom-Json)
        Assert-FirewallPlan $plan
        if ((Assert-AnyDesk) -ne $local.AnyDeskPID) { throw 'AnyDesk changed; manual continuity review required' }
        $tsState=Get-TSStatus
        if ($tsState.BackendState -ne 'Running' -or -not $tsState.Self.Online -or @($tsState.TailscaleIPs) -notcontains $local.IP) { throw 'Tailscale continuity mismatch' }
        Write-SafeText (Join-Path $tx 'committed.json') (@{Transaction=$TransactionID;Status='REMOTE_SSH_CONFIRMED';UTC=[DateTime]::UtcNow.ToString('o');Computer=$env:COMPUTERNAME} | ConvertTo-Json)
        Unregister-ScheduledTask -TaskName $s.TaskName -Confirm:$false -ErrorAction Stop
        Write-SafeText (Join-Path $script:root 'pending.json') (@{Transaction=$TransactionID;State='COMMITTED';FIELD='PENDING'} | ConvertTo-Json)
        return @{Status='REMOTE_SSH_CONFIRMED';Transaction=$TransactionID;FIELD='PENDING'}
    } finally { if ($locked) { $mutex.ReleaseMutex() };$mutex.Dispose() }
}
