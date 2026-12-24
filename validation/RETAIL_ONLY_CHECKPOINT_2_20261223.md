# Retail-only checkpoint 2 — 23 December 2026

Programme acceptance is **incomplete**. Nothing was merged or deployed. New
application code and evidence are inside this Retail app. Core/third-party source,
repository status, HEAD and staged-content inventories matched before and after
each measured stage: six repositories / 10,034 tracked and non-ignored untracked
files. Ignored caches/build files are outside this inventory. Existing Retail
changes were preserved, including `this.search.frm = frm` in the panel.

## Existing scale supervisor remains running

Verified supervisor PID 67676 and original extension workers 71173/71174 remain
unchanged. No completed construction was restarted and no native-function
replacement was introduced. Both scopes retain their completed 5,000,000 projected
item lines / 500,000 invoice headers as BuiltUncertified. The running workers
request 10,000,000 lines and revalidate the retained prefix before extension.
Latest observed prefix logs reached approximately 3.44m POS / 2.62m SI lines.
These are validation progress, not newly constructed or completed 10m projections.

`evidence/scale-status-f79a872747b7405fa1026b5afa8c26df.json` records the durable
scope state and the supervisor's owned database lock. This is a frozen query
fixture, not 10m natively posted financial transactions. The original journal
under `performance-phase1/phase5/evidence/retail-only-scale-continuation-*.jsonl`
remains authoritative for subsequent stage completion. Its construction,
compaction, reader and reducer stages retain independent core integrity checks.

The scale source (`phase5_scale`, server 4243) has binary logging OFF and MIXED
format configured. No scale capture coordinate is available. No logging setting,
service or source fixture was changed. Original-source capture coordinates must
not be borrowed for scale freshness. Enabling capture requires a separately
reviewed operational plan after construction and source identity checks.

Actual POS report integration, Daily Profit Invoice/Item Code integration, Business
Home, exact full-filter totals, complete restricted-user pagination, representative
annual distributions, cold/warm concurrent readers and scale incremental freshness
remain open. Existing component timings are not application acceptance.

## Financial read-only diagnostic

`retail/financial_readiness.py` is an internal Administrator-only collector and pure
exception evaluator. It uses SELECTs, changes no native financial values and has
no whitelist, hook or scheduler registration. Bounds cap explicit pairs and total
returned ledger rows. It detects Bin/latest-SLE quantity/value disagreement,
chronological quantity/value-chain exceptions, incomplete scans, missing/duplicate
Bins, pending/failed/unknown valuation work, and unavailable/stale capture/report
coordinates. Missing inputs and incomplete evidence close readiness. A clean
bounded sample can never certify whole-company readiness.

Fresh read-only fixture observation:

- I-12 / PERF Warehouse 1 - PSYN: 102 non-cancelled SLE rows checked.
- Bin quantity 9,900; latest SLE quantity 9,899.
- Thirty-eight rows have cumulative value-chain exceptions. Final movement-value
  sum 49,495; latest recorded SLE/Bin value 49,510. These are exceptions for review,
  not independently established replacement financial values.
- No pending valuation document in the bounded selected-company/unassigned scope.
- Source coordinate remained 0-4242-1654; capture was Ready at 0-4242-1644.
- No current report-generation coordinate supplied; reporting readiness stays false.

Evidence: `evidence/financial-readiness-549a53e4c8f14d41be41f1bf03bcca41.json`.
The first observation completed its collection in 0.144 seconds; this is a
102-row diagnostic, not a complete financial audit or browser response benchmark.
Seven pure tests passed, covering signed returns, quantity/value disagreements,
chain mismatches, truncation, absent Bins, invalid numeric values and stale/unknown
source identities. GL reconciliation, full pair discovery, durable exception
records, automatic freshness invalidation and a serving readiness provider remain
incomplete Retail work. No readiness gate was opened.

`RETAIL_POSTING_COORDINATION_PROPOSAL.md` separately evaluates supported lifecycle
hooks and the native Repost Item Valuation document. No posting coordination,
locks, order, acceptance or scheduling changed; no recalculation was invoked.
Concurrent financial posting remains paused. Hooks cannot prove coordination of
native direct-SQL/nonparticipating writers: universal native recurrence prevention
remains an unresolved limitation, distinct from incomplete reconciliation work.

