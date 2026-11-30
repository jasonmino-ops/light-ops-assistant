# Reused v1 Windows helpers, provenance in VERSION.json. No entry point.
function Invoke-Checked([string]$File, [string[]]$Arguments) {
    $output = & $File @Arguments 2>&1
    if ($LASTEXITCODE -ne 0) {
        $detail = if ($Arguments -contains 'prefs') { 'Preference read failed; raw identity-bearing output is suppressed.' } else { ($output | Out-String).Trim() }
        throw "Native command failed ($LASTEXITCODE): $([IO.Path]::GetFileName($File)) $($Arguments -join ' '): $detail"
    }
    return $output
}

function Protect-Path([string]$Path, [switch]$Directory) {
    $acl = if ($Directory) { New-Object Security.AccessControl.DirectorySecurity } else { New-Object Security.AccessControl.FileSecurity }
    $acl.SetAccessRuleProtection($true, $false)
    $admin = New-Object Security.Principal.SecurityIdentifier('S-1-5-32-544')
    $system = New-Object Security.Principal.SecurityIdentifier('S-1-5-18')
    $acl.SetOwner($admin)
    foreach ($sid in @($admin,$system)) {
        if ($Directory) {
            $rule = New-Object Security.AccessControl.FileSystemAccessRule($sid,'FullControl','ContainerInherit,ObjectInherit','None','Allow')
        } else { $rule = New-Object Security.AccessControl.FileSystemAccessRule($sid,'FullControl','Allow') }
        $acl.AddAccessRule($rule)
    }
    Set-Acl -LiteralPath $Path -AclObject $acl
    $actual = Get-Acl -LiteralPath $Path
    if (-not $actual.AreAccessRulesProtected -or @($actual.Access).Count -ne 2) { throw "ACL verification failed: $Path" }
    foreach ($ace in $actual.Access) {
        if ($ace.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value -notin @('S-1-5-18','S-1-5-32-544') -or
            $ace.AccessControlType -ne 'Allow' -or $ace.FileSystemRights -ne 'FullControl') { throw "Unexpected ACL: $Path" }
    }
}

function Assert-TrustedRoot([string]$Path) {
    # Never reclaim an attacker-precreated directory or change the E-Shop app directory.
    $acl = Get-Acl -LiteralPath $Path
    if ($acl.Owner -is [Security.Principal.SecurityIdentifier]) { $owner = $acl.Owner.Value }
    else { $owner = (New-Object Security.Principal.NTAccount($acl.Owner)).Translate([Security.Principal.SecurityIdentifier]).Value }
    if ($owner -notin @('S-1-5-18','S-1-5-32-544') -or -not $acl.AreAccessRulesProtected -or @($acl.Access).Count -ne 2) { throw 'Existing RemoteOps directory is not trusted. Preserve it and request a local security review.' }
    foreach ($ace in $acl.Access) {
        if ($ace.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value -notin @('S-1-5-18','S-1-5-32-544') -or $ace.AccessControlType -ne 'Allow' -or $ace.FileSystemRights -ne 'FullControl') { throw 'Untrusted RemoteOps directory ACL; refusing elevated execution.' }
    }
}

