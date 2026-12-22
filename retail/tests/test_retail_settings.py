"""Packing automation switches, independent purchase/selling and VAT preservation."""
import unittest
from unittest.mock import patch

import frappe
from retail.retail_app.doctype.retail_settings import retail_settings as settings
from retail.domains.item import vat_pricing
from retail.tests import test_purchase_master_packings_database as fixtures
from retail.tests.test_packing_vat import PackingRow


class TestRetailSettings(unittest.TestCase):
    def setUp(self):
        settings.clear_packing_price_settings_cache()
        self.addCleanup(settings.clear_packing_price_settings_cache)

    def test_cached_boot_flags_are_refreshed_from_saved_settings(self):
        boot = frappe._dict(retail_packing_price_settings={
            "auto_calculate_packing_selling_price": True,
            "auto_calculate_packing_purchase_price": True})
        with patch.object(frappe.db, "get_singles_dict", return_value={
            "auto_calculate_packing_selling_price": "0", "auto_calculate_packing_purchase_price": "0"}):
            settings.extend_packing_price_bootinfo(boot)
        self.assertFalse(boot.retail_packing_price_settings['auto_calculate_packing_selling_price'])
        self.assertFalse(boot.retail_packing_price_settings['auto_calculate_packing_purchase_price'])

    def test_save_invalidates_cached_boot_after_commit_and_notifies_sessions(self):
        doc = settings.RetailSettings({"doctype": "Retail Settings"})
        with patch.object(type(frappe.db.after_commit), "add") as after_commit, patch.object(
            frappe, "publish_realtime"
        ) as publish, patch.object(settings, "get_packing_price_settings", return_value={
            "auto_calculate_packing_selling_price": False, "auto_calculate_packing_purchase_price": False
        }), patch.object(frappe.cache, "delete_key") as delete:
            doc.on_update()
            delete.assert_not_called()
            after_commit.call_args.args[0]()
            delete.assert_called_once_with("bootinfo")
            self.assertEqual(publish.call_args.args[0], "retail_packing_price_settings_changed")
            self.assertTrue(publish.call_args.kwargs["after_commit"])

    def test_unset_defaults_and_explicit_switches(self):
        for value, expected in ((None, True), (1, True), (0, False), ("0", False)):
            settings.clear_packing_price_settings_cache()
            with patch.object(frappe.db, "get_singles_dict", return_value={"auto_calculate_packing_selling_price": value}):
                self.assertEqual(settings.packing_price_calculation_enabled("selling"), expected)

    def test_persisted_switches_are_independent(self):
        frappe.db.savepoint("retail_settings_switches")
        try:
            for selling, purchase in ((0, 1), (1, 0), (1, 1)):
                frappe.db.set_single_value("Retail Settings", {
                    "auto_calculate_packing_selling_price": selling,
                    "auto_calculate_packing_purchase_price": purchase,
                })
                settings.clear_packing_price_settings_cache()
                self.assertEqual(settings.get_packing_price_settings(), {
                    "auto_calculate_packing_selling_price": bool(selling),
                    "auto_calculate_packing_purchase_price": bool(purchase),
                })
        finally:
            frappe.db.rollback(save_point="retail_settings_switches")

    def test_disabled_defaults_still_calculate_vat(self):
        with patch.object(settings, "packing_price_calculation_enabled", return_value=False), patch.object(
            vat_pricing, "get_item_tax_rate", return_value=5
        ), patch.object(frappe, "get_system_settings", return_value="Banker's Rounding"):
            doc = frappe._dict(custom_tax="VAT", custom_purchase_tax_template="VAT",
                               custom_sales_net_rate=100, custom_purchase_net_rate=50)
            row = PackingRow(selling_rate=105, selling_vat_mode="Including VAT",
                               purchase_rate=20, purchase_vat_mode="Excluding VAT", conversion_factor=12)
            for side in ("selling", "purchase"):
                getattr(vat_pricing, "_set_missing_packing_" + side + "_rate_from_item")(doc, row)
                vat_pricing._apply_packing_direction(doc, row, side)
            self.assertEqual(row["selling_net_rate"], 100)
            self.assertEqual(row["selling_gross_rate"], 105)
            self.assertEqual(row["purchase_net_rate"], 20)
            self.assertEqual(row["purchase_gross_rate"], 21)


class TestPackingSettingsDatabase(fixtures.TestPurchaseMasterPackingsDatabase):
    def setUp(self):
        # Baseline lifecycle tests must not depend on the user's saved switches.
        automatic = patch.object(settings, "packing_price_calculation_enabled", return_value=True)
        automatic.start()
        self.addCleanup(automatic.stop)
        super().setUp()

    def test_independent_switches_preserve_packs_and_explicit_overrides(self):
        from retail.domains.purchase import selling_price
        for doctype in ("Purchase Receipt", "Purchase Invoice"):
            for purchase, selling in ((False, False), (False, True), (True, False)):
                with self.subTest(doctype=doctype, purchase=purchase, selling=selling):
                    frappe.db.savepoint("packing_switch_case")
                    try:
                        before = frappe.get_doc("Item", self.item.name)
                        doc = self.source(doctype)
                        with patch.object(settings, "packing_price_calculation_enabled",
                                          side_effect=lambda side: purchase if side == "purchase" else selling):
                            selling_price.update_selected_selling_prices(doc)
                        after = frappe.get_doc("Item", self.item.name)
                        pack = after.custom_retail_packing_detail[1]
                        old = before.custom_retail_packing_detail[1]
                        self.assertEqual(pack.purchase_net_rate, 1 if purchase else old.purchase_net_rate)
                        self.assertEqual(pack.selling_net_rate, 1.52 if selling else old.selling_net_rate)
                        self.assertEqual(after.custom_retail_packing_detail[2].selling_net_rate, 2.5)
                        self.assertEqual(after.custom_retail_packing_detail[2].selling_gross_rate, 2.62)
                    finally:
                        frappe.db.rollback(save_point="packing_switch_case")
                        frappe.clear_document_cache("Item", self.item.name)
