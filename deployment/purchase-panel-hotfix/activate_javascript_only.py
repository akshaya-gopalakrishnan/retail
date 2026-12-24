"""Activate built Total JS assets, including decimal entry; no worker/service restart."""
import datetime,fcntl,hashlib,json,os,shutil,socket,subprocess,sys,tempfile
from pathlib import Path
B='/home/frappe/frappe-bench';D='total.celestial.it.com'
def run(a,**kw):return subprocess.run([str(x) for x in a],check=True,**kw)
def out(a):return run(a,text=True,capture_output=True).stdout.strip()
def de(cid,code,*args):return out(['docker','exec','-u','root','-w',B,cid,'env/bin/python','-c',code,*args])
def cp(src,cid,dst):run(['docker','cp',src,cid+':'+dst])
def get(cid,src,dst):run(['docker','cp','-L',cid+':'+src,dst])
def sha(p):return hashlib.sha256(Path(p).read_bytes()).hexdigest()
def atomic_host(path,data):
    path=Path(path);meta=path.stat();fd,name=tempfile.mkstemp(dir=path.parent,prefix='.pi-release-')
    try:
        with os.fdopen(fd,'wb') as f:f.write(data);f.flush();os.fsync(f.fileno())
        shutil.copystat(path,name);os.chown(name,meta.st_uid,meta.st_gid);os.replace(name,path)
    finally:
        if os.path.exists(name):os.unlink(name)
def state_save():S.write_text(json.dumps(s,indent=2)+'\n')
def cache():
    run(['docker','exec','-w',B,backend,'bench','--site',D,'clear-cache'])
    de(backend,'from retail.build_asset_manifest import clear_runtime_asset_cache;clear_runtime_asset_cache('+repr(B)+')')
def link_and_manifest(target,url):
    code='''import json,os,tempfile
from pathlib import Path
assets=Path('/home/frappe/frappe-bench/sites/assets')
link=assets/('.pi-switch-'+str(os.getpid()))
link.symlink_to(sys.argv[1],target_is_directory=True)
link.replace(assets/'retail')
p=assets/'assets.json';data=json.loads(p.read_text());data['retail_desk.bundle.js']=sys.argv[2]
fd,n=tempfile.mkstemp(dir=assets,prefix='.pi-assets-')
with os.fdopen(fd,'w') as f:json.dump(data,f,indent=2);f.flush();os.fsync(f.fileno())
os.chmod(n,0o644);os.chown(n,p.stat().st_uid,p.stat().st_gid);os.replace(n,p)
'''
    de(backend,'import sys\n'+code,target,url)
def health(url=None,expected=None,size=None):
    args=['curl','--noproxy','*','--http1.1','--resolve',D+':443:127.0.0.1','--max-time','20','--fail','--silent','--show-error']
    if size is not None:
        args+=['-H','Content-Type: application/x-www-form-urlencoded','--data-binary','@-','https://'+D+'/api/method/frappe.ping']
        r=run(args,input=('probe='+'x'*size).encode(),capture_output=True)
        if json.loads(r.stdout).get('message')!='pong':raise RuntimeError('Ping failed')
    else:
        r=run(args+['https://'+D+url+'?pi_entry='+str(os.getpid())],capture_output=True)
        if hashlib.sha256(r.stdout).hexdigest()!=expected:raise RuntimeError('Served asset hash mismatch: '+url)
def restore():
    if s.get('old_public_link'):
        link_and_manifest(s['old_public_link'],s['old_url'])
    for item in reversed(s.get('runtime',[])):
        run(['docker','exec','-u','root','-w',B,item['id'],'env/bin/python',item['path']+'/installer.py',item['path'],'rollback'])
    if s.get('compose_written'):
        current=sha(s['compose'])
        if current not in [s['compose_after_sha'],sha(P/'compose.before.json')]:raise RuntimeError('Concurrent Compose edit; preserve it and inspect backup')
        atomic_host(s['compose'],(P/'compose.before.json').read_bytes())
    cache();s['status']='ROLLED_BACK';state_save();print('ROLLED BACK. New immutable hashes/directories retained for active clients.')
