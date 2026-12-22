"""Additional permissions for dedicated mobile RPCs; never changes Desk roles."""
import json
from urllib.parse import unquote

import frappe

FIELD = "retail_mobile_permissions"


def registry():
    """Mobile navigation, independent of the Desk sidebar layout."""
    definitions = [
        ("home", "Home", "Business Home", []),
        ("stock_lookup", "Stock Lookup", "Items", [
            ("update_price", "Update Price", "Items"),
        ]),
        ("van_sales", "Van Sales", "Van Sales", [
            ("customer", "Customer", "Van Sales Customers Link"),
            ("load_stock", "Load Stock", "Van Sales Stock Entries Link"),
            ("unload_stock", "Unload Stock", "Van Sales Stock Entries Link"),
            ("sale", "Sale", "Van Sales Invoice Link"),
            ("sale_return", "Sale Return", "Van Sales Invoice Link"),
            ("customer_payment", "Customer Payment", "Van Sales Payments Link"),
            ("expense_entry", "Expense Entry", "Van Sales Sessions Link"),
        ]),
        ("inventory", "Inventory", "Stocks", [
            ("supplier", "Supplier", "Suppliers"),
            ("purchase_invoice", "Purchase Invoice", "Purchase Invoices"),
            ("purchase_return", "Purchase Return", "Purchase Returns"),
            ("stock_adjustment", "Stock Adjustment", "Stock Adjustments"),
            ("stock_take", "Stock Take", "Stock Take"),
            ("promo_price", "Promo Price", "Promotions Promo Price Link"),
        ]),
        ("trading", "Trading", "Sales", [
            ("customers", "Customers", "Customers"),
            ("sales_order", "Sales Order", "Sales Orders"),
        ]),
    ]
    from retail.sidebar_registry import entries as retail_entries
    identifiers = {entry["workspace"]: entry["id"] for entry in retail_entries()}
    def entry(key, label, workspace, parent=None):
        return {"id": "mobile:" + key, "label": label, "workspace": workspace,
                "parent": parent, "legacy_id": identifiers.get(workspace)}
    groups = []
    for key, label, workspace, children in definitions:
        group = entry(key, label, workspace)
        group["children"] = [entry(key + "." + child, title, target, group["id"])
                             for child, title, target in children]
        if key == "stock_lookup":
            # Lookup is usable on its own; Update Price is an optional action.
            group["optional_children"] = True
        groups.append(group)
    return groups


def entries():
    return [entry for group in registry() for entry in [group, *group["children"]]]


def normalize_selection(data):
    allowed = data["allowed"]
    if data.get("version") not in (1, 2) or not isinstance(allowed, list) or not all(isinstance(x, str) for x in allowed):
        raise ValueError
    if data["version"] == 2:
        return set(allowed)
    from retail.sidebar_registry import entries as retail_entries
    if set(allowed) - {entry["id"] for entry in retail_entries()}:
        raise ValueError
    selected = {entry["id"] for entry in entries() if entry["legacy_id"] in allowed
                and entry["id"] != "mobile:stock_lookup.update_price"}
    for group in registry():
        if any(child["id"] in selected for child in group["children"]):
            selected.add(group["id"])
    return selected


def selection(user=None):
    value = frappe.get_cached_doc("User", user or frappe.session.user).get(FIELD)
    if not value:
        return None
    try:
        return normalize_selection(json.loads(value))
    except (ValueError, TypeError, KeyError, AttributeError):
        return set()


def validate_user(doc, method=None):
    from retail.access_control import is_super_admin, deny_technical_access
    previous = doc.get_doc_before_save()
    value = doc.get(FIELD) or ""
    if value == ((previous.get(FIELD) or "") if previous else ""):
        return
    if not is_super_admin():
        from retail.delegated_access import manages
        if not manages(previous or doc):
            deny_technical_access()
    if not value:
        if not is_super_admin():
            deny_technical_access()  # Clearing must not bypass delegated limits.
        return
    try:
        chosen = normalize_selection(json.loads(value))
        if chosen - {entry["id"] for entry in entries()}:
            raise ValueError
    except (ValueError, TypeError, KeyError, AttributeError):
        frappe.throw("Invalid Mobile App permission selection.")
    if not is_super_admin():
        from retail.delegated_access import sidebar_limit
        limit = selection()
        if any(entry["legacy_id"] not in sidebar_limit() for entry in entries()
               if entry["id"] in chosen and not entry.get("children")) or (limit is not None and not chosen <= limit):
            deny_technical_access()
    for group in registry():
        if group["children"]:
            if not group.get("optional_children"):
                chosen.discard(group["id"])
            if any(child["id"] in chosen for child in group["children"]):
                chosen.add(group["id"])
    doc.set(FIELD, json.dumps({"version": 2, "allowed": sorted(chosen)}))


def user_updated(doc, method=None):
    previous = doc.get_doc_before_save()
    if doc.get(FIELD) != (previous.get(FIELD) if previous else None):
        frappe.clear_cache(user=doc.name)


@frappe.whitelist()
def get_editor():
    from retail.sidebar_permissions import enabled
    from retail.access_control import is_super_admin
    selected = selection()
    groups = registry()
    if is_super_admin():
        return groups
    return [dict(group, children=[child for child in group["children"]
                if enabled(child["legacy_id"]) and (selected is None or child["id"] in selected)])
            for group in groups if (selected is None or group["id"] in selected)
            and (group["children"] or enabled(group["legacy_id"]))]


