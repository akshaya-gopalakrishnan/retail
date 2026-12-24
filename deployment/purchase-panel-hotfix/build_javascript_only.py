#!/usr/bin/env python3
"""Build the approved JS-only Total hotfix in an isolated container. No live writes."""
import datetime
import hashlib
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import sys

ROOT = '/home/frappe/frappe-bench'
PROJECT = 'retail-total-india'

def run(args, **kwargs):
    return subprocess.run([str(a) for a in args], check=True, text=True, **kwargs)

def output(args):
    return run(args, capture_output=True).stdout.strip()

def cp_from(container, source, destination):
    run(['docker','cp','-L',container+':'+source,destination])

def cp_to(source, container, destination):
    run(['docker','cp',source,container+':'+destination])

if os.geteuid()!=0 or socket.gethostname()!='srv2205855':
    raise SystemExit('STOP: run as root on srv2205855 only')
package=json.loads(Path(sys.argv[1]).read_text())
manifest=package['manifest']
if len(manifest)!=3 or any(not r['file'].startswith('retail/public/js/forms/') for r in manifest):
    raise SystemExit('STOP: unexpected source scope')
containers={}
for service in ['backend','frontend']:
    ids=output(['docker','ps','--filter','label=com.docker.compose.project='+PROJECT,
        '--filter','label=com.docker.compose.service='+service,'--format','{{.ID}}']).split()
    if len(ids)!=1:raise SystemExit('STOP: expected one running '+service)
    containers[service]=ids[0]
backend,frontend=containers['backend'],containers['frontend']
base=output(['docker','inspect','--format','{{.Image}}',backend])
if output(['docker','inspect','--format','{{.Image}}',frontend])!=base:
    raise SystemExit('STOP: backend/frontend images differ')
image=json.loads(output(['docker','image','inspect','--format','{{json .Config}}',base]))
labels=json.loads(output(['docker','inspect','--format','{{json .Config.Labels}}',backend]))
compose=Path(labels['com.docker.compose.project.config_files'])
work=Path(labels['com.docker.compose.project.working_dir'])
if ',' in str(compose) or not compose.is_file():raise SystemExit('STOP: unexpected Compose topology')
stamp=datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%dT%H%M%SZ')+'-'+str(os.getpid())
backup=Path('/var/backups/retail-pi-entry-hotfix')/stamp
backup.mkdir(parents=True,mode=0o700)
print('BACKUP:',backup,flush=True)
cp_from(backend,ROOT+'/apps/retail',backup/'app')
cp_from(backend,ROOT+'/sites/assets/retail/.',backup/'public.before')
for filename in ['assets.json','assets-rtl.json']:
    cp_from(backend,ROOT+'/sites/assets/'+filename,backup/filename)
shutil.copy2(compose,backup/'compose.before.json')
old_assets=json.loads((backup/'assets.json').read_text())
rtl=json.loads((backup/'assets-rtl.json').read_text())
if any(not key.startswith('rtl_') for key in rtl):
    raise SystemExit('STOP: unexpected RTL manifest shadow keys; review before building')
old_url=old_assets['retail_desk.bundle.js']
for record in manifest:
    rel=record['file'];private=backup/'app'/rel
    public=backup/'public.before'/Path(rel).relative_to('retail/public')
    for path in [private,public]:
        if hashlib.sha256(path.read_bytes()).hexdigest()!=record['before']:
            raise SystemExit('STOP: source changed or differs: '+str(path))
# Build from the actual deployed app plus the publicly served source tree.
shutil.copytree(backup/'public.before',backup/'app/retail/public',dirs_exist_ok=True)
patchtree=backup/'patch-tree'
for record in manifest:
    target=patchtree/record['file'];target.parent.mkdir(parents=True,exist_ok=True)
    shutil.copy2(backup/'app'/record['file'],target)
patchfile=backup/'approved.patch';patchfile.write_text(package['patch'])
run(['git','apply','--check',patchfile],cwd=patchtree)
run(['git','apply',patchfile],cwd=patchtree)
for record in manifest:
    path=patchtree/record['file']
    if hashlib.sha256(path.read_bytes()).hexdigest()!=record['after']:
        raise SystemExit('STOP: candidate hash mismatch')
    shutil.copy2(path,backup/'app'/record['file'])
builder='retail-pi-build-'+stamp.lower()
tag='retail-erpnext:pi-entry-js-'+stamp.lower()
run(['docker','run','-d','--name',builder,'--network','none',
    '--label','retail.pi.hotfix.builder=1','--entrypoint','/bin/sleep',base,'infinity'])
