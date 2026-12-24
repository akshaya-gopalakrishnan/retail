# Retail-only continuation — 23 December 2026

Programme acceptance remains open. Nothing was deployed or merged. All new
code is inside this Retail app. Existing native financial data was only read.
Experimental application routes, hooks and production switches were not enabled.

## Completed in this continuation

Both original source scopes finished 5,000,000 projected item lines / 500,000
invoices and lossless compaction. Original invoice/line payloads were retained.
Compaction verified native payload roundtrips for every line before publication.
These are frozen query fixtures, not five million natively posted transactions.

The legacy supervisor's queued dashboard tests replaced `frappe.get_list` at
runtime. That supervisor was paused before those tests, then replaced with
`retail_scale_continue.py`, retaining both live compaction children and the same
durable scopes. No old native-function replacement test was run here. The new
supervisor uses the same construction lock, original builders and checkpoints.
Dashboard point controls use the calculator's supported explicit invoice filter.
They do not replace framework functions or claim dispatcher acceptance.

The Retail paging candidate avoids sorting every invoice to obtain a mixed-order
page. It finds the latest eligible date at the index endpoint, then reads invoice
keys in ascending order for that date. Continuations handle an exhausted date
without losing the next-page sentinel. The existing financial payloads, columns,
summaries and native financial helper functions are preserved.

| 5m POS snapshot reader | First observed read | Five repeated reads |
|---|---:|---:|
| Retained mixed-order reader | 11.368 s | 8.645–14.577 s |
| Final Retail index-endpoint candidate | 0.387 s | 0.016–0.054 s |

These are **reader-component measurements**, including summary retrieval, not
actual report dispatcher/HTTP/browser acceptance. Runs were sequential on shared
hardware; candidate measurements overlapped dashboard reduction. No database-cold
or causal production speedup claim is made. Complete native first-page rows and
columns matched; full source-filter count matched 500,000 invoices. Guest was
denied. Full-filter native financial totals and restricted-user serving remain
unaccepted. Native and candidate summary values match the retained baseline.

Fifteen MariaDB paging boundary cases matched native SQL order over a bounded
two-day fixture window. Six additional local tests cover complete cursor traversal
against SQL, empty windows, exhausted-date sentinels and preservation/detection of
dirty, deleted, untracked and staged core changes. Those tests do not certify
financial correctness at scale.

`retail/company_sales_reporting.py` adds an unregistered, opt-in reporting reader
for the Company monthly-sales lost-update problem. It uses supported native
permission-aware queries and the existing statistic's submitted Sales Invoice,
signed `base_grand_total`, company and inclusive monthly boundaries. It returns
the source aggregate from the caller's snapshot without writing Company. It is
not wired into any screen, hook, scheduler or API. Restricted-user, concurrency,
scale and product integration acceptance remain open.

In the guarded December fixture, this reader returned **88,820.50**, exactly
matching the source SUM; native Company remained **88,800.50** before and after.
Guest was denied. The comparison ran in a read-only consistent snapshot. The
20.00 difference is observed derived-statistic disagreement, not a ledger repair
or a newly reconstructed historical concurrency trace.

## Financial gate and supported alternatives

The current private original discrepancy is still present: `I-12` / `PERF Warehouse
1 - PSYN` has Bin quantity 9,900 and latest chronological SLE quantity 9,899. The
latest SLE and Bin stock values are both 49,510 in this observation; this does not
establish complete valuation reconciliation. The earlier report's queued-job
count is historical: the fresh read shows Completed/Skipped jobs and no queued
or running statuses. Capture is at `0-4242-1644`, while source is at
`0-4242-1654`. A Ready capture status alone is not proof of current freshness.
No financial repair, native recalculation, concurrent posting or admission change
was performed. The discrepant and recovered fixtures are retained.

Supported lifecycle hooks do not expose the immediate native future-SLE UPDATE
matched-row result. Installing the earlier witness would require a prohibited
native replacement or core edit; it is withdrawn as an implementation path.
Hooks also cannot cover all native direct-SQL repost writes on their own.

Retail-only alternatives have distinct guarantees:

| Alternative | What it can establish | Approval/limitation |
|---|---|---|
| Read-only durable reconciliation with exception records | Detect settled Bin/SLE disagreement; close reporting readiness | Detection does not prevent a stale native Bin |
| Source-specific transaction capture and valuation gate | Invalidate derived reports and refuse unproven freshness | Scale server currently has no binary logging/capture coordinate |
| Native Repost Item Valuation document and normal worker | Use supported recalculation rather than assigning financial values | Automatic scheduling changes need separate review; not installed |
| Retail posting admission/coordination | Potentially coordinate Retail submissions before native posting | Changes order/locks/acceptance semantics; requires separate approval; cannot cover non-Retail writers automatically |
| Retail monthly-sales source aggregate | Avoid reading an overwritten native derived statistic for Retail reporting | Does not repair native Company or certify source/capture freshness |

No supported hook-only prevention covering every native stock writer has been
demonstrated. Concurrent financial posting remains paused. This does not block
frozen reporting construction, search or export engineering.

## Original audit inventory

The status below reuses original audit and phase reports. Historical measurements
are retained evidence, not fresh production certification. None of the following
is silently marked accepted by this continuation.

