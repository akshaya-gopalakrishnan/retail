"""Real SQLite recovery/transport checks; no native functions are replaced."""
import importlib.util
from pathlib import Path
import tempfile
import subprocess
import sys
import unittest

spec = importlib.util.spec_from_file_location("catalog_sync_store", Path(__file__).parents[1] / "retail/catalog_sync_store.py")
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
CatalogSyncStore = module.CatalogSyncStore


class StoreTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.path = Path(self.temp.name) / "private.sqlite"
        self.store = CatalogSyncStore(self.path)
        self.scope = dict(user="operator", permission_revision="1", company="A", warehouse="W", counter="C")
        self.source = dict(source_id="fixture", generation="frozen-1")

    def tearDown(self):
        self.store.close()
        self.temp.cleanup()

    def build(self, records, baseline=None):
        generation = self.store.begin(self.scope, self.source, baseline)
        self.store.append(generation, self.scope, self.source, records)
        self.store.publish(generation, self.scope, self.source, source_complete=True)
        return generation

    def test_resume_atomic_batch_and_publication(self):
        generation = self.store.begin(self.scope, self.source)
        self.store.append(generation, self.scope, self.source, [("item", "a", {"name": "عربي"})])
        with self.assertRaises(ValueError):
            self.store.append(generation, self.scope, self.source, [("item", "b", {}), ("item", "a", {})])
        self.store.close()
        self.store = CatalogSyncStore(self.path)
        self.assertEqual(self.store.checkpoint(generation, self.scope)["after"], ["item", "a"])
        with self.assertRaises(ValueError):
            self.store.page(generation, self.scope)
        with self.assertRaises(ValueError):
            self.store.publish(generation, self.scope, self.source)
        with self.assertRaises(ValueError):
            self.store.append(generation, self.scope, {"generation": "new"}, [])
        self.store.append(generation, self.scope, self.source, [("item", "b", {})])
        self.store.publish(generation, self.scope, self.source, source_complete=True)
        first = self.store.page(generation, self.scope, limit=1)
        self.assertIsNone(first["watermark"])
        self.assertEqual(first, self.store.page(generation, self.scope, limit=1))
        self.store.publish(generation, self.scope, self.source, source_complete=True)
        final = self.store.page(generation, self.scope, after=first["next_after"], limit=1)
        self.assertEqual(final["watermark"], generation)
        self.assertEqual(final["events"][0]["key"], "b")
        self.assertEqual(self.path.stat().st_mode & 0o777, 0o600)

    def test_delta_replacements_tombstones_and_ack_chain(self):
        first = self.build([("item", "a", {"disabled": 0, "packings": ["box"]}), ("item", "b", {})])
        old_final = self.store.page(first, self.scope)["next_after"]
        second = self.build([("item", "a", {"disabled": 1, "packings": []}), ("price", "a", {"rate": 0})], first)
        events = self.store.page(second, self.scope)
        self.assertEqual([(e["key"], e["operation"]) for e in events["events"]],
                         [("a", "upsert"), ("a", "upsert"), ("b", "delete")])
        with self.assertRaises(ValueError):
            self.store.acknowledge(second, self.scope, "client", final_after=events["next_after"])
        with self.assertRaises(ValueError):
            self.store.acknowledge(first, self.scope, "client", final_after=old_final - 1)
        self.store.acknowledge(first, self.scope, "client", final_after=old_final)
        self.store.acknowledge(second, self.scope, "client", final_after=events["next_after"])
        self.store.close()
        self.store = CatalogSyncStore(self.path)
        self.assertEqual(self.store.client_watermark(self.scope, "client"), second)
        self.store.acknowledge(second, self.scope, "client", final_after=events["next_after"])
        with self.assertRaises(ValueError):
            self.store.acknowledge(first, self.scope, "client", final_after=old_final)
        self.assertEqual(len(self.store.page(first, self.scope)["events"]), 2)

    def test_scope_bounds_and_cursor_isolation(self):
        first = self.build([("item", "a", {})])
        second = self.build([("item", "a", {"x": 1})], first)
        for scope in ({**self.scope, "user": "other"}, {**self.scope, "permission_revision": "2"}):
            with self.assertRaises(ValueError):
                self.store.page(first, scope)
        for options in ({"limit": 201}, {"limit": True}, {"after": -1}, {"after": True}):
            with self.assertRaises(ValueError):
                self.store.page(first, self.scope, **options)
        with self.assertRaises(ValueError):
            self.store.page(second, self.scope, after=self.store.page(first, self.scope)["next_after"])
        generation = self.store.begin(self.scope, self.source)
        for rows in ([('item', 'a', float('nan'))], [('item', 'a', 'x' * 262145)],
                     (("item", f"{i:05}", {}) for i in range(1001))):
            with self.assertRaises(ValueError):
                self.store.append(generation, self.scope, self.source, rows)
        self.assertEqual(self.store.checkpoint(generation, self.scope)["after"], ["", ""])

    def test_empty_and_unchanged_generations(self):
        first = self.build([])
        self.assertEqual(self.store.page(first, self.scope)["watermark"], first)
        self.store.acknowledge(first, self.scope, "client", final_after=0)
        second = self.build([], first)
        self.assertEqual(self.store.page(second, self.scope)["events"], [])
        self.store.acknowledge(second, self.scope, "client", final_after=0)

    def test_byte_bounded_snapshot_and_delta_preserve_complete_records(self):
        payload = {"text": "\\\"" * 60000, "price": 0, "children": []}
        rows = [("item", f"{index:04}", payload) for index in range(19)]
        generation = self.build(rows)
        snapshot_keys, event_keys = [], []
        after = None
        while True:
            page = self.store.snapshot_page(generation, self.scope, after=after)
            self.assertLess(len(module.canonical(page).encode("utf-8")), module.PAGE_PAYLOAD_BYTES + 65536)
            self.assertLess(len(page["records"]), 19)
            for row in page["records"]:
                self.assertEqual(row["payload"], payload)
                snapshot_keys.append(row["key"])
            after = page["next_after"]
            if not page["has_more"]:
                break
        self.store.acknowledge_snapshot(generation, self.scope, "snapshot-client", final_key=after)
        after = 0
        while True:
            page = self.store.page(generation, self.scope, after=after)
            self.assertLess(len(module.canonical(page).encode("utf-8")), module.PAGE_PAYLOAD_BYTES + 65536)
            for event in page["events"]:
                self.assertEqual(event["payload"], payload)
                event_keys.append(event["key"])
            after = page["next_after"]
            if not page["has_more"]:
                break
        self.store.acknowledge(generation, self.scope, "delta-client", final_after=after)
        self.assertEqual(snapshot_keys, [row[1] for row in rows])
        self.assertEqual(event_keys, snapshot_keys)

    def test_oversized_identifiers_fail_before_storage(self):
        with self.assertRaises(ValueError):
            self.store.begin({**self.scope, "session": "x" * 16384}, self.source)
        generation = self.store.begin(self.scope, self.source)
        with self.assertRaises(ValueError):
            self.store.append(generation, self.scope, self.source, [("item", "ع" * 2049, {})])
        self.assertEqual(self.store.checkpoint(generation, self.scope)["after"], ["", ""])

    def test_abrupt_producer_exit_rolls_back_uncommitted_batch(self):
        generation = self.store.begin(self.scope, self.source)
        self.store.append(generation, self.scope, self.source, [("item", "a", {})])
        script = """
import importlib.util, json, os, sys
spec = importlib.util.spec_from_file_location('store', sys.argv[1])
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
store = module.CatalogSyncStore(sys.argv[2])
def interrupted():
    yield ('item', 'b', {})
    os._exit(37)
store.append(int(sys.argv[3]), json.loads(sys.argv[4]), json.loads(sys.argv[5]), interrupted())
"""
        result = subprocess.run([sys.executable, "-c", script, str(spec.origin), str(self.path),
                                 str(generation), module.canonical(self.scope), module.canonical(self.source)])
        self.assertEqual(result.returncode, 37)
        self.assertEqual(self.store.checkpoint(generation, self.scope)["after"], ["item", "a"])
        self.store.append(generation, self.scope, self.source, [("item", "b", {})])
        self.store.publish(generation, self.scope, self.source, source_complete=True)
        self.assertEqual([r["key"] for r in self.store.page(generation, self.scope)["events"]], ["a", "b"])

    def test_second_connection_observes_atomic_publication(self):
        generation = self.store.begin(self.scope, self.source)
        reader = CatalogSyncStore(self.path)
        try:
            with self.assertRaises(ValueError):
                reader.page(generation, self.scope)
            self.store.append(generation, self.scope, self.source, [("item", "a", {})])
            with self.assertRaises(ValueError):
                reader.page(generation, self.scope)
            self.store.publish(generation, self.scope, self.source, source_complete=True)
            self.assertEqual(len(reader.page(generation, self.scope)["events"]), 1)
            with self.assertRaises(ValueError):
                self.store.append(generation, self.scope, self.source, [("item", "b", {})])
        finally:
            reader.close()

    def test_direct_bootstrap_of_delta_generation_and_ack(self):
        first = self.build([("item", "a", {}), ("item", "b", {})])
        second = self.build([("item", "a", {}), ("item", "c", {"rate": 0})], first)
        page = self.store.snapshot_page(second, self.scope, limit=1)
        self.assertIsNone(page["watermark"])
        self.assertEqual(page["records"][0]["key"], "a")  # Unchanged row still bootstraps.
        with self.assertRaises(ValueError):
            self.store.acknowledge_snapshot(second, self.scope, "new-client", final_key=page["next_after"])
        final = self.store.snapshot_page(second, self.scope, after=page["next_after"], limit=1)
        self.assertEqual(final["records"][0]["key"], "c")
        self.assertEqual(final["watermark"], second)
        self.store.acknowledge_snapshot(second, self.scope, "new-client", final_key=final["next_after"])
        with self.assertRaises(ValueError):
            self.store.acknowledge_snapshot(first, self.scope, "new-client", final_key=["item", "b"])
        for after in (["item", "missing"], ["item"], "bad", [1, 2]):
            with self.assertRaises(ValueError):
                self.store.snapshot_page(second, self.scope, after=after)


if __name__ == "__main__":
    unittest.main()
