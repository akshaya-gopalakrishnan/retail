"""Read-only retained scale/capture checkpoint, with core integrity evidence."""
import json
from pathlib import Path
import sys
import uuid

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / "performance-phase1/phase2"))
sys.path.insert(0, str(ROOT / "performance-phase1/phase5/cdc"))
from capture import connection, query
from performance_core_integrity import snapshot, compare


def main():
    before = snapshot(ROOT)
    directory = HERE / "evidence"
    directory.mkdir(exist_ok=True)
    stem = "scale-status-" + uuid.uuid4().hex
    (directory / (stem + "-core-before.json")).write_text(json.dumps(before, sort_keys=True))
    db = connection(True, "phase5_scale")
    try:
        scopes = query(db, """SELECT name,source_type,state,target_lines,actual_lines,invoices
            FROM phase5_scale_projection.scope WHERE name IN %s""",
            (("cb71eaaa45384dfd93f691b055c9cced", "c310ce3836d149c690a9241f2f16c1ef"),))
        logging = query(db, "SHOW VARIABLES WHERE Variable_name IN ('log_bin','binlog_format','binlog_row_image')")
        owner = query(db, "SELECT IS_USED_LOCK('scale_tier_completion') owner")[0]["owner"]
        identity = query(db, "SELECT DATABASE() database_name,@@socket socket,@@server_id server_id")[0]
    finally:
        db.close()
    result = dict(scopes=scopes, scale_identity=identity, logging=logging,
        supervisor_connection_owner=owner, supervisor_restarted=False,
        legacy_export_prototype_rerun=False, application_acceptance=False,
        financial_posting_tests_resumed=False, live_freshness_certified=False,
        core_integrity=compare(before, snapshot(ROOT)))
    path = directory / (stem + ".json")
    with path.open("x") as stream:
        json.dump(result, stream, indent=2, default=str)
    print(json.dumps(dict(evidence=str(path), **result), default=str))
    assert result["core_integrity"]["unchanged"]


if __name__ == "__main__":
    main()