function Assert-NoReparse([string]$Path) {
    $p = $Path
    while ($p) {
        if ((Test-Path -LiteralPath $p) -and ((Get-Item -LiteralPath $p -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw "Refusing reparse point: $p" }
        $parent = Split-Path -Parent $p
        if ($parent -eq $p) { break }; $p = $parent
    }
}

function Get-TSStatus {
    try { $raw = & $script:ts status --json 2>$null }
    catch { throw 'Tailscale status failed; check the service/network. Raw output is suppressed.' }
    if (-not $raw) { throw 'Tailscale status unavailable; check the Tailscale service/network.' }
    # Exit 1 while not logged in is expected; never store raw JSON/AuthURL or preferences.
    return (ConvertFrom-RemoteOpsJson $raw 'Tailscale status')
}

function Get-VerifiedInstaller {
    $arch = [Environment]::GetEnvironmentVariable('PROCESSOR_ARCHITEW6432')
    if (-not $arch) { $arch = $env:PROCESSOR_ARCHITECTURE }
    $arch = switch ($arch) { 'AMD64' { 'amd64' }; 'ARM64' { 'arm64' }; 'x86' { 'x86' }; default { throw 'Unsupported CPU architecture' } }
    $file = "tailscale-setup-1.104.7-$arch.msi"
    $hashes = @{
        amd64='676b5b32fdd1aeaee90d8e8f38e222635b216fbdfbf877bf01cb1d7cda330ec5'
        arm64='904c4d877e306d601ac6dc1216091064769be9c942a2a1acc0cd98ffc6ee9191'
        x86='54e063e08eb8d618c57be7fd3b82cf4e2d3ab3a95a0b366e113ab01f353d99e5'
    }
    $staged = Join-Path $script:stage $file
    $candidates = @((Join-Path $PSScriptRoot "installers\$file"), (Join-Path $env:USERPROFILE "Downloads\$file"))
    foreach ($source in $candidates) {
        if (Test-Path -LiteralPath $source -PathType Leaf) {
            $ext = [IO.Path]::GetExtension($source)
            $copy = Join-Path $script:stage ("tailscale-install-"+[guid]::NewGuid().ToString('N')+$ext)
            Assert-NoReparse $copy
            Copy-Item -LiteralPath $source -Destination $copy -Force
            Protect-Path $copy
            $sig = Get-AuthenticodeSignature -LiteralPath $copy
            if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch '(^|,\s*)O=Tailscale Inc\.(,|$)') {
                Write-Log 'Downloaded local candidate is not signed by Tailscale Inc.; refusing it.'; continue
            }
            if ($ext -eq '.msi' -and (Get-FileHash -LiteralPath $copy -Algorithm SHA256).Hash -ne $hashes[$arch]) { throw 'Local MSI checksum mismatch; remove it and rerun.' }
            return $copy
        }
    }
    Write-Log 'Downloading pinned official Tailscale MSI (HTTPS + SHA256 + Authenticode).'
    Assert-NoReparse $staged
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    Invoke-WebRequest -UseBasicParsing -Uri "https://pkgs.tailscale.com/stable/$file" -OutFile $staged -TimeoutSec 300
    Protect-Path $staged
    if ((Get-FileHash -LiteralPath $staged -Algorithm SHA256).Hash -ne $hashes[$arch]) { throw 'Official MSI checksum mismatch.' }
    $sig = Get-AuthenticodeSignature -LiteralPath $staged
    if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch '(^|,\s*)O=Tailscale Inc\.(,|$)') { throw 'Official MSI publisher/signature verification failed.' }
    return $staged
}

function Set-FirewallPlan($Plan) {
    foreach ($spec in $Plan) {
        # Update existing owned rules in place: never remove a peer isolation block.
        $ruleArgs = @{ ErrorAction='Stop'; Enabled='True'; Profile='Any'; PolicyStore='PersistentStore'; LocalPort='Any'; RemotePort='Any'; LocalAddress='Any'; RemoteAddress='Any'; InterfaceAlias='Any' }
        foreach ($key in $spec.Keys) { $ruleArgs[$key] = $spec[$key] }
        if (Get-NetFirewallRule -PolicyStore PersistentStore -Name $spec.Name -ErrorAction SilentlyContinue) {
            Set-NetFirewallRule @ruleArgs | Out-Null
        } else {
            New-NetFirewallRule @ruleArgs -DisplayName $spec.Name -Group 'E-Shop Remote Operations' | Out-Null
        }
    }
}

