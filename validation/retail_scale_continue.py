"""Resume owned scale checkpoints using only compliant validation stages.

The legacy supervisor must be stopped first: its queued tests replace native
functions. No source fixtures, financial posts, logging settings or app switches
are changed. Durable original scopes and compact/reducer checkpoints are reused.
"""
import json
import os
from pathlib import Path
import subprocess
import sys
import time
import uuid

from guard import ROOT, verify
from capture import connection, query
from complete_scale_tiers import SCOPES, states, ensure_tier, group
from scale_projection import CONTROL
from performance_core_integrity import snapshot, compare

HERE = Path(__file__).resolve().parent


def compact_ready(tier, journal):
    while True:
        pending = []
        active = False
        db = connection(True, "phase5_scale")
        try:
            for source, scope in SCOPES.items():
                row = query(db, f"SELECT * FROM {CONTROL}.compact_progress WHERE scope=%s", scope)
                if row and row[0]["lines"] == tier and row[0]["state"] == "BuiltUncertified":
                    continue
                owner = query(db, "SELECT IS_USED_LOCK(%s) owner", "compact_scale:" + scope)[0]["owner"]
                if owner:
                    active = True
                else:
                    pending.append((source.split()[0], [ROOT / "phase5/cdc/compact_scale_projection.py", scope]))
        finally:
            db.close()
        if pending:
            group(pending, "retail-only-compact-" + str(tier), journal)
        elif not active:
            return
        else:
            time.sleep(15)


def stage(label, callback, journal):
    before = snapshot(ROOT.parent)
    path = ROOT / "phase5/evidence" / ("retail-only-core-before-" + label + "-" + uuid.uuid4().hex + ".json")
    with path.open("x") as stream:
        json.dump(before, stream, sort_keys=True)
    failure = None
    try:
        callback()
    except BaseException as exc:
        failure = type(exc).__name__ + ": " + str(exc)
        raise
    finally:
        result = compare(before, snapshot(ROOT.parent))
        journal.write(json.dumps(dict(stage=label, core_integrity=result, baseline=str(path), failure=failure)) + "\n")
        journal.flush()
        os.fsync(journal.fileno())
        if not result["unchanged"]:
            raise RuntimeError("Core/third-party source changed during stage; inspect journal; no automatic restoration")


def main():
    verify()
    # Shared lock deliberately prevents coexistence with the legacy supervisor.
    db = connection(True, "phase5_scale")
    assert query(db, "SELECT GET_LOCK(%s,0) owned", "scale_tier_completion")[0]["owned"] == 1, "Another supervisor owns construction"
    try:
        path = ROOT / "phase5/evidence" / ("retail-only-scale-continuation-" + uuid.uuid4().hex + ".jsonl")
        with path.open("x") as journal:
            journal.write(json.dumps(dict(event="started", pid=os.getpid(), native_function_replacement=False,
                                          application_acceptance=False, reader_enabled=False)) + "\n")
            journal.flush()
            for tier in (5000000, 10000000):
                if any(row["target_lines"] > tier for row in states().values()):
                    continue
                stage("construction-" + str(tier), lambda: ensure_tier(tier, journal), journal)
                stage("compact-" + str(tier), lambda: compact_ready(tier, journal), journal)
                stage("snapshot-reader-" + str(tier), lambda: group([
                    ("POS", [HERE / "retail_scale_snapshot_read.py", SCOPES["POS Invoice"]])
                ], "retail-only-snapshot-reader-" + str(tier), journal), journal)
                stage("dashboard-reducer-" + str(tier), lambda: group([
                    (source.split()[0], [HERE / "retail_scale_dashboard_build.py", scope])
                    for source, scope in SCOPES.items()
                ], "retail-only-dashboard-reducer-" + str(tier), journal), journal)
                journal.write(json.dumps(dict(event="tier_completed", tier=tier,
                                              application_acceptance=False, live_freshness_certified=False)) + "\n")
                journal.flush()
    finally:
        db.close()


if __name__ == "__main__":
    main()