## Company monthly-sales reporting

The retained `retail/company_sales_reporting.py` reader was not overwritten.
A new standard **Company Monthly Sales** Retail report source calls it through a
supported script-report entry point. Runtime switch
`retail_company_monthly_sales_reader_enabled` defaults off. The report has not been
registered by migration and no screen was activated. Its message distinguishes
permission-filtered submitted source sales from certified financial freshness.
Native Company statistics are not modified.

Read-only tests matched all 12 monthly source SUMs. The fixture has 102,483
submitted invoices plus one cancellation; December includes two returns. May 1
has 99,000 invoices and June 1 has 1,000, establishing inclusion on opposite sides
of that month boundary. Last-day/leap-day/new-year fixtures are not established.
December returned 88,820.50 while native Company stayed 88,800.50 before/after.
Two non-admin users matched their permitted invoice sums; Guest was denied.
Both non-admin users could see the complete tested invoice scope, so this does
**not** demonstrate row-restricted visibility or cross-company denial.

Evidence: `evidence/company-monthly-sales-361384ffbc54462695d5a5a2db4f3726.json`.
Source-reader timings on shared hardware: May's 99k invoices took 2.829s in the
initial run; December took 0.016s. These are not HTTP/browser measurements or a
controlled before/after speedup. Concurrent financial-write tests remain paused;
million-row monthly/report/browser and genuinely restricted-row acceptance remain
open. The 100k source dataset is not relabelled as million-row coverage.

## P09 bounded mobile-list candidate

`retail/api/van_sales_lists.py` adds a separate opt-in list endpoint for invoices,
returns, payments, expenses and customers. It retains existing driver/session,
company, assigned-counter-independent Van context and native read permissions.
Existing APIs remain unchanged. `retail_bounded_van_lists_enabled` defaults off.
`retail/mobile_list_paging.py` uses native permission-aware keyset reads with at
most 201 returned query rows for a maximum 200-row page. There is no count scan,
offset scan, nested hydration or document write. Database execution/permission
filter work is not claimed to be strictly bounded. The endpoint explicitly returns
live-list consistency; it is not a snapshot/delta/deletion catalogue protocol.

| Principal | Unbounded native list | Bounded first page | Complete traversal |
|---|---:|---:|---:|
| Administrator | 2.841s | 0.00527s | 3.199s |
| perf-pos-a | 1.407s | 0.00497s | 3.955s |
| perf-pos-b | 1.424s | 0.00540s | 3.280s |

All 102,483 source rows matched native payloads and order for every principal;
each traversal used 513 queries. These are a common paging-primitive comparison
over Sales Invoice, not an enabled Van endpoint, cold-cache, WAN/browser, peak RSS
or representative Van-context benchmark. Evidence:
`evidence/mobile-list-paging-96fee632876244b88539afe6dd1bd9b7.json`.
Three real-SQL adapter tests passed for full cursor traversal, bounds, input
rejection, scope preservation and explicit live behavior after insertion.
Van context, reassignment/revocation, representative client and endpoint HTTP
acceptance remain incomplete. The tested non-admin users did not demonstrate a
smaller permitted row set.

`evidence/disabled-retail-routes-e9d48a27563b49babd3d0a69b3305872.json` verifies the
new monthly report and Van endpoint remain closed to Administrator and Guest on
the active retail-test.localhost site, with no config changes.

## C15/P04 complete browser measurements and narrow candidate

The new browser harness measures real local Chromium on retail-test.localhost.
It creates only a temporary session and unsaved Purchase Invoice forms. It never
saves/submits financial documents or replaces native functions in the harness.
Existing application behavior is retained; this is not a claim that historical
application overrides were removed. Item selection is already known: timing
includes preview fill, applying the item, native handlers, outstanding Ajax and
two animation frames. It does not measure ranked discovery, a hardware scanner,
special tracking or WAN transport. Large grids are unsaved synthetic row fixtures.

| Starting item rows | Before item add | Candidate item add | Before grid render | Candidate grid render |
|---|---:|---:|---:|---:|
| 0 | 482.6ms | 401.3ms | 141.6ms | 114.5ms |
| 100 | 1,223.9ms | 1,857.3ms | 1,119.5ms | 1,393.8ms |
| 500 | 2,094.0ms | 1,680.9ms | 4,605.2ms | 3,504.0ms |

