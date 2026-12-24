# Total Purchase Invoice item entry: measured latency and standalone correction

Status: client trace analyzed; Retail correction prepared and locally validated; not deployed to Total. Production approval is still required. The approved host nginx repair is separate.

## What the client trace proves

The browser recording began at 2026-12-24T05:41:25.689Z, with zero invoice rows. All 15 observed requests returned HTTP 200. Preview completed in 346.5 ms with zero rows and 432.5 ms with one row. The corresponding line_fill HTTP calls took 306.3 and 397.1 ms. Approximately 35/31 ms remained after those responses before the observed queue plus two animation frames completed. This identifies request waiting as the dominant component of the measured preview, not catalogue-sized DOM rendering. It does not identify how much TTFB is network, middleware, database or application execution.

During the first table-entry request group, selling VAT took 335.7 ms, document VAT 295.9 ms, and item VAT 365.7 ms. These were sequential; their first-start to final-end span was **1,050.1 ms**, followed by a 407.8 ms advisory-history request. A later entry/edit group spanned **3,332.3 ms**, including scalar VAT, native item tax-template lookup, selling VAT, document VAT, history, and another document VAT request. The two document VAT calls took 440.3 and 401.2 ms with 255-byte responses each. Request payloads were not collected, so identical response sizes alone are not proof that two contexts are equivalent.

The trace did not capture an Apply event. Thus these are request spans, **not exact measured Apply completion times**. The 64,742 ms recording includes user interaction/idle time and must not be described as time needed to add an item. Three browser long tasks totaled 215 ms over that recording, providing no evidence that they explain the multi-second sequential request groups.

The initial Item metadata request took 520.6 ms and occurred only once in this recording. Search calls took 337/325.8 ms with small 262-byte responses. Metadata loading and the initial item-detail request must be distinguished from repeated Apply requests.

## Confirmed code path and correction

Total's publicly served sources were rechecked after the host repair and match the earlier captures. They still force document VAT synchronization during Apply and read selling/item VAT separately, despite preview already computing that information. Native field-handler chains and the global AJAX barrier allow those waits to accumulate. Advisory purchase history can also participate in the wait; its presence after a VAT call alone does not prove it blocked completion.

The correction reuses server-resolved preview data only within one matching purchase commit. It retains fresh reads when document/row/tax-template context changes or data is missing, and always runs the existing native pricing/tax calculations. A manual-rate scenario still invoked native get_item_tax_template; it was deliberately not removed. Changed-header, changed-row and missing-bundle scenarios still invoked the required fallback endpoint. No document payload was truncated and no cross-action time-to-live price cache was added.

Five Retail source files are in the request-reuse patch:

- `retail/domains/purchase/line_fill.py`: include existing create_new_batch tracking metadata in the permission-checked item summary.
- `retail/public/js/forms/purchase_invoice_item_panel.js`: scope prepared reads to one commit; validate context, item/tax structure and child-name mapping; await existing item callbacks and batch grid work through the existing Retail helper.
- `retail/public/js/forms/transaction_items.js`: consume matching prepared VAT and defer intermediate summary calls during the panel action; retain native totals and fallback RPCs.
- `retail/public/js/forms/purchase_history.js`: defer starting advisory comparisons while the panel is busy.
- `retail/public/js/forms/purchase_stock_identity.js`: reuse complete permission-checked tracking metadata already in that commit.

The separate retry-safety patch restores pre-Apply values if required work fails. The recommended review combination is request reuse plus that protection. The earlier draft-write/selector optimization candidate and the default-off selector experiment are excluded. All existing source edits remain intact in the main working tree; the review candidate was materialized separately under /tmp.

## Local validation against the isolated candidate

The five-file candidate and separate rollback patch were applied to a disposable copy of the released source files. Local Chromium used the candidate app overlay on retail-test.localhost. The validation asserted that the panel had rollback protection, prepared VAT support, and no selector-cache experiment. A Retail-only static test fixture retained the released emergency-draft handler so the previous two-file browser optimization could not improve the reported sample. Other local environment/assets and data remain local; this is not a complete replica of Total.

With **300 ms simulated HTTP latency**, PI results were:

| Scenario | Preview/preparation ms | Apply ms | Follow-up requests during Apply |
|---|---:|---:|---|
| Ordinary add | 331 | 127 | None |
| Duplicate add | 321 | 50 | None |
| Existing quantity edit | 8 | 83 | None |
| Manual rate | 333 | 383 | Native item tax-template lookup retained |
| Missing VAT bundle | 328 | 367 | Document VAT fallback retained |
| Changed row list | 330 | 376 | Document VAT fallback retained |
| Changed header | 318 | 374 | Fresh line_fill retained |

