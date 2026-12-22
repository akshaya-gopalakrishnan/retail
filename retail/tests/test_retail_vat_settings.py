"""Company VAT editor updates existing policy without changing its consumers."""
import unittest
from unittest.mock import patch

import frappe
from retail.retail_app.doctype.retail_settings import retail_settings as settings
from retail.domains.item import vat_pricing
from retail.domains.transactions import trading_vat


class TestRetailVATSettings(unittest.TestCase):
    def setUp(self):
        self.user = frappe.session.user
        frappe.set_user('Administrator')
        frappe.db.savepoint('retail_vat_settings')
        self.company = frappe.db.get_value('Company', {}, 'name')
        self.addCleanup(self.cleanup)

    def cleanup(self):
        frappe.db.rollback(save_point='retail_vat_settings')
        frappe.clear_document_cache('Company', self.company)
        frappe.set_user(self.user)

    def test_load_matches_existing_company(self):
        result = settings.get_company_vat_settings(self.company)
        doc = frappe.get_doc('Company', self.company)
        self.assertEqual(result['values'], {field: doc.get(field) for field in settings.COMPANY_VAT_FIELDS})

    def test_save_clear_and_existing_consumers(self):
        result = settings.get_company_vat_settings(self.company)
        values = {**result['values'], 'custom_default_purchase_vat_template': '',
                  'custom_default_sales_vat_template': '',
                  'custom_default_purchase_rate_includes_vat': 0,
                  'custom_default_sales_rate_includes_vat': 0,
                  'custom_enable_trading_sales_vat': 0}
        saved = settings.save_company_vat_settings(self.company, values, result['modified'])
        self.assertFalse(saved['values']['custom_default_purchase_vat_template'])
        with patch.object(frappe.defaults, 'get_user_default', return_value=self.company):
            defaults = vat_pricing.get_company_item_vat_defaults()
        self.assertEqual(defaults['custom_purchase_tax_template'], '')
        self.assertEqual(defaults['custom_tax'], '')
        self.assertEqual(defaults['custom_sales_rate_includes_vat'], 0)
        self.assertTrue(trading_vat.vat_disabled(frappe._dict(doctype='Sales Invoice', docstatus=0, company=self.company)))
        # Existing initializer must preserve deliberate clearing.
        vat_pricing.initialize_company_item_vat_defaults(company=self.company)
        self.assertFalse(frappe.db.get_value('Company', self.company, 'custom_default_sales_vat_template'))

    def test_reject_stale_company(self):
        result = settings.get_company_vat_settings(self.company)
        with self.assertRaises(frappe.TimestampMismatchError):
            settings.save_company_vat_settings(self.company, result['values'], '2000-01-01 00:00:00')

    def test_reject_foreign_template_and_no_partial_save(self):
        result = settings.get_company_vat_settings(self.company)
        values = {**result['values'], 'custom_default_purchase_vat_template': 'foreign-template'}
        real_get_doc = frappe.get_doc
        template = frappe._dict(company='Another Company', disabled=0, check_permission=lambda *_: None)
        def get_doc(doctype, name, *args, **kwargs):
            if doctype == 'Item Tax Template' and name == 'foreign-template':
                return template
            return real_get_doc(doctype, name, *args, **kwargs)
        with patch.object(frappe, 'get_doc', side_effect=get_doc), self.assertRaises(frappe.ValidationError):
            settings.save_company_vat_settings(self.company, values, result['modified'])
        self.assertEqual(settings.get_company_vat_settings(self.company)['values'], result['values'])

    def test_company_write_permission_required(self):
        result = settings.get_company_vat_settings(self.company)
        doc = frappe.get_doc('Company', self.company)
        with patch.object(frappe, 'get_doc', return_value=doc), patch.object(
            doc, 'check_permission', side_effect=frappe.PermissionError
        ), self.assertRaises(frappe.PermissionError):
            settings.save_company_vat_settings(self.company, result['values'], result['modified'])
