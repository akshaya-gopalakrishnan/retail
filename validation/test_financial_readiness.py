"""Pure reconciliation tests; no replacement of framework/native functions."""
import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location("readiness", Path(__file__).resolve().parents[1] / "retail/financial_readiness.py")
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class ReconciliationTests(unittest.TestCase):
    def check(self, bins=None, rows=None, complete=True):
        return module.reconcile_pair(
            bins if bins is not None else [dict(actual_qty=9, stock_value=45)],
            rows if rows is not None else [dict(name="opening", actual_qty=10,
                qty_after_transaction=10, stock_value_difference=50, stock_value=50),
                dict(name="sale", actual_qty=-1, qty_after_transaction=9,
                stock_value_difference=-5, stock_value=45)], complete=complete)

    def test_sale_and_return_signed_values(self):
        self.assertTrue(self.check()["consistent"])
        self.assertTrue(self.check(bins=[dict(actual_qty=1, stock_value=5)], rows=[
            dict(name="return", actual_qty=1, qty_after_transaction=1,
                 stock_value_difference=5, stock_value=5)])["consistent"])

    def test_bin_quantity_and_value_exceptions(self):
        result = self.check(bins=[dict(actual_qty=10, stock_value=46)])
        self.assertEqual({r["code"] for r in result["exceptions"]},
                         {"bin_sle_quantity", "bin_sle_valuation"})

    def test_chain_can_fail_even_when_bin_matches_latest(self):
        result = self.check(rows=[dict(name="bad", actual_qty=8,
            qty_after_transaction=9, stock_value_difference=40, stock_value=45)])
        self.assertEqual({r["code"] for r in result["exceptions"]},
                         {"sle_quantity_chain", "sle_valuation_chain"})

    def test_truncation_and_missing_bin_fail_closed(self):
        self.assertFalse(self.check(complete=False)["consistent"])
        self.assertFalse(self.check(bins=[])["consistent"])
        self.assertFalse(self.check(bins=[dict(), dict()])["consistent"])

    def test_nonfinite_and_missing_values_rejected(self):
        for value in (None, "NaN", "Infinity"):
            with self.assertRaises(ValueError):
                self.check(bins=[dict(actual_qty=value, stock_value=45)])

    def test_capture_and_report_mismatch_close_readiness(self):
        source = dict(source_id="source-A", commit="10")
        captured = dict(source_id="source-A", commit="9")
        issues = module.freshness_exceptions(source, captured, capture_state="Ready")
        self.assertIn("stale_capture_coordinate", {r["code"] for r in issues})
        self.assertIn("financial_reporting_freshness_unproven", {r["code"] for r in issues})
        self.assertEqual(module.freshness_exceptions(source, source,
            report_coordinate=source, capture_state="Ready"), [])
        other = dict(source_id="source-B", commit="10")
        self.assertTrue(module.freshness_exceptions(source, other,
            report_coordinate=other, capture_state="Ready"))

    def test_missing_coordinates_never_equal_freshness(self):
        self.assertTrue(module.freshness_exceptions(None, None, capture_state="Ready"))
        self.assertTrue(module.freshness_exceptions({}, {}, report_coordinate={}, capture_state="Ready"))


if __name__ == "__main__":
    unittest.main()
