#!/usr/bin/env bash
set -euo pipefail
# Run on Inaya's VPS. Back up and patch only the three Item Code snippets.
docker exec -i -w /home/frappe/frappe-bench retail-production-backend-1 env/bin/python <<'PY'
from pathlib import Path
from datetime import datetime
import shutil

root = Path('apps/retail/retail')
changes = {}
p = root / 'domains/item/naming.py'
s = p.read_text()
if 'def ensure_item_code(' not in s:
    s += '\n\ndef ensure_item_code(doc, method=None):\n\t"""Fill Item Code when imports preserve an explicit document ID."""\n\tif not doc.get("item_code") and doc.get("name"):\n\t\tdoc.item_code = doc.name\n'
changes[p] = s

p = root / 'hooks.py'
s = p.read_text()
hook = 'retail.domains.item.naming.ensure_item_code'
if hook not in s:
    marker = '"before_naming": "retail.domains.item.naming.set_automatic_item_code",'
    if s.count(marker) != 1:
        raise SystemExit('Unexpected Item hook layout; no files changed')
    start = s.index(marker) + len(marker)
    tail = s[start:]
    import re
    match = re.match(r'(\s*"before_validate": \[\n)([ \t]*)', tail)
    if not match:
        raise SystemExit('Unexpected before_validate layout; no files changed')
    offset = start + len(match.group(1))
    s = s[:offset] + match.group(2) + '"' + hook + '",\n' + s[offset:]
changes[p] = s

p = root / 'api/pos_sync.py'
s = p.read_text()
start = s.index('def _catalog_master_data(')
end = s.find('\ndef ', start + 1)
if end == -1:
    end = len(s)
part = s[start:end]
marker = '\titem_codes = [item.item_code for item in items if item.item_code]'
addition = '\t# Legacy imports can retain an ID without populating Item Code.\n\tfor item in items:\n\t\tif not item.get("item_code"):\n\t\t\titem.item_code = item.name\n'
if 'item.item_code = item.name' not in part:
    if part.count(marker) != 1:
        raise SystemExit('Unexpected catalog layout; no files changed')
    part = part.replace(marker, addition + marker, 1)
    s = s[:start] + part + s[end:]
changes[p] = s

# Validate every resulting file before making any source changes.
for path, source in changes.items():
    compile(source, str(path), 'exec')
stamp = datetime.now().strftime('%Y%m%d-%H%M%S-%f')
for path, source in changes.items():
    if path.read_text() == source:
        print('Already applied:', path)
        continue
    backup = path.with_name(path.name + '.before-item-code-' + stamp)
    shutil.copy2(path, backup)
    path.write_text(source)
    print('Updated:', path, '| backup:', backup)
print('Packing names and database records were not modified.')
PY

docker exec -w /home/frappe/frappe-bench retail-production-backend-1 \
  bench --site inaya.celestial.it.com clear-cache

# Restart only Python services in Inaya's Compose project to load the patch.
mapfile -t services < <(
  docker ps --filter label=com.docker.compose.project=retail-production \
    --format '{{.Names}} {{.Label "com.docker.compose.service"}}' |
    awk '$2 ~ /^(backend|queue-short|queue-long|scheduler)$/ {print $1}'
)
if [ "${#services[@]}" -eq 0 ]; then
  echo 'Could not identify Python services. Restart Inaya backend/workers before testing.' >&2
  exit 1
fi
docker restart "${services[@]}"
echo 'Applied. Run a FULL POS master download and check I-360 item_code and packings.'
echo 'These container edits must also be included in your next image release.'
