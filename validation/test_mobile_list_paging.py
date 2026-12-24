"""Real SQL paging controls with an explicit query adapter; no framework changes."""
import importlib.util
from pathlib import Path
import sqlite3
import unittest

spec = importlib.util.spec_from_file_location("paging", Path(__file__).resolve().parents[1] / "retail/mobile_list_paging.py")
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class PagingTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.addCleanup(self.db.close)
        self.db.row_factory = sqlite3.Row
        self.db.execute("CREATE TABLE records (name TEXT PRIMARY KEY, company TEXT)")
        self.db.executemany("INSERT INTO records VALUES (?,?)",
            [(f"doc-{i:05}", "allowed" if i % 3 else "other") for i in range(1003)])

    def query(self, doctype, *, filters, fields, order_by, limit_page_length):
        self.assertEqual(doctype, "Test")
        self.assertEqual(fields, ["name"])
        self.assertEqual(order_by, "name asc")
        self.assertLessEqual(limit_page_length, 201)
        after = filters.get("name", [">", ""])[1]
        return [dict(row) for row in self.db.execute("""SELECT name FROM records
            WHERE company=? AND name>? ORDER BY name ASC LIMIT ?""",
            (filters["company"], after, limit_page_length))]

    def test_complete_traversal_no_duplicates_and_scope_preserved(self):
        expected = [r[0] for r in self.db.execute("SELECT name FROM records WHERE company='allowed' ORDER BY name")]
        for size in (1, 17, 100, 200):
            rows, after = [], None
            filters = {"company": "allowed"}
            while True:
                result = module.page(self.query, "Test", filters, ["name"], after=after, page_length=size)
                rows.extend(r["name"] for r in result["rows"])
                self.assertEqual(filters, {"company": "allowed"})
                if not result["has_more"]:
                    self.assertIsNone(result["next_after"])
                    break
                after = result["next_after"]
            self.assertEqual(rows, expected)

    def test_invalid_or_unbounded_requests(self):
        for length in (0, -1, 201, "0", "1.0", 1.2, True, None, "0001", "١"):
            with self.assertRaises(ValueError):
                module.page(self.query, "Test", {"company": "allowed"}, ["name"], page_length=length)
        for after in ([], {}, "", "a" * 141):
            with self.assertRaises(ValueError):
                module.page(self.query, "Test", {"company": "allowed"}, ["name"], after=after)

    def test_concurrent_insert_is_live_and_bounded(self):
        first = module.page(self.query, "Test", {"company": "allowed"}, ["name"], page_length=1)
        self.db.execute("INSERT INTO records VALUES ('doc-99999','allowed')")
        result = module.page(self.query, "Test", {"company": "allowed"}, ["name"], after=first["next_after"])
        self.assertEqual(result["consistency"], "live")
        self.assertLessEqual(len(result["rows"]), 100)
        self.assertNotIn(first["rows"][0], result["rows"])


if __name__ == "__main__":
    unittest.main()
