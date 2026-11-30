#!/usr/bin/env python3
"""Codex/administrator verification from approved management Mac. Never trusts an unpinned host.
Default verifies only. --confirm performs the narrowly scoped pending-transaction commit.
"""
import argparse, base64, hashlib, ipaddress, json, pathlib, re, subprocess, tempfile

def run(argv, *, timeout=40):
    return subprocess.run(argv, capture_output=True, text=True, timeout=timeout)

def encoded(script):
    return ['powershell.exe', '-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand',
            base64.b64encode(script.encode('utf-16le')).decode()]

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--host', required=True)
    ap.add_argument('--user', required=True)
    ap.add_argument('--identity', required=True, help='Existing authorized private-key path; never copied or printed')
    ap.add_argument('--fingerprint', required=True, help='SHA256 fingerprint read independently from Windows connection.txt')
    ap.add_argument('--transaction', required=True)
    ap.add_argument('--computer', required=True)
    ap.add_argument('--confirm', action='store_true', help='Commit only after all probes pass, within authorized FIELD')
    args = ap.parse_args()
    ip = ipaddress.IPv4Address(args.host)
    if str(ip) != args.host or ip not in ipaddress.IPv4Network('100.64.0.0/10'):
        ap.error('Canonical Tailscale IPv4 required')
    if not re.fullmatch(r'[a-z0-9_][a-z0-9_.-]{0,19}', args.user):
        ap.error('Unsupported local user')
    if not re.fullmatch(r'tx-[a-f0-9]{32}', args.transaction):
        ap.error('Invalid transaction')
    if not re.fullmatch(r'SHA256:[A-Za-z0-9+/]{43}', args.fingerprint):
        ap.error('Expected SHA256 host fingerprint')
    scan = run(['ssh-keyscan', '-T', '8', '-t', 'ed25519', args.host])
    pinned = []
    for line in scan.stdout.splitlines():
        parts = line.split()
        if len(parts) != 3 or parts[1] != 'ssh-ed25519':
            continue
        digest = base64.b64encode(hashlib.sha256(base64.b64decode(parts[2], validate=True)).digest()).decode().rstrip('=')
        if 'SHA256:' + digest == args.fingerprint:
            pinned.append(line)
    if len(pinned) != 1:
        raise RuntimeError('Host identity mismatch/unavailable; no SSH authentication attempted')
    with tempfile.TemporaryDirectory(prefix='eshop-host-pin-') as directory:
        hosts = pathlib.Path(directory) / 'known_hosts'
        hosts.write_text(pinned[0] + '\n')
        base = ['ssh', '-i', str(pathlib.Path(args.identity).expanduser()), '-l', args.user,
                '-o', 'IdentitiesOnly=yes', '-o', 'BatchMode=yes', '-o', 'PasswordAuthentication=no',
                '-o', 'KbdInteractiveAuthentication=no', '-o', 'NumberOfPasswordPrompts=0',
                '-o', 'StrictHostKeyChecking=yes', '-o', 'UpdateHostKeys=no',
                '-o', 'ControlMaster=no', '-o', 'ControlPath=none', '-o', 'ConnectTimeout=8',
                '-o', 'UserKnownHostsFile=' + str(hosts), '-o', 'GlobalKnownHostsFile=/dev/null']
        def ps(script):
            p = run(base + [args.host, ' '.join(encoded(script))])
            if p.returncode:
                raise RuntimeError('SSH/remote command failed; no confirmation performed')
            return json.loads(p.stdout.lstrip('\ufeff').strip())
        identity = ps("[pscustomobject]@{Computer=$env:COMPUTERNAME;User=[Security.Principal.WindowsIdentity]::GetCurrent().Name;Connection=$env:SSH_CONNECTION} | ConvertTo-Json -Compress")
        if identity['Computer'].lower() != args.computer.lower() or identity['Connection'].split()[0] != '100.90.209.71':
            raise RuntimeError('Unexpected device/management source')
        setup = "$env:ProgramData+'\\EShop-RemoteOps\\" + args.transaction + "\\setup\\E-Shop-Remote-Setup.ps1'"
        report = ps('& (' + setup + ') -Mode Diagnose')
        settings = dict(line.split(' ', 1) for line in report['SSH']['EffectiveOnDisk'])
        for name, value in [('authenticationmethods', 'publickey'), ('passwordauthentication', 'no'),
                            ('kbdinteractiveauthentication', 'no'), ('disableforwarding', 'yes')]:
            if settings.get(name) != value:
                raise RuntimeError('Effective security mismatch: ' + name)
        none = run(base + ['-v', '-o', 'PubkeyAuthentication=no', '-o', 'PreferredAuthentications=none', args.host, 'hostname'])
        offered = re.findall(r'Authentications that can continue: ([^\r\n]+)', none.stderr)
        if none.returncode != 255 or not offered or any(method.strip() != 'publickey' for method in offered):
            raise RuntimeError('Unauthenticated probe did not offer publickey-only')
        forward = run(base + ['-W', '127.0.0.1:22', args.host])
        if forward.returncode != 255 or 'administratively prohibited' not in forward.stderr:
            raise RuntimeError('Forwarding probe did not prove denial')
        result = {'Computer': identity['Computer'], 'HostFingerprint': args.fingerprint,
                  'PublicKeyAndCommand': 'PASS', 'PublicKeyOnly': 'PASS', 'ForwardingDenied': 'PASS',
                  'Commit': 'NOT_REQUESTED', 'FIELD': 'PENDING_OTHER_SCENARIOS'}
        if args.confirm:
            result['Commit'] = ps('& (' + setup + ') -Mode Repair -ConfirmRemote -Transaction ' + args.transaction)
        print(json.dumps(result, ensure_ascii=False, indent=2))

if __name__ == '__main__':
    main()