These are single local samples, not promised Total after-deployment timings. Ordinary preview plus Apply was 458 ms in this fixture; the measured client preview itself still needs a fresh request and is not made instant by this patch. Row entry continues to support editing panel fields before Apply.

Two browser runs passed 21 PI/PR/PO scenarios each: ordinary add, repeat merge, quantity edit, manual price, missing VAT bundle, changed rows and changed header. A third run retained released draft recovery as described above and passed all 21 with simulated latency. Six purchase-line unit tests passed with the candidate Python module. A PI tracking browser check passed paid quantity 3/free quantity 1, paid/free serial allocation, batch preservation on paid/free rows, free rates/amounts zero, and no repeated tracking prompt after draft save/reload. That temporary local draft was deleted and was not submitted. Expiry policies and every possible discount/history combination were not exhaustively requalified on client data; no server purchase-history/rate formula was changed.

Required-VAT failure/retry behavior is also checked against the candidate; results are recorded separately. No production financial records were changed. Core/third-party hash comparison against the existing baseline passed unchanged for six repositories and 10,034 files.

The client precision/date warnings remain diagnostic issues; this patch does not silence them or modify native precision/date code. They have not been established as the dominant source of the recorded latency.

## Review artifacts and rollout boundary

- `evidence/pi-vat-incident/request-reuse-review-only.patch`
- `evidence/pi-vat-incident/request-reuse-review-only-manifest.json`
- `evidence/pi-vat-incident/retail-apply-rollback.patch`
- `evidence/pi-vat-incident/client-latency-summary.json`
- `evidence/pi-vat-incident/candidate-isolated-regression.json`
- `evidence/pi-vat-incident/candidate-released-draft-latency300.json`
- `evidence/pi-vat-incident/candidate-tracking.log`

The expected baseline hashes must be checked in the intended release/backend/frontend before any application. The local full dirty tree must not be deployed as this hotfix. Build Retail assets in an isolated release context; no schema migration is required. Confirm the served source and asset versions agree and retain exact old files/assets for rollback. A production rollout must use the established running-worker/static-asset topology; do not assume a backend-only source edit updates frontend assets or already-imported Python modules. No production application/reload was performed for this Retail patch.

After explicit approval, validate the actual Total preview/Add/quantity/manual-rate/packing/FOC/tracking/tax/totals paths and measure the same browser flow again. A successful candidate should eliminate the identified ordinary follow-up VAT calls while retaining context-change fallbacks. Do not claim a measured Total improvement before collecting those results.

Source rollback in an isolated checkout must reverse the retry-safety patch first and the request-reuse patch second, with git apply --reverse --check before each step. Runtime rollback must restore the recorded previous Retail code and matching assets together through the approved release process, while preserving user edits and the independently applied host nginx repair. Do not reset the working tree or restore entire unrelated files.

## Approved Total preflight and JavaScript-only rollout refinement

User output confirms backend/frontend on image
`sha256:e9d632bd5070ced566e5a34c5766680a12cb9020ffab7371d11211d8dac2bb07`,
release configuration `/opt/retail-total-india/compose.release-90eb354-testfix1.json`,
matching reviewed source hashes, Node/Yarn/esbuild availability, and shared
Retail public snapshot `sites/assets/.retail-public-k9r7bca8`. The live rollout
is narrowed to three JavaScript files (panel/history/transaction_items) plus a
new Desk JS bundle. Optional line_fill/tracking-metadata edits are excluded, so
Python worker recycling is not required. The narrower candidate passed all 21
PI/PR/PO browser scenarios at 300 ms simulated latency with released Python and
tracking implementations; ordinary PI Add 65 ms, repeat 46 ms, quantity edit
69 ms, no follow-up calls in those cases. These remain local samples.

A guarded isolated build script and checksum-protected paste block are prepared
under `deployment/purchase-panel-hotfix/`. The build uses the deployed app and
shared public source, checks source hashes, retains old hashed files and CSS
mappings, produces a tagged image with restored original entrypoint/CMD and a
prepared persistent Compose image pin. It does not activate that pin or change
live code/assets/caches/services. Actual build validation is pending user-run
VPS output; local validation covered script syntax and approved source behavior,
not a Docker build in this workspace. Activation and exact rollback will use
the resulting root-owned state file and backup.

### Final quantity entry correction and prepared activation

The supplied VPS build output confirms the isolated image build completed at
`/var/backups/retail-pi-entry-hotfix/20261224T060151Z-2152538`, with
`retail_desk.bundle.LVBKVRQI.js`. Its state was `BUILT_NOT_APPLIED`;
continued browser loading at that point does not measure the new candidate.

