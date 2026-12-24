# Purchase Invoice urgent hotfix review — local candidate

Status: prepared locally, not merged or deployed. **Full client-incident acceptance is incomplete.**
Target: retail-test.localhost only. Current Retail working tree was preserved, including existing request-reduction work. This patch contains only changes made for this investigation; it does not package the unfinished optimization programme.

## Confirmed local causes and correction

1. `retail/public/js/local_draft_recovery.js`, `handleTrackedFormDirty`: both form dirty registrations can trigger synchronous whole-document serialization, Blob byte counting, parsing and localStorage writes during native item/tax callbacks. Chromium CPU samples across the row-count matrix attributed 3,810 ms to `serializeDoc`, 2,823 ms to Blob, 813 ms to `saveEmergencyDraft` and 1,002 ms to localStorage `setItem`. The final run attributed 23, 20, 4 and 9 ms respectively. These are sampled self times across the entire fixture run, including setup, not per-add savings. Coalesce only Purchase Invoice emergency writes into one zero-delay task. Existing visibilitychange, pagehide and navigation emergency flushes remain synchronous. IndexedDB cadence, serialization, record limits, calculations and persistence contents remain unchanged. A browser/process crash before the scheduled task runs can lose that task's latest changes; page lifecycle flushes cover normal leaving/hiding.
2. `retail/public/js/forms/purchase_invoice_item_panel.js`, `ItemPanel.sync`: the default path rebuilds every existing-item selector option on each sync, even for quantity-only updates. Seven syncs cost 178 ms at 1,000 rows before versus 86 ms in the final run. Use the existing identity/label/order signature and document fragment path for Purchase Invoice only. No global performance flag was enabled. Other forms keep their prior behavior. Direct label edits invalidate the signature.

These are confirmed local bottlenecks, **not proof of the client's complete root cause**. Small local item additions already completed quickly before this patch. Client browser traces and deployed source were unavailable.

## Workflow and remaining costs

The current panel binds packing-aware Link search. `purchase_packing_search.bind/loadPage` debounces input 200 ms and calls `packing_search.search`; initial results are five Items, typed pages request 21 choices. Native Item filtering/permissions are retained. The server processes 200 candidates per typed batch and may scan further batches for restrictive permissions; this is not a hard bound on total SQL work. Typed substring UNION/ranking still requires catalogue-scale validation.

`ItemPanel.add` calls `line_fill.fill_line` with the complete invoice. That resolver checks permissions, resolves barcode/packing, runs existing native item details, obtains selling/purchase VAT and rate data, and constructs a document VAT bundle. At 1,000 rows, the serialized document is approximately 2.09 MB and the preview response approximately 69.6 KB. This remains unchanged because pricing rules, tracking and document tax grouping can require full context; truncating it without equivalence evidence would violate the task's calculation restrictions.

`ItemPanel.apply` reuses the existing prepared item/VAT bundle when its context and rows match, merges duplicates through `purchaseLine.lineMatch/bump`, otherwise applies the prepared row, awaits existing item callbacks, applies edits through native setters, flushes VAT and refreshes the grid. Existing earlier edits already eliminate ordinary follow-up price/VAT calls. Quantity edits retain native handlers and document-wide totals. Advisory purchase history may also join the global AJAX wait; 40-row requests appeared during larger tests. This was measured but not changed by this hotfix.

The profile also contains native copy/format/totals work and Retail scroll restoration. No new native replacement, observer, document loop, index, catalogue cache or diagnostic logging was introduced.

## Actual Chromium measurements

Milliseconds, one instrumented sample per row count per version. Existing rows are unsaved synthetic copies of a real ordinary item; this tests row growth, not a diverse large catalogue. Preview and Apply are separate completed promises; AJAX is drained before recording Apply/edit. Native totals are measured separately. These samples are noisy and **do not demonstrate consistent completed-add improvement**. CPU profiling was active in both runs; no WAN or hardware scanner qualification is implied.

| Existing rows | Preview before/after | Apply before/after | Edit before/after | Grid before/after | Native totals before/after |
|---:|---:|---:|---:|---:|---:|
| 0 | 62/56 | 69/68 | 106/99 | 15/13 | 39/26 |
| 10 | 59/84 | 97/135 | 119/102 | 99/84 | 31/38 |
| 50 | 190/145 | 186/140 | 172/270 | 276/332 | 52/60 |
| 100 | 96/108 | 315/180 | 330/158 | 358/258 | 75/59 |
| 250 | 141/211 | 632/510 | 464/390 | 385/388 | 168/150 |
| 500 | 232/449 | 618/957 | 400/544 | 376/407 | 160/251 |
| 1000 | 383/596 | 1268/1700 | 730/906 | 311/544 | 331/423 |

At 500–1,000 rows the completed-add target is not met; final wall timings can be worse despite the confirmed reduction in draft/selector work. Do not describe this as a verified client performance fix. Preview plus Apply also exceeds 500 ms at larger row counts.

## Server evidence

Read-only local catalogue: 73 Items, 47 packings, 222 persisted PI child rows. Warm initial-list calls: 10–15 ms; code/name/packing searches: 9–13 ms. Exact packing barcode: 32–39 ms warm, 91 ms cold. Cold lookup therefore misses the 50 ms target. Search SQL plus native permission filtering took approximately 5–6 ms over five database calls in warm samples. Exact lookup took 11 database calls, approximately 24 ms aggregate in one warm sample, including permission-checked Item child loading. Timings use Python profiling around existing SQL frames; no database or native function was replaced.

