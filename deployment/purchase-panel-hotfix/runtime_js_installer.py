import base64,hashlib,json,os,pwd,sys,tempfile
from pathlib import Path
root=Path('/home/frappe/frappe-bench')
work=Path(sys.argv[1]);mode=sys.argv[2]
records=json.loads((work/'files.json').read_text())
backup=work/'before.json'
def digest(data):return hashlib.sha256(data).hexdigest()
def atomic(path,data,uid,gid,permissions):
    path.parent.mkdir(parents=True,exist_ok=True)
    fd,name=tempfile.mkstemp(prefix='.pi-entry-',dir=path.parent)
    try:
        with os.fdopen(fd,'wb') as f:f.write(data);f.flush();os.fsync(f.fileno())
        os.chown(name,uid,gid);os.chmod(name,permissions);os.replace(name,path)
    finally:
        if os.path.exists(name):os.unlink(name)
if mode=='apply':
    saved={}
    for rel in records:
        if not (rel.startswith('apps/retail/retail/public/') or rel.startswith('.retail-image-assets/')) or '..' in Path(rel).parts:
            raise RuntimeError('Unsafe target')
        p=root/rel
        if p.exists():
            s=p.stat();saved[rel]={'data':base64.b64encode(p.read_bytes()).decode(),'uid':s.st_uid,'gid':s.st_gid,'mode':s.st_mode&0o777}
        else:saved[rel]=None
    backup.write_text(json.dumps(saved))
    for rel in records:
        data=(work/'files'/rel).read_bytes()
        if digest(data)!=records[rel]:raise RuntimeError('Payload hash mismatch')
        old=saved[rel];user=pwd.getpwnam('frappe')
        atomic(root/rel,data,old['uid'] if old else user.pw_uid,old['gid'] if old else user.pw_gid,old['mode'] if old else 0o644)
else:
    if backup.exists():
        saved=json.loads(backup.read_text())
        for rel,old in saved.items():
            p=root/rel
            if old is None:continue # Keep immutable new hashes accessible to in-flight clients.
            data=base64.b64decode(old['data']);current=digest(p.read_bytes())
            if current not in [records[rel],digest(data)]:raise RuntimeError('Concurrent modification: '+rel)
            atomic(p,data,old['uid'],old['gid'],old['mode'])
print('PRIVATE_FILES_'+mode.upper()+'_OK')
