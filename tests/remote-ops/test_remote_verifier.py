import base64
import contextlib
import hashlib
import importlib.util
import io
import json
import pathlib
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT=pathlib.Path(__file__).resolve().parents[2]
SPEC=importlib.util.spec_from_file_location('verifier',ROOT/'tools/windows/remote-ops/verify-remote.py')
verifier=importlib.util.module_from_spec(SPEC);SPEC.loader.exec_module(verifier)
BLOB=base64.b64encode(b'unit-test-public-host-identity').decode()
FP='SHA256:'+base64.b64encode(hashlib.sha256(base64.b64decode(BLOB)).digest()).decode().rstrip('=')
TX='tx-'+'a'*32
ARGS=['verify-remote.py','--host','100.80.1.2','--user','pc','--identity','/nonexistent/never-read-key',
      '--fingerprint',FP,'--transaction',TX,'--computer','TESTPC','--confirm']

class Result:
    def __init__(self,out='',err='',code=0):self.stdout=out;self.stderr=err;self.returncode=code

def responses():
    return [Result('100.80.1.2 ssh-ed25519 '+BLOB+'\n'),
            Result(json.dumps({'Computer':'TESTPC','User':'TESTPC\\pc','Connection':'100.90.209.71 12345 100.80.1.2 22'})),
            Result(json.dumps({'SSH':{'EffectiveOnDisk':['authenticationmethods publickey','passwordauthentication no','kbdinteractiveauthentication no','disableforwarding yes']}})),
            Result(err='Authentications that can continue: publickey\n',code=255),
            Result(err='open failed: administratively prohibited',code=255),
            Result(json.dumps({'Status':'REMOTE_SSH_CONFIRMED'}))]

class VerifierTests(unittest.TestCase):
    def execute(self,values,args=ARGS):
        with patch.object(sys,'argv',args),patch.object(verifier,'run',side_effect=values) as runner,contextlib.redirect_stdout(io.StringIO()) as output:
            verifier.main()
            return runner.call_count,json.loads(output.getvalue())
    def test_success_has_narrow_commit(self):
        calls,result=self.execute(responses())
        self.assertEqual(calls,6);self.assertEqual(result['Commit']['Status'],'REMOTE_SSH_CONFIRMED')
        self.assertEqual(result['FIELD'],'PENDING_OTHER_SCENARIOS')
    def test_default_never_commits(self):
        calls,result=self.execute(responses(),ARGS[:-1])
        self.assertEqual(calls,5);self.assertEqual(result['Commit'],'NOT_REQUESTED')
    def test_bad_pin_never_authenticates(self):
        bad=responses();bad[0]=Result('100.80.1.2 ssh-ed25519 '+base64.b64encode(b'other').decode())
        with self.assertRaisesRegex(RuntimeError,'Host identity'):
            self.execute(bad)
    def test_bad_target_never_confirms(self):
        bad=responses();bad[1]=Result(json.dumps({'Computer':'OTHER','Connection':'100.90.209.71 1 100.80.1.2 22'}))
        with self.assertRaisesRegex(RuntimeError,'Unexpected device'):self.execute(bad)
    def test_password_offering_never_confirms(self):
        bad=responses();bad[3]=Result(err='Authentications that can continue: publickey,password\n',code=255)
        with self.assertRaisesRegex(RuntimeError,'publickey-only'):self.execute(bad)
    def test_forwarding_accepted_never_confirms(self):
        bad=responses();bad[4]=Result(code=0)
        with self.assertRaisesRegex(RuntimeError,'Forwarding'):self.execute(bad)
    def test_config_security_mismatch(self):
        bad=responses();bad[2]=Result(json.dumps({'SSH':{'EffectiveOnDisk':['passwordauthentication yes']}}))
        with self.assertRaisesRegex(RuntimeError,'security mismatch'):self.execute(bad)

if __name__=='__main__':unittest.main()
