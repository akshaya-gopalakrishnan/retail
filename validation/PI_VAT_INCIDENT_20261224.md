# Total Purchase Invoice VAT incident — investigation and separate failure-state correction

**Total's exact failing endpoint, HTTP status and server exception are still unconfirmed. The client-blocking API failure is not established as resolved.** The supplied URL identifies an unsaved browser document, not the failed API response. This workspace has no authenticated Total browser/server connection. Public assets were inspected live; no production record or configuration was changed.

A separate, reproducible correctness defect is corrected locally: a failed VAT synchronization can leave a partially applied row, and retry can change quantity or rate. This correction is not the earlier two-file browser optimization and does not remove any VAT request or calculation.

## Public Total/local comparison

Live public asset manifest: `retail_desk.bundle.VTUZMBZK.js`, SHA-256 `4ae7f7365db119c4027de79be86bdddbebec3c9598d1db85a2d93936c9cc5af3`. It differs from the local built asset. Four public Retail sources were downloaded read-only: `purchase_invoice_item_panel.js`, `transaction_items.js`, `purchase_history.js`, and `purchase_packing_search.js`. Each is byte-identical to its tracked local HEAD source at commit `90eb354`; each differs from the current local working tree. This verifies public server assets, not which cached versions the cashier's browser executed and not Total's Python source or configuration.

Total's panel contains exactly `Could not apply the changes. Correct the entry before saving.` Its `applyEdits` invokes `flushVatTaxRows` after mutating the row. The served transaction helper always calls `syncVatTaxRows(frm, true)` on explicit flush, which bypasses the unchanged-structure key and sends the full document. It does not contain the current local prepared-VAT reuse path. Do not package all local pending optimizations as this incident fix.

Full file hashes and sizes: `evidence/pi-vat-incident/public-source-comparison.json`.

## VAT endpoint audit and callers

| Endpoint in retail.domains.transactions.vat | Purpose and relevant callers | Mutations |
|---|---|---|
| `get_transaction_vat_tax_rows(doc)` | Full document VAT groups and per-row tax maps. Called inside `line_fill._vat_tax` during preview, and from `transaction_items.syncVatTaxRows` during Apply, quantity updates and scheduled refreshes. | Constructs an in-memory document; no save in this endpoint. |
| `get_transaction_item_vat_rate(...)` | One row's percentage. Used by native/Retail row rate/quantity/UOM/tax-template event chains and `line_fill.fill_line`; sales panel selection also calls it. | Read only. |
| `get_transaction_item_vat_rates(...)` | Batched row percentages; called by `flushVatRateBatch`. | Read only. |
| `get_purchase_item_vat_rate(item_code, throw=False)` | Legacy purchase-side alias to the scalar resolver. | Read only. |
| `recalculate_vat_totals_for_document(doctype, name)` | Existing document repair endpoint, not part of the traced Quick Item Entry Apply flow. | Saves and commits, including existing submitted documents. **Not invoked during this investigation.** |

Preview path: `ItemPanel.add` / `refreshDraftContext` → `line_fill.fill_line` → item/packing identity and native item details → purchase/selling VAT and price reads → `_apply_to_child` on an in-memory document → `_vat_tax` → `get_transaction_vat_tax_rows`.

Apply path on Total: validate panel values/tracking → `purchaseLine.lineMatch` → `bump` or `applyPrepared` → set `this.draft = null` and point `this.name` at the row → `applyEdits` → native field setters / ready barriers → `flushVatTaxRows` → forced `syncVatTaxRows` → VAT RPC → apply tax maps/managed rows → native totals. The row is therefore **already inserted or incremented before the final document-VAT RPC can fail**. Failed operations here are unsaved browser model mutations; they do not prove invoices were posted.

Scalar VAT requests may recur through nested native rate/UOM/quantity handlers. Existing in-flight sharing and per-context memoization cover some identical reads, but Total's document-VAT explicit flush is forced separately. Preview may already have returned a document VAT bundle, `applyPrepared` may apply it, and final Apply still requests a fresh bundle. The final structure can legitimately differ after templates/FOC/native edits. No request was eliminated by this correction because Total-equivalence evidence is not complete.

The complete document is sent explicitly as `args: {doc: frm.doc}`. The server constructs a native document, groups VAT over all items and returns maps keyed by child name; the preview's native pricing/tracking path can also require other document rows. The correction preserves the full payload. It adds one **local-only** rollback snapshot per PI Apply; that snapshot is not an additional transmitted payload.

## Confirmed failure-state root cause

Before the correction, Apply discards the preview pointer and mutates document/row values before awaiting the final VAT RPC. There is no rollback boundary. `run` records the error, but retry then derives edits from controls that can have been repainted by intermediate native callbacks. Thus a retry is neither atomic nor reliably idempotent.