try:
    # No live sites/logs volumes are attached to this build container.
    live_mounts=json.loads(output(['docker','inspect','--format','{{json .Mounts}}',backend]))
    isolated_mounts=json.loads(output(['docker','inspect','--format','{{json .Mounts}}',builder]))
    sources={m.get('Source') for m in live_mounts}
    if any(m.get('Source') in sources for m in isolated_mounts):
        raise RuntimeError('STOP: isolated builder shares a live mount')
    run(['docker','exec','-u','root',builder,'env/bin/python','-c',
        'import shutil;from pathlib import Path;p=Path("'+ROOT+'/apps/retail");assert not p.is_symlink();shutil.rmtree(p);p.mkdir()'])
    cp_to(str(backup/'app')+'/.',builder,ROOT+'/apps/retail')
    run(['docker','exec','-u','root',builder,'chown','-R','frappe:frappe',ROOT+'/apps/retail'])
    print('BUILDING: isolated Retail assets; live services unchanged.',flush=True)
    build='from pathlib import Path;import subprocess;from retail.build_image_assets import image_build_configuration\nwith image_build_configuration(Path.cwd()):\n subprocess.run(["bench","build","--app","retail","--production"],check=True)'
    run(['docker','exec','-w',ROOT,builder,'env/bin/python','-c',build])
    cp_from(builder,ROOT+'/sites/assets/assets.json',backup/'build.assets.json')
    built=json.loads((backup/'build.assets.json').read_text())
    url=built['retail_desk.bundle.js']
    if url==old_url or not url.startswith('/assets/retail/dist/js/retail_desk.bundle.') or not url.endswith('.js'):
        raise RuntimeError('STOP: expected a new Retail Desk bundle')
    final=backup/'public.after'
    shutil.copytree(backup/'public.before',final)
    for record in manifest:
        shutil.copy2(backup/'app'/record['file'],final/Path(record['file']).relative_to('retail/public'))
    name=Path(url).name
    cp_from(builder,ROOT+'/apps/retail/retail/public/dist/js/'+name,final/'dist/js'/name)
    map_path=ROOT+'/apps/retail/retail/public/dist/js/'+name+'.map'
    if output(['docker','exec',builder,'env/bin/python','-c','from pathlib import Path;print(Path('+repr(map_path)+').is_file())'])=='True':
        cp_from(builder,map_path,final/'dist/js'/(name+'.map'))
    # Keep every previous hashed file and all existing CSS/layout mappings.
    assets_after=dict(old_assets);assets_after['retail_desk.bundle.js']=url
    (backup/'assets.after.json').write_text(json.dumps(assets_after,indent=2)+'\n')
    cp_to(str(final)+'/.',builder,ROOT+'/apps/retail/retail/public')
    cp_to(backup/'assets.after.json',builder,ROOT+'/sites/assets/assets.json')
    cp_to(backup/'assets-rtl.json',builder,ROOT+'/sites/assets/assets-rtl.json')
    run(['docker','exec','-u','root',builder,'chown','-R','frappe:frappe',ROOT+'/apps/retail',ROOT+'/sites/assets'])
    for record in manifest:
        run(['docker','exec',builder,'node','--check',ROOT+'/apps/retail/'+record['file']])
    run(['docker','exec',builder,'node','--check',ROOT+'/apps/retail/retail/public/dist/js/'+name])
    run(['docker','exec','-w',ROOT,builder,'env/bin/python','-m','retail.build_asset_manifest'])
    cp_from(builder,ROOT+'/.retail-image-assets',backup/'image-assets.after')
    run(['docker','commit','--change','ENTRYPOINT '+json.dumps(image.get('Entrypoint') or []),
        '--change','CMD '+json.dumps(image.get('Cmd') or []),builder,tag])
    # Prepare an image pin for the existing release file; do not apply it yet.
    config=json.loads(compose.read_text())
    cohort=[]
    ids=output(['docker','ps','--filter','label=com.docker.compose.project='+PROJECT,'--format','{{.ID}}']).split()
    for cid in ids:
        if output(['docker','inspect','--format','{{.Image}}',cid])!=base:continue
        item=json.loads(output(['docker','inspect','--format','{{json .Config.Labels}}',cid]))
        service=item.get('com.docker.compose.service')
        spec=config.get('services',{}).get(service)
        if not spec or 'image' not in spec:raise RuntimeError('STOP: cannot persist image for '+str(service))
        spec['image']=tag;cohort.append({'id':cid,'service':service})
    (backup/'compose.after.json').write_text(json.dumps(config,indent=2)+'\n')
    rendered=json.loads(output(['docker','compose','--project-directory',work,'-f',backup/'compose.after.json','--profile','*','config','--format','json']))
    if any(rendered['services'][s]['image']!=tag for s in ['backend','frontend']):
        raise RuntimeError('STOP: prepared image pin does not resolve')
    state={'host':'srv2205855','project':PROJECT,'base_image':base,'image':tag,
        'containers':containers,'cohort':cohort,'compose':str(compose),'work':str(work),
        'manifest':manifest,'old_url':old_url,'new_url':url,'backup':str(backup),'status':'BUILT_NOT_APPLIED'}
    (backup/'state.json').write_text(json.dumps(state,indent=2)+'\n')
    print('READY: approved JS-only image built; no live code, assets, caches or services changed.',flush=True)
    print('IMAGE:',tag,flush=True)
    print('STATE:',backup/'state.json',flush=True)
finally:
    # Only the isolated, non-serving builder is removed; live containers stay up.
    run(['docker','rm','-f','-v',builder])
