"""Legacy imports must resolve packing and stock in full and delta downloads."""
import unittest
from contextlib import ExitStack
from unittest.mock import patch

import frappe
from retail.api import pos_sync
from retail.domains.item.packing_sync import fill_packing_identifiers


class TestCatalogItemCodes(unittest.TestCase):
    def test_missing_codes_resolve_nested_packings_and_stock(self):
        for cursor in (None, '2026-12-04 16:00:00'):
            for code in (None, '', 'I-360'):
                with self.subTest(cursor=cursor, code=code), ExitStack() as stack:
                    item = frappe._dict(name='I-360', item_code=code, item_group='Noodles',
                        item_name='Ramen', selling_gross_rate=6.5)
                    packing = frappe._dict(item_code='I-360', packing_name='Ramen - Outer x5',
                        conversion_factor=5, selling_gross_rate=32.75)
                    stock = {'I-360': frappe._dict(actual_qty=20, reserved_qty=0,
                        projected_qty=20, stock_value=100)}
                    def query(dt, **kw):
                        if dt == 'Item':
                            return ['I-360'] if kw.get('pluck') else [item]
                        if dt == 'Retail Packing Detail':
                            self.assertIn(['parent', 'in', ['I-360']], kw['filters'])
                            return [frappe._dict(packing.copy())]
                        return []
                    stack.enter_context(patch.object(frappe, 'get_all', side_effect=query))
                    stack.enter_context(patch.object(frappe.db, 'has_column', return_value=False))
                    stack.enter_context(patch.object(pos_sync, 'fill_arabic_packing_names'))
                    stack.enter_context(patch.object(pos_sync, '_apply_item_tax_fields'))
                    stack.enter_context(patch.object(pos_sync, '_apply_packing_tax_fields'))
                    stack.enter_context(patch.object(pos_sync, '_warehouse_stock_by_item', return_value=stock))
                    prices = stack.enter_context(patch.object(pos_sync, '_pos_item_prices', return_value=[]))
                    result = pos_sync._catalog_master_data('Stores', cursor)
                    self.assertEqual(item.item_code, 'I-360')
                    self.assertEqual(item.current_stock, 20)
                    self.assertEqual(item.packings[0].item_code, 'I-360')
                    self.assertEqual(item.packings[0].current_stock, 4)
                    self.assertEqual(result['packing_details'][0].current_stock, 4)
                    self.assertEqual(prices.call_args.args[2], ['I-360'])

    def test_packing_name_format_and_manual_names(self):
        auto = frappe._dict(packing_uom='Outer', uom='Outer-5', conversion_factor=5)
        manual = frappe._dict(packing_uom='Outer', uom='Outer-5', conversion_factor=5,
            packing_name='Ramen*5pcs')
        doc = frappe._dict(name='I-360', item_code='I-360', item_name='Ramen',
            custom_retail_packing_detail=[auto, manual])
        fill_packing_identifiers(doc)
        self.assertEqual(auto.packing_name, 'Ramen - Outer x5')
        self.assertEqual(manual.packing_name, 'Ramen*5pcs')