def filter_permissions(permissions, user=None):
    selected = selection(user)
    if selected is None:
        return permissions
    from retail.sidebar_registry import entries as retail_entries
    permitted = {entry["legacy_id"] for entry in entries() if entry["id"] in selected}
    enabled_names = {name for entry in retail_entries() if entry["id"] in permitted
                     for name in (entry["workspace"], entry["label"])}
    return {name: allowed for name, allowed in permissions.items() if name in enabled_names}


def get_permission_groups():
    """Ordered sections and menus, with explicit effective access booleans."""
    from retail.workspace_permissions import get_workspace_sidebar_items

    pages = get_workspace_sidebar_items().get("pages", [])
    visible = {name for page in pages for name in (page.get("name"), page.get("title")) if name}
    selected = selection()

    def allowed(entry):
        return (entry["workspace"] in visible or entry["id"] in {"mobile:inventory", "mobile:trading"}) and (selected is None or entry["id"] in selected)

    permissions = []
    for group in registry():
        group_enabled = allowed(group)
        permissions.append({
            "id": group["id"], "label": group["label"], "enabled": group_enabled,
            "menus": [{"id": child["id"], "label": child["label"],
                       "enabled": group_enabled and allowed(child)} for child in group["children"]],
        })
    return permissions


def get_permissions():
    """Group mobile menu statuses under their main navigation section."""
    permissions = {}
    for group in get_permission_groups():
        permissions[group["label"]] = {
            "status": "enabled" if group["enabled"] else "disabled",
            "menus": {menu["label"]: "enabled" if group["enabled"] and menu["enabled"] else "disabled"
                      for menu in group["menus"]},
        }
    return permissions


@frappe.whitelist(methods=["GET", "POST"])
def get_settings():
    return {"user": frappe.session.user, "permissions": get_permissions()}


def require_workspace(workspace):
    from retail.sidebar_permissions import enabled
    selected = selection()
    # Preserve legacy mobile access until explicitly configured.
    if selected is None:
        return
    entry = next((entry for group in registry() for entry in [group, *group["children"]]
                  if entry["id"] == workspace or entry["workspace"] == workspace), None)
    if (not entry or entry["id"] not in selected
            or (entry.get("parent") and entry["parent"] not in selected)
            or not enabled(entry["legacy_id"])):
        frappe.throw("You do not have permission to access this Mobile App feature.", frappe.PermissionError)


def guard_request():
    """Dedicated mobile routes are identifiable without trusting client headers."""
    if frappe.session.user == "Guest":
        return
    path = unquote(frappe.request.path)
    command = frappe.form_dict.get("cmd") or (path.split("/method/", 1)[1] if "/method/" in path else "")
    if command.startswith("retail.api.van_sales."):
        function = command.rsplit(".", 1)[1]
    elif command.startswith("retail.api.pos_sync."):
        function = command.rsplit(".", 1)[1]
        from retail.module_access import VAN_MOBILE_ALIASES
        if function in {"get_sales_order_data", "save_sales_order"}:
            require_workspace("mobile:trading.sales_order")
            return
        if function not in VAN_MOBILE_ALIASES:
            return  # Ordinary POS and Desk remain unchanged.
    elif command.startswith("retail.api.purchase_invoice."):
        require_workspace("mobile:inventory.purchase_invoice")
        return
    else:
        return
    if function == "driver_login":
        return  # Checked after authentication inside the login method.
    if function == "create_supplier":
        require_workspace("mobile:inventory.supplier")
        return
    if function == "create_batch":
        require_workspace("mobile:inventory.purchase_invoice")
        return
    require_workspace("Van Sales")
    if function == "get_van_master_data":
        return
    targets = {
        "post_sale": "sale", "get_sales_invoice_data": "sale", "get_sales_invoices": "sale",
        "post_sales_return": "sale_return", "get_sales_return_data": "sale_return", "get_sales_returns": "sale_return",
        "upsert_customer": "customer", "upsert_van_customer": "customer", "get_credit_customers": "customer",
        "post_customer_payment": "customer_payment", "get_customer_payment_data": "customer_payment",
        "get_customer_payments": "customer_payment", "get_load_stock": "load_stock", "confirm_load": "load_stock",
        "unload_stock": "unload_stock", "get_expense_data": "expense_entry", "post_expense": "expense_entry",
    }
    if function in targets:
        require_workspace("mobile:van_sales." + targets[function])


def install():
    from frappe.custom.doctype.custom_field.custom_field import create_custom_fields
    create_custom_fields({"User": [
        {"fieldname": "retail_mobile_tab", "fieldtype": "Tab Break", "label": "Mobile App Settings",
         "insert_after": "onboarding_status", "depends_on": "eval:doc.user_type == 'System User'"},
        {"fieldname": "retail_mobile_user_id", "fieldtype": "Data", "label": "User ID",
         "read_only": 1, "fetch_from": "", "insert_after": "retail_mobile_tab"},
        {"fieldname": "retail_mobile_user_name", "fieldtype": "Data", "label": "Name",
         "read_only": 1, "insert_after": "retail_mobile_user_id"},
        {"fieldname": "retail_mobile_permissions_section", "fieldtype": "Section Break",
         "label": "Mobile App Permissions", "insert_after": "retail_mobile_user_name", "permlevel": 1},
        {"fieldname": "retail_mobile_permissions_html", "fieldtype": "HTML", "label": "Mobile App Permissions",
         "insert_after": "retail_mobile_permissions_section", "permlevel": 1},
        {"fieldname": FIELD, "fieldtype": "Long Text", "hidden": 1, "permlevel": 1,
         "insert_after": "retail_mobile_permissions_html", "no_copy": 1},
    ]}, update=True)
    if frappe.db.exists("Custom Field", "User-retail_mobile_password_info"):
        frappe.delete_doc("Custom Field", "User-retail_mobile_password_info", ignore_permissions=True)
