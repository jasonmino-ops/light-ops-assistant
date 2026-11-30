# Dependency-free PowerShell tests. No Windows configuration entry point is executed.
Set-StrictMode -Version Latest
$ErrorActionPreference='Stop'
$repo=Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
$tool=Join-Path $repo 'tools/windows/remote-ops'
. (Join-Path $tool 'RemoteOps.Core.ps1')
$script:n=0
function Assert($Value,[string]$Message) { $script:n++;if (-not $Value) { throw "FAIL: $Message" } }
function Throws([scriptblock]$Action,[string]$Message) { $threw=$false;try { & $Action | Out-Null } catch {$threw=$true};Assert $threw $Message }
function Load-Functions([string]$File,[string[]]$Names) {
 $t=$null;$e=$null;$ast=[Management.Automation.Language.Parser]::ParseFile($File,[ref]$t,[ref]$e)
 Assert (@($e).Count -eq 0) "parse $File"
 foreach ($name in $Names) {
  $f=@($ast.FindAll({param($x) $x -is [Management.Automation.Language.FunctionDefinitionAst]},$true) | Where-Object Name -eq $name)
  Assert ($f.Count -eq 1) "one function $name"
  . ([scriptblock]::Create($f[0].Extent.Text.Replace(('function '+$name+'('),('function script:'+$name+'('))))
 }
}
foreach ($file in Get-ChildItem $tool -Filter '*.ps1') { Load-Functions $file.FullName @() }
foreach ($ip in @('0.0.0.0','100.64.0.0','100.90.209.71','100.127.255.255','255.255.255.255')) { Assert ((ConvertFrom-IPv4Number (ConvertTo-IPv4Number $ip)) -eq $ip) "IPv4 $ip" }
foreach ($ip in @('1.2.3','010.1.1.1','::1','1.2.3.256','1.2.3.4/32',"1.2.3.4`n")) { Throws { ConvertTo-IPv4Number $ip } 'noncanonical IPv4' }
foreach ($ip in @('100.63.255.255','100.128.0.0','100.100.100.100','192.168.1.1')) { Throws { Assert-TailscaleIPv4 $ip } 'not TS device' }
$rng=New-Object Random(727)
foreach ($iteration in 1..100) {
 $numbers=@(0,4294967295,[uint64]$rng.Next(1,2147483647),[uint64]$rng.Next(1,2147483647)) | Sort-Object -Unique
 $ranges=@(Get-IPv4ExclusionRanges @($numbers | ForEach-Object {ConvertFrom-IPv4Number $_}));$covered=[uint64]0
 foreach ($r in $ranges) { $e=$r -split '-';$lo=ConvertTo-IPv4Number $e[0];$hi=ConvertTo-IPv4Number $e[1];Assert ($lo -le $hi) 'ordered interval';$covered+=$hi-$lo+1 }
 Assert ($covered+$numbers.Count -eq 4294967296) 'complete complement partition'
}
function In-Range([string]$IP,$Ranges) {
 $n=ConvertTo-IPv4Number $IP
 foreach ($r in $Ranges) {
  if ($r -eq 'Any') {return $true};if ($r -match ':') {continue};$e=$r -split '-'
  if ($e.Count -eq 1 -and $e[0] -eq $IP) {return $true}
  if ($e.Count -eq 2 -and $n -ge (ConvertTo-IPv4Number $e[0]) -and $n -le (ConvertTo-IPv4Number $e[1])) {return $true}
 };return $false
}
$plan=@(Get-RemoteOpsFirewallPlan '100.80.1.2' 'Tailscale')
$src=$plan | Where-Object Name -eq 'EShop-RemoteOps-SSH-DenyOtherSources';$dst=$plan | Where-Object Name -eq 'EShop-RemoteOps-SSH-DenyOtherDestinations'
foreach ($s in @('100.90.209.71','100.90.209.70','100.90.209.72','100.76.182.12','192.168.18.41','8.8.8.8','0.0.0.0','255.255.255.255')) {
 foreach ($d in @('100.80.1.2','192.168.18.54','127.0.0.1','8.8.8.8')) {
  Assert (((In-Range $s $src.RemoteAddress) -or (In-Range $d $dst.LocalAddress)) -eq (-not ($s -eq '100.90.209.71' -and $d -eq '100.80.1.2'))) 'broad automatic Allow cannot defeat explicit block'
 }
}
Assert ($src.RemoteAddress -contains '::/1' -and $src.RemoteAddress -contains '8000::/1' -and $src.RemoteAddress -notcontains '::/0') 'Windows IPv6 complement'
$peer=$plan | Where-Object Name -eq 'EShop-RemoteOps-PeerIsolation-Out'
Assert (-not (In-Range '100.100.100.100' $peer.RemoteAddress)) 'MagicDNS preserved'
Assert (-not (In-Range '100.90.209.71' $peer.RemoteAddress)) 'manager preserved'
Assert (In-Range '100.80.1.3' $peer.RemoteAddress) 'peer isolated'
$round=@(ConvertTo-PolicyPlan (ConvertFrom-Json -InputObject (ConvertTo-Json -InputObject $plan -Depth 8)))
Assert ($round.Count -eq 5) 'five root-array records survive JSON roundtrip'
Throws { ConvertTo-PolicyPlan ([pscustomobject]@{value=$plan;Count=5}) } 'PS5 wrapper rejected'
Throws { ConvertTo-PolicyPlan @($round[0]) } 'partial plan rejected'
$bad=ConvertFrom-Json -InputObject (ConvertTo-Json -InputObject $plan -Depth 8);$bad[4].Name=$bad[0].Name
Throws { ConvertTo-PolicyPlan $bad } 'duplicate plan rejected'
$entry=Get-RemoteOpsPublicKey;$key='ssh-ed25519 '+($entry -split 'ssh-ed25519 ')[1]
foreach ($text in @('',"# retained`n",'ssh-rsa AAAA other',($entry+"`r`n"),('command="echo hi",from="100.90.209.71" '+$key+"`n"),($key+"`n"))) {
 $merged=Merge-CodexKey $text $key $entry
 Assert ($merged.Text.StartsWith($text)) 'old key bytes/options preserved'
 Assert ((Merge-CodexKey $merged.Text $key $entry).Text -ceq $merged.Text) 'key repeat idempotent'
}
Throws { Merge-CodexKey ("bad"+[char]0) $key $entry } 'UTF16 key rejected'
foreach ($body in @("# default`nAuthorizedKeysFile .ssh/authorized_keys`nMatch Group administrators`n AuthorizedKeysFile __PROGRAMDATA__/ssh/administrators_authorized_keys`n",(Get-RemoteOpsConfig 'pc' 'C:\keys' 'C:\host'),"PasswordAuthentication yes`nMatch User pc`n PasswordAuthentication yes`n DisableForwarding no`n")) {
 $secure=Merge-SecureConfig $body
 Assert ((Merge-SecureConfig $secure) -ceq $secure) 'secure config repeat idempotent'
 Assert ($secure -notmatch '(?im)^\s*PasswordAuthentication yes') 'all explicit Match password overrides normalized'
 Assert ($secure -match '(?m)^DisableForwarding yes') 'global forwarding kill switch'
 Assert ($secure -match 'AuthorizedKeysFile|PasswordAuthentication no') 'preserved configuration'
}
Throws { Merge-SecureConfig '# BEGIN ESHOP REMOTE V2' } 'damaged config marker refused'
$effective=@('pubkeyauthentication yes','authenticationmethods publickey','passwordauthentication no','kbdinteractiveauthentication no','disableforwarding yes','strictmodes yes','port 22','listenaddress 0.0.0.0:22','listenaddress [::]:22','authorizedkeyscommand none')
$null=Assert-SecureEffective $effective
foreach ($setting in @('pubkeyauthentication','authenticationmethods','passwordauthentication','kbdinteractiveauthentication','disableforwarding','strictmodes','port')) {
 $bad=@($effective | Where-Object { $_ -notlike ($setting+' *') });Throws { Assert-SecureEffective $bad } "missing $setting fails closed"
}
Throws { Assert-SecureEffective ($effective+@('passwordauthentication yes')) } 'unsafe Include/Match fails closed'
Throws { Assert-SecureEffective ($effective+@('port 2222')) } 'additional global SSH port refused'
Throws { Assert-SecureEffective ($effective+@('listenaddress 0.0.0.0:2222')) } 'additional ListenAddress port refused'
# Mock the actual reused firewall adapter and drive repeat, tamper and failure paths.
Load-Functions (Join-Path $tool 'RemoteOps.Windows.ps1') @('Set-FirewallPlan','Assert-FirewallPlan')
$script:rules=@{};$script:enforcement='Enforced';$script:enabled='True';$script:writeFailure=$false
function Get-NetFirewallProfile { param($PolicyStore) foreach ($n in @('Domain','Private','Public')) { [pscustomobject]@{Name=$n;Enabled=$script:enabled;DefaultInboundAction='Block';AllowLocalFirewallRules='True'} } }
function Get-NetFirewallRule { [CmdletBinding()]param($PolicyStore,$Name) if ($script:rules.ContainsKey($Name)) {$script:rules[$Name]} }
function New-NetFirewallRule {
 [CmdletBinding()]param($Name,$DisplayName,$Group,$Enabled,$Profile,$PolicyStore,$Direction,$Action,$Protocol,$LocalPort='Any',$RemotePort='Any',$RemoteAddress='Any',$LocalAddress='Any',$InterfaceAlias='Any')
 if ($script:writeFailure) {throw 'INJECTED_NETSECURITY_FAILURE'}
 $script:rules[$Name]=[pscustomobject]@{Name=$Name;Enabled=$Enabled;Profile=$Profile;Direction=$Direction;Action=$Action;Protocol=$Protocol;LocalPort=$LocalPort;RemotePort=$RemotePort;RemoteAddress=$RemoteAddress;LocalAddress=$LocalAddress;InterfaceAlias=$InterfaceAlias;PrimaryStatus='OK';EnforcementStatus=$script:enforcement}
}
function Set-NetFirewallRule { [CmdletBinding()]param($Name,$Enabled,$Profile,$PolicyStore,$Direction,$Action,$Protocol,$LocalPort,$RemotePort,$RemoteAddress,$LocalAddress,$InterfaceAlias) New-NetFirewallRule @PSBoundParameters }
function Get-NetFirewallAddressFilter {param([Parameter(ValueFromPipeline)]$Rule)process{$Rule}}
function Get-NetFirewallPortFilter {param([Parameter(ValueFromPipeline)]$Rule)process{$Rule}}
function Get-NetFirewallInterfaceFilter {param([Parameter(ValueFromPipeline)]$Rule)process{$Rule}}
$script:rules['Tailscale-In']=[pscustomobject]@{Name='Tailscale-In';RemoteAddress='Any'}
Set-FirewallPlan $plan;Assert-FirewallPlan $plan;Set-FirewallPlan $plan;Assert-FirewallPlan $plan
Assert ($script:rules.Count -eq 6 -and $script:rules['Tailscale-In'].RemoteAddress -eq 'Any') 'five owned rules, automatic rule unchanged'
foreach ($state in @('ProfileInactive','DisabledInProfile','LocalFirewallRulesDisallowed',$null)) {
 $script:rules[$src.Name].EnforcementStatus=$state;Throws {Assert-FirewallPlan $plan} 'unenforced/inactive/GPO/UNKNOWN rejected'
}
$script:rules[$src.Name].EnforcementStatus=[pscustomobject]@{value=@('ProfileInactive','Enforced')};Assert-FirewallPlan $plan
$script:rules[$src.Name].RemoteAddress='Any';Throws {Assert-FirewallPlan $plan} 'source block drift rejected';Set-FirewallPlan $plan
$script:enabled='False';Throws {Assert-FirewallPlan $plan} 'disabled profile rejected';$script:enabled='True'
$script:writeFailure=$true;Throws {Set-FirewallPlan $plan} 'native mutation failure terminates';$script:writeFailure=$false
# AST-level write-surface checks: entry is never sourced/executed.
$source=Get-Content (Join-Path $tool 'E-Shop-Remote-Setup.ps1') -Raw
Assert ($source -notmatch 'Add-WindowsCapability|Remove-WindowsCapability|msiexec.*AnyDesk|Set-NetFirewallProfile') 'no OpenSSH/AnyDesk installation or profile rewrite'
Assert ($source.IndexOf("if (`$Mode -eq 'Diagnose')") -lt $source.IndexOf('New-Item -ItemType Directory')) 'Diagnose exits before mutations'
Assert ($source.IndexOf('Assert-FirewallPlan $early') -lt $source.IndexOf('$installer=Get-VerifiedInstaller')) 'security floor before tailnet join'
Assert ($source.IndexOf('$tx=New-SshTransaction') -lt $source.IndexOf('[IO.File]::WriteAllText($keyPath')) 'SYSTEM recovery armed before SSH writes'
Assert ($source -notmatch 'StrictHostKeyChecking=no|--auth-key|Set-ExecutionPolicy|Start-Transcript') 'no trust bypass or auth secret logging'
$windows=Get-Content (Join-Path $tool 'RemoteOps.Windows.ps1') -Raw
Assert ($windows -match 'Get-AuthenticodeSignature' -and $windows -match 'Get-FileHash' -and $windows -match 'https://pkgs.tailscale.com/stable/') 'retained signed/hash-pinned TS supply chain'
foreach ($mode in @('Install','Repair','Diagnose')) {
 $cmd=Get-Content (Join-Path $tool ($mode+'.cmd')) -Raw
 Assert ($cmd -match (' -Mode '+$mode) -and $cmd -match 'DisableDelayedExpansion' -and $cmd -match '-Verb RunAs') "launcher $mode"
}
Write-Output "PASS: $script:n assertions. Pure policy + actual firewall adapter with mocks + syntax/write boundaries. No FIELD/Windows installation performed."
