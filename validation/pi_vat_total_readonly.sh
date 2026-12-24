#!/usr/bin/env bash
# Run on the Total VPS. Read-only source/configuration and recent error diagnostics.
set -euo pipefail
mapfile -t vat_backends < <(docker ps \
  --filter label=com.docker.compose.project=retail-total-india \
  --filter label=com.docker.compose.service=backend --format '{{.Names}}')
if [ "${#vat_backends[@]}" -ne 1 ]; then
  echo 'STOP: expected one running retail-total-india backend; verify the active Total stack.' >&2
  exit 1
fi
vat_backend="${vat_backends[0]}"
docker inspect --format '{{.Name}} image={{.Config.Image}} image_id={{.Image}}' "$vat_backend"
docker exec -i -w /home/frappe/frappe-bench "$vat_backend" env/bin/python - <<'PY'
import hashlib, inspect, json, os, pathlib, re
import frappe
os.chdir('/home/frappe/frappe-bench/sites')
site='total.celestial.it.com'
if not pathlib.Path(site, 'site_config.json').is_file():
    raise SystemExit('STOP: Total site is absent from this backend')
frappe.init(site=site, sites_path='.')
frappe.connect()
try:
    frappe.db.sql('SET SESSION TRANSACTION READ ONLY')
    print('SITE', site)
    print('CONFIG', json.dumps({key:frappe.conf.get(key) for key in ['maintenance_mode','developer_mode','http_timeout','max_file_size','db_type']}, default=str))
    root=pathlib.Path('../apps/retail')
    for name in ['retail/domains/transactions/vat.py','retail/domains/purchase/line_fill.py','retail/public/js/forms/purchase_invoice_item_panel.js','retail/public/js/forms/transaction_items.js','retail/public/js/forms/purchase_history.js']:
        p=root/name
        print('SOURCE',name,hashlib.sha256(p.read_bytes()).hexdigest() if p.is_file() else 'MISSING')
    from retail.domains.transactions import vat
    for name in ['get_transaction_vat_tax_rows','get_purchase_item_vat_rate','get_transaction_item_vat_rate','get_transaction_item_vat_rates']:
        fn=getattr(vat,name,None)
        print('ENDPOINT',name,str(inspect.signature(fn)) if fn else 'MISSING')
    for doctype, names in {'Item':['custom_purchase_tax_template','custom_tax'], 'Company':['custom_default_purchase_vat_template','custom_default_sales_vat_template']}.items():
        print('COLUMNS',doctype,json.dumps({name:frappe.db.has_column(doctype,name) for name in names}))
    found=0
    errors=frappe.db.sql('select creation, method, error from `tabError Log` order by creation desc limit 50',as_dict=True)
    for row in errors:
        body=row.error or ''
        if 'retail.domains.transactions.vat' not in body and 'retail.domains.transactions.vat' not in (row.method or ''):
            continue
        found+=1
        print('VAT_ERROR',str(row.creation),row.method)
        # Print frame identities and exception types/messages, never request locals,
        # document payloads, cookies, headers or authentication material.
        for line in body.splitlines():
            if re.match(r'^\s*File "[^\"]+", line \d+',line) or re.match(r'^[\w.]*?(?:Error|Exception)(?::|\b)',line):
                print(line[:1200])
        if found>=5:break
    print('RECENT_VAT_ERRORS',found,'(only the latest 50 Error Log records inspected)')
finally:
    frappe.db.rollback()
    frappe.destroy()
PY
