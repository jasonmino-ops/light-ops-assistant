# Pure policy helpers. Compatible with Windows PowerShell 5.1.
Set-StrictMode -Version Latest

function ConvertTo-IPv4Number([string]$Address) {
    $ip = $null
    if (-not [Net.IPAddress]::TryParse($Address, [ref]$ip) -or
        $ip.AddressFamily -ne [Net.Sockets.AddressFamily]::InterNetwork -or $ip.ToString() -cne $Address) {
        throw "Invalid canonical IPv4 address: $Address"
    }
    $b = $ip.GetAddressBytes()
    return [uint64]$b[0] * 16777216 + [uint64]$b[1] * 65536 + [uint64]$b[2] * 256 + $b[3]
}
function ConvertFrom-IPv4Number([uint64]$Value) {
    if ($Value -gt 4294967295) { throw 'IPv4 value out of range' }
    return '{0}.{1}.{2}.{3}' -f ([math]::Floor($Value / 16777216)),
        ([math]::Floor($Value / 65536) % 256), ([math]::Floor($Value / 256) % 256), ($Value % 256)
}
function Get-IPv4ExclusionRanges([string[]]$Except, [uint64]$Min = 0, [uint64]$Max = 4294967295) {
    $cursor = $Min
    foreach ($number in @($Except | ForEach-Object { ConvertTo-IPv4Number $_ } | Sort-Object -Unique)) {
        if ($number -lt $Min -or $number -gt $Max) { throw 'Excluded address outside range' }
        if ($cursor -lt $number) { '{0}-{1}' -f (ConvertFrom-IPv4Number $cursor), (ConvertFrom-IPv4Number ($number - 1)) }
        $cursor = $number + 1
    }
    if ($cursor -le $Max) { '{0}-{1}' -f (ConvertFrom-IPv4Number $cursor), (ConvertFrom-IPv4Number $Max) }
}
function Assert-TailscaleIPv4([string]$Address) {
    $n = ConvertTo-IPv4Number $Address
    if ($n -lt 1681915904 -or $n -gt 1686110207 -or $Address -eq '100.100.100.100') {
        throw 'Expected a device address in Tailscale 100.64.0.0/10'
    }
}
function Get-RemoteOpsConfig([string]$User, [string]$KeyPath, [string]$HostKeyPath) {
    # Refuse wildcard/Match/injection syntax in AllowUsers; no domain/Entra accounts.
    if ($User -cnotmatch '^[a-z0-9_][a-z0-9_.-]{0,19}$') { throw 'Unsupported local SSH username' }
    if ($KeyPath -match '[\r\n"]' -or $HostKeyPath -match '[\r\n"]') { throw 'Unsafe config path' }
    @"
# E-Shop Remote Operations v1 - dedicated config; original sshd_config is preserved.
Port 22
AddressFamily inet
ListenAddress 0.0.0.0
HostKey "$($HostKeyPath.Replace('\','/'))"
PubkeyAuthentication yes
AuthenticationMethods publickey
PasswordAuthentication no
ChallengeResponseAuthentication no
PermitEmptyPasswords no
StrictModes yes
AuthorizedKeysFile "$($KeyPath.Replace('\','/'))"
AllowUsers $User@100.90.209.71
AllowAgentForwarding no
AllowTcpForwarding no
GatewayPorts no
PermitTunnel no
X11Forwarding no
MaxAuthTries 3
LoginGraceTime 30
Subsystem sftp sftp-server.exe
"@
}
function Get-RemoteOpsPublicKey {
    # PUBLIC material only. Read-only verified against V727 and the approved Mac .pub.
    'from="100.90.209.71",no-agent-forwarding,no-port-forwarding,no-X11-forwarding ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIIL1PZxnx4o94F9gT0fOtmNeguh1mlhxdZJ9DXZEKFd6'
}
function Get-RemoteOpsFirewallPlan([string]$LocalIP, [string]$InterfaceAlias) {
    Assert-TailscaleIPv4 $LocalIP
    if ($LocalIP -eq '100.90.209.71' -or [string]::IsNullOrWhiteSpace($InterfaceAlias)) { throw 'Invalid target interface' }
    # Windows NetSecurity rejects ::/0; these two /1 prefixes cover all IPv6.
    $otherSources = @(Get-IPv4ExclusionRanges @('100.90.209.71')) + @('::/1','8000::/1')
    $otherDestinations = @(Get-IPv4ExclusionRanges @($LocalIP)) + @('::/1','8000::/1')
    @(Get-RemoteOpsPeerIsolationPlan) + @(
        @{ Name='EShop-RemoteOps-SSH-DenyOtherSources'; Direction='Inbound'; Action='Block'; Protocol='TCP'; LocalPort='22'; RemoteAddress=$otherSources },
        @{ Name='EShop-RemoteOps-SSH-DenyOtherDestinations'; Direction='Inbound'; Action='Block'; Protocol='TCP'; LocalPort='22'; LocalAddress=$otherDestinations },
        @{ Name='EShop-RemoteOps-SSH-AllowMac'; Direction='Inbound'; Action='Allow'; Protocol='TCP'; LocalPort='22'; LocalAddress=$LocalIP; RemoteAddress='100.90.209.71'; InterfaceAlias=$InterfaceAlias }
    )
}

