import argparse,ipaddress,re
parser=argparse.ArgumentParser(description='Explicitly targeted PS5.1 candidate validation. Never changes live SSH/services/firewall. native-safe-temp uses only its random TEMP folder.')
parser.add_argument('--host',required=True);parser.add_argument('--user',required=True);parser.add_argument('--identity',required=True);parser.add_argument('--computer',required=True);parser.add_argument('--output')
options=parser.parse_args()
if str(ipaddress.IPv4Address(options.host))!=options.host or not re.fullmatch(r'[a-z0-9_][a-z0-9_.-]{0,19}',options.user) or not re.fullmatch(r'[A-Za-z0-9-]{1,63}',options.computer):parser.error('Invalid target identity')
import pathlib,base64,json,gzip,subprocess
root=pathlib.Path(__file__).resolve().parents[2]
tool=root/'tools/windows/remote-ops'
v={p.name:p.read_text(encoding='utf-8-sig') for p in tool.iterdir() if p.suffix in ('.ps1','.cmd')}
test=(root/'tests/remote-ops/remote-ops-v2.Tests.ps1').read_text()
test=test[test.index('$script:n=0'):]
test=test.replace('[Management.Automation.Language.Parser]::ParseFile($File,[ref]$t,[ref]$e)', '[Management.Automation.Language.Parser]::ParseInput((Get-Content $File -Raw),[ref]$t,[ref]$e)')
blob=base64.b64encode(json.dumps(v).encode()).decode()
prefix="""$ErrorActionPreference='Stop';Set-StrictMode -Version Latest
$virtual=([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('BLOB')) | ConvertFrom-Json)
$tool='C:\\SIMULATED\\remote-ops'
function Get-Content {param([Parameter(Position=0)]$Path,[switch]$Raw) $n=Split-Path -Leaf $Path;$p=$virtual.PSObject.Properties[$n];if(-not $p){throw 'Non-virtual read refused'};return $p.Value}
function Get-ChildItem {param($Path,$Filter) if($Path -ne $tool){throw 'Non-virtual enumeration refused'};foreach($p in $virtual.PSObject.Properties){if($p.Name -like '*.ps1'){[pscustomobject]@{FullName=(Join-Path $tool $p.Name)}}}}
# Core contains policy functions only; full Windows/entry/recovery sources are PARSED, never invoked.
. ([scriptblock]::Create($virtual.'RemoteOps.Core.ps1'))
""".replace('BLOB',blob)
script=prefix+'\n$messages=@(& {\n'+test+"\n})\n[pscustomobject]@{Status='PASS';PowerShell=$PSVersionTable.PSVersion.ToString();Messages=@($messages);HostMutations=$false;Execution='PURE_CORE_AND_MOCK_FIREWALL_ONLY'} | ConvertTo-Json -Depth 5 -Compress"
script="if ($env:COMPUTERNAME -cne '"+options.computer+"') {throw 'Wrong test target'};"+script
loader="$b=[Convert]::FromBase64String([Console]::In.ReadLine());$m=New-Object IO.MemoryStream;$m.Write($b,0,$b.Length);$m.Position=0;$g=New-Object IO.Compression.GZipStream($m,[IO.Compression.CompressionMode]::Decompress);$r=New-Object IO.StreamReader($g,[Text.Encoding]::UTF8);& ([scriptblock]::Create($r.ReadToEnd()))"
cmd='powershell.exe -NoLogo -NoProfile -NonInteractive -EncodedCommand '+base64.b64encode(loader.encode('utf-16le')).decode()
ssh_args=['ssh','-i',str(pathlib.Path(options.identity).expanduser()),'-o','IdentitiesOnly=yes','-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','UpdateHostKeys=no','-o','ControlMaster=no','-o','ControlPath=none','-o','ConnectTimeout=8',options.user+'@'+options.host,cmd]
p=subprocess.run(ssh_args,input=base64.b64encode(gzip.compress(script.encode()))+b'\n',capture_output=True,timeout=90)
out=p.stdout.decode('utf-8-sig',errors='replace').strip()
try:r=json.loads(out)
except Exception:r={'Status':'FAIL','Exit':p.returncode,'Output':out[:3000],'Error':p.stderr.decode(errors='replace')[:1500]}
if options.output:pathlib.Path(options.output).write_text(json.dumps(r,ensure_ascii=False,indent=2)+'\n')
print(json.dumps(r,ensure_ascii=False));raise SystemExit(0 if p.returncode==0 and r.get('Status')=='PASS' else 1)