if os.geteuid()!=0 or socket.gethostname()!='srv2205855':raise SystemExit('STOP: wrong host/user')
S=Path(sys.argv[1]).resolve();P=S.parent
lock=open(P/'activation.lock','a');fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
s=json.loads(S.read_text());backend=s['containers']['backend'];frontend=s['containers']['frontend']
if '--rollback' in sys.argv:
    restore();raise SystemExit()
if s.get('status')!='BUILT_NOT_APPLIED':raise SystemExit('STOP: state is not an unapplied build')
package=json.loads(Path(sys.argv[2]).read_text())
if sha(s['compose'])!=sha(P/'compose.before.json'):raise SystemExit('STOP: release configuration changed')
for item in s['cohort']:
    if out(['docker','inspect','--format','{{.Image}}',item['id']])!=s['base_image']:raise SystemExit('STOP: container changed')
    check='import hashlib,json;from pathlib import Path\nfor r in json.loads(__import__("sys").argv[1]):\n p=Path("'+B+'/apps/retail")/r["file"];assert hashlib.sha256(p.read_bytes()).hexdigest()==r["before"],str(p)'
    de(item['id'],check,json.dumps(s['manifest']))
if b'captureQtyScan' in (P/'public.after/dist/js'/Path(s['new_url']).name).read_bytes():
    raise SystemExit('STOP: panel is bundled; rebuild quantity change before activation')
current=de(backend,'from pathlib import Path;import json;p=Path("'+B+'/sites/assets");assert p.joinpath("retail").is_symlink();assert json.loads((p/"assets.json").read_text())["retail_desk.bundle.js"]=='+repr(s['old_url'])+';print(p.joinpath("retail").readlink())')
s['old_public_link']=current
health(size=65536)
# Upgrade the built, unused image and its staged public tree with the tested qty patch.
qty=P/'qty-stage'
record=package['quantity_manifest'];rel=record['file'];new=qty/rel
if not qty.exists():
    qty.mkdir()
    for r in s['manifest']:
        p=qty/r['file'];p.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(P/'app'/r['file'],p)
    patch=P/'quantity.patch';patch.write_text(package['quantity_patch'])
    run(['git','apply','--check',patch],cwd=qty);run(['git','apply',patch],cwd=qty)
if sha(new)!=record['after']:raise RuntimeError('STOP: quantity patch result differs')
os.chmod(new,0o644)
shutil.copy2(new,P/'app'/rel);shutil.copy2(new,P/'public.after'/Path(rel).relative_to('retail/public'))
old_image=s['image'];name='retail-pi-qty-'+str(os.getpid());new_image=old_image+'-qty1'
config=json.loads(out(['docker','image','inspect','--format','{{json .Config}}',old_image]))
run(['docker','run','-d','--name',name,'--network','none','--label','retail.pi.hotfix.builder=1','--entrypoint','/bin/sleep',old_image,'infinity'])
try:
    cp(new,name,B+'/apps/retail/'+rel)
    de(name,'import os,pwd;u=pwd.getpwnam("frappe");p=__import__("sys").argv[1];os.chown(p,u.pw_uid,u.pw_gid);os.chmod(p,0o644)',B+'/apps/retail/'+rel)
    run(['docker','exec',name,'node','--check',B+'/apps/retail/'+rel])
    run(['docker','commit','--change','ENTRYPOINT '+json.dumps(config.get('Entrypoint') or []),'--change','CMD '+json.dumps(config.get('Cmd') or []),'--change','LABEL retail.pi.hotfix.builder=0',name,new_image])
finally:run(['docker','rm','-f','-v',name])
s['image']=new_image
for r in s['manifest']:
    if r['file']==rel:r['after']=record['after']