PI quantity input previously emitted `change` for every 80 ms scanner-buffer
flush. Native Float formatting and panel synchronization then reformatted
partially typed values. Decimal bursts could also be mistaken for barcode
input. The standalone panel delta keeps human input until normal commit,
preserves focused text through background sync, flushes pending text before
Apply, and retains native parsing, precision and whole-number UOM validation.
These input changes are scoped to Purchase Invoice. Short numeric bursts
(under six digits) in Qty are treated as quantity; use the dedicated barcode
field for short numeric barcodes. Alphanumeric scanner handling is retained.

Final local Chromium checks passed slow typing of 5, 5.5, 0.5 and 500,
background synchronization, paste, Enter, Tab, packing stock conversion and
repeated alphanumeric scanning, with no invoice save or submission. Local
build and script syntax checks passed; local build warned that Redis asset
cache invalidation was unavailable. Browser validation used a fresh local
WSGI test session. No live Total activation has been performed by this agent.

`deployment/purchase-panel-hotfix/activate-on-vps.sh` is a checksum-protected
activation command for that exact backup. It validates the live source and
Compose configuration before changing them, adds the quantity delta to the
unused built image, installs only three Retail JavaScript files, retains old
hashed assets, switches the shared Retail public snapshot, and pins the image
for future container recreation. Existing containers receive the same JS
files without service/container/Python-worker restart or reload. Standard
site/asset cache invalidation is performed. Activation verifies origin-served
asset hashes and 64 KiB/1 MiB POST ping, with automatic rollback on failure.
The earlier two-file browser optimization and optional Python changes remain
excluded. Fresh Total browser measurements and business acceptance remain
pending user-run activation and refresh after preserving unsaved work.

Rollback after a successful activation, before another release or recreation:

```sh
sudo python3 /var/backups/retail-pi-entry-hotfix/20261224T060151Z-2152538/activate.py /var/backups/retail-pi-entry-hotfix/20261224T060151Z-2152538/state.json --rollback
```

This restores the prior JS, shared asset mapping and Compose image pins;
new immutable hashes remain available for in-flight browsers. The private
file installer refuses to overwrite intervening source edits during rollback.

Final combined candidate also passed all 21 PI/PR/PO browser regression scenarios after the quantity scoping change. Evidence: `evidence/pi-vat-incident/quantity-final-regression.json`. This final run used native local network latency; the earlier request-reuse run used simulated 300 ms latency.

User-supplied activation output confirms activation failed before live mutations: isolated builder node syntax check returned EACCES reading copied panel JS. Root loader umask 077 caused staged source mode 0600, unreadable by frappe. Corrected activation normalizes that source to 0644, explicitly sets frappe ownership in the isolated image and verifies existing qty-stage bytes on retry. Live application state remains BUILT_NOT_APPLIED for this failed attempt. Guarded checksum-checked retry command prepared as retry-activation-on-vps.sh. No completed live activation or live speed improvement is claimed.

### Total activation confirmed by user output

The user supplied successful retry output: all seven selected Total app containers
reported PRIVATE_FILES_APPLY_OK. Activation reported matching served JavaScript
hashes and successful 64 KiB/1 MiB POST ping checks, with no container, nginx or
Python-worker restart/reload. Image pin:
`retail-erpnext:pi-entry-js-20261224t060151z-2152538-qty1`;
committed image ID `sha256:f717216e8fffc6f86d45cd0b50bd117a3be3af84eafc86668aa9c3747661cc9e`.
State: `/var/backups/retail-pi-entry-hotfix/20261224T060151Z-2152538/state.json`.
The user's fresh browser read-only check on Total reports requestReuseLoaded=true,
quantityFixLoaded=true and bundle retail_desk.bundle.LVBKVRQI.js. This confirms
activation and browser loading, not yet actual live Add latency or successful
user decimal-entry/business acceptance. No financial-record modification was
performed by the activation script. Final live action measurements remain pending.

### Shared source and all-site scope

User explicitly requested retention in local and every site, and clarified that
scope includes all customer sites plus demo/staging. Verified the shared local
Retail source contains the same request reuse, history deferral, rollback and
PI quantity entry changes without a Total hostname condition. The normal image
Containerfile copies Retail source and builds/snapshots assets; its entrypoint
installs those mappings. No extra site-specific enablement is needed.
Cleared retail-test.localhost cache and repeated the Chromium quantity test
against actual local shared source (no candidate module overlay): all slow
quantity typing, paste, Enter, Tab, packing conversion and scanner checks passed.
Existing rollback unit checks also passed. No financial document was saved.
Source changes remain local working-tree changes; no commit, merge or wider VPS
rollout is claimed. Other user edits are preserved. Prepared read-only all-stack
inventory and rollout notes under deployment/purchase-panel-hotfix; source and
configuration differences must be checked before patching other stacks.
