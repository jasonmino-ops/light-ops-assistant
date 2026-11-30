#Requires -Version 5.1
[CmdletBinding()]
param([ValidateSet('Install','Repair','Diagnose')][string]$Mode='Install',
    [switch]$ConfirmRemote,[string]$Transaction,[ValidateRange(5,600)][int]$LoginTimeoutSeconds=600)
Set-StrictMode -Version Latest
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
$utf8=New-Object Text.UTF8Encoding($false)
[Console]::OutputEncoding=$utf8;$OutputEncoding=$utf8
. (Join-Path $PSScriptRoot 'RemoteOps.Core.ps1')
. (Join-Path $PSScriptRoot 'RemoteOps.Windows.ps1')
. (Join-Path $PSScriptRoot 'RemoteOps.Transaction.ps1')
$script:root=Join-Path $env:ProgramData 'EShop-RemoteOps'
$script:ts=Join-Path $env:ProgramFiles 'Tailscale\tailscale.exe'
$script:stage=$null
$tx=$null;$sshChanged=$false;$activationLocked=$false;$setupLocked=$false;$recoveryMutex=$null;$setupMutex=$null
$report=[ordered]@{SchemaVersion=2;Task='ES-REMOTE-SETUP-V2-01';Version='2.0.0-candidate.2';Mode=$Mode;
    Status='FAILED';Stage='PREFLIGHT';RemoteSSH='NOT_TESTED';FIELD='PENDING';TailnetIsolation='HOST_SERVICE_ONLY; Taildrop/peerAPI/TSMP NOT_VERIFIED'}
