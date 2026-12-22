"""Existing packings with missing selling prices can resume automatic pricing."""
import unittest
from unittest.mock import patch
import frappe
from retail.domains.item import vat_pricing
from retail.domains.item import item_price_sync
from retail.tests.test_packing_vat import PackingRow
from retail.retail_app.doctype.retail_settings import retail_settings as settings


class TestItemPackingSellingDefaults(unittest.TestCase):
    def apply_default(self, *, old_rate=0, row_rate=0, new=False, manual=False, enabled=True):
        doc = frappe._dict(name='TEST', custom_sales_net_rate=100, custom_sales_gross_rate=105,
                          custom_sales_rate_includes_vat=1, custom_tax='VAT')
        row = PackingRow(uom='Box', selling_rate=row_rate, conversion_factor=20,
                         __retail_manual_selling_price=manual)
        previous = frappe._dict(custom_retail_packing_detail=[] if new else [frappe._dict(uom='Box', selling_rate=old_rate)])
        with patch.object(settings, 'packing_price_calculation_enabled', return_value=enabled), patch.object(
            item_price_sync, '_previous_item', return_value=previous
        ), patch.object(vat_pricing, 'get_item_tax_rate', return_value=5), patch.object(
            frappe, 'get_system_settings', return_value="Banker's Rounding"
        ):
            vat_pricing._set_missing_packing_selling_rate_from_item(doc, row)
            vat_pricing._apply_packing_direction(doc, row, 'selling')
        return row

    def test_new_packing_defaults_when_enabled_with_vat(self):
        row = self.apply_default(new=True)
        self.assertEqual(row['selling_net_rate'], 2000)
        self.assertEqual(row['selling_gross_rate'], 2100)

    def test_disabled_keeps_missing_price(self):
        self.assertEqual(self.apply_default(enabled=False)['selling_rate'], 0)

    def test_explicit_zero_and_new_manual_zero_are_preserved(self):
        self.assertEqual(self.apply_default()['selling_rate'], 0)
        self.assertEqual(self.apply_default(manual=True)['selling_rate'], 0)
        self.assertEqual(self.apply_default(old_rate=50)['selling_rate'], 0)

    def test_existing_manual_positive_price_is_preserved(self):
        self.assertEqual(self.apply_default(old_rate=150, row_rate=150)['selling_rate'], 150)

    def test_existing_missing_price_stays_zero_when_enabled(self):
        self.assertEqual(self.apply_default()['selling_rate'], 0)

    def test_existing_row_identity_is_preserved_when_uom_changes(self):
        doc = frappe._dict(custom_sales_net_rate=100, custom_purchase_net_rate=50)
        previous = frappe._dict(custom_retail_packing_detail=[frappe._dict(name='SAVED',uom='OldBox')])
        row = PackingRow(name='SAVED',uom='NewBox',conversion_factor=20,purchase_rate=0,selling_rate=0)
        with patch.object(settings,'packing_price_calculation_enabled',return_value=True), patch.object(
            item_price_sync,'_previous_item',return_value=previous
        ):
            vat_pricing._set_missing_packing_purchase_rate_from_item(doc,row)
            vat_pricing._set_missing_packing_selling_rate_from_item(doc,row)
        self.assertEqual(row['purchase_rate'],0)
        self.assertEqual(row['selling_rate'],0)
