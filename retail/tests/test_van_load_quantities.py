"""Quantity decision boundaries for van load confirmation."""
import unittest
from unittest.mock import patch
import frappe
from retail.api.van_sales import _load_decisions


class TestVanLoadQuantities(unittest.TestCase):
    def decide(self, **row):
        with patch.object(frappe, 'throw', side_effect=frappe.ValidationError):
            return _load_decisions({'items': [dict(request_itemid='R', **row)]}, {'R': 10})[0]

    def test_partial_and_full_quantities(self):
        row = self.decide(decision='Partially Accepted', accepted_qty=8, rejected_qty=2)
        self.assertEqual((row['qty'], row['accepted_qty'], row['rejected_qty'], row['reason']), (10, 8, 2, ''))
        self.assertEqual(self.decide(decision='Accepted')['accepted_qty'], 10)
        self.assertEqual(self.decide(decision='Rejected')['rejected_qty'], 10)
        for decision in ('Accepted', 'Rejected'):
            rows = _load_decisions({'decision': decision}, {'R': 10, 'S': 5})
            self.assertEqual(sum(r['accepted_qty'] + r['rejected_qty'] for r in rows), 15)

    def test_invalid_quantities_and_inconsistent_decisions(self):
        for accepted, rejected in [(8, 1), (11, -1), (float('nan'), 2), (float('inf'), 2), (True, 9)]:
            with self.subTest(accepted=accepted), self.assertRaises(frappe.ValidationError):
                self.decide(decision='Partially Accepted', accepted_qty=accepted, rejected_qty=rejected)
        for row in [dict(decision='Accepted', accepted_qty=8, rejected_qty=2),
                    dict(decision='Partially Accepted'),
                    dict(decision='Rejected', accepted_qty=0)]:
            with self.assertRaises(frappe.ValidationError):
                self.decide(**row)
