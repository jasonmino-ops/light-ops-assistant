. (Join-Path $PSScriptRoot 'remote-ops-v2.Tests.ps1')
Load-Functions (Join-Path $tool 'RemoteOps.Windows.ps1') @('Wait-Tailscale')
$script:started=0;$script:killed=0;$script:disposed=0;$script:ts='mock-tailscale'
function New-State([string]$Backend='Running') {
 [pscustomobject]@{BackendState=$Backend;AuthURL='';Self=[pscustomobject]@{Online=$true};CurrentTailnet=[pscustomobject]@{MagicDNSSuffix='tail87a6cf.ts.net'};
  Peer=[pscustomobject]@{manager=[pscustomobject]@{TailscaleIPs=@('100.90.209.71');DNSName='jasonmac-mini.tail87a6cf.ts.net.'}};TailscaleIPs=@('100.80.1.2')}
}
$script:state=New-State 'NeedsLogin'
function Get-TSStatus {$script:state}
function Start-Sleep {param($Seconds)}
function Start-Process {param($FilePath,$ArgumentList,[switch]$NoNewWindow,[switch]$PassThru)
 $script:started++;$o=[pscustomobject]@{HasExited=$false;ExitCode=0}
 $o|Add-Member ScriptMethod Kill {$script:killed++;$this.HasExited=$true}
 $o|Add-Member ScriptMethod WaitForExit {}
 $o|Add-Member ScriptMethod Dispose {$script:disposed++}
 return $o
}
Throws {Wait-Tailscale 0} 'login deadline returns resumable failure'
Assert ($script:started -eq 1 -and $script:killed -eq 1 -and $script:disposed -eq 1) 'only own login CLI stopped/disposed'
$script:state=New-State
Assert ((Wait-Tailscale 0) -eq '100.80.1.2') 'resume after manual login succeeds'
Assert ($script:started -eq 1) 'existing Running Tailscale not restarted or relogged'
$script:state.CurrentTailnet.MagicDNSSuffix='wrong.example'
Throws {Wait-Tailscale 0} 'wrong account/tailnet preserved and refused'
$script:state=New-State;$script:state.Peer.manager.DNSName='wrong.example'
Throws {Wait-Tailscale 0} 'wrong manager peer identity refused'
$script:state=New-State;$script:state.TailscaleIPs=@('100.108.88.51')
Throws {Wait-Tailscale 0} 'protected target refused'
$script:state=New-State 'NeedsLogin';$script:state.AuthURL='https://evil.example/auth'
Throws {Wait-Tailscale 0} 'unexpected login URL refused'
Assert ($script:killed -eq 2 -and $script:disposed -eq 2) 'failed URL flow cleans only its login process'
$wd=Join-Path ([IO.Path]::GetTempPath()) 'Windows';$pd=Join-Path ([IO.Path]::GetTempPath()) 'ProgramData'
$exe=Join-Path $wd 'System32\OpenSSH\sshd.exe';$config=Join-Path $pd 'EShop-RemoteOps\sshd_config'
Assert (-not (Resolve-SshServiceCommand ('"'+$exe+'"') $wd $pd).Dedicated) 'default SSH service preserved'
Assert ((Resolve-SshServiceCommand ('"'+$exe+'" -f "'+$config+'"') $wd $pd).Dedicated) 'original dedicated SSH service preserved'
Throws {Resolve-SshServiceCommand ('"'+$exe+'" -o PasswordAuthentication=yes') $wd $pd} 'service option override refused'
Throws {Resolve-SshServiceCommand ('"'+$exe+'" -f') $wd $pd} 'incomplete service command refused'
Throws {Resolve-SshServiceCommand 'unknown.exe' $wd $pd} 'unknown service executable preserved'
Write-Output "PASS: $script:n cumulative assertions including timeout/resume/identity failures and default/dedicated command parsing."