function Get-RemoteOpsPeerIsolationPlan {
    # Prevent this test PC and other merchant tailnet nodes from accessing each other.
    # DNS virtual addresses are infrastructure, not peer exceptions.
    $peers = @(Get-IPv4ExclusionRanges @('100.90.209.71','100.100.100.100') 1681915904 1686110207) +
        @('fd7a:115c:a1e0::-fd7a:115c:a1e0::52','fd7a:115c:a1e0::54-fd7a:115c:a1e0:ffff:ffff:ffff:ffff:ffff')
    @(
        @{ Name='EShop-RemoteOps-PeerIsolation-In'; Direction='Inbound'; Action='Block'; Protocol='Any'; RemoteAddress=$peers },
        @{ Name='EShop-RemoteOps-PeerIsolation-Out'; Direction='Outbound'; Action='Block'; Protocol='Any'; RemoteAddress=$peers }
    )
}

function ConvertFrom-RemoteOpsJson($Lines, [string]$Label) {
    try { return (($Lines -join "`n") | ConvertFrom-Json -ErrorAction Stop) }
    catch { throw "$Label returned malformed JSON; raw identity/authentication output is suppressed." }
}

# v2 helpers: deterministic and free of host mutation.
function Merge-CodexKey([string]$Text, [string]$Key, [string]$Entry) {
    if ($Text.Contains([string][char]0)) { throw 'Unsupported key encoding' }
    $blob = ($Key -split '\s+')[1]
    $present = $false
    foreach ($line in ($Text -split '\r?\n')) {
        if ($line -match '^\s*(#|$)') { continue }
        $parts = @([regex]::Matches($line, '(?:[^\s"]+|"(?:\\.|[^"\\])*")+') | ForEach-Object { $_.Value })
        if (($parts.Count -ge 2 -and $parts[0] -ceq 'ssh-ed25519' -and $parts[1] -ceq $blob) -or
            ($parts.Count -ge 3 -and $parts[1] -ceq 'ssh-ed25519' -and $parts[2] -ceq $blob)) { $present=$true; break }
    }
    $result=$Text
    if (-not $present) {
        if ($result.Length -gt 0 -and -not $result.EndsWith("`n")) { $result += "`r`n" }
        $result += $Entry + "`r`n"
    }
    [pscustomobject]@{Text=$result; Added=(-not $present)}
}
function Get-SecuritySettings {
    [ordered]@{ PubkeyAuthentication='yes'; AuthenticationMethods='publickey'; PasswordAuthentication='no';
        KbdInteractiveAuthentication='no'; ChallengeResponseAuthentication='no'; DisableForwarding='yes';
        PermitEmptyPasswords='no'; StrictModes='yes'; PermitTunnel='no'; AllowTcpForwarding='no';
        AllowAgentForwarding='no'; X11Forwarding='no'; GatewayPorts='no' }
}
function Merge-SecureConfig([string]$Text) {
    if ($Text.Contains([string][char]0)) { throw 'Unsupported SSH configuration encoding' }
    $begin='# BEGIN ESHOP REMOTE V2'; $end='# END ESHOP REMOTE V2'
    $starts=[regex]::Matches($Text,'(?m)^# BEGIN ESHOP REMOTE V2\r?$').Count
    $ends=[regex]::Matches($Text,'(?m)^# END ESHOP REMOTE V2\r?$').Count
    if ($starts -ne $ends -or $starts -gt 1) { throw 'Damaged managed configuration block' }
    $body=[regex]::Replace($Text,'(?ms)^# BEGIN ESHOP REMOTE V2\r?\n.*?^# END ESHOP REMOTE V2\r?\n?','')
    $settings=Get-SecuritySettings
    # Normalize explicit values in every existing Match context too; Include is evaluated separately.
    foreach ($name in $settings.Keys) {
        $body=[regex]::Replace($body,'(?im)^(\s*)'+$name+'\s+[^\r\n]*',('$1'+$name+' '+$settings[$name]))
    }
    $block=@($begin)+@($settings.Keys | ForEach-Object { $_+' '+$settings[$_] })+@($end)
    return ($block -join "`r`n")+"`r`n"+$body
}
function Resolve-SshServiceCommand([string]$Command,[string]$WindowsDirectory,[string]$ProgramData) {
    $tokens=@([regex]::Matches($Command,'"[^"]*"|[^\s"]+') | ForEach-Object { [Environment]::ExpandEnvironmentVariables($_.Value.Trim('"')) })
    $exe=Join-Path $WindowsDirectory 'System32\OpenSSH\sshd.exe'
    $config=Join-Path $ProgramData 'ssh\sshd_config'
    if ($tokens.Count -eq 0 -or $tokens[0] -ine $exe) { throw 'Unsupported SSH service executable; preserved' }
    $seen=$false
    for ($i=1;$i -lt $tokens.Count;$i++) {
        if ($tokens[$i] -eq '-f' -and -not $seen) {
            $i++; if ($i -ge $tokens.Count) { throw 'Missing -f path' }; $config=$tokens[$i];$seen=$true
        } elseif ($tokens[$i] -notin @('-D','-e')) { throw 'Unsupported service option; no takeover attempted' }
    }
    $allowed=@((Join-Path $ProgramData 'ssh\sshd_config'),(Join-Path $ProgramData 'EShop-RemoteOps\sshd_config'))
    if ($config -notin $allowed) { throw 'Custom SSH configuration path; preserved' }
    [pscustomobject]@{Exe=$exe; Config=$config; Dedicated=($config -eq $allowed[1])}
}
function ConvertTo-PolicyPlan($Json) {
    if ($Json -isnot [array] -or $Json.Count -ne 5) { throw 'Firewall plan must be a five-element root array' }
    $expected=@('EShop-RemoteOps-PeerIsolation-In','EShop-RemoteOps-PeerIsolation-Out','EShop-RemoteOps-SSH-DenyOtherSources','EShop-RemoteOps-SSH-DenyOtherDestinations','EShop-RemoteOps-SSH-AllowMac')
    $result=@()
    foreach ($row in $Json) {
        if (-not $row -or $row.PSObject.Properties['value'] -or $row.PSObject.Properties['Count']) { throw 'Wrapped firewall object refused' }
        $h=@{}; foreach ($p in $row.PSObject.Properties) {
            if ($p.Name -notin @('Name','Direction','Action','Protocol','LocalPort','LocalAddress','RemoteAddress','InterfaceAlias')) { throw 'Unknown plan property' }
            $h[$p.Name]=$p.Value
        }
        if ($h.Name -notin $expected) { throw 'Unknown owned firewall rule' }; $result+=,$h
    }
    if (@($result.Name | Sort-Object -Unique).Count -ne 5) { throw 'Duplicate firewall rule' }
    return $result
}
function Assert-SecureEffective([string[]]$Lines) {
    $ports=@($Lines | Where-Object { $_ -match '^port\s+' })
    if ($ports.Count -ne 1 -or $ports[0] -cne 'port 22') { throw 'Exactly one SSH port 22 is required' }
    $listeners=@($Lines | Where-Object { $_ -match '^listenaddress\s+' })
    if (-not $listeners.Count -or @($listeners | Where-Object { $_ -cnotmatch '^listenaddress (?:\[[^\]]+\]|[^\s:]+):22$' }).Count) { throw 'Additional/unknown SSH listen port refused' }
    $map=@{}
    foreach ($line in $Lines) { if ($line -match '^(\S+)\s+(.*)$') { $map[$Matches[1].ToLowerInvariant()]=$Matches[2].Trim() } }
    foreach ($pair in @(@('pubkeyauthentication','yes'),@('authenticationmethods','publickey'),@('passwordauthentication','no'),
        @('kbdinteractiveauthentication','no'),@('disableforwarding','yes'),@('strictmodes','yes'),@('port','22'))) {
        if ($map[$pair[0]] -cne $pair[1]) { throw ('Effective SSH security mismatch: '+$pair[0]) }
    }
    if ($map['authorizedkeyscommand'] -and $map['authorizedkeyscommand'] -ne 'none') { throw 'External key command requires review' }
    return $map
}
