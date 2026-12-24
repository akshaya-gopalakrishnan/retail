# Catalogue synchronization component checkpoint

Programme acceptance remains incomplete. This stage adds only Retail-owned files;
it changes no existing API, hook, calculation, posting, permission or deployment.
The component has no public endpoint or installed caller. Existing user changes,
scale builders and completed datasets are preserved.

## Implemented and tested

`retail/catalog_sync_store.py` is an internal version-1 durable transport component:

- Immutable published generations with private SQLite storage, WAL and FULL sync.
- Producer batches limited to 1,000 records, strictly ordered keys, atomic batch
  checkpoints and explicit durable source-generation binding.
- Initial snapshot pages capped at 200 records, directly available from the latest
  published generation. New clients do not have to replay historical deltas.
- Full replacement upserts and deletion tombstones against an explicit baseline.
  Zero prices, disabled flags and empty child lists survive canonical JSON.
- Atomic publication; incomplete generations cannot be served. Existing published
  generations remain immutable while replacements are staged.
- Generation-specific cursors, exact permission-scope binding and durable client
  acknowledgments. Baseline acknowledgments are required before delta advancement;
  direct bootstrap acknowledges a complete replacement catalogue.
- Per-record encoded size cap of 256 KiB; larger aggregates must become separate
  child entities. The store does not silently truncate availability or child rows.

Seven real-SQLite tests passed, including abrupt process exit within a batch,
rollback/reopen/resume, a second reader connection, publication retries, delta
deletions/replacements, empty generations, scope changes, invalid cursors, batch
bounds, Unicode, zero prices, direct current-generation bootstrap and durable
watermarks. No framework/native functions were replaced.

## Measured component results

Final evidence: `evidence/catalog-sync-store-d260455fa8034f80972682798a9e0eac.json`.
This uses synthetic payloads, not 250,000 ERP Item documents.

| Measurement | Result |
|---|---:|
| Initial records / pages | 250,000 / 1,250 |
| Exact complete payload comparison | matched |
| Build / atomic publication | 6.176 s / 0.600 s |
| First snapshot page | 1.619 ms |
| Snapshot page median / p95 | 1.486 ms / 3.494 ms |
| Traversal including exact per-record comparison | 9.190 s |
| Replacement snapshot build/publication | 5.785 s |
| Delta | exactly 1,000 replacements and 1,000 deletions |
| Direct bootstrap of replacement generation | exactly 249,000 records |
| Largest observed page | 46,027 bytes |
| Whole benchmark process peak RSS | 22.5 MiB |
| SQLite files before close | 180,568,240 bytes |

The earlier event-page benchmark is retained separately. These are shared-host
local component observations, without HTTP, ERP batch allocation, concurrent ERP
writers or a real POS/Van client. They establish neither an application speedup
nor acceptance against the programme's application targets. The maximum observed
RSS is not a general bound for every possible payload. Returned pages and producer
batches have explicit size/count bounds; retained generations grow on disk.
Automatic retention, quotas, disk-exhaustion recovery and operational cleanup are
not implemented. No benchmark database remains after temporary-directory cleanup.

## Required integration gates

1. Build a supported Retail source adapter, using the existing authorization and
   exact master eligibility. Bind user, a current permission revision, company,
   warehouse and counter/session. Reauthorize every page and acknowledgment;
   generation IDs/cursors are not credentials. Revoke access immediately after
   permission or session changes, even while a stored scope still exists.
2. Produce a genuinely consistent, durable source generation. A live keyset scan
   over changing Items is insufficient. A restarted transaction is not the same
   source snapshot. `source_complete=True` is an adapter assertion, not proof the
   store can independently establish. Never publish partial enumeration because
   it would incorrectly create deletion tombstones.
3. Preserve the legacy `get_pos_master_data` unchanged. New POS/Van routes must be
   separately opt-in, default off, and reproduce their distinct context checks.
   No flag or route has been enabled in this stage.
4. Preserve complete related-row semantics: independent price-list, price,
   barcode, packing/UOM, customer and tax changes must invalidate the right keys.
   Removed children require complete parent replacements or explicit child keys.
   Renames, sales eligibility changes and disabled/deleted masters need explicit
   comparison against the previous eligible generation. Do not substitute
   Item.modified-only discovery for this dependency coverage.
5. Retain native serial/batch/reservation/expiry helpers until exact equivalence is
   proven. Large availability collections must be separate bounded entities.
   Warehouse/session/time dependencies can change without Item.modified. Stored
   availability is an observation; native posting must still validate current stock.
6. Validate full legacy payload equivalence, permission revocation and genuinely
   restricted users, 250k+ real Items, concurrent ERP master changes, aborted
   producers, interrupted HTTP, retrying clients and client-local atomic commits.
   Server receipts cannot prove a client actually persisted all pages.
7. Add retention and producer ownership policies without deleting unacknowledged
   required generations; measure disk pressure and sustained writer costs.

No adapter/client/native payload acceptance is claimed. No financial freshness
readiness gate is opened by these transport watermarks.

## Scale and rollback

The fresh retained-source observation is
`evidence/scale-status-286c0a6861bc4fa789dcdd02ea6d22a8.json`: POS 8,156,000 lines;
Sales Invoice 6,439,000 lines; both Building toward 10m. Supervisor lock owner 1091
was present. No process was restarted. These counts are a timestamped observation,
not final completion. Scale binary logging remains OFF; its MIXED setting is not
an available capture coordinate. No source/service setting was changed.

Rollback: remove only this stage's new transport module and its two validation
scripts after preserving evidence. There are no hooks, migrations, routes, client
changes, native records or persistent benchmark databases to roll back. Preserve
all pre-existing files and the live scale work. Core inventories before/after
matched six repositories and 10,034 tracked/non-ignored files.

Reporting integration, compliant exports, complete financial reconciliation,
browser/grid targets and the other outstanding audit gates remain open as listed
in `RETAIL_ONLY_CHECKPOINT_2_20261223.md`.
