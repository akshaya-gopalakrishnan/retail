"""Bounded, permission-aware stock lookup checks without site data changes."""
import unittest
from types import SimpleNamespace
from unittest.mock import patch

import frappe
from retail.domains.purchase.packing_search import stock_quantities


class TestPackingStockQuantities(unittest.TestCase):
    def setUp(self):
        local = patch.object(frappe, 'local', SimpleNamespace(flags=frappe._dict(in_test=False)))
        local.start()
        self.addCleanup(local.stop)

    def test_single_balance_lookup_preserves_zero_negative_and_nonstock(self):
        items = [frappe._dict(name=code, is_stock_item=stock) for code, stock in
                 [('A', 1), ('B', 1), ('C', 1), ('SERVICE', 0)]]
        with patch.object(frappe, 'has_permission') as permission, \
             patch.object(frappe, 'get_list', return_value=items), \
             patch.object(frappe, 'db', SimpleNamespace(get_all=lambda *a, **kw: [
                 frappe._dict(item_code='A', actual_qty=125),
                 frappe._dict(item_code='B', actual_qty=-2)])):
            result = stock_quantities(['A', 'B', 'C', 'SERVICE', 'DENIED'], 'Stores')
        self.assertEqual(result, {'A': 125, 'B': -2, 'C': 0, 'SERVICE': None})
        permission.assert_any_call('Warehouse', 'read', doc='Stores', throw=True)
        self.assertNotIn('DENIED', result)

    def test_permission_failure_stops_balance_access(self):
        with patch.object(frappe, 'has_permission', side_effect=PermissionError), \
             patch.object(frappe, 'get_list') as items:
            with self.assertRaises(PermissionError):
                stock_quantities(['A'], 'Stores')
            items.assert_not_called()

    def test_oversized_requests_rejected(self):
        with patch.object(frappe, 'has_permission'), \
             patch.object(frappe, 'throw', side_effect=ValueError), \
             patch.object(frappe, 'get_list') as items:
            with self.assertRaises(ValueError):
                stock_quantities(['A'] * 51, 'Stores')
            items.assert_not_called()
