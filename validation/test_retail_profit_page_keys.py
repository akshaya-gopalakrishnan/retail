"""Check cursor completeness/order against SQL over a temporary SQLite fixture."""
import datetime
import sqlite3
import unittest

from retail_profit_page_keys import page_keys


class PageKeysTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.addCleanup(self.db.close)
        self.db.row_factory = sqlite3.Row
        self.db.execute("ATTACH DATABASE ':memory:' AS phase5_scale_projection")
        self.db.execute("""CREATE TABLE phase5_scale_projection.compact_invoice
            (scope TEXT, invoice TEXT, posting_date TEXT, PRIMARY KEY(scope,posting_date,invoice))""")
        rows = []
        for offset in range(50):
            day = str(datetime.date(2026, 1, 1) + datetime.timedelta(days=offset))
            for index in range(1 if offset % 2 else 7):
                rows.append(("scope", str(offset) + "-" + str(index), day))
            rows.append(("other", "excluded", day))
        self.db.executemany("INSERT INTO phase5_scale_projection.compact_invoice VALUES (?,?,?)", rows)

    @staticmethod
    def query(db, sql, args):
        return [dict(row) for row in db.execute(sql.replace("%s", "?"), args)]

    def test_all_page_sizes_match_full_sql_order_without_gaps(self):
        expected = self.query(self.db, """SELECT invoice,posting_date
            FROM phase5_scale_projection.compact_invoice WHERE scope=%s
            AND posting_date BETWEEN %s AND %s ORDER BY posting_date DESC,invoice""",
            ("scope", "2026-01-05", "2026-02-15"))
        for size in (1, 2, 7, 20, 500):
            after, actual = None, []
            while True:
                page = page_keys(self.query, self.db, "scope", "2026-01-05", "2026-02-15", size, after)
                actual.extend(page[:size])
                if len(page) <= size:
                    break
                after = page[size - 1]
            self.assertEqual(actual, expected, size)

    def test_exhausted_cursor_date_keeps_next_page_sentinel(self):
        after = {"posting_date": "2026-02-19", "invoice": "49-0"}
        page = page_keys(self.query, self.db, "scope", "2026-01-01", "2026-02-19", 1, after)
        self.assertEqual(len(page), 2)
        self.assertTrue(all(row["posting_date"] < after["posting_date"] for row in page))

    def test_empty_window_and_invalid_cursor(self):
        self.assertEqual(page_keys(self.query, self.db, "scope", "2026-12-01", "2026-12-31", 20), [])
        with self.assertRaises(ValueError):
            page_keys(self.query, self.db, "scope", "2026-01-01", "2026-02-01", 20,
                      {"posting_date": "2026-03-01", "invoice": "x"})


if __name__ == "__main__":
    unittest.main()
