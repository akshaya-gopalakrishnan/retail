"""Retained private fixture diagnostic; SELECT-only native financial access."""
import importlib.util
import json
from pathlib import Path
import sys
import time
import uuid

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / "performance-phase1/phase2"))
sys.path.insert(0, str(ROOT / "performance-phase1/phase5/cdc"))
from guard import connect, verify
from capture import connection, query
from performance_core_integrity import snapshot, compare


def main():
    before = snapshot(ROOT)
    evidence = HERE / "evidence"
    evidence.mkdir(exist_ok=True)
    name = "financial-readiness-" + uuid.uuid4().hex
    baseline = evidence / (name + "-core-before.json")
    baseline.write_text(json.dumps(before, sort_keys=True))
    spec = importlib.util.spec_from_file_location("retail_financial_readiness", HERE.parent / "retail/financial_readiness.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    verify()
    f = connect()
    started = time.monotonic()
    try:
        f.db.rollback()
        source_identity = f.db.sql("SELECT DATABASE() database_name,@@socket socket,@@server_id server_id", as_dict=True)[0]
        assert source_identity["database_name"] == "phase1_fresh" and source_identity["server_id"] == 4242
        source_before = f.db.sql("SELECT @@global.gtid_binlog_pos", as_list=True)[0][0]
        f.db.sql("START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY")
        result = module.collect_pair_exceptions("Performance Synthetic", [("I-12", "PERF Warehouse 1 - PSYN")])
        db = connection(True)
        try:
            captured = query(db, "SELECT * FROM retail_cdc_control.source_checkpoint WHERE id=1")[0]
        finally:
            db.close()
        source_after = f.db.sql("SELECT @@global.gtid_binlog_pos", as_list=True)[0][0]
        identity = json.dumps(source_identity, sort_keys=True)
        result["capture_exceptions"] = module.freshness_exceptions(
            dict(source_id=identity, commit=source_after),
            dict(source_id=identity, commit=captured["gtid"]),
            capture_state=captured["service_state"])
        # The generic collector cannot observe a capture adapter. Replace its
        # unavailable marker with this adapter's freshly observed assessment.
        result["exceptions"] = [r for r in result["exceptions"] if r["code"] != "capture_coordinate_unavailable"]
        result["exceptions"].extend(result["capture_exceptions"])
        result.update(source_coordinate_before=source_before, source_coordinate_after=source_after,
                      source_identity=source_identity,
                      capture_checkpoint=captured, source_changed_during_observation=source_before != source_after,
                      seconds=time.monotonic() - started, snapshot_transaction_read_only=True)
    finally:
        f.db.rollback()
        f.destroy()
    result["core_integrity"] = compare(before, snapshot(ROOT))
    path = evidence / (name + ".json")
    with path.open("x") as stream:
        json.dump(result, stream, indent=2, default=str)
    print(json.dumps(dict(evidence=str(path), **result), default=str))
    if not result["core_integrity"]["unchanged"]:
        raise RuntimeError("Core source changed; preserve evidence and investigate")


if __name__ == "__main__":
    main()
