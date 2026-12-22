"""Purchase lookup must respect the packing switch without changing stock args."""
from unittest.mock import patch

import frappe
from frappe.utils import flt, today
from retail.core_compat import runtime
from retail.retail_app.doctype.retail_settings import retail_settings as settings
from retail.tests import test_purchase_master_packings_database as fixtures


class TestPackingLookupSettings(fixtures.TestPurchaseMasterPackingsDatabase):
    def setUp(self):
        automatic = patch.object(settings, 'packing_price_calculation_enabled', return_value=True)
        automatic.start()
        self.addCleanup(automatic.stop)
        super().setUp()
        runtime.install()
        self.pack = self.item.custom_retail_packing_detail[1]

    def args(self, doctype='Purchase Receipt', **kwargs):
        return frappe._dict(doctype=doctype, price_list='Standard Buying', uom=self.pack.uom,
                            stock_uom=self.item.stock_uom, conversion_factor=self.pack.conversion_factor,
                            transaction_date=today(), qty=1, plc_conversion_rate=1, **kwargs)

    def lookup(self, args, automatic):
        from erpnext.stock import get_item_details as core
        with patch.object(settings, 'packing_price_calculation_enabled', return_value=automatic):
            return core.get_price_list_rate_for(args, self.item.name)

    def remove_packing_price(self):
        frappe.db.delete('Item Price', {'item_code': self.item.name,
                                        'price_list': 'Standard Buying', 'uom': self.pack.uom})
        frappe.db.set_value('Retail Packing Detail', self.pack.name,
                            {'purchase_rate': 0, 'purchase_net_rate': 0, 'purchase_gross_rate': 0})
        frappe.clear_document_cache('Item', self.item.name)

    def test_missing_packing_price_only_derives_when_enabled(self):
        self.remove_packing_price()
        for doctype in ('Purchase Receipt', 'Purchase Invoice', 'Purchase Order'):
            args = self.args(doctype)
            original = args.copy()
            self.assertIsNone(self.lookup(args, False))
            self.assertEqual(self.lookup(args, True), flt(3.46 * self.pack.conversion_factor))
            self.assertEqual(args, original)

    def test_exact_price_and_maintained_pack_survive_disabled_automation(self):
        args = self.args()
        expected = frappe.db.get_value('Item Price', {'item_code': self.item.name,
            'price_list': 'Standard Buying', 'uom': self.pack.uom}, 'price_list_rate')
        self.assertEqual(self.lookup(args, False), expected)
        frappe.db.delete('Item Price', {'item_code': self.item.name,
                                        'price_list': 'Standard Buying', 'uom': self.pack.uom})
        self.assertEqual(self.lookup(args, False), self.pack.purchase_net_rate)

    def test_stock_unit_price_is_unchanged(self):
        args = self.args()
        args.update(uom=self.item.stock_uom, conversion_factor=1)
        self.assertEqual(self.lookup(args, False), 3.46)

    def test_general_blank_uom_price_is_used_without_multiplication(self):
        self.remove_packing_price()
        frappe.get_doc({'doctype': 'Item Price', 'item_code': self.item.name,
            'price_list': 'Standard Buying', 'uom': '', 'currency': self.currency,
            'buying': 1, 'price_list_rate': 9, 'valid_from': today()}).db_insert()
        self.assertEqual(self.lookup(self.args(), False), 9)

    def test_settings_are_read_once_for_10000_checks(self):
        settings.clear_packing_price_settings_cache()
        try:
            with patch.object(frappe.db, 'get_singles_dict', return_value={
                'auto_calculate_packing_purchase_price': '0',
                'auto_calculate_packing_selling_price': '0',
            }) as read:
                # Use the real function: setUp's patch only isolates lifecycle fixtures.
                from retail.retail_app.doctype.retail_settings.retail_settings import _packing_price_settings_values
                for _ in range(10000):
                    self.assertEqual(_packing_price_settings_values()['auto_calculate_packing_purchase_price'], '0')
                self.assertEqual(read.call_count, 1)
        finally:
            settings.clear_packing_price_settings_cache()
