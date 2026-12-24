sudo python3 - <<'PYVPS'
import hashlib,json,os,socket,subprocess
if os.geteuid()!=0 or socket.gethostname()!='srv2205855':
    raise SystemExit('STOP: run on srv2205855 as root')
def run(args):
    return subprocess.run(args,text=True,capture_output=True,timeout=45)
r=run(['docker','ps','-q'])
if r.returncode:raise SystemExit(r.stderr)
ids=r.stdout.split()
if not ids:raise SystemExit('No running containers')
r=run(['docker','inspect',*ids])
if r.returncode:raise SystemExit(r.stderr)
probe=r'''import hashlib,json
from pathlib import Path
b=Path('/home/frappe/frappe-bench');a=b/'apps/retail'
if not a.is_dir():raise SystemExit('Retail app absent')
files=['retail/public/js/forms/purchase_invoice_item_panel.js','retail/public/js/forms/purchase_history.js','retail/public/js/forms/transaction_items.js']
d={'sites':[p.parent.name for p in sorted((b/'sites').glob('*/site_config.json'))],
   'hashes':{f:hashlib.sha256((a/f).read_bytes()).hexdigest() if (a/f).is_file() else 'MISSING' for f in files}}
p=a/files[0]
s=p.read_text() if p.is_file() else ''
d['features']={'requestReuse':'const prepared = this.preparedPurchase;' in s,'quantityEntry':'const quantityText =' in s}
p=b/'sites/assets/assets.json'
if p.is_file():d['bundle']=json.loads(p.read_text()).get('retail_desk.bundle.js')
print(json.dumps(d))'''
found=0
for c in json.loads(r.stdout):
    labels=c['Config'].get('Labels') or {}
    project=labels.get('com.docker.compose.project','')
    service=labels.get('com.docker.compose.service','')
    if not project or not (project.startswith('retail') or 'retail' in c['Config'].get('Image','')):continue
    found+=1
    record={'container':c['Name'].lstrip('/'),'project':project,'service':service,
      'image':c['Image'],'imageTag':c['Config'].get('Image'),
      'compose':labels.get('com.docker.compose.project.config_files'),
      'workdir':labels.get('com.docker.compose.project.working_dir'),
      'restartCount':c['RestartCount'],
      'mounts':[{'source':m['Source'],'target':m['Destination'],'writable':m['RW']} for m in c['Mounts'] if m['Destination'].endswith('/sites') or '/apps/retail' in m['Destination']]}
    if service=='backend' or 'gunicorn' in ' '.join(c['Config'].get('Cmd') or []):
        q=run(['docker','exec',c['Id'],'/home/frappe/frappe-bench/env/bin/python','-c',probe])
        if q.returncode:record['probeError']=(q.stderr or q.stdout)[-500:]
        else:
            try:record['retail']=json.loads(q.stdout)
            except ValueError:record['probeError']='Unexpected probe output'
    print(json.dumps(record),flush=True)
print('READ-ONLY INVENTORY COMPLETE:',found,'containers; no files, caches or services changed')
PYVPS