try {
    $identity=[Security.Principal.WindowsIdentity]::GetCurrent()
    if (-not (New-Object Security.Principal.WindowsPrincipal($identity)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { throw '请双击入口并允许管理员 UAC 授权' }
    if ($Mode -eq 'Diagnose') { Get-LocalReport | ConvertTo-Json -Depth 12;exit 0 }
    if ($env:COMPUTERNAME -ieq 'PC-20260119FZUI') { throw 'Protected V727 target: no mutation permitted' }
    if (-not [Environment]::Is64BitProcess -and [Environment]::Is64BitOperatingSystem) { throw 'Use native 64-bit Windows PowerShell launcher' }
    Assert-NoReparse $script:root
    if (Test-Path -LiteralPath $script:root) { Assert-TrustedRoot $script:root }
    if ($ConfirmRemote) {
        if ($Mode -ne 'Repair') { throw 'Remote confirmation is a Repair action' }
        Complete-SshTransaction $Transaction | ConvertTo-Json -Depth 8;exit 0
    }
    # Activation is local-console-only. Never restart services under an existing SSH session.
    if ($env:SSH_CONNECTION) { throw 'Use local console/AnyDesk Install or Repair; SSH supports confirmation only' }
    $setupMutex=New-Object Threading.Mutex($false,'Global\EShopRemoteOpsSetup')
    $setupLocked=$setupMutex.WaitOne(0)
    if (-not $setupLocked) { throw 'Another setup is running' }
    $context=Get-SshContext
    $anyDeskPID=Assert-AnyDesk
    $user=Get-LocalUser -SID $identity.User
    if (-not $user.Enabled -or [string]$user.PrincipalSource -ne 'Local') { throw 'Use an existing enabled LOCAL administrator account; no account changes attempted' }
    $username=$user.Name.ToLowerInvariant()
    if ($username -cnotmatch '^[a-z0-9_][a-z0-9_.-]{0,19}$') { throw 'Unsupported local username; preserved' }
    $profile=$env:USERPROFILE
    if (-not [IO.Path]::IsPathRooted($profile)) { throw 'Local profile path unavailable' }
    Assert-FirewallBaseline
    if (@(Get-NetTCPConnection -State Established -LocalPort 22 -ErrorAction SilentlyContinue).Count) { throw 'ACTIVE_SSH_SESSION: leave working access intact; retry locally after sessions close' }
    if (-not (Test-Path -LiteralPath $script:root)) { New-Item -ItemType Directory -Path $script:root | Out-Null;Protect-Path $script:root -Directory }
    $pendingPath=Join-Path $script:root 'pending.json'
    if (Test-Path -LiteralPath $pendingPath) {
        $pending=Read-StrictText $pendingPath | ConvertFrom-Json
        if ($pending.State -eq 'ARMED') {
            if ($pending.Transaction -notmatch '^tx-[a-f0-9]{32}$') { throw 'Invalid pending transaction; preserve for review' }
            $oldTx=Join-Path $script:root $pending.Transaction
            Assert-NoReparse $oldTx;Assert-TrustedRoot $oldTx
            if (-not (Test-Path -LiteralPath (Join-Path $oldTx 'rolled-back.json'))) {
                if ([DateTime]::UtcNow -lt [DateTime]::Parse($pending.DeadlineUTC).ToUniversalTime()) {
                    $report.Status='LOCAL_PASS_REMOTE_PENDING';$report.Transaction=$pending.Transaction;$report.DeadlineUTC=$pending.DeadlineUTC
                    $report.Stage='AWAITING_REMOTE';$report | ConvertTo-Json -Depth 8;exit 2
                }
                Invoke-SshRollback $oldTx
            }
        } elseif ($pending.State -notin @('COMMITTED','ABORTED_UNCHANGED')) { throw 'Unknown pending transaction state' }
    }
    $script:stage=Join-Path $script:root ('run-'+[guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $script:stage | Out-Null;Protect-Path $script:stage -Directory
    Write-SafeText (Join-Path $script:stage 'firewall-before.json') (ConvertTo-Json -InputObject @(Get-OwnedFirewallSnapshot) -Depth 8)
    # Security floor before joining a tailnet. No unconditional SetupLock is created/enabled.
    $report.Stage='NETWORK_SAFETY'
    $early=@(Get-RemoteOpsPeerIsolationPlan)+@((Get-RemoteOpsFirewallPlan '100.80.1.2' 'Tailscale') | Where-Object Name -eq 'EShop-RemoteOps-SSH-DenyOtherSources')
    Set-FirewallPlan $early;Assert-FirewallPlan $early
    if (-not (Test-Path -LiteralPath $script:ts)) {
        $report.Stage='TAILSCALE_INSTALL'
        $installer=Get-VerifiedInstaller
        $proc=Start-Process -FilePath (Join-Path $env:WINDIR 'System32\msiexec.exe') -ArgumentList @('/i',('"'+$installer+'"'),'/qn','/norestart') -Wait -PassThru
        if ($proc.ExitCode -eq 3010) { throw 'RESTART_REQUIRED: restart Windows, then Repair; SSH untouched' }
        if ($proc.ExitCode -ne 0 -or -not (Test-Path -LiteralPath $script:ts)) { throw 'TAILSCALE_INSTALL_FAILED: retry Repair; SSH untouched' }
    }
    Assert-NoReparse $script:ts
    $sig=Get-AuthenticodeSignature -LiteralPath $script:ts
    if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch '(^|,\s*)O=Tailscale Inc\.(,|$)') { throw 'Untrusted Tailscale executable' }
    $tsService=Get-Service Tailscale -ErrorAction Stop
    if ($tsService.StartType -ne 'Automatic') { Set-Service Tailscale -StartupType Automatic }
    if ($tsService.Status -ne 'Running') { Start-Service Tailscale; (Get-Service Tailscale).WaitForStatus('Running',[TimeSpan]::FromSeconds(45)) }
    $report.Stage='TAILSCALE_LOGIN'
    $ip=Wait-Tailscale $LoginTimeoutSeconds
    $serve=ConvertFrom-RemoteOpsJson (Invoke-Checked $script:ts @('serve','status','--json')) 'Tailscale Serve'
    if ($serve -and @($serve.PSObject.Properties).Count) { throw 'Existing Serve/Funnel config preserved; review required' }
    $prefs=ConvertFrom-RemoteOpsJson (Invoke-Checked $script:ts @('debug','prefs')) 'Tailscale preferences'
    if ($prefs.ExitNodeID -or $prefs.ExitNodeIP -or @($prefs.AdvertiseRoutes | Where-Object { $_ }).Count -or $prefs.RunSSH -or $prefs.ShieldsUp -or $prefs.RouteAll) { throw 'Existing Tailscale routing/SSH/shields preference conflicts; preserved for review' }
    if (-not $prefs.ForceDaemon) { Invoke-Checked $script:ts @('set','--unattended=true') | Out-Null }
    $prefs=$null
    $adapter=@(Get-NetIPAddress -AddressFamily IPv4 -IPAddress $ip)
    if ($adapter.Count -ne 1) { throw 'Tailscale adapter unavailable' }
    $plan=@(Get-RemoteOpsFirewallPlan $ip $adapter[0].InterfaceAlias)
    $json=ConvertTo-Json -InputObject $plan -Depth 8
    $roundTrip=@(ConvertTo-PolicyPlan (ConvertFrom-Json -InputObject $json))
    foreach ($row in $plan) {
        $actual=@($roundTrip | Where-Object Name -eq $row.Name)[0]
        foreach ($field in $row.Keys) {
            if (@(Compare-Object @($row[$field]) @($actual[$field])).Count) { throw 'Firewall JSON schema/roundtrip mismatch' }
        }
    }
    Set-FirewallPlan $plan;Assert-FirewallPlan $plan
    # Determine real effective authorization before touching any key/config; preserve default or dedicated path.
    $report.Stage='SSH_CANDIDATE'
    $configParent=Split-Path -Parent $context.Config
    if (-not (Test-Path -LiteralPath $configParent)) { Assert-NoReparse $configParent;New-Item -ItemType Directory -Path $configParent | Out-Null;Protect-Path $configParent -Directory }
    Assert-SafeWriteParent $context.Config ''
    $original=if (Test-Path -LiteralPath $context.Config) { Read-StrictText $context.Config } elseif ($context.Dedicated) {
        Get-RemoteOpsConfig $username (Join-Path $script:root 'authorized_keys') (Join-Path $script:root 'ssh_host_ed25519_key')
    } else {
        # Mirror Windows default key routing; the setup identity is already verified as a local administrator.
        "Port 22`r`nAuthorizedKeysFile .ssh/authorized_keys`r`nSubsystem sftp sftp-server.exe`r`nMatch Group administrators`r`n    AuthorizedKeysFile __PROGRAMDATA__/ssh/administrators_authorized_keys`r`n"
    }
    if ($original -match '(?im)^\s*Include\s') { throw 'SSH Include requires review; referenced files are preserved' }
    $candidate=Merge-SecureConfig $original
    $candidatePath=Join-Path $script:stage 'sshd_config.candidate'
    Write-SafeText $candidatePath $candidate
    # -G is configuration-only; no fallback to a diagnostic that loads host private keys.
    $effective=@(Get-EffectiveSsh $context $candidatePath $username $ip -ReadOnly)
    $map=Assert-SecureEffective $effective
    $keyPath=Get-KeyPath $map['authorizedkeysfile'] $profile $script:root
    Assert-SafeWriteParent $keyPath $(if ($keyPath -like '*\.ssh\authorized_keys') { $identity.User.Value } else { '' })
    if ($map['allowusers'] -and $map['allowusers'] -notmatch ('(?:^|\s)'+[regex]::Escape($username)+'(?:@100\.90\.209\.71)?(?:\s|$)')) { throw 'Existing AllowUsers does not explicitly allow setup user; preserved for review' }
    if ($map['allowgroups'] -or $map['denyusers'] -or $map['denygroups']) { throw 'Custom SSH account access policy requires review; preserved' }
    $expectedHostKey=if ($context.Dedicated) { Join-Path $script:root 'ssh_host_ed25519_key' } else { Join-Path $env:ProgramData 'ssh\ssh_host_ed25519_key' }
    $hostPaths=@($effective | Where-Object { $_ -match '^hostkey\s+' } | ForEach-Object { ($_ -replace '^hostkey\s+','').Trim('"').Replace('__PROGRAMDATA__',$env:ProgramData).Replace('/','\') })
    if ($hostPaths -notcontains $expectedHostKey) { throw 'Expected ED25519 host identity is not in effective configuration; preserved' }
    # Check every enabled local account against both manager and non-manager Match contexts.
    foreach ($account in @(Get-LocalUser | Where-Object Enabled)) {
        foreach ($source in @('100.90.209.71','100.80.1.3')) {
            $lines=@(Invoke-Checked $context.Exe @('-G','-T','-f',$candidatePath,'-C',("user="+$account.Name.ToLowerInvariant()+",host=probe,addr=$source,laddr=$ip,lport=22")))
            $null=Assert-SecureEffective $lines
        }
    }
    $key=Get-RemoteOpsPublicKey
    $keyOnly=($key -replace '^.*?(ssh-ed25519\s+)','$1')
    $existingKey=if (Test-Path -LiteralPath $keyPath) { Read-StrictText $keyPath } else { '' }
    $merged=Merge-CodexKey $existingKey $keyOnly $key
    $report.Stage='ARM_RECOVERY'
    $tx=New-SshTransaction $context $keyPath $profile
    Write-SafeText (Join-Path $tx 'plan.json') $json
    $recoveryMutex=New-Object Threading.Mutex($false,'Global\EShopRemoteOpsV2Transaction')
    $activationLocked=$recoveryMutex.WaitOne(10000);if (-not $activationLocked) { throw 'Recovery lock busy' }
    $report.Stage='SSH_ACTIVATION'
    $armedSnapshot=Read-StrictText (Join-Path $tx 'snapshot.json') | ConvertFrom-Json
    foreach ($file in @($armedSnapshot.Files)) {
        if ($file.Existed) {
            if ((Get-FileHash -LiteralPath $file.Path -Algorithm SHA256).Hash -cne $file.SHA256 -or (Get-Acl -LiteralPath $file.Path).Sddl -cne $file.SDDL) { throw 'SSH files changed during preflight; abort activation' }
        } elseif (Test-Path -LiteralPath $file.Path) { throw 'SSH file appeared during preflight; abort activation' }
    }
    # Host identity generation is local and additive; never backed up/exported or replaced.
    $keygen=Join-Path (Split-Path $context.Exe) 'ssh-keygen.exe'
    if ($context.Dedicated) {
        $hostKey=Join-Path $script:root 'ssh_host_ed25519_key';Assert-NoReparse $hostKey;Assert-NoReparse ($hostKey+'.pub')
        if (-not (Test-Path -LiteralPath $hostKey)) { Invoke-Checked $keygen @('-q','-t','ed25519','-f',$hostKey,'-N','""') | Out-Null;Protect-Path $hostKey }
    } else { Invoke-Checked $keygen @('-A') | Out-Null }
    $parent=Split-Path -Parent $keyPath;Assert-NoReparse $parent
    if (-not (Test-Path -LiteralPath $parent)) { New-Item -ItemType Directory -Path $parent | Out-Null;Protect-Path $parent -Directory }
    if (@(Get-NetTCPConnection -State Established -LocalPort 22 -ErrorAction SilentlyContinue).Count) { throw 'ACTIVE_SSH_SESSION_ARRIVED: cancel unchanged transaction; retry locally after sessions close' }
    $sshChanged=$true
    if (-not (Test-Path -LiteralPath $keyPath)) { New-Item -ItemType File -Path $keyPath | Out-Null }
    Protect-KeyFile $keyPath $identity.User.Value
    [IO.File]::WriteAllText($keyPath,$merged.Text,$utf8)
    Write-SafeText $context.Config $candidate
    Invoke-Checked $context.Exe @('-t','-f',$context.Config) | Out-Null
    $null=Assert-SecureEffective (Get-EffectiveSsh $context $context.Config $username $ip)
    Set-Service sshd -StartupType Automatic
    if ((Get-Service sshd).Status -eq 'Running') { Restart-Service sshd -Force } else { Start-Service sshd }
    (Get-Service sshd).WaitForStatus('Running',[TimeSpan]::FromSeconds(30))
    $context=Get-SshContext
    $listeners=@(Get-NetTCPConnection -State Listen -ErrorAction Stop | Where-Object { $_.OwningProcess -eq $context.Service.ProcessId })
    if (-not $listeners.Count -or @($listeners | Where-Object { $_.LocalPort -ne 22 }).Count) { throw 'TCP22 listener ownership mismatch' }
    Assert-FirewallPlan $plan
    if ((Assert-AnyDesk) -ne $anyDeskPID) { throw 'AnyDesk continuity failed' }
    $state=Get-TSStatus
    if ($state.BackendState -ne 'Running' -or -not $state.Self.Online -or @($state.TailscaleIPs) -notcontains $ip) { throw 'Tailscale continuity failed' }
    # Release only the obsolete unconditional block AFTER replacement security is enforced.
    $guard=Get-NetFirewallRule -PolicyStore PersistentStore -Name 'EShop-RemoteOps-SetupLock' -ErrorAction SilentlyContinue
    if ($guard) { Set-NetFirewallRule -PolicyStore PersistentStore -Name 'EShop-RemoteOps-SetupLock' -Enabled False }
    $activeGuard=Get-NetFirewallRule -PolicyStore ActiveStore -Name 'EShop-RemoteOps-SetupLock' -ErrorAction SilentlyContinue
    if ($activeGuard -and $activeGuard.Enabled -ne 'False') { throw 'SetupLock remains effective' }
    $hostPublic=if ($context.Dedicated) { Join-Path $script:root 'ssh_host_ed25519_key.pub' } else { Join-Path $env:ProgramData 'ssh\ssh_host_ed25519_key.pub' }
    Assert-NoReparse $hostPublic
    $fingerprint=(Invoke-Checked $keygen @('-lf',$hostPublic)) -join ' '
    $local=[ordered]@{Transaction=(Split-Path -Leaf $tx);User=$username;IP=$ip;AnyDeskPID=$anyDeskPID;
        FileHashes=@(@($context.Config,$keyPath) | ForEach-Object { @{Path=$_;SHA256=(Get-FileHash -LiteralPath $_ -Algorithm SHA256).Hash;SDDL=(Get-Acl -LiteralPath $_).Sddl} })}
    Write-SafeText (Join-Path $tx 'local-pass.json') ($local | ConvertTo-Json -Depth 8)
    $s=Read-StrictText (Join-Path $tx 'snapshot.json') | ConvertFrom-Json
    $report.Status='LOCAL_PASS_REMOTE_PENDING';$report.Stage='AWAITING_REMOTE';$report.Transaction=$s.Transaction
    $report.Computer=$env:COMPUTERNAME;$report.SSHUser=$username;$report.TailscaleIP=$ip;$report.HostFingerprint=$fingerprint;$report.DeadlineUTC=$s.DeadlineUTC
    $report.Config=$context.Config;$report.KeyPath=$keyPath;$report.KeyAdded=$merged.Added
    $report.SSHCommand="ssh -o IdentitiesOnly=yes -o PasswordAuthentication=no -o StrictHostKeyChecking=yes $username@$ip"
    $report.RemoteConfirm="powershell.exe -NoProfile -File `"$tx\setup\E-Shop-Remote-Setup.ps1`" -Mode Repair -ConfirmRemote -Transaction $($s.Transaction)"
    # Copy exact candidate scripts into protected storage for remote confirmation; no Downloads dependency.
    $copy=Join-Path $tx 'setup';New-Item -ItemType Directory -Path $copy | Out-Null;Protect-Path $copy -Directory
    foreach ($f in Get-ChildItem -LiteralPath $PSScriptRoot -Filter '*.ps1') { Copy-Item -LiteralPath $f.FullName -Destination (Join-Path $copy $f.Name);Protect-Path (Join-Path $copy $f.Name) }
    Write-SafeText (Join-Path $script:root 'connection.txt') ($report | ConvertTo-Json -Depth 8)
    Write-Host ('本机配置通过。请把 connection.txt 的公开连接信息交给 Codex。15 分钟内须通过新 SSH 会话确认，否则自动恢复原 SSH。截止 UTC: '+$s.DeadlineUTC)
} catch {
    $report.Error=$_.Exception.Message
    if ($tx) {
        if ($sshChanged) {
            if ($activationLocked) { $recoveryMutex.ReleaseMutex();$activationLocked=$false }
            try { Invoke-SshRollback $tx;$report.Rollback='SSH_RESTORED_SECURITY_ENVELOPE_RETAINED' }
            catch { $report.Rollback='FAILED_RETRY_ARMED';$report.RecoveryError=$_.Exception.Message }
        } else {
            try { Cancel-UnchangedTransaction $tx;$report.Rollback='NOT_NEEDED_UNCHANGED' }
            catch { $report.Rollback='CANCEL_FAILED_INSPECT_LOCALLY';$report.RecoveryError=$_.Exception.Message }
        }
    }
    if ($report.Error -like 'WAITING_TAILSCALE_LOGIN*') { $report.Status='WAITING_TAILSCALE_LOGIN' }
} finally {
    if ($activationLocked) { $recoveryMutex.ReleaseMutex() }
    if ($recoveryMutex) { $recoveryMutex.Dispose() }
    if ($setupLocked) { $setupMutex.ReleaseMutex() }
    if ($setupMutex) { $setupMutex.Dispose() }
}
if ($Mode -ne 'Diagnose' -and $script:stage) { Write-SafeText (Join-Path $script:stage 'result.json') ($report | ConvertTo-Json -Depth 10) }
$report | ConvertTo-Json -Depth 10
if ($report.Status -eq 'LOCAL_PASS_REMOTE_PENDING') { exit 2 }
exit 1
