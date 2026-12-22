import json
import unittest
from unittest.mock import Mock, patch

import frappe
from retail import mobile_app_settings as mobile
from retail.sidebar_registry import entries


class TestMobileAppSettings(unittest.TestCase):
    def setUp(self):
        frappe.local.session = frappe._dict(user="mobile@example.test")
        frappe.local.flags = frappe._dict(in_test=True)
        frappe.local.form_dict = frappe._dict()
        frappe.local.request = frappe._dict(path="/api/method/retail.api.van_sales.post_sale")
        self.value = None
        p = patch.object(frappe, "get_cached_doc", side_effect=lambda *args: frappe._dict({mobile.FIELD: self.value}))
        p.start()
        self.addCleanup(p.stop)
        p = patch.object(frappe, "throw", side_effect=frappe.PermissionError)
        p.start()
        self.addCleanup(p.stop)

    def choose(self, *names):
        self.value = json.dumps({"version": 1, "allowed": [x["id"] for x in entries() if x["workspace"] in names]})

    def test_unconfigured_preserves_existing_access(self):
        mobile.guard_request()
        self.assertEqual(mobile.filter_permissions({"Sales": True}), {"Sales": True})

    def test_mobile_denial_does_not_change_retail_selection(self):
        self.choose("Purchases")
        with patch("retail.sidebar_permissions.enabled", return_value=True) as retail:
            with self.assertRaises(frappe.PermissionError):
                mobile.guard_request()
            retail.assert_not_called()

    def test_mobile_selection_cannot_grant_retail_access(self):
        self.choose("Van Sales", "Van Sales Invoice Link")
        with patch("retail.sidebar_permissions.enabled", return_value=False):
            with self.assertRaises(frappe.PermissionError):
                mobile.guard_request()

    def test_canonical_and_alias_routes_require_invoice_selection(self):
        self.choose("Van Sales", "Van Sales Sessions Link")
        with patch("retail.sidebar_permissions.enabled", return_value=True):
            for command in ("retail.api.van_sales.post_sale", "retail.api.pos_sync.post_sale"):
                frappe.local.form_dict.cmd = command
                with self.assertRaises(frappe.PermissionError):
                    mobile.guard_request()
            self.choose("Van Sales", "Van Sales Invoice Link")
            mobile.guard_request()

    def test_desk_and_pos_routes_are_unchanged(self):
        self.choose()
        for command in ("frappe.client.insert", "retail.api.pos_sync.create_pos_sales_invoice"):
            frappe.local.form_dict.cmd = command
            mobile.guard_request()

    def test_login_snapshot_intersects_retail_and_mobile(self):
        self.choose("Sales", "Sales Orders")
        self.assertEqual(mobile.filter_permissions({"Sales": True, "Sales Orders": True, "Purchases": True}),
                         {"Sales": True, "Sales Orders": True})
        self.assertEqual(mobile.filter_permissions({"Purchases": True}), {})

    def test_malformed_settings_fail_closed(self):
        for value in ('{"version": 1, "allowed": "all"}', '[]', 'broken'):
            self.value = value
            self.assertEqual(mobile.selection(), set())

    def test_ordinary_user_cannot_change_mobile_permissions(self):
        doc = Mock()
        doc.get.return_value = json.dumps({"version": 1, "allowed": []})
        doc.get_doc_before_save.return_value = frappe._dict(name="other@example.test")
        with patch("retail.access_control.is_super_admin", return_value=False), patch(
                "retail.delegated_access.manages", return_value=False), patch(
                "retail.access_control.deny_technical_access", side_effect=frappe.PermissionError):
            with self.assertRaises(frappe.PermissionError):
                mobile.validate_user(doc)

    def test_mobile_registry_matches_requested_order(self):
        groups = mobile.registry()
        self.assertEqual([g["label"] for g in groups], ["Home", "Stock Lookup", "Van Sales", "Inventory", "Trading"])
        self.assertEqual([c["label"] for c in groups[1]["children"]], ["Update Price"])
        self.assertTrue(groups[1]["optional_children"])
        self.assertEqual([c["label"] for c in groups[2]["children"]],
                         ["Customer", "Load Stock", "Unload Stock", "Sale", "Sale Return", "Customer Payment", "Expense Entry"])
        self.assertEqual([c["label"] for c in groups[3]["children"]], ["Supplier", "Purchase Invoice", "Purchase Return", "Stock Adjustment", "Stock Take", "Promo Price"])
        self.assertEqual([c["label"] for c in groups[4]["children"]], ["Customers", "Sales Order"])
        self.assertTrue(all(e["legacy_id"] for e in mobile.entries()))

    def test_sale_and_return_can_be_restricted_independently(self):
        self.value = json.dumps({"version": 2, "allowed": ["mobile:van_sales", "mobile:van_sales.sale"]})
        with patch("retail.sidebar_permissions.enabled", return_value=True):
            mobile.guard_request()
            frappe.local.form_dict.cmd = "retail.api.van_sales.post_sales_return"
            with self.assertRaises(frappe.PermissionError):
                mobile.guard_request()

    def test_lookup_remains_allowed_when_update_price_is_unchecked(self):
        self.value = json.dumps({"version": 2, "allowed": ["mobile:stock_lookup"]})
        with patch("retail.sidebar_permissions.enabled", return_value=True):
            mobile.require_workspace('mobile:stock_lookup')
            with self.assertRaises(frappe.PermissionError):
                mobile.require_workspace('mobile:stock_lookup.update_price')
        pages = {'pages': [{'name': 'Items'}]}
        with patch('retail.workspace_permissions.get_workspace_sidebar_items', return_value=pages):
            self.assertEqual(mobile.get_permissions()['Stock Lookup'],
                {'status': 'enabled', 'menus': {'Update Price': 'disabled'}})

    def test_update_price_requires_parent_and_existing_retail_access(self):
        child = 'mobile:stock_lookup.update_price'
        for selected, retail_allowed, expected in (
            ([child], True, False), (['mobile:stock_lookup', child], False, False),
            (['mobile:stock_lookup', child], True, True),
        ):
            self.value = json.dumps({'version': 2, 'allowed': selected})
            with patch('retail.sidebar_permissions.enabled', return_value=retail_allowed):
                if expected:
                    mobile.require_workspace(child)
                else:
                    with self.assertRaises(frappe.PermissionError):
                        mobile.require_workspace(child)

    def test_legacy_lookup_does_not_grant_price_update(self):
        self.choose('Items')
        self.assertIn('mobile:stock_lookup', mobile.selection())
        self.assertNotIn('mobile:stock_lookup.update_price', mobile.selection())

    def test_save_preserves_lookup_without_optional_action(self):
        value = json.dumps({'version': 2, 'allowed': ['mobile:stock_lookup']})
        doc = Mock()
        doc.get.return_value = value
        doc.get_doc_before_save.return_value = frappe._dict({mobile.FIELD: ''})
        with patch('retail.access_control.is_super_admin', return_value=True):
            mobile.validate_user(doc)
        saved = json.loads(doc.set.call_args.args[1])
        self.assertEqual(saved['allowed'], ['mobile:stock_lookup'])

    def test_load_and_unload_can_be_restricted_independently(self):
        self.value = json.dumps({"version": 2, "allowed": ["mobile:van_sales", "mobile:van_sales.load_stock"]})
        with patch("retail.sidebar_permissions.enabled", return_value=True):
            frappe.local.form_dict.cmd = "retail.api.van_sales.confirm_load"
            mobile.guard_request()
            frappe.local.form_dict.cmd = "retail.api.pos_sync.unload_stock"
            with self.assertRaises(frappe.PermissionError):
                mobile.guard_request()

    def test_legacy_invoice_selection_preserves_sale_and_return(self):
        self.choose("Van Sales", "Van Sales Invoice Link")
        self.assertTrue({"mobile:van_sales.sale", "mobile:van_sales.sale_return"} <= mobile.selection())

    def test_unconfigured_mobile_inherits_retail_and_empty_selection_disables_everything(self):
        from retail.sidebar_registry import entries
        pages = [{"name": entry["workspace"]} for entry in entries()]
        with patch("retail.workspace_permissions.get_workspace_sidebar_items", return_value={"pages": pages}):
            inherited = mobile.get_permission_groups()
            self.assertTrue(all(group["enabled"] for group in inherited))
            self.choose()
            denied = mobile.get_permission_groups()
            self.assertFalse(any(group["enabled"] or any(menu["enabled"] for menu in group["menus"]) for group in denied))


    def test_grouped_response_preserves_sections_and_menu_statuses(self):
        groups = [
            {"label": "Home", "enabled": True, "menus": []},
            {"label": "Van Sales", "enabled": True, "menus": [
                {"label": "Sale", "enabled": True}, {"label": "Sale Return", "enabled": False}]},
            {"label": "Inventory", "enabled": False, "menus": [
                {"label": "Supplier", "enabled": True}]},
        ]
        with patch.object(mobile, "get_permission_groups", return_value=groups):
            result = mobile.get_permissions()
        self.assertEqual(list(result), ["Home", "Van Sales", "Inventory"])
        self.assertEqual(result, {
            "Home": {"status": "enabled", "menus": {}},
            "Van Sales": {"status": "enabled", "menus": {"Sale": "enabled", "Sale Return": "disabled"}},
            "Inventory": {"status": "disabled", "menus": {"Supplier": "disabled"}},
        })

    def test_grouped_response_keeps_same_child_labels_in_their_sections(self):
        groups = [
            {"label": "Van Sales", "enabled": True, "menus": [{"label": "Customers", "enabled": True}]},
            {"label": "Trading", "enabled": True, "menus": [{"label": "Customers", "enabled": False}]},
        ]
        with patch.object(mobile, "get_permission_groups", return_value=groups):
            result = mobile.get_permissions()
        self.assertEqual(result["Van Sales"]["menus"]["Customers"], "enabled")
        self.assertEqual(result["Trading"]["menus"]["Customers"], "disabled")