Controlled Chromium interception returned an explicit **injected** HTTP 500 from `get_transaction_vat_tax_rows`. Its exception text was `ValidationError: INJECTED local VAT failure; not a Total traceback`. This is failure-injection evidence, never a claim about Total's exception.

| Scenario | Before correction after failure / retry | After correction after failure / retry |
|---|---|---|
| New item qty 1, rate 10 | Partial row remains / qty 1, rate 10 | Original empty table restored; preview retained / exactly one row, qty 1, rate 10 |
| Existing qty 1, add qty 2 | Partial qty 3 / retry corrupts qty to **2** | Original qty 1 restored / retry gives qty **3**, rate 10 |
| Existing qty 1, edit qty 4 | Partial qty 4 / retry corrupts rate **10 → 2.5** | Original qty 1 and rate 10 restored / retry gives qty **4**, rate **10** |
| Pending edit applied before another selection | Not measured before | Original document restored on failure / retry preserves qty 4, rate 10 |

Final injected-500 tests asserted deep equality of **all serialized business document values** before and after failure, then asserted final retry row count, quantity and rate. This includes tax rows, totals and deliberately null fields. An earlier injected-504 run passed the same three original scenarios; no actual Total timeout has been established.

## Standalone correction

Production source changed only in `retail/public/js/forms/purchase_invoice_item_panel.js`:

- `apply` captures focused inputs before entering the PI rollback boundary; the old calculation body is now `applyChanges`.
- `withApplyRollback` snapshots the complete unsaved document and pending editor state, using supported `frappe.model.sync` to restore it if native work or a required request rejects. Explicit null values are restored because native model synchronization drops null-valued keys. It rethrows the original failure and retains `panel.error`.
- `applyEdits` / `applyEditsChanges` use the same boundary for pending edits applied before another selection. A nesting guard prevents a second snapshot inside one Apply.
- The standard UI freeze covers the in-flight PI calculation boundary to prevent user edits from being overwritten by rollback. Existing native calculations/validations run unchanged. Error-path restoration refreshes controls without recalculating values.
- Other forms retain their original calculation path. No-op PI Apply avoids the snapshot. No endpoint, permission, tax formula, rate policy, search or history query was changed.

Patch: `evidence/pi-vat-incident/retail-apply-rollback.patch`. It contains **only this incident's new hunks**, excluding existing purchase changes and the previous optimization candidate. Forward applicability was checked against the public Total panel source copied into a disposable directory; reverse applicability was checked against the current local file. These are source checks, not deployment or Total browser validation.

## Browser timings and regression evidence

Milliseconds, single local samples, ordinary item, unsaved documents. These measure failure rollback and successful retry, not a performance improvement or client-network SLA.

| Scenario | Before: failed Apply / retry | Final correction: failed Apply+rollback / retry |
|---|---:|---:|
| New | 120 / 84 | 134 / 83 |
| Merge | 48 / 109 (wrong qty) | 88 / 103 |
| Quantity edit | 46 / 102 (wrong rate) | 108 / 96 |
| Automatic pending edit | not measured | 77 / 83 |

The correction deliberately pays snapshot/rollback cost for failure safety; it is not offered as the solution to the earlier latency target.

Read-only local endpoint probes succeeded with 0, 1, 50, 250 and 1,000 in-memory rows. Document VAT timings were approximately 3, 4, 9, 39 and 170 ms; scalar ~2 ms, 1,000-row percentage batch ~24 ms. These direct calls share one process/request cache and are **not** cold HTTP browser measurements. They do not reproduce Total's catalogue, purchase history, roles or configuration. Missing-column, malformed-payload, CSRF/session, permission, proxy timeout/body-limit and client asynchronous-state causes remain possibilities to distinguish from actual Total response/log evidence; none is claimed as the client cause.

Local successful Chromium PI/PR/PO regression suite passed 21 scenarios after the first rollback boundary: packing factor/stock conversion, ordinary add, duplicate merge, quantity edit, manual rate, missing bundle, changed rows/header and VAT fallback. A final rerun against the shared helper is recorded separately. Unit tests cover preserving earlier manual values, taxes/FOC children, pending preview state, rethrowing original errors, success and unaffected forms. Tests do not constitute full client-data qualification for every FOC/serial/batch/expiry/discount combination.

No production financial changes, migrations, restarts, merge or deployment occurred. Six non-Retail repositories and 10,034 files were hash-compared against this turn's baseline and remained unchanged.

## Advisory history

