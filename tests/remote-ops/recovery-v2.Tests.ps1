# Executes actual recovery/transaction functions with temporary files and mocked Windows effects.
. (Join-Path $PSScriptRoot 'remote-ops-v2.Tests.ps1')
Load-Functions (Join-Path $tool 'RemoteOps.Recovery.ps1') @('Restore-SshSnapshot')
Load-Functions (Join-Path $tool 'RemoteOps.Transaction.ps1') @('New-SshTransaction','Cancel-UnchangedTransaction')
$testRoot=Join-Path ([IO.Path]::GetTempPath()) ('eshop-v2-test-'+[guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $testRoot | Out-Null
$script:aclMap=@{};$script:failStop=$false;$script:failStart=$false;$script:failACL=$false;$script:serviceEvents=@()
function Stop-Service { [CmdletBinding()]param($Name,[switch]$Force) if($script:failStop){throw 'INJECTED_STOP_FAILURE'};$script:serviceEvents+='Stop' }
function Set-Service { [CmdletBinding()]param($Name,$StartupType) $script:serviceEvents+=('Startup:'+$StartupType) }
function Start-Service { [CmdletBinding()]param($Name) if($script:failStart){throw 'INJECTED_START_FAILURE'};$script:serviceEvents+='Start' }
function Get-Service { param($Name) $o=[pscustomobject]@{};$o | Add-Member ScriptMethod WaitForStatus {param($a,$b)};return $o }
function Get-Acl { param($LiteralPath) [pscustomobject]@{Sddl=$(if($script:aclMap.ContainsKey($LiteralPath)){$script:aclMap[$LiteralPath]}else{'ORIGINAL-SDDL'})} }
function Set-Acl { param($LiteralPath,$AclObject) if($script:failACL){throw 'INJECTED_ACL_FAILURE'};$script:aclMap[$LiteralPath]=$AclObject.Sddl }
function New-Object {
 [CmdletBinding()]param([Parameter(Position=0)]$TypeName,[Parameter(Position=1)]$ArgumentList)
 if ($TypeName -eq 'Security.AccessControl.FileSecurity') {
  $o=[pscustomobject]@{Sddl=''};$o | Add-Member ScriptMethod SetSecurityDescriptorSddlForm {param($s)$this.Sddl=$s};return $o
 }
 Microsoft.PowerShell.Utility\New-Object @PSBoundParameters
}
try {
 $config=Join-Path $testRoot 'sshd_config';$key=Join-Path $testRoot 'new_authorized_keys';$backup=Join-Path $testRoot 'file-0.bin'
 [IO.File]::WriteAllBytes($backup,[byte[]](0,1,2,10,13,255))
 $s=[pscustomobject]@{Service=[pscustomobject]@{StartMode='Auto';State='Running'};Files=@(
  [pscustomobject]@{Path=$config;Existed=$true;Backup='file-0.bin';SHA256=(Get-FileHash $backup -Algorithm SHA256).Hash;SDDL='ORIGINAL-SDDL'},
  [pscustomobject]@{Path=$key;Existed=$false;Backup=$null;SHA256=$null;SDDL=$null})}
 foreach($iteration in 1..2) {
  [IO.File]::WriteAllText($config,'candidate');[IO.File]::WriteAllText($key,'new key')
  Restore-SshSnapshot $s $testRoot
  Assert ((Get-FileHash $config -Algorithm SHA256).Hash -eq $s.Files[0].SHA256) 'exact original bytes restored'
  Assert ((Get-Acl $config).Sddl -eq 'ORIGINAL-SDDL') 'original ACL restored'
  Assert (-not (Test-Path $key)) 'previously absent key removed'
 }
 Assert ($script:serviceEvents -contains 'Start' -and $script:serviceEvents[-1] -eq 'Startup:Automatic') 'service startup restored after recovery'
 [IO.File]::WriteAllText($config,'candidate');$script:failStop=$true
 Throws {Restore-SshSnapshot $s $testRoot} 'stop failure is not recovery PASS'
 Assert ([IO.File]::ReadAllText($config) -eq 'candidate') 'failed stop precedes restore writes'
 $script:failStop=$false;$script:failACL=$true
 Throws {Restore-SshSnapshot $s $testRoot} 'ACL failure is not recovery PASS';$script:failACL=$false
 $script:failStart=$true
 Throws {Restore-SshSnapshot $s $testRoot} 'restart failure is not recovery PASS';$script:failStart=$false
 Restore-SshSnapshot $s $testRoot
 Assert ((Get-FileHash $config -Algorithm SHA256).Hash -eq $s.Files[0].SHA256) 'failed recovery can resume idempotently'
 $s.Service.StartMode='Disabled';$s.Service.State='Running';$script:serviceEvents=@()
 Restore-SshSnapshot $s $testRoot
 Assert ($script:serviceEvents[-1] -eq 'Startup:Disabled') 'running-but-disabled original mode restored'
 # Actual transaction creation: task registration and readiness readback simulated; target files never changed.
 $script:root=Join-Path $testRoot 'root';New-Item -ItemType Directory $script:root | Out-Null
 function Protect-Path {param($Path,[switch]$Directory) if ($script:failProtect) { throw 'INJECTED_PROTECT_FAILURE' }}
 $script:failProtect=$false
 function Assert-NoReparse {param($Path)}
 function Assert-TrustedRoot {param($Path)}
 function Write-SafeText {param($Path,$Text) [IO.File]::WriteAllText($Path,$Text)}
 function Read-StrictText {param($Path) [IO.File]::ReadAllText($Path)}
 function Get-CimInstance {param($ClassName) [pscustomobject]@{UUID='TEST-UUID'} }
 function New-ScheduledTaskSettingsSet {param([switch]$StartWhenAvailable,[switch]$AllowStartIfOnBatteries,[switch]$DontStopIfGoingOnBatteries,$RestartCount,$RestartInterval,$ExecutionTimeLimit) @{Retries=$RestartCount} }
 function New-ScheduledTaskPrincipal {param($UserId,$LogonType,$RunLevel) [pscustomobject]@{UserId=$UserId} }
 function New-ScheduledTaskAction {param($Execute,$Argument) [pscustomobject]@{Execute=$Execute;Arguments=$Argument} }
 function New-ScheduledTaskTrigger {param([switch]$Once,$At) [pscustomobject]@{At=$At} }
 $script:tasks=@{};$script:failRegister=$false;$script:badReady=$false
 function Register-ScheduledTask {param($TaskName,$Action,$Trigger,$Settings,$Principal) if($script:failRegister){throw 'INJECTED_REGISTER_FAILURE'};$script:tasks[$TaskName]=[pscustomobject]@{Actions=$Action;Principal=$Principal;State='Ready'} }
 function Get-ScheduledTask { [CmdletBinding()]param($TaskName) if(-not $script:tasks.ContainsKey($TaskName)){throw 'Task not registered'};$script:tasks[$TaskName] }
 function Unregister-ScheduledTask { [CmdletBinding(SupportsShouldProcess=$true)]param($TaskName) $script:tasks.Remove($TaskName) }
 function Start-ScheduledTask {param($TaskName)
  $args=$script:tasks[$TaskName].Actions.Arguments;$m=[regex]::Match($args,'-Transaction "([^"]+)"');$tx=$m.Groups[1].Value
  [IO.File]::WriteAllText((Join-Path $tx 'ready.json'),(@{Transaction=(Split-Path -Leaf $tx);SID='S-1-5-18';Status=$(if($script:badReady){'FAIL'}else{'SYSTEM_READY'})}|ConvertTo-Json))
 }
 # PSScriptRoot inside extracted function is this tests dir. Supply only the copied recovery source fixture.
 # Rebind its source path to the actual reviewed module without executing that module.
 $t=$null;$e=$null;$ast=[Management.Automation.Language.Parser]::ParseFile((Join-Path $tool 'RemoteOps.Transaction.ps1'),[ref]$t,[ref]$e)
 $f=$ast.FindAll({param($x)$x -is [Management.Automation.Language.FunctionDefinitionAst]},$true)|Where-Object Name -eq 'New-SshTransaction'
 $definition=$f.Extent.Text.Replace("(Join-Path `$PSScriptRoot 'RemoteOps.Recovery.ps1')",("'"+(Join-Path $tool 'RemoteOps.Recovery.ps1').Replace("'","''")+"'"))
 . ([scriptblock]::Create($definition))
 $env:WINDIR=$testRoot
 $ctx=[pscustomobject]@{Config=$config;Service=[pscustomobject]@{PathName='sshd.exe';StartMode='Auto';State='Running'}}
 $before=(Get-FileHash $config -Algorithm SHA256).Hash
 $script:failRegister=$true;Throws {New-SshTransaction $ctx $key $testRoot} 'task registration failure prevents activation';$script:failRegister=$false
 Assert ((Get-FileHash $config -Algorithm SHA256).Hash -eq $before) 'task failure leaves original config bytes'
 $script:badReady=$true;Throws {New-SshTransaction $ctx $key $testRoot} 'bad SYSTEM readiness rejected';$script:badReady=$false
 Assert ($script:tasks.Count -eq 0) 'readiness task cleaned after failure'
 $transaction=New-SshTransaction $ctx $key $testRoot
 Assert (Test-Path (Join-Path $transaction 'snapshot.sha256')) 'snapshot checksum exists'
 Assert ($script:tasks.Count -eq 1) 'exact one rollback task remains armed'
 Assert ((Get-FileHash $config -Algorithm SHA256).Hash -eq $before) 'arming never changes SSH configuration'
 Cancel-UnchangedTransaction $transaction
 Assert ($script:tasks.Count -eq 0) 'unchanged cancellation removes only its armed task'
 Assert ((Read-StrictText (Join-Path $script:root 'pending.json') | ConvertFrom-Json).State -eq 'ABORTED_UNCHANGED') 'unchanged cancellation is resumable'
 Assert ((Get-FileHash $config -Algorithm SHA256).Hash -eq $before) 'unchanged cancellation preserves concurrent content'
 # Execute the real atomic writer against temporary files; ACL application is the only mocked operation.
 Load-Functions (Join-Path $tool 'RemoteOps.Windows.ps1') @('Write-SafeText')
 $marker=Join-Path $testRoot 'atomic-marker.json'
 Write-SafeText $marker '{"Status":"COMPLETE"}'
 Assert ((Read-StrictText $marker | ConvertFrom-Json).Status -eq 'COMPLETE') 'new marker is complete'
 $script:failProtect=$true
 Throws {Write-SafeText $marker '{"Status":"BAD"}'} 'temp protection failure prevents replacement'
 Assert ((Read-StrictText $marker | ConvertFrom-Json).Status -eq 'COMPLETE') 'failed write keeps previous complete marker'
 $absent=Join-Path $testRoot 'must-not-exist.json'
 Throws {Write-SafeText $absent '{"Status":"BAD"}'} 'temp failure does not publish new marker'
 Assert (-not (Test-Path $absent)) 'no empty commit-like marker on failure'
 $script:failProtect=$false
 Write-SafeText $marker '{"Status":"REPLACED"}'
 Assert ((Read-StrictText $marker | ConvertFrom-Json).Status -eq 'REPLACED') 'existing marker replaced completely'
 Write-Output "PASS: $script:n cumulative assertions including actual recovery function with real temp bytes, ACL/service/task fault mocks. SYSTEM/PS5.1/FIELD still pending."
} finally { Remove-Item -LiteralPath $testRoot -Recurse -Force }