function Assert-FirewallPlan($Plan) {
    $profiles = @(Get-NetFirewallProfile -PolicyStore ActiveStore)
    if ($profiles.Count -ne 3 -or @($profiles | Where-Object { $_.Enabled -ne 'True' -or $_.DefaultInboundAction -ne 'Block' -or $_.AllowLocalFirewallRules -ne 'True' }).Count) {
        throw 'Effective firewall profiles are not all Enabled + DefaultInbound Block (possibly Group Policy).'
    }
    foreach ($spec in $Plan) {
        $r = @(Get-NetFirewallRule -PolicyStore ActiveStore -Name $spec.Name -ErrorAction Stop)
        if ($r.Count -ne 1 -or $r[0].Enabled -ne 'True' -or $r[0].Action -ne $spec.Action -or $r[0].Direction -ne $spec.Direction -or $r[0].Profile -ne 'Any') { throw "Effective firewall rule mismatch: $($spec.Name)" }
        if ([string]$r[0].PrimaryStatus -ne 'OK') { throw "Firewall rule health is not OK: $($spec.Name)" }
        $enforcement = $r[0].EnforcementStatus
        if ($null -eq $enforcement) { throw 'Firewall enforcement status UNKNOWN.' }
        $values = if ($enforcement.PSObject.Properties['value']) { @($enforcement.value) } else { @($enforcement) }
        # Windows reports ProfileInactive for profiles with no currently attached network.
        # These are safe only with ALL profiles enabled/local-merge allowed above, rule Profile=Any,
        # at least one currently Enforced value, and no other warning/error state.
        if (-not @($values | Where-Object { [string]$_ -in @('Enforced','Full') }).Count -or
            @($values | Where-Object { [string]$_ -notin @('Enforced','Full','ProfileInactive') }).Count) { throw "Firewall rule is not enforced on the active profile: $($spec.Name): $values" }
        $addr = $r[0] | Get-NetFirewallAddressFilter
        $port = $r[0] | Get-NetFirewallPortFilter
        $iface = $r[0] | Get-NetFirewallInterfaceFilter
        foreach ($field in @('LocalAddress','RemoteAddress')) {
            $expected = if ($spec.ContainsKey($field)) { @($spec[$field]) } else { @('Any') }
            if (@(Compare-Object (@($addr.$field) | Sort-Object) ($expected | Sort-Object)).Count) { throw "Firewall $field mismatch: $($spec.Name)" }
        }
        $expectedProtocol = if ($spec.Protocol -eq 'TCP') { 'TCP' } else { 'Any' }
        $expectedPort = if ($spec.ContainsKey('LocalPort')) { $spec.LocalPort } else { 'Any' }
        if ($port.Protocol -ne $expectedProtocol -or $port.LocalPort -ne $expectedPort -or $port.RemotePort -ne 'Any') { throw 'Effective firewall port/protocol mismatch' }
        $expectedInterface = if ($spec.ContainsKey('InterfaceAlias')) { @($spec.InterfaceAlias) } else { @('Any') }
        if (@(Compare-Object @($iface.InterfaceAlias) $expectedInterface).Count) { throw 'Effective firewall interface mismatch' }
    }
}

