import argparse,ipaddress,re
parser=argparse.ArgumentParser(description='Explicitly targeted PS5.1 candidate validation. Never changes live SSH/services/firewall. native-safe-temp uses only its random TEMP folder.')
parser.add_argument('--host',required=True);parser.add_argument('--user',required=True);parser.add_argument('--identity',required=True);parser.add_argument('--computer',required=True);parser.add_argument('--output')
options=parser.parse_args()
if str(ipaddress.IPv4Address(options.host))!=options.host or not re.fullmatch(r'[a-z0-9_][a-z0-9_.-]{0,19}',options.user) or not re.fullmatch(r'[A-Za-z0-9-]{1,63}',options.computer):parser.error('Invalid target identity')
import pathlib,base64,gzip,subprocess,json
root=pathlib.Path(__file__).resolve().parents[2];tool=root/'tools/windows/remote-ops'
sources={n:(tool/n).read_text(encoding='utf-8-sig') for n in ['RemoteOps.Windows.ps1','RemoteOps.Recovery.ps1']}
blob=base64.b64encode(json.dumps(sources).encode()).decode()
script=r'''$ErrorActionPreference='Stop';Set-StrictMode -Version Latest
$utf8=New-Object Text.UTF8Encoding($false);[Console]::OutputEncoding=$utf8;$OutputEncoding=$utf8
$source=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('BLOB')) | ConvertFrom-Json
foreach($name in @('Protect-Path','Assert-NoReparse','Assert-TrustedRoot','Write-SafeText','Read-StrictText','Protect-KeyFile','Assert-SafeWriteParent','Restore-SshSnapshot')) {
 $text=if($name -eq 'Restore-SshSnapshot'){$source.'RemoteOps.Recovery.ps1'}else{$source.'RemoteOps.Windows.ps1'}
 $t=$null;$e=$null;$a=[Management.Automation.Language.Parser]::ParseInput($text,[ref]$t,[ref]$e)
 if(@($e).Count){throw 'Source parse failed'}
 $f=@($a.FindAll({param($x)$x -is [Management.Automation.Language.FunctionDefinitionAst]},$true) | Where-Object Name -eq $name)
 . ([scriptblock]::Create($f[0].Extent.Text))
}
# Service effects are mocked before invoking the actual file restoration function.
$script:events=@()
function Stop-Service {[CmdletBinding()]param($Name,[switch]$Force)$script:events+='MOCK_STOP'}
function Set-Service {[CmdletBinding()]param($Name,$StartupType)$script:events+='MOCK_STARTUP'}
function Start-Service {[CmdletBinding()]param($Name)$script:events+='MOCK_START'}
function Get-Service {param($Name)$o=[pscustomobject]@{};$o|Add-Member ScriptMethod WaitForStatus {param($a,$b)};return $o}
$dir=Join-Path $env:TEMP ('eshop-v2-safe-test-'+[guid]::NewGuid().ToString('N'))
$script:count=0
function Check($Condition,[string]$Label){$script:count++;if(-not $Condition){throw $Label}}
try {
 New-Item -ItemType Directory -Path $dir | Out-Null;Protect-Path $dir -Directory;Assert-TrustedRoot $dir
 $file=Join-Path $dir 'test-config.txt';Write-SafeText $file 'original';Write-SafeText $file 'replacement'
 Check ((Read-StrictText $file) -ceq 'replacement') 'Atomic replacement failed'
 Assert-SafeWriteParent $file ''
 $oldAcl=(Get-Acl -LiteralPath $file).Sddl
 $backup=Join-Path $dir 'file-0.bin';Copy-Item $file $backup;Protect-Path $backup
 $hash=(Get-FileHash $backup -Algorithm SHA256).Hash
 Write-SafeText $file 'candidate'
 $key=Join-Path $dir 'authorized_keys';Write-SafeText $key 'PUBLIC TEST ONLY';Protect-KeyFile $key ([Security.Principal.WindowsIdentity]::GetCurrent().User.Value)
 $a=Get-Acl $key
 Check ($a.GetOwner([Security.Principal.SecurityIdentifier]).Value -eq 'S-1-5-32-544') 'Key owner incorrect'
 Check ($a.AreAccessRulesProtected -and @($a.Access).Count -eq 2) 'Key DACL incorrect'
 $snapshot=[pscustomobject]@{Service=[pscustomobject]@{State='Running';StartMode='Auto'};Files=@(
 [pscustomobject]@{Path=$file;Existed=$true;Backup='file-0.bin';SHA256=$hash;SDDL=$oldAcl},
 [pscustomobject]@{Path=$key;Existed=$false;Backup=$null;SHA256=$null;SDDL=$null})}
 Restore-SshSnapshot $snapshot $dir
 Check ((Get-FileHash $file -Algorithm SHA256).Hash -ceq $hash) 'Exact byte restore failed'
 Check ((Get-Acl $file).Sddl -ceq $oldAcl) 'Exact SDDL restore failed'
 Check (-not (Test-Path $key)) 'New file not removed'
 Check ($script:events.Count -eq 4) 'Service mock boundary failed'
 [pscustomobject]@{Status='PASS';Assertions=$script:count;PowerShell=$PSVersionTable.PSVersion.ToString();Actual='TEMP_FILE_ATOMIC_WRITE_AND_SID_ACL_AND_BYTE_SDDL_RESTORE';ServiceEffects='MOCK_ONLY';LiveSSHConfigChanged=$false;LiveFirewallChanged=$false;SYSTEM='NOT_TESTED'} | ConvertTo-Json -Compress
} finally {if(Test-Path $dir){Remove-Item -LiteralPath $dir -Recurse -Force}}
'''.replace('BLOB',blob)
script="if ($env:COMPUTERNAME -cne '"+options.computer+"') {throw 'Wrong test target'};"+script
loader="$b=[Convert]::FromBase64String([Console]::In.ReadLine());$m=New-Object IO.MemoryStream;$m.Write($b,0,$b.Length);$m.Position=0;$g=New-Object IO.Compression.GZipStream($m,[IO.Compression.CompressionMode]::Decompress);$r=New-Object IO.StreamReader($g,[Text.Encoding]::UTF8);& ([scriptblock]::Create($r.ReadToEnd()))"
cmd='powershell.exe -NoLogo -NoProfile -NonInteractive -EncodedCommand '+base64.b64encode(loader.encode('utf-16le')).decode()
ssh_args=['ssh','-i',str(pathlib.Path(options.identity).expanduser()),'-o','IdentitiesOnly=yes','-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','UpdateHostKeys=no','-o','ControlMaster=no','-o','ControlPath=none','-o','ConnectTimeout=8',options.user+'@'+options.host,cmd]
p=subprocess.run(ssh_args,input=base64.b64encode(gzip.compress(script.encode()))+b'\n',capture_output=True,timeout=60)
out=p.stdout.decode('utf-8-sig',errors='replace').strip()
try:r=json.loads(out)
except Exception:r={'Status':'FAIL','Exit':p.returncode,'Output':out[:2000],'Error':p.stderr.decode(errors='replace')[:2000]}

if options.output:pathlib.Path(options.output).write_text(json.dumps(r,ensure_ascii=False,indent=2)+'\n')
print(json.dumps(r,ensure_ascii=False));raise SystemExit(0 if p.returncode==0 and r.get('Status')=='PASS' else 1)