| Finding | Retained implementation/evidence | Remaining gate |
|---|---|---|
| C01 stock take | Bounded ordinary pages; batched historical selection | Historical exact-total scan still scales with catalogue; 250k targets failed |
| C02 catalogue sync | Original compatible master path retained | Versioned bounded bootstrap/delta and client acceptance |
| C03 batch availability | Native eligibility/availability retained | Bounded batch/serial/reservation/expiry equivalence |
| C04 purchase rates | Batched history calculation | Broader concurrent native purchase and representative business acceptance |
| C05 purchase history | Chain-preserving paged candidate | Slower candidate remains disabled |
| C06 posting locks | HTTP/deadlock/allocator evidence retained | Financial recurrence approval before more posting; locks unchanged |
| C07 recovery fan-out | Coalescing and durable recovery evidence retained | Sustainable operational workload and scheduler RTO |
| C08 recovery access path | Covering-index experiments retained | Sparse/late history scans and representative write cost |
| C09 duplicate indexes | Narrow reversible cleanup evidence retained | Production approval and site-specific migration review |
| C10 dashboard loading | Batched native inputs retained | Actual integrated scale dashboard, freshness and restricted users |
| C11 profitability | 5m raw/compact projections; new bounded page candidate | Actual 1m/5m/10m app readers, full totals, grouped reports, capture and annual/concurrent acceptance |
| C12 movement margins | Batched inputs and exact-output samples retained | Broader representative report acceptance |
| C13 Van Stock provenance | Batched reads and synthetic indexed provenance evidence retained | Representative operational Van data unavailable in prior availability check |
| C14 diagnostics | Bounded sanitized payload and response reuse evidence retained | Sustained serialization/logging/worker measurements |
| C15 item search/scanning | Exact lookup and supported indexed candidates retained | Short/Unicode fallback speed; all requested forms, prices and completed browser calculations |
| C16 Stock Ledger | Disk-backed report-specific snapshot/export evidence retained | Full million-row native oracle, producer recovery, special tracking/UOM/dimensions and live private download |
| P01 sync watermarks/deletions | Original protocol preserved | Versioned stable cursor, deletion feed and client mutation/retry tests |
| P02 cache invalidation | Existing permission-scoped cache retained | Sustained writes, direct-SQL dependencies and scoped invalidation proof |
| P03 translation cold calls | No provider setting changed | Configured-provider cold misses and bounded response-preserving approach |
| P04 eager JS/layout | Existing grids and synchronous handlers retained | Browser CPU/layout and all large-grid acceptance |
| P05 DB sizing/visibility | Retained lab observations | Actual workload/disk/buffer pressure and infrastructure approval |
| P06 worker/Redis sizing | No worker-count or service-policy changes | Sustainable worker/connection/queue measurements |
| P07 compression/network | No production proxy access | Effective deployed config, response headers and WAN/browser observations |
| P08 Series/backfill locks | Isolated PSL experiments retained | No statutory numbering change; approved design and financial gate required |
| P09 other mobile lists | Existing API compatibility preserved | Optional bounded list/detail paths and representative clients |

## Evidence, continuation and rollback

New evidence is under `performance-phase1/phase5/evidence/retail-*`; the fixed
before-stage manifest is `artifacts/retail-performance-core-before-20261223.json`.
`performance_core_integrity.py` records repository HEAD, index, status and hashes
for tracked and non-ignored untracked files. It follows and deduplicates app
aliases. Ignored caches/build files are outside that inventory. Six core/third-party
repositories and 10,034 files matched before/after; pre-existing dirty state was
preserved. The supervisor records independent checks around every completed stage.

The original 120-second diagnostic, failed premature read before compaction
publication, failed legacy stages and all previous native oracles remain evidence.
The 1m/5m/10m scope tiers are not silently interchangeable. Extending a scope
revalidates its persisted native prefix rather than deleting completed data.

Both 5m dashboard reductions completed, covering 500,000 invoices / 5,000,000
lines per source. Each matched its 21-invoice native calculator point control.
They took 386.35 s (POS) and 391.06 s (Sales Invoice), concurrently; these are
construction timings, not dashboard response times. The completed stage's core
integrity check passed. The durable supervisor has now started extension of both
original scopes toward 10m (workers 71173 and 71174), first revalidating their
retained 5m prefixes. It will compact them and run bounded component checks.
Each stage's JSONL journal and child logs determine later completion; this document
does not predeclare those results. Capture/bootstrap, actual app integrations,
permissions, cold/warm concurrency, exports and broad browser gates remain open.

No migration is required for the new unregistered Retail readers/validation tools.
To roll back, stop only the verified owned continuation process and its builders;
leave all checkpoints, original generations, compact rows, financial records and
evidence intact. Remove only this continuation's new Retail files after all owned
processes have stopped. Do not restart the legacy supervisor: its queued native
function replacements conflict with the permanent restriction. Never decrement
Series, reuse gaps, modify receipts, restore old business data or repair ledgers.

A separate 30.01-second observation during both 5m dashboard reductions recorded
approximately 81 MiB RSS per reducer, 280 MiB for the reporting database and
117 MiB for the private source database. CPU deltas were 24.15/24.06 seconds for
the two reducers, 9.11 for the reporting database and 0.02 for the source database.
This shared development-host sample is not isolated CDC overhead, a measured peak
for the whole programme or production infrastructure sizing. About 803 GiB disk
space remained free. The active site and three retained private configurations
were checked: the five existing experimental search/export/history/provenance/PSL
switches are disabled. No new public reader was registered.

Production readiness: **not accepted**. Financial recurrence, current source
capture, full scale application/browser/permission tests and remaining audit
targets require completion. No production migration, deployment or merge is
authorized by this work.