`purchase_history.refresh` is advisory and does not set transaction rates or quantities. It waits for global AJAX idle and checks panel/native activity before starting, but its 40-row chunk loop does not repeat the busy check before each subsequent chunk. In-flight history requests can therefore still participate in the global `frappe.after_ajax` barrier used by `ready` and `refreshDraftContext`. Earlier local traces show such requests overlapping larger-row operations. This can delay completed entry but does not explain the VAT HTTP exception by itself. No unrelated history optimization was folded into the failure-state patch.

## Required Total evidence

Use **F12 → Network → the red request whose name starts with `retail.domains.transactions.vat` → Headers and Response**. Capture the full Request URL, Status Code, and `exc_type` / `exception` / `exc` response text. Do not copy cookies, authorization or CSRF tokens. The unsaved invoice address cannot supply that response or its document contents from outside the cashier's session.

`validation/pi_vat_total_readonly.sh` is a prepared collector for the Total host. It verifies one running `retail-total-india` backend, verifies `total.celestial.it.com`, opens a read-only database transaction, prints selected nonsecret settings, source hashes, endpoint signatures and VAT-column presence, and searches only the latest 50 Error Logs for VAT traceback frames/exception messages. It does not call the document repair endpoint, save any document, migrate or restart services. **Not run on Total.** The project identifier comes from earlier deployment evidence and is explicitly checked; the collector stops if current topology differs. A missing recent Error Log entry does not rule out a browser/proxy/permission error.

The exact client exception, complete failed endpoint, deployed Python hashes/configuration, Total-sized catalogue/history reproduction and actual after-fix Total browser measurements remain blocked on those diagnostics. Do not represent the retry-safety patch as a confirmed resolution of the server failure.

## Staging, build and rollback

After reviewing the correction, use an isolated Retail checkout matching the intended release, not the full dirty development tree:

```sh
# Retail repository, staging only
git apply --check /path/to/retail-apply-rollback.patch
git apply /path/to/retail-apply-rollback.patch
```

Build assets on that staging bench, and clear only its explicit site:

```sh
bench build --app retail
bench --site <explicit-staging-site> clear-cache
```

No migration is required. Confirm the served form script/asset hash, hard-refresh a test browser, reproduce the real failure, verify exact pre/post document equality on failure, restore endpoint health, retry once and verify quantities, rate, FOC/tracking/taxes/totals. Verify Save remains blocked while the real request fails. Run representative normal native pricing/discount/tax/batch/serial/packing/save checks. Production deployment remains subject to explicit approval and the unresolved server root cause.

Exact source rollback from the same Retail checkout:

```sh
git apply --reverse --check /path/to/retail-apply-rollback.patch
git apply --reverse /path/to/retail-apply-rollback.patch
```

Rebuild Retail and clear the explicit staging site's cache as above, then hard-refresh. Never reset the repository or overwrite complete files, because that would discard existing user changes. For immutable deployment, restore the previously recorded release image and matching asset manifest through the established deployment workflow. The earlier two-file candidate is neither applied nor reversed by this patch's rollback.

## New screenshot evidence — proxy diagnosis takes priority

The supplied Network screenshot shows a failed `retail.domains.transactions.vat.get_transaction_vat_tax_rows` request and an HTML `500 Internal Server Error` response identifying `nginx/1.18.0 (Ubuntu)`. Failed `line_fill.fill_line` requests are also visible. This establishes an nginx-formatted error response; it does not provide a Python traceback or prove an application VAT validation error. Nginx can also intercept upstream errors, so nginx origin versus upstream origin must be distinguished in logs/configuration.

Prioritize the active Total host's nginx error log, effective request-body temporary path, available blocks/inodes and corresponding backend logs. Full-document POSTs make request-body buffering relevant; temporary-directory permission errors, storage exhaustion and upstream faults remain hypotheses until logged. Do not increase timeouts/body limits, chmod directories, delete files, restart services or change production configuration based on this screenshot alone. The previously prepared rollback patch remains a separate local failure-state safeguard, not the confirmed fix for this HTML 500.

## Total host output supplied after screenshot

User-run output confirms `srv2205855` with approximately 318 GiB available on `/` (19% used) and 5% inode use. The shown filesystems are not exhausted. The effective nginx configuration routes the public Total HTTPS virtual host's errors to `/var/log/nginx/total-india.error.log`; a separate private/rehearsal virtual host uses `/var/log/nginx/total-rehearsal-private.error.log`. The previous command read only global `/var/log/nginx/error.log`, so its empty filtered output does not establish absence of Total request errors. Next required read-only evidence is the public virtual host's error log and its surrounding effective configuration. No production remediation is justified until those errors are read.

## Confirmed Total nginx cause — user-supplied virtual-host logs