compose=json.loads((P/'compose.after.json').read_text())
for item in s['cohort']:compose['services'][item['service']]['image']=new_image
(P/'compose.after.json').write_text(json.dumps(compose,indent=2)+'\n')
run(['docker','compose','--project-directory',s['work'],'-f',P/'compose.after.json','--profile','*','config','--quiet'])
# Stage new immutable files in the old snapshot too: rollback cannot cause asset 404s.
bundle=Path(s['new_url']).name
oldroot=de(backend,'from pathlib import Path;print(Path("'+B+'/sites/assets/retail").resolve())')
if not oldroot.startswith(B+'/sites/assets/.retail-public-'):raise RuntimeError('Unexpected shared-public path')
for f in (P/'public.after/dist/js').glob(bundle+'*'):
    cp(f,backend,oldroot+'/dist/js/'+f.name)
    de(backend,'import os,pwd;u=pwd.getpwnam("frappe");os.chown(__import__("sys").argv[1],u.pw_uid,u.pw_gid)',oldroot+'/dist/js/'+f.name)
newroot=de(backend,'import tempfile;from pathlib import Path;p=Path(tempfile.mkdtemp(dir="'+B+'/sites/assets",prefix=".retail-public-pi-"));p.chmod(0o755);print(p)')
cp(str(P/'public.after')+'/.',backend,newroot)
de(backend,'import os,pwd;from pathlib import Path;p=Path(__import__("sys").argv[1]);assert p.parent==Path("'+B+'/sites/assets") and p.name.startswith(".retail-public-pi-");u=pwd.getpwnam("frappe");\nfor q in [p,*p.rglob("*")]:os.chown(q,u.pw_uid,u.pw_gid)',newroot)
s['new_public_link']=Path(newroot).name
# Private code and baked metadata are updated on all matching Total app containers,
# so restarting an existing container or recreating it cannot restore stale assets.
deploy=P/'deploy';deploy.mkdir()
files=deploy/'files';files.mkdir();records={}
for r in s['manifest']:
    relative='apps/retail/'+r['file'];p=files/relative;p.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(P/'app'/r['file'],p);records[relative]=sha(p)
for f in (P/'public.after/dist/js').glob(bundle+'*'):
    relative='apps/retail/retail/public/dist/js/'+f.name;p=files/relative;p.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(f,p);records[relative]=sha(p)
for f in (P/'image-assets.after').iterdir():
    if not f.is_file():continue
    relative='.retail-image-assets/'+f.name;p=files/relative;p.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(f,p);records[relative]=sha(p)
(deploy/'files.json').write_text(json.dumps(records));(deploy/'installer.py').write_text(package['installer'])
s['runtime']=[];s['status']='ACTIVATING';state_save()
try:
    for item in s['cohort']:
        path='/tmp/retail-pi-activate-'+str(os.getpid())
        de(item['id'],'from pathlib import Path;Path('+repr(path)+').mkdir(mode=0o700)')
        cp(str(deploy)+'/.',item['id'],path)
        entry={'id':item['id'],'service':item['service'],'path':path};s['runtime'].append(entry);state_save()
        run(['docker','exec','-u','root','-w',B,item['id'],'env/bin/python',path+'/installer.py',path,'apply'])
        get(item['id'],path+'/before.json',P/('runtime-'+item['id']+'.json'))
    # Switch only Retail public content and its Desk JS mapping. Old hashes remain.
    link_and_manifest(s['new_public_link'],s['new_url'])
    s['compose_written']=True;s['compose_after_sha']=sha(P/'compose.after.json');state_save()
    atomic_host(s['compose'],(P/'compose.after.json').read_bytes())
    cache()
    health(s['new_url'],sha(P/'public.after/dist/js'/bundle))
    for r in s['manifest']:
        url='/assets/retail/'+str(Path(r['file']).relative_to('retail/public'))
        health(url,r['after'])
    for size in [65536,1048576]:health(size=size)
    s['status']='APPLIED';state_save()
    print('PASS: request reuse, retry protection and decimal quantity entry activated.')
    print('PASS: served JavaScript hashes match; 64 KiB/1 MiB pings passed.')
    print('No container, nginx or Python worker restart/reload was performed.')
    print('IMAGE:',new_image);print('STATE:',S)
    print('Preserve unsaved work, then hard-refresh the cashier browser before retesting.')
except BaseException:
    print('Activation failed: restoring prior code/assets/configuration.');restore();raise
