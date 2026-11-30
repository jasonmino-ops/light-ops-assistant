#!/usr/bin/env python3
"""Deterministic local candidate/source archives. No deploy, installer execution or dependency downloads."""
import argparse, hashlib, json, pathlib, zipfile

PRODUCT = ['Install.cmd','Repair.cmd','Diagnose.cmd','E-Shop-Remote-Setup.ps1',
           'RemoteOps.Core.ps1','RemoteOps.Windows.ps1','RemoteOps.Transaction.ps1','RemoteOps.Recovery.ps1',
           'verify-remote.py','README.zh-CN.md','CHANGELOG.md','VERSION.json']

def digest(data):
    return hashlib.sha256(data).hexdigest()

def archive(path, files):
    with zipfile.ZipFile(path, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for name, data in sorted(files.items()):
            info = zipfile.ZipInfo(name, date_time=(2026,11,30,0,0,0))
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o100644 << 16
            z.writestr(info, data)
    with zipfile.ZipFile(path) as z:
        assert z.testzip() is None
        assert all(z.read(k) == v for k, v in files.items())

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('--output', required=True)
    args=ap.parse_args()
    tool=pathlib.Path(__file__).resolve().parent
    repo=tool.parents[2]
    out=pathlib.Path(args.output).resolve();out.mkdir(parents=True,exist_ok=True)
    files={name:(tool/name).read_bytes() for name in PRODUCT}
    field=repo/'docs/remote-ops/ES-REMOTE-SETUP-V2-01-FIELD.md'
    files['FIELD-CHECKLIST.zh-CN.md']=field.read_bytes()
    manifest=''.join(digest(data)+'  '+name+'\n' for name,data in sorted(files.items()))
    files['MANIFEST.sha256']=manifest.encode()
    candidate=out/'E-Shop-Remote-Setup-v2.0.0-candidate.2.zip'
    archive(candidate,files)
    source={str(f.relative_to(repo)):f.read_bytes() for directory in [tool,repo/'tests/remote-ops',repo/'docs/remote-ops']
            for f in directory.rglob('*') if f.is_file() and '__pycache__' not in f.parts and f.suffix not in ('.zip','.pyc')}
    source['SOURCE-MANIFEST.sha256']=''.join(digest(v)+'  '+k+'\n' for k,v in sorted(source.items())).encode()
    archive(out/'ES-REMOTE-SETUP-V2-01-source-and-review.zip',source)
    sums={p.name:digest(p.read_bytes()) for p in out.glob('*.zip')}
    (out/'SHA256SUMS.txt').write_text(''.join(v+'  '+k+'\n' for k,v in sorted(sums.items())))
    print(json.dumps({'Artifacts':sums,'ProductFiles':len(files),'SourceFiles':len(source)},indent=2))

if __name__=='__main__':main()
