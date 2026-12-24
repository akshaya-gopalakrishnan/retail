"""250k synthetic transport benchmark, NOT ERP adapter/client acceptance."""
import hashlib
import json
from pathlib import Path
import resource
import tempfile
import time
import uuid

from test_catalog_sync_store import CatalogSyncStore, module


def payload(index, revision=0):
    return dict(item_code=f"I-{index:07}", item_name=f"صنف {index}", disabled=index % 19 == 0,
                packings=[dict(uom="Box", conversion_factor=12, selling_rate=0 if revision else 24)],
                serial_numbers=[], batches=[], revision=revision)


def main():
    start = time.perf_counter()
    scope = dict(user="fixture-operator", permission_revision="1", company="A", warehouse="W", counter="C")
    source = dict(source_id="synthetic-only", generation="frozen-250k")
    count = 250000
    with tempfile.TemporaryDirectory() as directory:
        path = Path(directory) / "catalog.sqlite"
        store = CatalogSyncStore(path)
        first = store.begin(scope, source)
        for offset in range(0, count, 1000):
            store.append(first, scope, source,
                (("item", f"{i:07}", payload(i)) for i in range(offset, offset + 1000)))
        built = time.perf_counter()
        store.publish(first, scope, source, source_complete=True)
        published = time.perf_counter()
        # Keep old client pages stable while a replacement generation is staged.
        initial_page = store.snapshot_page(first, scope)
        second_source = {**source, "generation": "frozen-250k-revision-2"}
        second = store.begin(scope, second_source, first)
        for offset in range(0, count, 1000):
            store.append(second, scope, second_source,
                (("item", f"{i:07}", payload(i, int(i < 2000)))
                 for i in range(offset, offset + 1000) if i >= 1000))
        assert store.snapshot_page(first, scope) == initial_page
        store.publish(second, scope, second_source, source_complete=True)
        delta_done = time.perf_counter()
        store.close()
        store = CatalogSyncStore(path)
        cursor = None
        pages = seen = 0
        expected = hashlib.sha256()
        actual = hashlib.sha256()
        latencies = []
        page_bytes = []
        while True:
            tick = time.perf_counter()
            page = store.snapshot_page(first, scope, after=cursor)
            latencies.append(time.perf_counter() - tick)
            page_bytes.append(len(module.canonical(page).encode()))
            for event in page["records"]:
                assert event["key"] == f"{seen:07}"
                expected.update(module.canonical(payload(seen)).encode())
                actual.update(module.canonical(event["payload"]).encode())
                seen += 1
            pages += 1
            cursor = page["next_after"]
            if not page["has_more"]:
                assert page["watermark"] == first
                break
        assert seen == count and expected.digest() == actual.digest()
        store.acknowledge_snapshot(first, scope, "fixture-client", final_key=cursor)
        bootstrap_done = time.perf_counter()
        cursor = delta_count = removed = replaced = 0
        while True:
            page = store.page(second, scope, after=cursor)
            for event in page["events"]:
                index = int(event["key"])
                if event["operation"] == "delete":
                    assert index < 1000 and event["payload"] is None
                    removed += 1
                else:
                    assert 1000 <= index < 2000 and event["payload"] == payload(index, 1)
                    replaced += 1
                delta_count += 1
            cursor = page["next_after"]
            if not page["has_more"]:
                break
        assert removed == replaced == 1000 and delta_count == 2000
        store.acknowledge(second, scope, "fixture-client", final_after=cursor)
        cursor = None
        latest_seen = 1000
        while True:
            page = store.snapshot_page(second, scope, after=cursor)
            for record in page["records"]:
                assert record["key"] == f"{latest_seen:07}"
                assert record["payload"] == payload(latest_seen, int(latest_seen < 2000))
                latest_seen += 1
            cursor = page["next_after"]
            if not page["has_more"]:
                break
        assert latest_seen == count
        store.acknowledge_snapshot(second, scope, "new-client", final_key=cursor)
        first_page_seconds = latencies[0]
        latencies.sort()
        result = dict(scope="synthetic_transport_only", records=count, bootstrap_pages=pages,
            full_payload_sha256=actual.hexdigest(), exact_payload_match=True,
            delta_events=delta_count, deletions=removed, replacements=replaced,
            latest_generation_direct_bootstrap_records=latest_seen-1000,
            stable_old_page_during_staging=True, reopened_before_traversal=True,
            build_seconds=built-start, publish_seconds=published-built,
            replacement_build_publish_seconds=delta_done-published,
            bootstrap_traversal_and_exact_comparison_seconds=bootstrap_done-delta_done,
            first_page_seconds=first_page_seconds,
            page_median_seconds=latencies[len(latencies)//2],
            page_p95_seconds=latencies[int(len(latencies)*.95)], max_page_bytes=max(page_bytes),
            process_peak_rss_kib=resource.getrusage(resource.RUSAGE_SELF).ru_maxrss,
            disk_bytes=sum(p.stat().st_size for p in Path(directory).iterdir()),
            erp_payload_parity=False, concurrent_erp_mutations_tested=False,
            source_snapshot_adapter_implemented=False, api_enabled=False,
            client_implementation_validated=False, financial_freshness_certified=False)
        store.close()
    evidence = Path(__file__).parent / "evidence" / ("catalog-sync-store-" + uuid.uuid4().hex + ".json")
    evidence.write_text(json.dumps(result, indent=2))
    print(json.dumps(dict(evidence=str(evidence), **result)))


if __name__ == "__main__":
    main()