At 2026-12-24 05:03:19, the public Total virtual-host error log records `open() "/var/lib/nginx/body/0000001254" failed (13: Permission denied)` for `POST /api/method/retail.domains.transactions.vat.get_transaction_vat_tax_rows`, with the exact affected unsaved PI referrer. At 05:11:49 and 05:11:58 it records the same request-body temporary-file permission failure for `line_fill.fill_line`. These POST failures occur during nginx request-body buffering before dispatch to Retail; they are not Python VAT exceptions. At 05:02:34–35, response-buffer file writes under `/var/lib/nginx/proxy/...` also fail with error 13 on several source-map GETs. Request-body and upstream-response temporary storage are both affected.

The supplied effective public Total virtual host is `/etc/nginx/sites-enabled/retail-total-india`, upstream `http://172.19.0.7:8080`, body limit 50m and read timeout 120s. Raising either limit does not correct filesystem error 13. Disk capacity/inodes were already healthy in supplied output. Required operational repair: restore access to the two host nginx temporary directory trees for the actual running nginx worker identity, after inspecting ownership/modes and parent traversal. Exact offending owner/mode, ACL or security-policy cause still requires filesystem inspection; do not guess the worker user or use world-writable permissions. This is outside the original Retail-only modification scope and needs explicit authorization before production permission changes. No host repair, deployment or restart has been performed by this agent. The Retail retry-safety and performance patches remain independent candidates; neither fixes this nginx permission fault.

## Current permission checks supplied by user

Current `namei` shows `/var/lib/nginx/body` and `/var/lib/nginx/proxy` owned by `www-data`, mode 0700, with traversable root-owned parents. The error-log PIDs correspond to `www-data` workers. User-run `test -w` succeeds as www-data for both paths. The worker's `/proc/3216446/root` view shows those same owners/modes. Its AppArmor label is `unconfined`; supplied kernel log filtering produced no denial entries. Latest supplied nginx errors are still the old 05:03 and 05:11 records; current request-body creation has not been tested. Therefore do not blindly change ownership/modes. Next diagnostic is a fresh nonfinancial 64 KiB POST to `frappe.ping` through local host nginx, paired with its timestamp and current error log; unlike `test -w`, this exercises actual request-body creation by nginx. If it still fails, compare worker real/effective/filesystem UIDs, namespaces and directory numeric metadata/change times before remediation.

## Successful fresh host probe and durable-repair proposal

At 2026-12-24 05:29:56 UTC, the user-run 64 KiB POST to `frappe.ping` through the
host Total HTTPS vhost returned HTTP 200 and pong, without a fresh nginx error.
Worker real/effective/saved/filesystem UID and GID were all 33; Seccomp was 0.
This confirms that request path succeeded at that time; it does not qualify the
real VAT operation or response spooling. Current directory ctime changes do not
identify an ownership change or its actor. A dedicated per-Total host temporary
storage/provisioning proposal is prepared under
`deployment/nginx-total-temp-storage/`, not installed, tested with production
nginx, or deployed. It requires explicit approval as a host change outside the
original Retail-only scope. Exact source of previous access changes still needs
mount/provisioning audit; no claim of a permanent cure has been made.

## Host change applied; remaining item-entry latency

User-run output confirms the dedicated-path host change at backup
`/var/backups/retail-total-nginx/20261224T053456Z-2088383`: nginx configuration
checks passed, graceful reload retained the master PID, and 64 KiB/1 MiB/64 KiB
POST ping probes all returned HTTP 200/pong. Subsequent supplied error log
contained only the earlier errors, ending 05:11:58 UTC. This is user-run host
verification, not proof of all client business operations or permanent
prevention of every permission change. No Retail performance patch was deployed.

The client still reports slow preview and slow table addition. A fresh public
fetch confirms that Total's panel and transaction_items sources remain identical
to the earlier public captures. Thus the host change did not install the local
request-reuse implementation. Extra forced document-VAT requests, selling VAT
and per-item VAT reads remain in the served flow; source inspection establishes
those paths, not the dominant measured client delay. Advisory history can still
participate in the global AJAX barrier. Current client timings are required to
separate RPC waiting from browser work before applying performance changes.

`validation/pi_client_latency_probe.js` is prepared and syntax-checked. It adds
read-only PerformanceObservers/event listeners in the user's Total browser,
observes selection/Apply events through the existing Retail queue and two
animation frames, and returns endpoint resource timings and long tasks. It does
not replace native functions, trigger actions, issue RPCs, change field values,
save documents or capture authentication headers/request payloads. Console
completion: `copy(await retailPIProbe.finish())`. It measures selection-to-preview
and click-to-table completion; typed search debounce is represented only by its
API resources. It is not yet run in the authenticated Total browser.
