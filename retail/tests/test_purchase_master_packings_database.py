"""Real database hook checks with ledger-free fixtures, always rolled back.

These exercise the PR/PI submit hook and its audits/lookups, not native posting.
"""
import json
import unittest
from uuid import uuid4

import frappe
from frappe.utils import flt

from retail.domains.item import item_price_sync, rate_audit, vat_pricing
from retail.domains.purchase import selling_price, price_history


class TestPurchaseMasterPackingsDatabase(unittest.TestCase):
    def setUp(self):
        if frappe.local.site != "retail-test.localhost" or not getattr(frappe.local, "db", None):
            self.skipTest("Requires connected retail-test.localhost")
        self.user = frappe.session.user
        frappe.set_user("Administrator")
        frappe.db.savepoint("master_packing_test")
        self.addCleanup(self.cleanup)
        self.token = "packing-master-" + uuid4().hex[:12]
        self.company = frappe.db.get_value("Company", {}, "name")
        self.currency = frappe.db.get_value("Company", self.company, "default_currency")
        self.supplier = frappe.db.get_value("Supplier", {}, "name")
        self.template = vat_pricing.get_default_vat_template()
        if not self.template or vat_pricing.get_item_tax_rate(self.template) != 5:
            self.skipTest("Requires a 5% Item Tax Template")
        self.item = frappe.get_doc({
            "doctype": "Item", "name": self.token, "item_code": self.token,
            "item_name": "Packing master rollback fixture", "stock_uom": "Kg",
            "is_stock_item": 1, "is_sales_item": 1, "is_purchase_item": 1,
            "custom_tax": self.template, "custom_purchase_tax_template": self.template,
            **rate_audit._get_item_update_values("Purchase", rate_audit._make_rate_state(3.46, 5)),
            **rate_audit._get_item_update_values("Selling", rate_audit._make_rate_state(4.76, 5)),
        })
        self.item.db_insert()
        for index, (factor, disabled) in enumerate(((1, 0), (.2, 0), (.5, 0), (2, 1))):
            uom = "Kg" if factor == 1 else f"{self.token}-{index}"
            if not frappe.db.exists("UOM", uom):
                frappe.get_doc({"doctype": "UOM", "name": uom, "uom_name": uom,
                                "enabled": 1}).db_insert()
            conversion = self.item.append("uoms", {"name": f"{self.token}-uom-{index}",
                "uom": uom, "conversion_factor": factor})
            conversion.db_insert()
            row = self.item.append("custom_retail_packing_detail", {
                "name": f"{self.token}-pack-{index}", "packing_name": f"Pack {factor}",
                "uom": uom, "packing_uom": "PCS", "conversion_factor": factor,
                "barcode": None, "disabled": disabled,
                "purchase_rate": 3.46 * factor, "purchase_vat_mode": "Excluding VAT",
                "selling_rate": 5 * factor, "selling_vat_mode": "Including VAT",
            })
            for side in ("purchase", "selling"):
                vat_pricing._apply_packing_direction(self.item, row, side)
            row.db_insert()
        self.item.reload()
        item_price_sync.sync_simple_item_prices(self.item)

    def cleanup(self):
        frappe.db.rollback(save_point="master_packing_test")
        frappe.clear_document_cache("Item", getattr(self, "token", ""))
        frappe.set_user(self.user)

    def source(self, doctype, master=True):
        override = self.item.custom_retail_packing_detail[2]
        doc = frappe.get_doc({
            "doctype": doctype, "name": self.token + "-source", "company": self.company,
            "supplier": self.supplier, "currency": self.currency, "conversion_rate": 1,
            "posting_date": "2026-11-29", "docstatus": 1,
            "custom_update_item_master_rates": int(master), "custom_allow_selling_price": 1,
        })
        row = doc.append("items", {
            "name": self.token + "-source-row", "item_code": self.item.name,
            "uom": "Kg", "stock_uom": "Kg", "conversion_factor": 1, "qty": 1,
            "base_net_rate": 5, "net_rate": 5, "rate": 5,
            "custom_upd_sell_price": 1, "custom_new_sell_rate": 7.62,
            "custom_packing_selling_prices": json.dumps([{
                "item_code": self.item.name, "uom": override.uom, "update": 1, "new_rate": 2.5,
            }]),
        })
        doc.db_insert()
        row.db_insert()
        return doc

    def check_rebase(self, doctype):
        before = frappe.get_doc("Item", self.item.name)
        identity = [(r.name, r.barcode, r.uom, r.conversion_factor, r.disabled)
                    for r in before.custom_retail_packing_detail]
        disabled_before = before.custom_retail_packing_detail[3].as_dict()
        doc = self.source(doctype)
        selling_price.update_selected_selling_prices(doc)
        item = frappe.get_doc("Item", self.item.name)
        self.assertEqual(item.custom_purchase_net_rate, 5)
        self.assertEqual(item.custom_sales_net_rate, 7.62)
        self.assertEqual(identity, [(r.name, r.barcode, r.uom, r.conversion_factor, r.disabled)
                                    for r in item.custom_retail_packing_detail])
        self.assertEqual(disabled_before, item.custom_retail_packing_detail[3].as_dict())
        for row, expected_purchase, expected_selling in zip(
            item.custom_retail_packing_detail[:3], (5, 1, 2.5), (7.62, 1.52, 2.5)
        ):
            self.assertEqual(row.purchase_net_rate, expected_purchase)
            self.assertEqual(row.selling_net_rate, expected_selling)
            self.assertEqual(row.selling_gross_rate, flt(expected_selling * 1.05, 2))
            for price_list, expected in (("Standard Buying", expected_purchase),
                                         ("Standard Selling", expected_selling)):
                self.assertEqual(frappe.db.get_value("Item Price", {
                    "item_code": item.name, "uom": row.uom, "price_list": price_list,
                }, "price_list_rate"), expected)
        self.assertTrue(frappe.db.exists("Retail Item Rate Audit", {
            "item": item.name, "source_doctype": doctype, "source_name": doc.name,
        }))
        self.assertFalse(frappe.db.exists("Stock Ledger Entry", {"voucher_no": doc.name}))
        self.assertFalse(frappe.db.exists("GL Entry", {"voucher_no": doc.name}))
        # Derived defaults persist with the master; explicit document pack prices
        # retain their pre-existing cancellation behavior.
        price_history.rollback_selling_prices(doc)
        item = frappe.get_doc("Item", item.name)
        self.assertEqual(item.custom_sales_net_rate, 7.62)
        self.assertEqual(item.custom_retail_packing_detail[1].selling_net_rate, 1.52)
        self.assertEqual(item.custom_retail_packing_detail[2].selling_net_rate,
                         before.custom_retail_packing_detail[2].selling_net_rate)

    def test_purchase_receipt_master_update(self):
        self.check_rebase("Purchase Receipt")

    def test_purchase_invoice_master_update(self):
        self.check_rebase("Purchase Invoice")

    def test_unchecked_master_keeps_unselected_packings(self):
        before = self.item.custom_retail_packing_detail[1].as_dict()
        doc = self.source("Purchase Invoice", master=False)
        selling_price.update_selected_selling_prices(doc)
        self.item.reload()
        self.assertEqual(before, self.item.custom_retail_packing_detail[1].as_dict())
        self.assertEqual(self.item.custom_purchase_net_rate, 3.46)
        self.assertEqual(self.item.custom_sales_net_rate, 4.76)

    def check_native_submit(self, doctype):
        """Reproduce demo PI-22 through the whole native save/submit lifecycle."""
        group = frappe.db.get_value("Item Group", {"is_group": 0}, "name")
        frappe.db.set_value("Item", self.item.name, "item_group", group)
        warehouse = frappe.db.get_value("Warehouse", {
            "company": self.company, "is_group": 0, "disabled": 0,
        }, "name")
        identity = [(r.name, r.barcode, r.uom, r.conversion_factor)
                    for r in self.item.custom_retail_packing_detail]
        doc = frappe.get_doc({
            "doctype": doctype, "company": self.company, "supplier": self.supplier,
            "currency": self.currency, "conversion_rate": 1,
            "custom_update_item_master_rates": 1, "custom_allow_selling_price": 1,
            "set_warehouse": warehouse,
            "items": [{"item_code": self.item.name, "qty": 5, "uom": "Kg",
                       "conversion_factor": 1, "rate": 14.29, "warehouse": warehouse,
                       "custom_upd_sell_price": 1, "custom_new_sell_rate": 33.33}],
        })
        doc.insert(ignore_permissions=True)
        doc.submit()
        self.item.reload()
        self.assertEqual(self.item.custom_purchase_net_rate, 14.29)
        self.assertEqual(self.item.custom_sales_net_rate, 33.33)
        self.assertEqual(identity, [(r.name, r.barcode, r.uom, r.conversion_factor)
                                    for r in self.item.custom_retail_packing_detail])
        half = self.item.custom_retail_packing_detail[2]
        self.assertEqual(half.purchase_net_rate, 7.14)
        self.assertEqual(half.selling_gross_rate, 17.5)
        self.assertEqual(half.selling_net_rate, 16.67)
        self.assertEqual(frappe.db.get_value("Item Price", {
            "item_code": self.item.name, "uom": half.uom, "price_list": "Standard Selling",
        }, "price_list_rate"), 16.67)

    def test_native_purchase_receipt_submit(self):
        self.check_native_submit("Purchase Receipt")

    def test_native_purchase_invoice_submit(self):
        self.check_native_submit("Purchase Invoice")
