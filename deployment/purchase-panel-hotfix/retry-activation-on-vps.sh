sudo python3 - <<'PYVPS'
import fcntl,hashlib,json,os,socket,subprocess,sys
from pathlib import Path
if os.geteuid()!=0 or socket.gethostname()!='srv2205855':
    raise SystemExit('STOP: wrong host/user')
p=Path('/var/backups/retail-pi-entry-hotfix/20261224T060151Z-2152538')
lock=open(p/'activation.lock','a')
fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
state=p/'state.json'
if json.loads(state.read_text()).get('status')!='BUILT_NOT_APPLIED':
    raise SystemExit('STOP: state changed; preserve it and inspect')
f=p/'activate.py'
s=f.read_text()
before='bb7bbeb3ad05e089d3d55eda60f4c0433280a6f20efe1e3352f5998931c9eab8'
after='9cfd2347709921436d566df2000993ab44f0d8466db4ebd9cb70c3c9eae435d0'
replacements=[["qty=P/'qty-stage';qty.mkdir(exist_ok=False)\nfor r in s['manifest']:\n    p=qty/r['file'];p.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(P/'app'/r['file'],p)\npatch=P/'quantity.patch';patch.write_text(package['quantity_patch'])\nrun(['git','apply','--check',patch],cwd=qty);run(['git','apply',patch],cwd=qty)\nrecord=package['quantity_manifest'];rel=record['file'];new=qty/rel\nif sha(new)!=record['after']:raise RuntimeError('STOP: quantity patch result differs')\n", "qty=P/'qty-stage'\nrecord=package['quantity_manifest'];rel=record['file'];new=qty/rel\nif not qty.exists():\n    qty.mkdir()\n    for r in s['manifest']:\n        p=qty/r['file'];p.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(P/'app'/r['file'],p)\n    patch=P/'quantity.patch';patch.write_text(package['quantity_patch'])\n    run(['git','apply','--check',patch],cwd=qty);run(['git','apply',patch],cwd=qty)\nif sha(new)!=record['after']:raise RuntimeError('STOP: quantity patch result differs')\nos.chmod(new,0o644)\n"], ["    cp(new,name,B+'/apps/retail/'+rel)\n", '    cp(new,name,B+\'/apps/retail/\'+rel)\n    de(name,\'import os,pwd;u=pwd.getpwnam("frappe");p=__import__("sys").argv[1];os.chown(p,u.pw_uid,u.pw_gid);os.chmod(p,0o644)\',B+\'/apps/retail/\'+rel)\n']]
digest=hashlib.sha256(s.encode()).hexdigest()
if digest==before:
    for old,new in replacements:
        if s.count(old)!=1:raise SystemExit('STOP: unexpected script content')
        s=s.replace(old,new)
    if hashlib.sha256(s.encode()).hexdigest()!=after:
        raise SystemExit('STOP: corrected script checksum mismatch')
    backup=p/'activate.before-permission-repair.py'
    if backup.exists():raise SystemExit('STOP: repair backup exists')
    backup.write_bytes(f.read_bytes())
    temporary=p/'activate.permission-repair.tmp'
    temporary.write_text(s)
    os.chmod(temporary,0o600)
    temporary.replace(f)
elif digest!=after:
    raise SystemExit('STOP: script changed; preserve it and inspect')
compile(s,str(f),'exec')
fcntl.flock(lock,fcntl.LOCK_UN)
lock.close()
subprocess.run([sys.executable,str(f),str(state),str(p/'activation-package.json')],check=True)
PYVPS
