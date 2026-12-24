#!/usr/bin/env python3
"""Approved Total host repair. Run as root on srv2205855; no ERP writes/restarts."""
import datetime
import grp
import json
import os
from pathlib import Path
import pwd
import re
import shutil
import socket
import subprocess
import sys
import tempfile

DOMAIN = 'total.celestial.it.com'
ROOT = Path('/var/lib/retail-total-nginx')
RULE = Path('/etc/tmpfiles.d/retail-total-nginx.conf')
LINK = Path('/etc/nginx/sites-enabled/retail-total-india')


def run(args, **kwargs):
    return subprocess.run(args, check=True, text=True, **kwargs)


def patch_config(text):
    marker = re.compile(r'(?m)^([ \t]*)error_log[ \t]+/var/log/nginx/total-india\.error\.log[ \t]*;[ \t]*$')
    if len(marker.findall(text)) != 1 or DOMAIN not in text:
        raise RuntimeError('STOP: public Total error-log anchor is not unique')
    if re.search(r'(?m)^\s*(?:client_body_temp_path|proxy_temp_path)\b', text):
        raise RuntimeError('STOP: existing explicit temporary paths need review')
    return marker.sub(lambda m: m.group(0) + '\n' + m.group(1) +
        'client_body_temp_path /var/lib/retail-total-nginx/body;\n' + m.group(1) +
        'proxy_temp_path /var/lib/retail-total-nginx/proxy 1 2;', text, count=1)


def ping(size=0):
    result = run(['curl', '--noproxy', '*', '--http1.1', '--resolve', DOMAIN+':443:127.0.0.1',
        '--max-time', '15', '--silent', '--show-error', '-H',
        'Content-Type: application/x-www-form-urlencoded', '--data-binary', '@-',
        '-w', '\n%{http_code}', 'https://'+DOMAIN+'/api/method/frappe.ping'],
        input='probe='+'x'*size, capture_output=True)
    body, code = result.stdout.rsplit('\n', 1)
    if code != '200' or json.loads(body).get('message') != 'pong':
        raise RuntimeError('Ping failed: HTTP '+code+' '+body[:180])
    print('PASS: Total POST', size, 'bytes; HTTP 200 pong', flush=True)


def replace_file(path, content, original_stat):
    fd, temporary = tempfile.mkstemp(prefix='.retail-nginx-', dir=path.parent)
    try:
        with os.fdopen(fd, 'wb') as stream:
            stream.write(content)
            stream.flush()
            os.fsync(stream.fileno())
        shutil.copystat(path, temporary)
        os.chown(temporary, original_stat.st_uid, original_stat.st_gid)
        os.replace(temporary, path)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)


def main():
    if os.geteuid() != 0 or socket.gethostname() != 'srv2205855':
        raise SystemExit('STOP: run as root on srv2205855 only')
    user, group = pwd.getpwnam('www-data'), grp.getgrnam('www-data')
    if (user.pw_uid, group.gr_gid) != (33, 33):
        raise SystemExit('STOP: nginx account differs from verified UID/GID 33')
    run(['systemctl', 'is-active', '--quiet', 'nginx'])
    master = int(run(['systemctl', 'show', 'nginx', '-p', 'MainPID', '--value'], capture_output=True).stdout)
    if master <= 1 or Path(f'/proc/{master}/exe').resolve() != Path(shutil.which('nginx')).resolve():
        raise SystemExit('STOP: host nginx service/process identity mismatch')
    if ROOT.exists() or ROOT.is_symlink() or RULE.exists() or RULE.is_symlink():
        raise SystemExit('STOP: dedicated paths/rule already exist; do not overwrite or rerun blindly')
    target = LINK.resolve(strict=True)
    before = target.read_bytes()
    after = patch_config(before.decode()).encode()
    metadata = target.stat()
    ids = run(['docker', 'ps', '-q'], capture_output=True).stdout.split()
    if ids:
        mounts = run(['docker', 'inspect', '--format', '{{json .Mounts}}', *ids], capture_output=True).stdout.splitlines()
        if len(mounts) != len(ids):
            raise SystemExit('STOP: incomplete container mount inventory')
        for container, line in zip(ids, mounts):
            for mount in json.loads(line):
                source = mount.get('Source', '').rstrip('/') or '/'
                candidate = str(ROOT)
                if source == '/' or source == candidate or candidate.startswith(source+'/') or source.startswith(candidate+'/'):
                    raise SystemExit('STOP: container mount overlaps dedicated storage: '+container+' '+source)
    run(['nginx', '-t'])
    ping(65536)
    backup = Path('/var/backups/retail-total-nginx') / (datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%dT%H%M%SZ')+'-'+str(os.getpid()))
    backup.mkdir(parents=True, mode=0o700)
    shutil.copy2(target, backup/'vhost.before')
    (backup/'target.txt').write_text(str(target)+'\n')
    (backup/'original-owner.txt').write_text(f'{metadata.st_uid}:{metadata.st_gid}\n')
    (backup/'vhost.after').write_bytes(after)
    print('BACKUP:', backup, flush=True)
    changed = False
    try:
        RULE.write_text('d /var/lib/retail-total-nginx 0750 root www-data -\n'
            'd /var/lib/retail-total-nginx/body 0700 www-data www-data -\n'
            'd /var/lib/retail-total-nginx/proxy 0700 www-data www-data -\n')
        os.chmod(RULE, 0o644)
        run(['systemd-tmpfiles', '--create', str(RULE)])
        for directory in [ROOT/'body', ROOT/'proxy']:
            run(['runuser', '-u', 'www-data', '--', 'test', '-w', str(directory)])
        if target.read_bytes() != before:
            raise RuntimeError('STOP: vhost changed concurrently')
        replace_file(target, after, metadata)
        changed = True
        run(['nginx', '-t'])
        run(['systemctl', 'reload', 'nginx'])
        run(['systemctl', 'is-active', '--quiet', 'nginx'])
        current = int(run(['systemctl', 'show', 'nginx', '-p', 'MainPID', '--value'], capture_output=True).stdout)
        if current != master:
            raise RuntimeError('Unexpected nginx master PID change')
        for size in [65536, 1048576, 65536]:
            ping(size)
    except BaseException:
        print('ERROR: restoring original vhost and removing the new tmpfiles rule.', file=sys.stderr)
        if changed:
            if target.read_bytes() != after:
                raise RuntimeError('STOP: concurrent vhost change; backup is '+str(backup))
            replace_file(target, before, metadata)
        if RULE.exists():
            RULE.unlink()
        run(['nginx', '-t'])
        if changed:
            run(['systemctl', 'reload', 'nginx'])
        print('Original configuration restored. Dedicated directories retained for draining workers.', file=sys.stderr)
        raise
    print('PASS: config validated, graceful reload completed, master PID unchanged, POST probes passed.')
    print('No ERP/container restart or financial record change. Backup:', backup)
    print('Next: verify the cashier PI flow and fresh Total nginx logs; retain host provisioning files.')


if __name__ == '__main__':
    main()
