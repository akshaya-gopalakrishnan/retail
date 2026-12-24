# Retail posting coordination and native recalculation — proposal only

23 December 2026. No admission, posting order, locks, acceptance, scheduler or
native record changes are implemented by this proposal. Concurrent financial
posting tests remain prohibited until a separately reviewed prevention gate passes.

## Established current evidence

`evidence/financial-readiness-db66ed51c76b4d6aa179876283a80b0a.json`
records a read-only consistent-snapshot observation of the retained private source:
102 non-cancelled SLE rows checked for I-12 / PERF Warehouse 1 - PSYN. Bin quantity
9,900 disagrees with the latest SLE quantity 9,899. Thirty-eight ledger rows have
cumulative value discrepancies; the final cumulative movement value is 49,495
versus recorded latest value 49,510. These are reconciliation exceptions requiring
review, not an instruction to assign either value. No pending valuation documents
were found in the bounded company/unassigned scope. This does not certify GL,
all stock pairs, skipped valuation jobs or company-wide financial consistency.

The source coordinate remained 0-4242-1654 during observation; retained capture
was Ready at 0-4242-1644. Capture status alone is insufficient. Reporting readiness
is closed. These current observations do not establish the historical concurrent
request interleaving or prove a specific native cause.

## Supported Retail-side coordination candidate

Retail can register supported document lifecycle hooks on relevant native stock
documents. A potential design creates a Retail-owned coordination DocType and
locks its row in the submitting transaction before native stock calculations.
Start with a coarse company boundary; narrower item/warehouse or tracking scopes
require proof that all valuation and future-ledger dependencies are included.
Keep the transaction lock until the native transaction commits or rolls back.
No separate transaction for Series allocation, explicit native transaction commit,
native function replacement, financial field assignment or acceptance rewrite is
permitted. Submit failure must preserve the normal native rollback behavior.

This changes contention, admission and ordering and therefore needs separate
approval before even a test implementation. Review hook ordering, nesting,
savepoints, idempotency, timeout/retry behavior, lock ordering with existing native
locks, and all Retail submit/cancel/amend/backdated/stock-adjustment paths first.
Existing non-Retail hooks must retain their original sequence and semantics.

**Unresolved native limitation:** document hooks cannot guarantee participation
by native direct-SQL reposts, imports or other writers that bypass that lifecycle.
A Retail-only coordination row does not serialize an uncoordinated native writer.
No complete prevention guarantee has been demonstrated. Do not describe a
Retail-only admission gate as universal native recurrence prevention.

## Supported native recalculation candidate

ERPNext provides the Repost Item Valuation document and its normal submission and
worker flow. A separately authorized operator workflow could create a validated
document for the affected native voucher or item/warehouse/date scope, submit it
normally, wait for native terminal state and repeat independent read-only Bin/SLE,
valuation and GL reconciliation. Preserve existing queued work, accounting period
validation, financial history, original dates and native errors. Never force a
Completed state, edit SLE/Bin/GL values or silently skip native validation.

Submitting this document performs financial recalculation and schedules work;
it is not authorized by the current read-only reconciliation milestone. No new
automatic scheduling policy is proposed for immediate installation. A completed
job is evidence of execution, not proof that every reconciliation passes or that
future recurrence is prevented.

## Readiness and acceptance gate

1. Independently establish complete stock/GL reconciliation for the serving scope,
   including missing/duplicate Bins, all relevant native valuation dependencies,
   queued/in-progress/failed/unassigned work and reasons for skipped work.
2. Establish snapshot identity, atomic capture dependency coverage and report
   generation coordinates. Invalidate derived reports after any unknown impact.
   Bound replay gaps and report age; fail closed on absent or regressed evidence.
3. Obtain separate approval for coordination or scheduling semantics, then prove
   all participating writers and native retry/rollback behavior without replacing
   native functions. Document excluded native writers as an unresolved limitation.
4. Only then request acceptance of a narrowly specified concurrent financial
   posting experiment. No such experiment is resumed by this continuation.

The current collector deliberately reports `reporting_ready=false` even for
clean pairs. It is an internal Administrator-only diagnostic with no whitelist,
hook, scheduler or public report registration. Collection bounds do not establish
whole-company coverage. Future readiness service work must persist immutable
Retail-owned evidence and enforce source identity, report scope, age, permissions,
and complete coverage; it must not infer readiness from this sample.