function Write-Log([string]$Message) { Write-Host $Message }
function Write-SafeText([string]$Path,[string]$Text) {
    Assert-NoReparse $Path
    $temp=Join-Path (Split-Path -Parent $Path) ('.eshop-write-'+[guid]::NewGuid().ToString('N')+'.tmp')
    try {
        [IO.File]::WriteAllText($temp,$Text,(New-Object Text.UTF8Encoding($false)))
        Protect-Path $temp
        if (Test-Path -LiteralPath $Path) { [IO.File]::Replace($temp,$Path,[NullString]::Value) }
        else { [IO.File]::Move($temp,$Path) }
        Protect-Path $Path
    } finally { if (Test-Path -LiteralPath $temp) { Remove-Item -LiteralPath $temp -Force } }
}
function Assert-SafeWriteParent([string]$Path,[string]$UserSID) {
    Assert-NoReparse $Path
    $parent=Split-Path -Parent $Path
    while (-not (Test-Path -LiteralPath $parent)) { $parent=Split-Path -Parent $parent;if (-not $parent) { throw 'No trusted parent' } }
    $acl=Get-Acl -LiteralPath $parent
    $allowed=@('S-1-5-18','S-1-5-32-544','S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464')
    if ($UserSID) { $allowed+=$UserSID }
    if ($acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -notin $allowed) { throw 'Untrusted writable parent owner' }
    $writeMask=[Security.AccessControl.FileSystemRights]::Write -bor [Security.AccessControl.FileSystemRights]::Delete -bor [Security.AccessControl.FileSystemRights]::DeleteSubdirectoriesAndFiles -bor [Security.AccessControl.FileSystemRights]::ChangePermissions -bor [Security.AccessControl.FileSystemRights]::TakeOwnership
    foreach ($r in $acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])) {
        if (($r.PropagationFlags -band [Security.AccessControl.PropagationFlags]::InheritOnly) -ne 0) { continue }
        if ($r.AccessControlType -eq 'Allow' -and ($r.FileSystemRights -band $writeMask) -ne 0 -and $r.IdentityReference.Value -notin $allowed) { throw 'Untrusted parent write/delete permissions; preserved' }
    }
}
function Read-StrictText([string]$Path) {
    Assert-NoReparse $Path
    $text=[IO.File]::ReadAllText($Path,(New-Object Text.UTF8Encoding($false,$true)))
    if ($text.Contains([string][char]0)) { throw 'Unsupported UTF-16/NUL text; preserved' }
    return $text
}
function Get-SshContext {
    $service=Get-CimInstance Win32_Service -Filter "Name='sshd'"
    if (-not $service) { throw 'PRECONDITION_OPENSSH: Founder must install OpenSSH Server independently' }
    $context=Resolve-SshServiceCommand $service.PathName $env:WINDIR $env:ProgramData
    Assert-NoReparse $context.Exe
    if (-not (Test-Path -LiteralPath $context.Exe -PathType Leaf)) { throw 'PRECONDITION_OPENSSH: sshd.exe missing' }
    $signature=Get-AuthenticodeSignature -LiteralPath $context.Exe
    if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch 'O=Microsoft Corporation') { throw 'OpenSSH executable signature is not trusted' }
    if ($service.StartName -notin @('LocalSystem','NT AUTHORITY\SYSTEM')) { throw 'Custom SSH service account; preserved' }
    if ($service.ProcessId -gt 0) {
        $process=Get-CimInstance Win32_Process -Filter ("ProcessId="+$service.ProcessId)
        if (-not $process -or -not $process.CommandLine) { throw 'SSH process command UNKNOWN' }
        $actual=Resolve-SshServiceCommand $process.CommandLine $env:WINDIR $env:ProgramData
        if ($actual.Config -ine $context.Config) { throw 'Running and registered SSH configuration differ' }
    }
    Assert-NoReparse $context.Config
    $context | Add-Member NoteProperty Service $service
    return $context
}
function Get-EffectiveSsh($Context,[string]$Config,[string]$User,[string]$IP,[switch]$ReadOnly) {
    $args=@('-T','-f',$Config,'-C',"user=$User,host=approved-mac,addr=100.90.209.71,laddr=$IP,lport=22")
    if ($ReadOnly) { $args=@('-G')+$args }
    return @(Invoke-Checked $Context.Exe $args)
}
function Get-KeyPath([string]$Effective,[string]$Profile,[string]$DedicatedRoot) {
    if ([string]::IsNullOrWhiteSpace($Effective)) { throw 'Effective AuthorizedKeysFile missing' }
    # Support one effective path, including quotes; no splitting a quoted Windows path on spaces.
    $tokens=@([regex]::Matches($Effective,'"[^"]*"|\S+') | ForEach-Object { $_.Value.Trim('"') })
    if ($tokens.Count -ne 1) { throw 'Multiple key files require review; preserved' }
    $p=$tokens[0].Replace('__PROGRAMDATA__',$env:ProgramData).Replace('%h',$Profile).Replace('/','\')
    if ($p -match '%') { throw 'Unsupported key path token' }
    if (-not [IO.Path]::IsPathRooted($p)) { $p=Join-Path $Profile $p }
    $p=[IO.Path]::GetFullPath($p)
    $allowed=@((Join-Path $env:ProgramData 'ssh\administrators_authorized_keys'),(Join-Path $Profile '.ssh\authorized_keys'),(Join-Path $DedicatedRoot 'authorized_keys'))
    if ($p -notin $allowed) { throw 'Custom effective key path; preserved' }
    Assert-NoReparse $p
    return $p
}
function Protect-KeyFile([string]$Path,[string]$UserSID) {
    $acl=New-Object Security.AccessControl.FileSecurity
    $acl.SetAccessRuleProtection($true,$false)
    $owner=New-Object Security.Principal.SecurityIdentifier('S-1-5-32-544')
    $acl.SetOwner($owner)
    $sids=@('S-1-5-18','S-1-5-32-544')
    if ($Path -like '*\.ssh\authorized_keys') { $sids+= $UserSID }
    foreach ($s in ($sids | Select-Object -Unique)) {
        $sid=New-Object Security.Principal.SecurityIdentifier($s)
        [void]$acl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($sid,'FullControl','Allow')))
    }
    Set-Acl -LiteralPath $Path -AclObject $acl
    $check=Get-Acl -LiteralPath $Path
    $rules=@($check.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier]))
    if (-not $check.AreAccessRulesProtected -or $check.GetOwner([Security.Principal.SecurityIdentifier]).Value -ne $owner.Value -or $rules.Count -ne $sids.Count) { throw 'Key ACL verification failed' }
    foreach ($r in $rules) {
        if ($r.IdentityReference.Value -notin $sids -or $r.IsInherited -or $r.AccessControlType -ne 'Allow' -or $r.FileSystemRights -ne 'FullControl') { throw 'Key ACL mismatch' }
    }
}
function Assert-AnyDesk {
    $service=Get-CimInstance Win32_Service -Filter "Name='AnyDesk'"
    if (-not $service -or $service.State -ne 'Running' -or $service.StartMode -ne 'Auto') { throw 'PRECONDITION_ANYDESK: Founder must independently install/start AnyDesk with automatic startup' }
    return $service.ProcessId
}
function Assert-FirewallBaseline {
    $profiles=@(Get-NetFirewallProfile -PolicyStore ActiveStore)
    if ($profiles.Count -ne 3) { throw 'Firewall profile state UNKNOWN' }
    foreach ($p in $profiles) {
        if ($p.Enabled -ne 'True' -or $p.DefaultInboundAction -ne 'Block' -or $p.AllowLocalFirewallRules -ne 'True' -or $p.AllowInboundRules -eq 'False') { throw 'Firewall policy conflict; no profile/GPO changes attempted' }
    }
    $bypass=@(Get-NetFirewallRule -PolicyStore ActiveStore -Enabled True -Direction Inbound |
        Get-NetFirewallSecurityFilter | Where-Object { $_.OverrideBlockRules -eq 'True' })
    if ($bypass.Count) { throw 'IPsec block-override rule requires review' }
}
function Get-OwnedFirewallSnapshot {
    $names=@((Get-RemoteOpsFirewallPlan '100.80.1.2' 'Tailscale').Name)+@('EShop-RemoteOps-SetupLock')
    foreach ($name in $names) {
        $r=Get-NetFirewallRule -PolicyStore PersistentStore -Name $name -ErrorAction SilentlyContinue
        if (-not $r) { continue }
        $a=$r | Get-NetFirewallAddressFilter; $p=$r | Get-NetFirewallPortFilter; $i=$r | Get-NetFirewallInterfaceFilter
        [pscustomobject]@{Name=$name;Enabled=[string]$r.Enabled;Direction=[string]$r.Direction;Action=[string]$r.Action;
            Protocol=[string]$p.Protocol;LocalPort=@($p.LocalPort);RemotePort=@($p.RemotePort);LocalAddress=@($a.LocalAddress);RemoteAddress=@($a.RemoteAddress);InterfaceAlias=@($i.InterfaceAlias);Profile=[string]$r.Profile}
    }
}
function Get-LocalReport {
    $r=[ordered]@{SchemaVersion=2;Version='2.0.0-candidate.2';Mode='Diagnose';ReadOnly=$true;Computer=$env:COMPUTERNAME;
        ObservedUTC=[DateTime]::UtcNow.ToString('o');Status='DIAGNOSTIC_COMPLETE';Issues=@();RemoteSSH='NOT_TESTED';
        UnauthorizedIndependentDevice='NOT_TESTED';WindowsReboot='NOT_TESTED';TailscaleRestart='NOT_TESTED';SSHFullRollback='NOT_TESTED'}
    try {
        $c=Get-SshContext
        $r.SSH=[ordered]@{State=$c.Service.State;StartMode=$c.Service.StartMode;Config=$c.Config;Dedicated=$c.Dedicated;ProcessId=$c.Service.ProcessId}
        $id=[Security.Principal.WindowsIdentity]::GetCurrent()
        $u=Get-LocalUser -SID $id.User
        if (Test-Path -LiteralPath $c.Config) {
            $actualIP='127.0.0.1'
            if (Test-Path -LiteralPath $script:ts) {
                $tsStatus=Get-TSStatus;$addresses=@($tsStatus.TailscaleIPs | Where-Object { $_ -match '^100\.' })
                if ($addresses.Count -eq 1) { $actualIP=$addresses[0] }
            }
            $r.SSH.EvaluationLocalAddress=$actualIP
            $e=Get-EffectiveSsh $c $c.Config $u.Name.ToLowerInvariant() $actualIP -ReadOnly
            $r.SSH.EffectiveOnDisk=@($e | Where-Object { $_ -match '^(authorizedkeysfile|authenticationmethods|pubkeyauthentication|passwordauthentication|kbdinteractiveauthentication|disableforwarding|port|strictmodes)\s' })
            $r.SSH.ConfigSHA256=(Get-FileHash -LiteralPath $c.Config -Algorithm SHA256).Hash
            $authorized=@($e | Where-Object { $_ -match '^authorizedkeysfile\s+' })
            if ($authorized.Count -eq 1) {
                $keyPath=Get-KeyPath ($authorized[0] -replace '^authorizedkeysfile\s+','') $env:USERPROFILE $script:root
                if (Test-Path -LiteralPath $keyPath) {
                    $acl=Get-Acl -LiteralPath $keyPath
                    $r.SSH.KeyFile=@{Path=$keyPath;SHA256=(Get-FileHash -LiteralPath $keyPath -Algorithm SHA256).Hash;
                        OwnerSID=$acl.GetOwner([Security.Principal.SecurityIdentifier]).Value;Protected=$acl.AreAccessRulesProtected;
                        Entries=@($acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier]) | Select-Object @{Name='SID';Expression={$_.IdentityReference.Value}},FileSystemRights,AccessControlType,IsInherited)}
                } else { $r.Issues+='EFFECTIVE_KEY_FILE_MISSING' }
            }
            $public=if($c.Dedicated){Join-Path $script:root 'ssh_host_ed25519_key.pub'}else{Join-Path $env:ProgramData 'ssh\ssh_host_ed25519_key.pub'}
            Assert-NoReparse $public
            if (Test-Path -LiteralPath $public) { $r.SSH.HostFingerprint=(Invoke-Checked (Join-Path (Split-Path $c.Exe) 'ssh-keygen.exe') @('-lf',$public)) -join ' ' }
        } else { $r.Issues+= 'SSH_CONFIG_MISSING' }
    } catch { $r.Issues+= 'SSH_STATE_UNKNOWN: '+$_.Exception.Message }
    try { $r.AnyDeskPID=Assert-AnyDesk } catch { $r.Issues+='ANYDESK_PRECONDITION' }
    try {
        $script:ts=Join-Path $env:ProgramFiles 'Tailscale\tailscale.exe'
        if (Test-Path -LiteralPath $script:ts) {
            $s=Get-TSStatus
            $r.Tailscale=[ordered]@{BackendState=$s.BackendState;IPv4=@($s.TailscaleIPs | Where-Object { $_ -match '^100\.' })}
        } else { $r.Issues+='TAILSCALE_NOT_INSTALLED' }
        Assert-FirewallBaseline
        $r.OwnedFirewall=@(Get-OwnedFirewallSnapshot)
    } catch { $r.Issues+='NETWORK_STATE_UNKNOWN: '+$_.Exception.Message }
    $pending=Join-Path $script:root 'pending.json'
    try { if (Test-Path -LiteralPath $pending) { $r.Pending=Read-StrictText $pending | ConvertFrom-Json } } catch { $r.Issues+='PENDING_STATE_UNREADABLE' }
    try {
        $pendingID=if ($r.Contains('Pending')) { $r.Pending.Transaction } else { '' }
        $r.Transactions=@(Get-ChildItem -LiteralPath $script:root -Directory -Filter 'tx-*' -ErrorAction SilentlyContinue | ForEach-Object {
            Assert-NoReparse $_.FullName
            $terminal=(Test-Path -LiteralPath (Join-Path $_.FullName 'committed.json')) -or (Test-Path -LiteralPath (Join-Path $_.FullName 'rolled-back.json')) -or (Test-Path -LiteralPath (Join-Path $_.FullName 'cancelled.json'))
            [pscustomobject]@{Transaction=$_.Name;Terminal=$terminal;PendingPointer=($_.Name -ceq $pendingID);Orphaned=(-not $terminal -and $_.Name -cne $pendingID)}
        })
    } catch { $r.Issues+='TRANSACTION_INVENTORY_UNKNOWN' }
    return [pscustomobject]$r
}
function Wait-Tailscale([int]$TimeoutSeconds) {
    $state=Get-TSStatus
    if ($state.BackendState -ne 'Running') {
        Write-Host '请在 Tailscale 浏览器窗口完成首次登录/设备授权。超时后可再次双击 Repair。'
        $login=Start-Process -FilePath $script:ts -ArgumentList @('up') -NoNewWindow -PassThru
        try {
            $deadline=[DateTime]::UtcNow.AddSeconds($TimeoutSeconds);$opened=$false
            do {
                $state=Get-TSStatus
                if ($state.BackendState -eq 'Running') { break }
                if (-not $opened -and $state.AuthURL) {
                    $url=[uri]$state.AuthURL
                    if ($url.Scheme -ne 'https' -or $url.Host -ne 'login.tailscale.com') { throw 'Unexpected authorization host' }
                    Start-Process -FilePath $url.AbsoluteUri | Out-Null; $opened=$true
                }
                if ($login.HasExited -and $login.ExitCode -ne 0) { throw 'WAITING_TAILSCALE_LOGIN: retry Repair after authorization' }
                Start-Sleep -Seconds 2
            } until ([DateTime]::UtcNow -ge $deadline)
            if ($state.BackendState -ne 'Running') { throw 'WAITING_TAILSCALE_LOGIN: timeout, safe to resume with Repair' }
        } finally { if (-not $login.HasExited) { $login.Kill();$login.WaitForExit() };$login.Dispose() }
    }
    $deadline=[DateTime]::UtcNow.AddSeconds(45)
    while (-not $state.Self.Online -and [DateTime]::UtcNow -lt $deadline) { Start-Sleep 2; $state=Get-TSStatus }
    if (-not $state.Self.Online) { throw 'TAILSCALE_OFFLINE' }
    if ($state.CurrentTailnet.MagicDNSSuffix -ne 'tail87a6cf.ts.net') { throw 'Wrong tailnet; no logout/reset attempted' }
    $peers=@($state.Peer.PSObject.Properties.Value | Where-Object { @($_.TailscaleIPs) -contains '100.90.209.71' })
    if ($peers.Count -ne 1 -or $peers[0].DNSName -ne 'jasonmac-mini.tail87a6cf.ts.net.') { throw 'Approved manager peer identity unavailable' }
    $ips=@($state.TailscaleIPs | Where-Object { $_ -match '^100\.' })
    if ($ips.Count -ne 1) { throw 'Expected one Tailscale IPv4' }; Assert-TailscaleIPv4 $ips[0]
    if ($ips[0] -in @('100.90.209.71','100.108.88.51')) { throw 'Protected/manager target refused' }
    return $ips[0]
}