Existing indexes include Item `custom_barcode_index` and Retail Packing Detail `barcode_index`, plus Item name/name-title and packing parent indexes. No missing index was established for this small catalogue; none was added. Full statements and individual timings are in `server.json`.

## Verification and limitations

- Six purchase-line unit tests passed; four new draft recovery tests passed: burst coalescing with latest complete data, immediate lifecycle flush, pending writes after save/discard, and unchanged synchronous behavior for other document types. JavaScript syntax checks passed.
- Existing Chromium commit suite passed 21 PI/PR/PO scenarios after the draft-write correction: packing factor/stock quantity, repeated merge, quantity edit, manual rate, missing VAT bundle, changed rows and changed header. It observed the required fallback requests. This suite preceded the final selector-only change; final selector reuse/recovery was checked separately.
- Final Chromium matrix checked all seven requested row counts, reported no browser exceptions, and preserved the before-run grand totals exactly: 21, 126, 546, 1071, 2646, 5271, 10521 after its specified quantity edit. These fixtures are insufficient to certify all discounts, FOC and tax combinations.
- Final browser recovery check persisted quantity 37 and recovered that same quantity, with one row. Existing recovery limit is 500 total child rows; larger invoices are already excluded and this limit was preserved.
- Repeated scanner keyboard checks passed for PI/PR/PO: quantities 1,2,3,4; typed 12; next scan 13; navigation clears preview; late lookup cannot restore a departed document.
- No production financial records were accessed or modified. Matrix/commit/scan documents remained unsaved. No migration was run.
- Full before/after Last/Average purchase rates, discounts, inclusive/exclusive tax combinations, FOC, stock rejection, batch/expiry and serial regression matrix remains unverified for this isolated patch. No claim of full business acceptance is made.
- Large realistic catalogue, every operation at every row count, multi-selected Apply, real scanner hardware and actual client deployment remain unverified.
- Six non-Retail application repositories and 10,034 source files were hash-compared before/after: unchanged. Existing dirty core files, if any, are baseline; this comparison proves no changes during this work.

## Standalone artifact, staging and rollback

`evidence/pi-urgent-hotfix/retail-only.patch` contains only the two changes described above, relative to the working tree at the start of this task. Existing unrelated edits are excluded. The selector hunk expects the pre-existing selector-signature implementation; do not force it onto a different release. Record the exact staging image/commit and asset manifest before applying. Rebuilds use the approved target's entire Retail checkout, so use an isolated release checkout rather than bundling all local dirty work.

On an isolated **staging Retail checkout matching the source baseline**, after review:

```sh
git apply --check /path/to/retail-only.patch
git apply /path/to/retail-only.patch
```

On the corresponding **staging bench**:

```sh
bench build --app retail
bench --site <explicit-staging-site> clear-cache
```

No schema migration is required. Local asset rebuild completed; sandbox build warned that Redis asset cache could not be updated, while fresh authenticated browser sessions loaded and exercised the changed bundle. Verify the served asset hash, then hard-refresh an isolated browser. Re-run the timing matrix, packing/price/VAT/manual-rate/FOC/batch/serial checks, direct grid editing, save/reload, scanner bursts, multiselect and recovery checks on representative staging data. Require calculation equivalence and completed-operation latency acceptance before production approval. Production rollout remains blocked on that acceptance and the user's approval; no deployment was performed.

Exact source rollback, from that same Retail checkout, **only if the reverse check succeeds**:

```sh
git apply --reverse --check /path/to/retail-only.patch
git apply --reverse /path/to/retail-only.patch
```

Then rebuild Retail and clear the explicit staging site's cache with the commands above, and hard-refresh. For an immutable release, restore the recorded previous image and its matching asset manifest using the host's established release process. Do not reset the working tree or overwrite complete files: either would destroy unrelated existing edits. Reverse applicability of this patch was checked locally. No financial rollback is needed for these client rendering/recovery changes.

## Additional final browser evidence

Rendered packing dropdown, including its 200 ms debounce: initial list 254 ms (5 choices), item code 244 ms (4), item name 254 ms (4), packing barcode 245 ms (1). All four returned visible choices under one second. One cold Item metadata request returned about 461 KB in 179 ms; this is native metadata rather than the full item catalogue. The first two focused harness attempts did not observe ready choices during initial form startup and stopped; the subsequent diagnostic run observed all four correctly. Keep that startup sensitivity as a harness/client-entry investigation item rather than treating it as a verified search regression.

A queued burst of 20 packing scans plus Apply completed in 256 ms, retained quantity 20, conversion factor 10 and stock quantity 200. This invokes the Retail action queue; the separate keyboard tests above cover scanner-like input. Selector option identity was reused; directly changing the row label rebuilt the label successfully. Read-only opening of existing submitted local invoice PI-122 (one row) completed in 566 ms including outstanding AJAX and two animation frames. No saved invoice was edited.

Evidence: `evidence/pi-urgent-hotfix/search-scans-existing.json`. Fresh/new invoice opening was exercised by every harness but was not separately timed to a fully rendered panel. Multiple distinct selected items through the native Add Multiple dialog remain unqualified.
