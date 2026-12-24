# Total host nginx temporary storage — prepared only

This is an operational configuration proposal, not a deployed Retail code fix.
The client's 64 KiB POST to frappe.ping returned HTTP 200 on 2026-12-24 at
05:29:56 UTC with no new nginx error. Earlier body/proxy EACCES errors are
confirmed, but the process/event responsible for the earlier access problem
has not been identified. Directory ctime alone does not prove ownership changed.
The ping does not validate proxy-response spilling or the real PI VAT calculation.

Proposed dedicated storage is outside shared /var/lib/nginx:
/var/lib/retail-total-nginx/body and /var/lib/retail-total-nginx/proxy.
The public Total HTTPS vhost would include retail-total-temp-storage.conf.
The tmpfiles rule would create/maintain owner and modes at boot. Preserve these
files in host provisioning, and ensure deployment/cleanup scripts and container
mounts cannot manage this dedicated tree. Do not share it with container nginx.

Before approval: capture the full current public vhost, inspect Docker mount
sources for overlap with both old and new temporary paths, and check existing
host configuration management for ownership/cleanup operations. Snapshot the
resolved vhost target (sites-enabled may be a symlink), any existing snippets,
and tmpfiles rules before changing them. The original Retail-only constraint
requires explicit approval for this host change; none has been assumed.

After approval, intended sequence: install the dedicated tmpfiles rule and
server snippet; create directories through systemd-tmpfiles using that exact
rule; add the include only to /etc/nginx/sites-enabled/retail-total-india's
resolved public HTTPS vhost; run nginx -t; reload nginx gracefully only after
successful validation. No restart, timeout/body-limit adjustment or ERP/DB
change is part of this proposal. A reload is expected to retain in-flight
requests; continuity still needs verification rather than an absolute guarantee.

Verify repeated 64 KiB and representative larger POSTs to frappe.ping, buffered
large read-only responses, and the cashier's unsaved PI preview/Apply/quantity
and retry flow. Verify VAT/rate/UOM/FOC/discount/totals and fresh nginx logs.
Check again after the next approved deployment/boot; no reboot is authorized
for testing. Do not call the incident permanently resolved before these gates.

Rollback: restore the exact saved public vhost and previous snippet/tmpfiles
contents, run nginx -t, and gracefully reload after success. Keep the dedicated
temporary directories in place until the old workers have drained; deleting
them during in-flight requests can cause new failures. No financial rollback
is required. The earlier Retail performance/retry-safety patches are separate.

Current authorization: user explicitly approved this host-nginx change and
requested pasteable VPS commands with zero downtime. A guarded application
script is prepared in apply_total_temp_storage.py. Source syntax and public-only
anchor/refusal cases were tested locally; nginx is not installed in this local
shell, so actual configuration validation occurs on the host before reload.
The script checks host/service identity, fails on pre-existing dedicated state,
checks Docker mount overlap, backs up the resolved vhost, installs persistent
directory rules, validates nginx, gracefully reloads, and tests 64 KiB/1 MiB
POSTs. On a failure it restores its configuration and validates/reloads the old
configuration; dedicated directories are retained for draining workers. No
production execution or continuity result is claimed until VPS output arrives.
