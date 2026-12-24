#!/usr/bin/env python3
"""Read-only topology/code/asset gate for the approved Total Retail hotfix."""
import json
import os
import shutil
import socket
import subprocess

if os.geteuid() != 0 or socket.gethostname() != 'srv2205855':
    raise SystemExit('STOP: run as root on srv2205855 only')

def output(args):
    return subprocess.check_output(args, text=True).strip()

expected = {
'retail/domains/purchase/line_fill.py':'c05202f5e9b39c7fb5585640a59c1277b62800e041a70ff995669b610cfbc3eb',
'retail/public/js/forms/purchase_invoice_item_panel.js':'51aa2c0f431a2955edad6b58815bcb3002823ee4370dfd472eeff1d6b3902138',
'retail/public/js/forms/purchase_history.js':'6fed294c995a6d1c7d11c465f7c5e767a8b80131eb556c6acdbf7315dc7a66bf',
'retail/public/js/forms/purchase_stock_identity.js':'20e8f994dde20d28a04168b83a2a0a8d19b425c563af67c647f346dc979adac2',
'retail/public/js/forms/transaction_items.js':'c491062080f777b5f810a36fec3daaff5d17b3bea26efac65a0faee0e6a23e65'
}
probe = r'''
import hashlib,json,os,shutil,sys
from pathlib import Path
root=Path('/home/frappe/frappe-bench')
print('TOOLS',json.dumps({name:shutil.which(name) for name in ['node','yarn','bench','git','patch']}))
print('TOTAL_SITE_PRESENT', (root/'sites/total.celestial.it.com/site_config.json').is_file())
print('ASSETS_REALPATH',str((root/'sites/assets').resolve()))
for rel,digest in json.loads(sys.argv[1]).items():
    path=root/'apps/retail'/rel
    actual=hashlib.sha256(path.read_bytes()).hexdigest() if path.is_file() else 'MISSING'
    print('SOURCE',rel,'MATCH' if actual==digest else 'MISMATCH',actual)
for name in ['assets/assets.json','sites/assets/assets.json']:
    path=root/name
    if path.is_file():
        data=json.loads(path.read_text())
        print('MANIFEST',name,data.get('retail_desk.bundle.js'))
path=root/'sites/assets/retail'
print('RETAIL_ASSETS_REALPATH',str(path.resolve()))
print('BUNDLE_FILES',json.dumps([p.name for p in (root/'apps/retail/retail/public/dist/js').glob('retail_desk.bundle.*.js')]))
if (root/'apps/frappe/node_modules/esbuild/bin/esbuild').exists():print('ESBUILD_PRESENT',True)
'''
print('HOST',socket.gethostname(),'git',shutil.which('git'))
for service in ['backend','frontend']:
    ids=output(['docker','ps','--filter','label=com.docker.compose.project=retail-total-india',
        '--filter','label=com.docker.compose.service='+service,'--format','{{.ID}}']).split()
    if len(ids)!=1:raise SystemExit('STOP: expected one running Total '+service)
    container=ids[0]
    print(output(['docker','inspect','--format',
        '{{.Name}} image={{.Config.Image}} image_id={{.Image}} command={{json .Config.Cmd}}',container]))
    labels=json.loads(output(['docker','inspect','--format','{{json .Config.Labels}}',container]))
    print('COMPOSE',json.dumps({k:v for k,v in labels.items() if k in [
        'com.docker.compose.project.working_dir','com.docker.compose.project.config_files']}))
    mounts=json.loads(output(['docker','inspect','--format','{{json .Mounts}}',container]))
    print('CODE_ASSET_MOUNTS',json.dumps([{'source':m.get('Source'),'destination':m.get('Destination'),'writable':m.get('RW')} for m in mounts if m.get('Destination','').startswith('/home/frappe')]))
    print(output(['docker','exec','-w','/home/frappe/frappe-bench',container,
        'env/bin/python','-c',probe,json.dumps(expected)]))
print('READ-ONLY PREFLIGHT COMPLETE. No files, services, caches or records changed.')