These are individual sequential shared-host observations. Results are mixed;
they do not establish an overall causal improvement or percentile acceptance.
Quantity increment was exactly one and corresponding net/grand totals matched
between baseline/candidate at each size. No browser exceptions occurred.

The narrow Retail panel candidate caches the hidden existing-item selector's
options, with a complete identity/label/order signature and fragment rebuilding.
It does not replace native grid rendering or native calculations. Direct label
edits and complete selector contents passed in Chromium; unchanged nodes were
reused. It is **default off** via the Retail-owned browser flag
`window.retail.performance_flags.panel_selector_cache === true`. Only the isolated
test browser set it. No persistent enable path was installed.

A separate paired 500-row component experiment measured selector sync at
14.1–22.1ms disabled versus 3.9–8.5ms enabled. That component improvement does
not establish the <500ms completed-add target, which still fails for large grids.
No unchanged failed short-query or purchase-history experiment was rerun.

Evidence: baseline `browser-item-add-f6c3a35a0d704274b7979bab41a6d3c2.json`,
candidate `browser-item-add-d9385eb003b04b38a9a2c208560acbd5.json`, paired component
`browser-item-add-67a79333418b49b18b69f8c3db84938c.json`, all under `evidence/`.
The initial missing-harness-file failure log is preserved; cleanup/core checks ran.

## Remaining work versus native limitations

| Work | Current classification |
|---|---|
| 10m projection completion | Existing workers active; incomplete, not restarted |
| Full profitability/report/dashboard acceptance | Incomplete Retail integration and validation |
| Scale capture | Missing source logging/coordinate; operational prerequisite remains closed |
| Financial whole-company reconciliation and durable serving gate | Incomplete Retail work; sample diagnostic added |
| Universal recurrence prevention for uncoordinated native writers | Unresolved native limitation; proposal only |
| C02/P01 versioned catalogue snapshots/deltas/deletions | Incomplete Retail work; new live paging does not satisfy this |
| C03 batch/serial availability | Incomplete; native batch reservations use scalar item predicates, so passing a list to partially list-aware helpers is not an equivalent bulk solution |
| C15 short/Unicode search and all-form item addition | Incomplete; no failed unchanged search experiment repeated |
| C16 bounded exports | Incomplete compliant Retail producer/download/recovery and million-row oracle |
| C01 historical stock take | Incomplete; earlier count-scan bottleneck not resolved here |
| C05 purchase history | Slower retained candidate remains disabled; no improvement claim |
| C13 representative Van validation | Representative context/data acceptance still unavailable/unperformed |
| P04 browser CPU/grid | Narrow component improved; large-grid full target still unmet |
| P09 client/Van endpoint acceptance | Default-off source candidate; primitive parity passed, endpoint/context acceptance open |

The retained `performance-phase1/phase5/disk_report_snapshot.py` imports
`unittest.mock.patch`, replaces `frappe.db.sql`/native query functions and compiles
transformed native function bodies. It was only inspected, **not executed**.
Historical export artifacts remain retained evidence; their implementation is
incompatible with the permanent restriction and cannot be reused as the compliant
producer. A separate Retail-owned producer using supported query interfaces and
independent native-equivalence proofs remains necessary. This is unfinished
Retail engineering, not proof that exports inherently require core edits.

## Rollback and continuation

All new switches remain off. No migration, build, deployment or merge was run.
The new unregistered report may be removed before a future approved migration;
preserve the pre-existing monthly-sales reader. Reverse only this checkpoint's
selector-cache hunk, retaining the user's `search.frm` change and all other edits.
Do not restore a whole file over later user work. New internal modules and
validation files can be removed after preserving evidence. No native record
rollback or financial repair is appropriate.

Keep supervisor 67676 and its verified owned workers running; do not start the
legacy supervisor or rerun the old native-replacement export harness. The current
supervisor will journal subsequent stages. Its completion will not itself open
application, freshness, financial, restricted-user or browser acceptance gates.

This checkpoint does not declare the optimization programme completed.
