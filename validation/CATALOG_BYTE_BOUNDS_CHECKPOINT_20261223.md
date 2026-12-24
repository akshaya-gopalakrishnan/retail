# Catalogue page byte bounds checkpoint

Programme acceptance remains incomplete. No public sync API, ERP source adapter,
hook, migration or feature switch was installed or enabled in this stage.
The legacy `get_pos_master_data` source was not edited. Existing Retail changes
and the original scale builders were preserved. No financial posting test ran.

## Implementation

The previous count cap allowed a page to fetch 200 records of up to 256 KiB
each before decoding. `retail/catalog_sync_store.py` now streams SQLite rows
and stops at a one MiB encoded-row budget, with one lookahead row. The row
budget includes escaped identifiers and encoded payload text. The response
envelope is additional; source identity is capped at 16 KiB. Entity/key values
are capped at 4 KiB each. No records are split or truncated. A page can contain
fewer records than its requested limit. Existing cursors still point to the last
returned complete record, and acknowledgments still require the final cursor.

This bounds page assembly independently of the complete catalogue size; it does
not impose a quota on the retained database, WAL, producer transaction or whole
process. Generation retention, disk quotas and disk exhaustion recovery remain
unimplemented. There is no ERP/client/API acceptance claim.

## Verification

Nine real-SQLite tests passed. Added tests cover escaped large payloads forcing
multiple byte-limited pages, exact snapshot/delta order and payload equality,
zero prices, empty child collections, final acknowledgments and oversized
identity rejection before insertion. The existing crash/reopen/resume,
publication, tombstone and scope-isolation checks also passed. Three integrity
collector tests passed; `git diff --check` passed.

Reproduction:

```sh
env/bin/python -m unittest discover -s apps/retail/validation -p test_catalog_sync_store.py -v
env/bin/python -m unittest discover -s apps/retail/validation -p test_performance_core_integrity.py -v
```

Changed-component synthetic regression evidence:
`evidence/catalog-sync-store-72f18ddf0e6f4a44a9c651e3de6bcc82.json`.
This is expressly not the 250,000-Item ERP fixture or an HTTP benchmark:

| Measurement | Observation |
|---|---:|
| Initial records / pages | 250,000 / 1,250 |
| Full payload equality | exact |
| Generation build / publication | 4.359 s / 0.675 s |
| Replacement generation build and publication | 5.313 s |
| Complete traversal plus exact comparison | 8.540 s |
| Snapshot first page / median / p95 | 2.539 / 2.461 / 4.200 ms |
| Largest small-record fixture page | 46,027 bytes |
| Whole-process peak RSS | 22.5 MiB |
| Database/WAL storage before close | 180,568,240 bytes |
| Delta records | 1,000 replacements plus 1,000 deletions |
| Latest-generation direct bootstrap | 249,000 exact records |

These are shared-host observations, not a controlled before/after speedup. The
new row accounting adds serialization work. Earlier checkpoint median/p95 were
1.486/3.494 ms, so this safety change must not be advertised as a latency win.
The benchmark uses small rows; the added large-row regression establishes that
the byte boundary actually changes pagination without losing data. Temporary
benchmark storage was cleaned up by its existing temporary-directory lifecycle.

## Retained scale checkpoint

Fresh read-only evidence:
`evidence/scale-status-4f49a380fd5942d6b794f430676453a4.json`.
POS was Building at 9,318,000 item lines / 931,800 headers; Sales Invoice was
Building at 7,355,000 item lines / 735,500 headers, both targeting ten million.
Supervisor database connection 1091 continued owning `scale_tier_completion`.
Neither construction nor its supervisor was restarted. These are observations
at query time, not final counts. Source binary logging remains OFF and no
scale-specific incremental freshness acceptance is available.

## Outstanding acceptance and rollback

The full ERP source boundary, exact legacy payload/eligibility adaptation,
current authorization/revocation checks on each page/receipt, installed
default-off versioned API, dependency parity, durable source resumption,
retention/quotas and developer API contract are still outstanding. A source
adapter must not treat `source_complete=True` as proof of snapshot consistency.
No complete application benchmark was substituted by the component run above.
Profitability, dashboard, annual totals and the remaining independent programme
work remain open as recorded in the earlier checkpoint.

Rollback only this stage's edits in `catalog_sync_store.py`: remove
`PAGE_PAYLOAD_BYTES`, `bounded_rows`, the two identity-bound checks and the
entity/key byte check; restore the two page queries' former `fetchall()` plus
count-only `more` calculation. Remove only the two newly added regression test
methods if rolling back those checks. Preserve the original module, existing
tests, all other Retail edits and all datasets/evidence. No site setting,
native record, installed endpoint or database migration requires rollback.
The rollback returns the dormant component to its previous page memory risk.

Core manifests cover source hashes, repository HEAD/status and index inventory
for six core/third-party repositories and 10,034 tracked/nonignored files.
The before manifest is `evidence/catalog-integration-core-before-20261223.json`;
ignored caches/build artifacts are excluded. No core source change was detected.
