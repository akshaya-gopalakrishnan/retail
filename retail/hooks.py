app_name = "retail"
app_title = "CELESTA ERP"
app_publisher = "Arab Scale"
app_description = "CELESTA ERP Application"
app_email = "akshayagopal1@gmail.com"
app_license = "mit"
app_logo_url = "/assets/retail/images/business-suite-app-icon.svg"

# Apps
# ------------------

required_apps = ["erpnext", "hrms"]

setup_wizard_success = "retail.domains.item.naming.after_setup_wizard"

# Each item in the list will be shown as an app in the apps page
# add_to_apps_screen = [
# 	{
# 		"name": "retail",
# 		"logo": "/assets/retail/logo.png",
# 		"title": "Retail",
# 		"route": "/retail",
# 		"has_permission": "retail.api.permission.has_app_permission"
# 	}
# ]

# Includes in <head>
# ------------------

# include js, css files in header of desk.html
# app_include_css = [
#     "/assets/retail/css/retail_icons.css"
# ]
# retail/retail/hooks.py

app_include_css = ["retail_desk.bundle.css"]

app_include_js = ["retail_desk.bundle.js"]

# include js, css files in header of web template
web_include_css = ["retail_website.bundle.css"]

web_include_js = ["retail_website.bundle.js"]

page_renderer = [
	"retail.guest_entry.GuestLoginPage",
	"retail.website_performance.DeskEntryPage",
	"retail.website_performance.WebsiteScriptPage",
]
website_path_resolver = ["retail.guest_entry.resolve_guest_entry"]

jinja = {"methods": ["retail.cdn.include_script", "retail.cdn.include_style", "retail.print_item_tax.item_tax_for_print", "retail.pos_day_closing_print.day_closing_print_data"]}
update_website_context = ["retail.cdn.update_website_context"]

website_context = {
	"brand_html": '<img src="/assets/retail/images/business-suite-app-icon.svg?v=3" class="retail-web-brand-icon" alt="CELESTA ERP"><span class="retail-web-brand">CELESTA</span>',
	"favicon": "/assets/retail/images/business-suite-app-icon.svg?v=3",
	"splash_image": "/assets/retail/images/retail-logo.svg?v=4",
}

website_route_rules = [
	{"from_route": "/me", "to_route": "retail-me"},
	{"from_route": "/profile", "to_route": "retail-me"},
	{"from_route": "/website", "to_route": "retail-home"},
]

website_redirects = [
	{"source": "/", "target": "/app", "redirect_http_status": 302},
	{"source": "/index", "target": "/retail-home", "redirect_http_status": 302},
]

boot_session = "retail.workspace_permissions.extend_bootinfo"
extend_bootinfo = ["retail.retail_app.doctype.retail_settings.retail_settings.extend_packing_price_bootinfo"]

# Demo generation is disabled; setup and migrations must not create business records.

# include custom scss in every website theme (without file extension ".scss")
# website_theme_scss = "retail/public/scss/website"

# include js, css files in header of web form
# webform_include_js = {"doctype": "public/js/doctype.js"}
# webform_include_css = {"doctype": "public/css/doctype.css"}

# include js in page
# page_js = {"page" : "public/js/file.js"}

# include js in doctype views
# doctype_js = {"doctype" : "public/js/doctype.js"}
doctype_list_js = {
	"Item Price": "public/js/list/item_price.js",
	"POS Invoice": "public/js/pos_creation_controls.js",
	"POS Opening Entry": "public/js/pos_creation_controls.js",
	"POS Closing Entry": "public/js/pos_creation_controls.js",
	"POS Cashier Shift": ["public/js/pos_creation_controls.js", "public/js/list/pos_cashier_shift.js"],
	"POS Counter Session": ["public/js/pos_creation_controls.js", "public/js/list/pos_counter_session.js"],
	"POS Sync Log": "public/js/pos_creation_controls.js",
	"Journal Entry": "public/js/hide_transaction_id_list.js",
	"Payment Entry": "public/js/hide_transaction_id_list.js",
	"Sales Invoice": [
		"public/js/hide_transaction_id_list.js",
		"public/js/sales_invoice_list.js",
	],
	"Purchase Invoice": "public/js/hide_transaction_id_list.js",
	"Sales Order": [
		"public/js/hide_transaction_id_list.js",
		"public/js/sales_order_list.js",
	],
	"Purchase Order": "public/js/hide_transaction_id_list.js",
	"Delivery Note": "public/js/hide_transaction_id_list.js",
	"Purchase Receipt": "public/js/hide_transaction_id_list.js",
	"Stock Entry": "public/js/hide_transaction_id_list.js",
	"Van Session": "public/js/list/van_session.js",
	"Material Request": [
		"public/js/hide_transaction_id_list.js",
		"public/js/list/material_request.js",
	],
	"Customer": [
		"public/js/hide_transaction_id_list.js",
		"public/js/list/customer_balances.js",
	],
	"Item": [
		"public/js/hide_transaction_id_list.js",
		"public/js/item_list_zebra_labels.js",
	],
	"Supplier": "public/js/hide_transaction_id_list.js",
	"Serial and Batch Bundle": "public/js/hide_transaction_id_list.js",
	"Bin": "public/js/hide_transaction_id_list.js",
	"Sales Taxes and Charges Template": "public/js/hide_transaction_id_list.js",
	"Counter": "public/js/hide_transaction_id_list.js",
}
doctype_js = {
	"Company": "public/js/forms/company.js",
	"Buy X Get Y Promotion": "public/js/forms/buy_x_get_y_promotion.js",
	"Promo Price": "public/js/forms/promo_price.js",
	"Employee": "public/js/forms/pos_login.js",
	"User": "public/js/forms/pos_login.js",
	"Item": "public/js/forms/item.js",
	"Item Price": "public/js/forms/item_price_rate_update.js",
	"Retail Item Rate Audit": "public/js/forms/retail_item_rate_audit.js",
	"Purchase Order": [
		"public/js/forms/purchase_packing_search.js",
		"public/js/forms/foc_qty.js",
		"public/js/forms/purchase_history.js",
		"public/js/forms/purchase_invoice_item_panel.js",
	],
	"Purchase Receipt": [
		"public/js/forms/purchase_packing_search.js",
		"public/js/forms/foc_qty.js",
		"public/js/forms/purchase_selling_price.js",
		"public/js/forms/purchase_history.js",
		"public/js/forms/purchase_invoice_item_panel.js",
		"public/js/forms/purchase_receipt_quick_entry.js",
	],
	"Purchase Invoice": [
		"public/js/forms/purchase_invoice_stock_defaults.js",
		"public/js/forms/purchase_packing_search.js",
		"public/js/forms/foc_qty.js",
		"public/js/forms/purchase_selling_price.js",
		"public/js/forms/purchase_history.js",
		"public/js/forms/purchase_invoice_item_panel.js",
		"public/js/forms/purchase_receipt_quick_entry.js",
	],
	"Sales Order": ["public/js/forms/purchase_packing_search.js", "public/js/forms/foc_qty.js", "public/js/forms/purchase_invoice_item_panel.js"],
	"Quotation": ["public/js/forms/purchase_packing_search.js", "public/js/forms/purchase_invoice_item_panel.js"],
	"Delivery Note": "public/js/forms/foc_qty.js",
	"Sales Invoice": ["public/js/forms/purchase_packing_search.js", "public/js/forms/sales_invoice.js", "public/js/forms/purchase_invoice_item_panel.js", "public/js/forms/sales_invoice_loyalty.js"],
	"Payment Entry": "public/js/forms/payment_entry.js",
	"POS Invoice": ["public/js/forms/foc_qty.js", "public/js/forms/pos_invoice.js"],
	"Stock Entry": [
		"public/js/forms/foc_qty.js",
		"public/js/forms/stock_entry_warehouses.js",
		"public/js/forms/van_stock_entry.js",
		"public/js/forms/repack.js",
	],
	"Material Request": "public/js/forms/material_request.js",
	"Van Session": "public/js/forms/van_session.js",
	"Van Fleet": "public/js/forms/van_fleet.js",
}
# doctype_tree_js = {"doctype" : "public/js/doctype_tree.js"}
doctype_tree_js = {"Account": "public/js/account_tree.js"}
# doctype_calendar_js = {"doctype" : "public/js/doctype_calendar.js"}

# Svg Icons
# ------------------
# include app icons in desk
# app_include_icons = "retail/public/icons.svg"

# Home Pages
# ----------

# application home page (will override Website Settings)
# home_page = "login"

# website user home page (by Role)
# role_home_page = {
# 	"Role": "home_page"
# }

# Generators
# ----------

# automatically create page for each record of this doctype
# website_generators = ["Web Page"]

# Jinja
# ----------

# add methods and filters to jinja environment
# jinja = {
# 	"methods": "retail.utils.jinja_methods",
# 	"filters": "retail.utils.jinja_filters"
# }

# Installation
# ------------

# before_install = "retail.install.before_install"
after_install = [
	"retail.patches.setup_pos_operator_privileges.execute",
	"retail.naming.install_retail_defaults",
	"retail.pos_credit.ensure_payment_invoice_field",
]

# Print Format fixtures must exist before creating site-owned editable copies.
after_sync = [
	"retail.editable_print_formats.ensure_editable_print_formats",
	"retail.report_print_formats.ensure_report_print_formats",
	"retail.setup.ensure_print_languages",
]

# Uninstallation
# ------------

# before_uninstall = "retail.uninstall.before_uninstall"
# after_uninstall = "retail.uninstall.after_uninstall"

# Integration Setup
# ------------------
# To set up dependencies/integrations with other apps
# Name of the app being installed is passed as an argument

# before_app_install = "retail.utils.before_app_install"
# after_app_install = "retail.utils.after_app_install"

# Integration Cleanup
# -------------------
# To clean up dependencies/integrations with other apps
# Name of the app being uninstalled is passed as an argument

# before_app_uninstall = "retail.utils.before_app_uninstall"
# after_app_uninstall = "retail.utils.after_app_uninstall"

# Desk Notifications
# ------------------
# See frappe.core.notifications.get_notification_config

# notification_config = "retail.notifications.get_notification_config"

# Permissions
# -----------
# Permissions evaluated in scripted ways

permission_query_conditions = {
	"Van Expense": "retail.retail_app.doctype.van_expense.van_expense.permission_query",
	"Van Fleet": "retail.van_assignment.fleet_condition",
	"Van Session": "retail.van_assignment.session_condition",
	"Sales Invoice": "retail.van_permissions.get_sales_invoice_permission_query_conditions",
	"Customer": "retail.van_permissions.get_customer_permission_query_conditions",
	"Stock Entry": "retail.van_permissions.get_stock_entry_permission_query_conditions",
	"Payment Entry": "retail.van_permissions.get_payment_entry_permission_query_conditions",
	"Material Request": "retail.van_permissions.get_material_request_permission_query_conditions",
}

has_permission = {
	"Van Expense": "retail.retail_app.doctype.van_expense.van_expense.has_permission",
	"Van Fleet": "retail.van_assignment.has_fleet_permission",
	"Van Session": "retail.van_assignment.has_session_permission",
	"Sales Invoice": "retail.van_permissions.has_sales_invoice_permission",
	"Customer": "retail.van_permissions.has_customer_permission",
	"Stock Entry": "retail.van_permissions.has_stock_entry_permission",
	"Payment Entry": "retail.van_payment.has_payment_entry_permission",
	"Material Request": "retail.van_material_request.has_material_request_permission",
}

# DocType Class
# ---------------
# Override standard doctype classes

# override_doctype_class = {
# 	"ToDo": "custom_app.overrides.CustomToDo"
# }

# Document Events
# ---------------
# Hook on document methods and events

doc_events = {
	"Sales Person": {
		"before_naming": "retail.sales_person_identity.before_naming",
	},
	"Van Session": {
		"validate": "retail.van_assignment.validate_session",
		"before_update_after_submit": "retail.van_assignment.validate_session",
	},
	"*": {
		"before_insert": "retail.document_codes.assign",
		"autoname": "retail.short_codes.autoname",
		"before_naming": "retail.short_codes.before_naming",
		"validate": ["retail.van_assignment.validate_transaction", "retail.document_codes.validate"],
		"before_submit": "retail.van_assignment.validate_transaction",
	},
	"Employee": {
        "before_save": "retail.employee_permissions.prepare_employee",
		"validate": [
			"retail.pos_login.apply_employee_pos_login",
			"retail.pos_privileges.validate_employee_assignment",
		],
		"on_update": "retail.pos_login.sync_employee_pos_user",
	},
	"User": {
		"onload": ["retail.pos_login.load_user_pos_login"],
		"validate": "retail.pos_login.apply_user_pos_login",
		"after_insert": "retail.grid_view_settings.apply_default_grid_view_settings_for_user",
	},
	"Purchase Order": {
		"before_submit": "retail.domains.purchase.history.warn_before_submit",
		"validate": [
			"retail.domains.foc.apply_foc_quantities",
			"retail.domains.transactions.vat.set_vat_rates",
			"retail.domains.purchase.order.set_balance_qty",
		],
		"before_save": "retail.domains.transactions.vat.set_vat_rates",
		"on_submit": [
			"retail.domains.item.item_price_sync.sync_latest_transaction_item_prices",
			"retail.domains.item.average_purchase_rate.sync_average_purchase_rates",
		],
		"on_cancel": [
			"retail.domains.item.item_price_sync.recalculate_transaction_item_prices",
			"retail.domains.item.average_purchase_rate.sync_average_purchase_rates",
		],
		"on_update_after_submit": [
			"retail.domains.item.item_price_sync.sync_latest_transaction_item_prices",
			"retail.domains.item.average_purchase_rate.sync_average_purchase_rates",
		],
	},
	"Purchase Receipt": {
		"before_naming": "retail.naming.set_transaction_naming_series",
		"before_submit": "retail.domains.purchase.history.warn_before_submit",
		"validate": [
			"retail.domains.foc.apply_foc_quantities",
			"retail.domains.transactions.vat.set_vat_rates",
			"retail.domains.purchase.selling_price.set_selling_price_margins",
		],
		"on_submit": [
			"retail.domains.purchase.master_rate_cancellation.begin_update",
			"retail.domains.purchase.order.sync_balance_qty_from_transaction",
			"retail.domains.item.average_purchase_rate.sync_average_purchase_rates",
			"retail.domains.item.item_price_sync.sync_latest_transaction_item_prices",
			"retail.domains.purchase.selling_price.update_selected_selling_prices",
			"retail.domains.purchase.master_rate_cancellation.finish_update",
		],
		"on_cancel": [
			"retail.domains.purchase.order.sync_balance_qty_from_transaction",
			"retail.domains.purchase.master_rate_cancellation.cancel_rates",
		],
		"on_update_after_submit": [
			"retail.domains.purchase.order.sync_balance_qty_from_transaction",
			"retail.domains.item.average_purchase_rate.sync_average_purchase_rates",
			"retail.domains.item.item_price_sync.sync_latest_transaction_item_prices",
		],
	},
	"Purchase Invoice": {
		"before_naming": "retail.naming.set_transaction_naming_series",
		"before_submit": "retail.domains.purchase.history.warn_before_submit",
		"before_validate": "retail.domains.transactions.stock.set_update_stock_for_standalone_invoice",
		"validate": [
			"retail.domains.foc.apply_foc_quantities",
			"retail.domains.transactions.vat.set_vat_rates",
			"retail.domains.purchase.selling_price.set_selling_price_margins",
		],
		"on_submit": [
			"retail.domains.purchase.master_rate_cancellation.begin_update",
			"retail.domains.purchase.order.sync_balance_qty_from_transaction",
			"retail.domains.item.average_purchase_rate.sync_average_purchase_rates",
			"retail.domains.item.item_price_sync.sync_latest_transaction_item_prices",
			"retail.domains.purchase.selling_price.update_selected_selling_prices",
			"retail.domains.purchase.master_rate_cancellation.finish_update",
		],
		"on_cancel": [
			"retail.domains.purchase.order.sync_balance_qty_from_transaction",
			"retail.domains.purchase.master_rate_cancellation.cancel_rates",
		],
		"on_update_after_submit": [
			"retail.domains.purchase.order.sync_balance_qty_from_transaction",
			"retail.domains.item.average_purchase_rate.sync_average_purchase_rates",
			"retail.domains.item.item_price_sync.sync_latest_transaction_item_prices",
		],
	},
	"Item": {
		"before_insert": "retail.domains.item.vat_pricing.apply_new_item_vat_defaults",
		"before_naming": "retail.domains.item.naming.set_automatic_item_code",
		"before_validate": [
			"retail.domains.item.import_identity_guard.ensure_item_code",
			"retail.domains.item.scale_item_validation.ensure_item_barcode",
			"retail.domains.item.scale_item_validation.ensure_packing_barcodes",
			"retail.domains.item.packing_sync.sync_uoms_and_barcodes",
		],
		"validate": [
			"retail.domains.item.scale_item_validation.ensure_item_barcode",
			"retail.domains.item.packing_sync.validate_packing_uoms",
			"retail.domains.item.scale_item_validation.validate_scale_item",
			"retail.domains.item.vat_pricing.update_item_vat_prices",
		],
		"on_update": [
			"retail.domains.item.item_price_sync.sync_simple_item_prices",
			"retail.domains.item.average_purchase_rate.sync_average_purchase_rate_from_item",
			"retail.domains.item.rate_audit.audit_item_master_rate_change",
		],
	},
	"Customer": {
		"validate": "retail.van_customer.validate_van_customer_access",
	},
	"Item Price": {
		"validate": "retail.domains.item.item_price_sync.populate_item_price_barcode",
		"before_save": "retail.domains.purchase.price_history.audit_direct_price_edit",
		"on_update": "retail.domains.item.item_price_sync.sync_item_master_purchase_rate_from_item_price",
	},
	"Sales Invoice": {
		"before_naming": "retail.naming.set_transaction_naming_series",
		"before_validate": [
			"retail.domains.transactions.stock.set_update_stock_for_standalone_invoice",
			"retail.van_sales_invoice.apply_van_sales_invoice_rules",
		],
		"validate": [
			"retail.domains.foc.apply_foc_quantities",
			"retail.domains.transactions.vat.set_vat_rates",
			"retail.promotions.promo_price.apply_inclusive_promo_prices",
			"retail.domains.sales.counter.set_sales_invoice_counter_name",
			"retail.domains.sales.invoice_totals.apply_retail_shipping_charges",
			"retail.api.pos_sync.validate_external_reference",
			"retail.api.pos_sync.block_external_sales_invoice",
			"retail.promotions.gift_voucher.apply_gift_voucher_redemption",
		],
		"on_submit": [
			"retail.domains.item.item_price_sync.sync_latest_transaction_item_prices",
			"retail.promotions.gift_voucher.issue_gift_vouchers",
			"retail.promotions.gift_voucher.mark_gift_voucher_redeemed",
		],
		"on_cancel": [
			"retail.domains.item.item_price_sync.recalculate_transaction_item_prices",
			"retail.promotions.gift_voucher.cancel_issued_gift_vouchers",
			"retail.promotions.gift_voucher.restore_redeemed_gift_voucher",
		],
		"on_update_after_submit": "retail.domains.item.item_price_sync.sync_latest_transaction_item_prices",
	},
	"POS Invoice": {
		"before_validate": "retail.domains.transactions.vat.prepare_external_pos_taxes",
		"validate": [
			"retail.domains.foc.apply_foc_quantities",
			"retail.domains.transactions.vat.set_vat_rates",
			"retail.promotions.promo_price.apply_inclusive_promo_prices",
			"retail.api.pos_sync.validate_external_reference",
			"retail.promotions.gift_voucher.apply_gift_voucher_redemption",
			"retail.pos_completed_sale.restore",
		],
		"on_submit": [
			"retail.domains.item.item_price_sync.sync_latest_transaction_item_prices",
			"retail.promotions.gift_voucher.issue_gift_vouchers",
			"retail.promotions.gift_voucher.mark_gift_voucher_redeemed",
		],
		"on_cancel": [
			"retail.domains.item.item_price_sync.recalculate_transaction_item_prices",
			"retail.promotions.gift_voucher.cancel_issued_gift_vouchers",
			"retail.promotions.gift_voucher.restore_redeemed_gift_voucher",
		],
		"on_update_after_submit": "retail.domains.item.item_price_sync.sync_latest_transaction_item_prices",
	},
	"Delivery Note": {
		"before_naming": "retail.naming.set_transaction_naming_series",
		"validate": [
			"retail.domains.foc.apply_foc_quantities",
			"retail.domains.transactions.vat.set_vat_rates",
		],
		"on_submit": [
			"retail.domains.item.item_price_sync.sync_latest_transaction_item_prices",
		],
		"on_cancel": "retail.domains.item.item_price_sync.recalculate_transaction_item_prices",
		"on_update_after_submit": "retail.domains.item.item_price_sync.sync_latest_transaction_item_prices",
	},
	"Sales Order": {
		"before_insert": "retail.sales_order_sales_person.assign_creator",
		"validate": [
			"retail.sales_order_sales_person.validate",
			"retail.domains.foc.apply_foc_quantities",
			"retail.domains.transactions.vat.set_vat_rates",
		],
		"on_submit": "retail.domains.item.item_price_sync.sync_latest_transaction_item_prices",
		"on_cancel": "retail.domains.item.item_price_sync.recalculate_transaction_item_prices",
		"on_update_after_submit": "retail.domains.item.item_price_sync.sync_latest_transaction_item_prices",
	},
	"Quotation": {
		"validate": "retail.domains.transactions.vat.set_vat_rates",
	},
	"Supplier Quotation": {
		"validate": "retail.domains.transactions.vat.set_vat_rates",
	},
	"Material Request": {
		"validate": [
			"retail.van_material_request.apply_van_material_request_rules",
			"retail.domains.transactions.vat.set_vat_rates",
		],
	},
	"Opportunity": {
		"validate": "retail.domains.transactions.vat.set_vat_rates",
	},
	"Blanket Order": {
		"validate": "retail.domains.transactions.vat.set_vat_rates",
	},
	"Subcontracting Order": {
		"validate": "retail.domains.transactions.vat.set_vat_rates",
	},
	"Subcontracting Receipt": {
		"validate": "retail.domains.transactions.vat.set_vat_rates",
	},
	"Stock Entry": {
		"before_validate": "retail.van_stock.resolve_stock_entry_van_before_validate",
		"validate": [
			"retail.van_stock.merge_duplicate_van_stock_rows",
			"retail.domains.foc.apply_foc_quantities",
		],
	},
	"Payment Entry": {
		"on_submit": "retail.pos_credit.refresh_payment_balance",
		"on_cancel": "retail.pos_credit.refresh_payment_balance",
		"before_naming": "retail.naming.set_transaction_naming_series",
		"validate": [
			"retail.van_payment.apply_van_payment_rules",
			"retail.api.pos_sync.validate_external_reference",
		],
	},
	"Journal Entry": {
		"before_naming": "retail.naming.set_transaction_naming_series",
	},
}

after_migrate = [
	"retail.build_asset_manifest.install",
	"retail.patches.setup_pos_operator_privileges.execute",
	"retail.pos_credit.ensure_payment_invoice_field",
	"retail.branding.apply_default_branding",
	"retail.setup.hide_non_retail_workspaces",
	"retail.setup.ensure_settings_sidebar_workspaces",
	"retail.setup.ensure_website_route_redirects",
	"retail.setup.clear_url_shortcut_link_targets",
	"retail.promotions.gift_voucher.ensure_gift_voucher_invoice_fields",
	"retail.setup.ensure_default_print_formats",
	"retail.setup.ensure_print_languages",
	"retail.retail_app.report.pos_report_utils.ensure_pos_reports",
	"retail.domains.transactions.vat.ensure_transaction_vat_rate_fields",
	"retail.domains.transactions.trading_vat.ensure_setup",
	"retail.domains.sales.bill_number.ensure_setup",
	"retail.domains.purchase.order.backfill_balance_qty",
	"retail.retail_app.report.damaged_and_expired_stock.damaged_and_expired_stock.ensure_report",
	"retail.retail_app.report.item_family_list.item_family_list.ensure_setup",
	"retail.retail_app.report.near_expiry_report.near_expiry_report.ensure_report",
	"retail.retail_app.report.negative_stock_report.negative_stock_report.ensure_report",
	"retail.domains.item.average_purchase_rate.clear_average_purchase_rate_description",
	"retail.domains.item.average_purchase_rate.ensure_item_price_list_field",
	"retail.domains.item.naming.install_item_code_defaults",
	"retail.domains.item.item_price_sync.disable_legacy_item_price_scripts",
	"retail.domains.item.item_price_sync.ensure_standard_purchase_rate_field",
	"retail.domains.item.packing_sync.disable_legacy_uom_barcode_script",
	"retail.domains.item.packing_rate.ensure_packing_purchase_rate_script",
	"retail.domains.item.arabic_name.ensure_item_arabic_name_field",
	"retail.domains.item.pos_flags.ensure_item_pos_flags",
	"retail.domains.item.scale_item_validation.ensure_scale_item_setup",
	"retail.retail_app.doctype.scale_barcode_format.scale_barcode_format.ensure_default_scale_barcode_format",
	"retail.domains.item.scale_export_service.ensure_default_scale_export_template",
	"retail.grid_view_settings.install_default_grid_view_settings",
	"retail.domains.item.vat_pricing.ensure_item_vat_pricing_fields",
	"retail.domains.item.rate_audit.ensure_rate_audit_setup",
	"retail.domains.item.average_purchase_rate.backfill_average_purchase_rates",
	"retail.domains.sales.invoice_totals.ensure_all_transaction_totals_fields",
	"retail.domains.purchase.selling_price.ensure_purchase_selling_price_fields",
	"retail.van_sales_setup.ensure_van_sales_metadata",
	"retail.van_api_setup.ensure_van_api_fields",
	"retail.van_sales_setup.remove_legacy_van_sales_invoice",
	"retail.customer_reports_workspace.ensure_customer_report_cards",
]

# Scheduled Tasks
# ---------------

# scheduler_events = {
# 	"all": [
# 		"retail.tasks.all"
# 	],
# 	"daily": [
# 		"retail.tasks.daily"
# 	],
# 	"hourly": [
# 		"retail.tasks.hourly"
# 	],
# 	"weekly": [
# 		"retail.tasks.weekly"
# 	],
# 	"monthly": [
# 		"retail.tasks.monthly"
# 	],
# }

# Testing
# -------

# before_tests = "retail.install.before_tests"

# Overriding Methods
# ------------------------------
#
# override_whitelisted_methods = {
# 	"frappe.desk.doctype.event.event.get_events": "retail.event.get_events"
# }
override_whitelisted_methods = {
	"erpnext.selling.doctype.sales_order.sales_order.make_purchase_order": "retail.domains.purchase.sales_order_mapping.make_purchase_order",
	"erpnext.stock.get_item_details.get_item_details": "retail.domains.item.packing_scan.get_item_details",
	"erpnext.accounts.doctype.pos_closing_entry.pos_closing_entry.get_pos_invoices": "retail.pos_realtime.get_pos_invoices",
	"frappe.desk.query_report.run": "retail.retail_app.report.stock_movement_utils.run_query_report",
	"frappe.desk.desktop.get_workspace_sidebar_items": "retail.workspace_permissions.get_workspace_sidebar_items",
	"frappe.desk.desktop.get_desktop_page": "retail.business_home_preload.get_desktop_page",
}
#
# each overriding function accepts a `data` argument;
# generated from the base implementation of the doctype dashboard,
# along with any modifications made in other Frappe apps
# override_doctype_dashboards = {
# 	"Task": "retail.task.get_dashboard_data"
# }

# exempt linked doctypes from being automatically cancelled
#
# auto_cancel_exempted_doctypes = ["Auto Repeat"]

# Ignore links to specified DocTypes when deleting documents
# -----------------------------------------------------------

# ignore_links_on_delete = ["Communication", "ToDo"]

# Request Events
# ----------------
# before_request = ["retail.utils.before_request"]
# after_request = ["retail.utils.after_request"]

# Job Events
# ----------
# before_job = ["retail.utils.before_job"]
# after_job = ["retail.utils.after_job"]

# User Data Protection
# --------------------

# user_data_fields = [
# 	{
# 		"doctype": "{doctype_1}",
# 		"filter_by": "{filter_by}",
# 		"redact_fields": ["{field_1}", "{field_2}"],
# 		"partial": 1,
# 	},
# 	{
# 		"doctype": "{doctype_2}",
# 		"filter_by": "{filter_by}",
# 		"partial": 1,
# 	},
# 	{
# 		"doctype": "{doctype_3}",
# 		"strict": False,
# 	},
# 	{
# 		"doctype": "{doctype_4}"
# 	}
# ]

# Authentication and authorization
# --------------------------------

# auth_hooks = [
# 	"retail.auth.validate"
# ]

# Automatically update python controller files with type annotations for this app.
# export_python_type_annotations = True

# default_log_clearing_doctypes = {
# 	"Logging DocType Name": 30  # days to retain logs
# }

# Translation
# ------------
# List of apps whose translatable strings should be excluded from this app's translations.
# ignore_translatable_strings_from = []

from retail.short_codes import PREFIXES as _retail_numbered_doctypes

fixtures = [
	{
		"dt": "DocType",
		"filters": [["name", "in", ("Counter",)]],
	},
	"Custom Field",
	"Client Script",
	"Server Script",
	{
		"dt": "Property Setter",
		"filters": [
			[
				"name",
				"not in",
				[
					*[
						f"{dt}-naming_series-{prop}"
						for dt in _retail_numbered_doctypes
						for prop in ("options", "default")
					],
					*[
						f"{dt}-main-default_print_format"
						for dt in (
							"Journal Entry",
							"Payment Entry",
							"Sales Invoice",
							"Delivery Note",
							"Quotation",
							"Sales Order",
							"Supplier Quotation",
							"Purchase Order",
							"Purchase Receipt",
							"Purchase Invoice",
							"Material Request",
						)
					],
				],
			]
		],
	},
	{"dt": "Print Format", "filters": [["name", "not like", "% - Editable"], ["name", "not like", "% - A4"]]},
	"List View Settings",
	"Custom DocPerm",
	"Workflow",
	"Workflow State",
	"Workflow Action Master",
	{
		"dt": "Workspace",
		"filters": [["module", "=", "Retail-app"]],
	},
	{
		"dt": "Zebra Label Format",
		"filters": [["name", "in", ("Shelf Label", "Barcode Label")]],
	},
	{
		"dt": "Number Card",
		"filters": [
			[
				"name",
				"in",
				(
					"Today's Sales",
					"Today's Profit",
					"Invoice Count Today",
					"Low Stock Items",
					"Out of Stock Items",
					"Expired Items",
					"Return Amount Today",
					"Damage Amount Today",
					"Cash in Hand Today",
				),
			]
		],
	},
]
# app_include_js = "/assets/retail/js/retail_navigation.js?v=15"

# Keep the configured short public identifiers available after migrations.
after_migrate.append("retail.document_codes.install")
after_install.append("retail.document_codes.install")
boot_session = [boot_session, "retail.document_codes.boot", "retail.column_preferences.boot_session"]

scheduler_events = {"hourly": ["retail.document_codes.backfill_missing"]}
scheduler_events["hourly"].append("retail.domains.item.arabic_name.warm_pos_packing_translations")

# Retail owns loyalty validation and ledger reversals; no ERPNext core edits.
# Frappe v15 has no extend_doctype_class. Keep these existing scoped subclasses
# for receipt immutability/loyalty/posting; replacing them changes business logic.
override_doctype_class = {  # nosemgrep: frappe-semgrep-rules.rules.override-doctype-class
	"File": "retail.core_compat.prepared_report_file.RetailFile",
	"Stock Entry": "retail.repack.RetailStockEntry",
	"Batch": "retail.batch.RetailBatch",
	"Serial and Batch Bundle": "retail.serial_batch_bundle.RetailSerialAndBatchBundle",
	"Sales Invoice": "retail.loyalty_sales_invoice.RetailSalesInvoice",
	"POS Invoice": "retail.pos_completed_sale.RetailPOSInvoice",
	"POS Closing Entry": "retail.pos_realtime.RetailPOSClosingEntry",
}
doc_events["POS Invoice"]["on_submit"].append("retail.pos_realtime.post_invoice")
after_install.append("retail.loyalty_setup.install")
after_migrate.append("retail.loyalty_setup.install")
doc_events["Sales Invoice"]["validate"].append("retail.loyalty.validate_redemption")

# POS and Van Sales require both a module selection and a dedicated role.
auth_hooks = ["retail.module_access.guard_request"]
permission_query_conditions["*"] = "retail.module_access.query_conditions"
has_permission["*"] = "retail.module_access.has_permission"
for _event in ("validate", "before_submit", "before_cancel", "on_trash", "before_update_after_submit"):
	_existing = doc_events["*"].get(_event, [])
	if isinstance(_existing, str):
		_existing = [_existing]
	doc_events["*"][_event] = ["retail.module_access.validate_document", *_existing]
after_migrate.append("retail.module_access.install")
after_install.append("retail.module_access.install")

after_install.append("retail.company_bill_format.ensure_company_bill_format_fields")
after_migrate.append("retail.company_bill_format.ensure_company_bill_format_fields")

# Free goods must be normal document rows before ERPNext validates and posts.
for _foc_doctype in (
	"Purchase Order",
	"Purchase Receipt",
	"Purchase Invoice",
	"Sales Order",
	"Delivery Note",
	"Sales Invoice",
	"POS Invoice",
	"Stock Entry",
):
	_foc_events = doc_events[_foc_doctype]
	_before = _foc_events.get("before_validate", [])
	if isinstance(_before, str):
		_before = [_before]
	_foc_events["before_validate"] = [*_before, "retail.domains.foc.prepare_foc_items"]
	_validate = _foc_events.get("validate", [])
	if isinstance(_validate, str):
		_validate = [_validate]
	_foc_events["validate"] = [*_validate, "retail.domains.foc.validate_foc_items"]

# Classify the original receipt independently of its accounting lifecycle status.
doc_events["POS Invoice"]["validate"].append("retail.pos_transaction_display.set_transaction_type")
after_install.append("retail.pos_transaction_display.execute")

# POS list filters, totals, and closed-session dates.
after_install.append("retail.pos_list_settings.execute")
for _dt, _handler in {
	"POS Opening Entry": "retail.pos_list_settings.set_opening_summary",
	"POS Closing Entry": "retail.pos_list_settings.set_closing_summary",
}.items():
	doc_events.setdefault(_dt, {}).setdefault("validate", []).append(_handler)
for _event in ("on_submit", "on_cancel"):
	doc_events.setdefault("POS Closing Entry", {}).setdefault(_event, []).append(
		"retail.pos_list_settings.update_opening_end_date"
	)
for _dt in ("POS Profile", "POS Branch Counter"):
	doctype_list_js[_dt] = "public/js/list/pos_master_status.js"

after_migrate.append("retail.pos_list_settings.configure")

# Native Celesta access profiles and protected technical administration.
# Keep these last so they run before legacy permission/controller hooks.
has_permission["*"] = [has_permission["*"], "retail.access_control.has_permission"]
permission_query_conditions["*"] = [
	permission_query_conditions["*"],
	"retail.access_control.query_conditions",
]
auth_hooks.insert(0, "retail.access_control.guard_request")
for _event in ("before_validate", "validate", "before_save", "on_trash", "before_rename"):
	_existing = doc_events["*"].get(_event, [])
	if isinstance(_existing, str):
		_existing = [_existing]
	doc_events["*"][_event] = ["retail.access_control.validate_document", *_existing]
_existing_user_validate = doc_events["User"]["validate"]
if isinstance(_existing_user_validate, str):
	_existing_user_validate = [_existing_user_validate]
doc_events["User"]["validate"] = ["retail.access_control.prepare_super_user", *_existing_user_validate]
doc_events["User"]["before_validate"] = "retail.manufacturing_access.prepare_user"
override_whitelisted_methods.update(
	{
		"frappe.desk.search.get_names_for_mentions": "retail.access_control.get_names_for_mentions",
		"frappe.core.doctype.user.user.reset_password": "retail.access_control.reset_password",
	}
)
boot_session.append("retail.access_control.boot_session")
after_install.append("retail.access_control.install")
after_install.append("retail.purchase_import_permissions.install")
after_migrate.append("retail.access_control.install")
after_install.append("retail.access_defaults.restrict_super_admin_to_access_settings")
after_migrate.append("retail.access_defaults.restrict_super_admin_to_access_settings")
after_install.append("retail.access_defaults.restrict_customer_admin_to_staff_management")
after_migrate.append("retail.access_defaults.restrict_customer_admin_to_staff_management")
for _access_doctype in ("User", "Employee"):
	_scripts = doctype_js.get(_access_doctype, [])
	if isinstance(_scripts, str):
		_scripts = [_scripts]
	doctype_js[_access_doctype] = [*_scripts, "public/js/forms/access_control.js"]

# Preserve native permission popups while directing users to the right support contact.
after_request = ["retail.permission_messages.after_request"]

# Audited branch-day revisions and payment-method corrections (native forms).
for _event in ("before_insert", "before_validate", "before_submit", "before_cancel", "on_trash"):
	_handlers = doc_events.setdefault("POS Branch Day Closing", {}).get(_event, [])
	if isinstance(_handlers, str):
		_handlers = [_handlers]
	doc_events["POS Branch Day Closing"][_event] = [
		*_handlers,
		"retail.pos_day_corrections.guard_day_document",
	]
for _dt in ("POS Invoice", "Sales Invoice"):
	for _event in ("before_validate", "before_cancel", "before_update_after_submit"):
		_handlers = doc_events.setdefault(_dt, {}).get(_event, [])
		if isinstance(_handlers, str):
			_handlers = [_handlers]
		doc_events[_dt][_event] = [*_handlers, "retail.pos_day_corrections.guard_corrected_document"]
doc_events["POS Invoice"].setdefault("before_submit", []).append("retail.pos_day_corrections.guard_sale_day")
after_install.append("retail.patches.setup_pos_day_corrections.execute")
after_migrate.append("retail.patches.setup_pos_day_corrections.execute")

doc_events.setdefault("POS Cashier Shift", {}).setdefault("before_validate", []).append(
	"retail.pos_day_corrections.guard_closed_shift"
)

# Native collection corrections retain cancellation/amendment history.
for _event in ("before_validate", "before_submit", "before_cancel", "before_update_after_submit", "on_trash"):
	_handlers = doc_events.setdefault("Payment Entry", {}).get(_event, [])
	if isinstance(_handlers, str):
		_handlers = [_handlers]
	doc_events["Payment Entry"][_event] = [*_handlers, "retail.pos_settlement_corrections.guard_payment"]

# Selected license seats and emergency recovery.
has_permission["Celesta License Settings"] = "retail.licensing.client.has_permission"

# Enforce license validity and assigned seats at login only for now.
# Existing sessions and API requests must not revalidate licensing.
on_login = "retail.licensing.enforcement.on_login"
on_session_creation = [
	"retail.licensing.enforcement.on_session_creation",
	"retail.login_sales_person.on_session_creation",
]
# Restrict only invalid-license repair admissions; never revalidate normal requests.
auth_hooks.insert(0, "retail.licensing.enforcement.guard_request")

# Refresh signed entitlements independently of login and billing requests.
scheduler_events.setdefault("hourly", []).append("retail.licensing.client.scheduled_sync")

# Durable completed POS acceptance and native accounting settlement recovery.
scheduler_events.setdefault("cron", {}).setdefault("*/5 * * * *", []).append("retail.pos_settlements.recover")

# Additive Retail sidebar capabilities. Hooks are scoped to explicit HTTP
# targets, so linked-document checks and internal posting keep native behavior.
auth_hooks.append("retail.sidebar_permissions.guard_request")
before_job = ["retail.sidebar_permissions.before_job"]
boot_session.append("retail.sidebar_permissions.boot")
after_install.append("retail.sidebar_permissions.install")
after_migrate.append("retail.sidebar_permissions.install")

# Installation fixtures/customizations sync after after_install in Frappe v15.
after_sync.append("retail.auto_repeat_setup.install")
after_migrate.append("retail.auto_repeat_setup.install")
doctype_js["User"].append("public/js/forms/sidebar_permissions.js")
doc_events["User"]["validate"].append("retail.sidebar_permissions.validate_user")
doc_events["User"].setdefault("on_update", []).append("retail.sidebar_permissions.user_updated")
for _sidebar_event in (
	"before_validate",
	"before_save",
	"before_submit",
	"before_cancel",
	"on_trash",
	"before_update_after_submit",
):
	doc_events["*"].setdefault(_sidebar_event, []).append("retail.sidebar_permissions.validate_document")
override_whitelisted_methods["frappe.utils.global_search.search"] = "retail.sidebar_permissions.global_search"
from retail.sidebar_registry import entries

_sidebar_doctypes = {
	target for _entry in entries() for _kind, target in _entry["targets"] if _kind == "doctype"
}
for _sidebar_dt in _sidebar_doctypes:
	for _mapping, _handler in (
		(has_permission, "retail.sidebar_permissions.has_permission"),
		(permission_query_conditions, "retail.sidebar_permissions.query_conditions"),
	):
		_current = _mapping.get(_sidebar_dt, [])
		if isinstance(_current, str):
			_current = [_current]
		_mapping[_sidebar_dt] = [*_current, _handler]

# Frappe v15 imports fixtures/customizations between after_install and after_sync.
# Run the existing setup only once those fields and workspace records exist.
after_sync = [
	"retail.build_asset_manifest.install",
	"retail.install.ensure_workspace_routes",
	# Item's scale_format fixture default needs its linked record before use.
	"retail.retail_app.doctype.scale_barcode_format.scale_barcode_format.ensure_default_scale_barcode_format",
	"retail.domains.item.scale_item_validation.ensure_scale_item_setup",
	*after_install,
	*after_sync,
]
after_install = ["retail.install.prepare_fixture_doctypes"]
after_migrate.append("retail.install.ensure_workspace_routes")

# New sites skip migration patches; posting schema must also survive fixture sync.
after_sync.append("retail.pos_sync_schema.install")
after_migrate.append("retail.pos_sync_schema.install")

# Keep native list configuration, with additional column-count choices.
after_sync.append("retail.list_view_columns.install")
after_migrate.append("retail.list_view_columns.install")

# Former core customizations are owned and installed by Retail.
override_doctype_class["Report"] = "retail.core_compat.reports.RetailReport"
override_whitelisted_methods["frappe.desk.query_report.get_script"] = "retail.core_compat.reports.get_script"
before_request = ["retail.core_compat.runtime.install"]
before_job.append("retail.core_compat.runtime.install")
after_sync.append("retail.core_compat.setup.install")
after_migrate.append("retail.core_compat.setup.install")

# Display warehouse titles while retaining native stock-value calculations.
override_whitelisted_methods["erpnext.stock.dashboard_chart_source.warehouse_wise_stock_value.warehouse_wise_stock_value.get"] = "retail.chart_labels.warehouse_stock_value"

# Seed once so subsequent Customize Form choices survive migrations.
after_sync.append("retail.item_quick_entry.install")
after_migrate.append("retail.item_quick_entry.install")

# Preserve transaction display facts without changing ERPNext-owned fields.
after_sync.append("retail.transaction_identity.install")
after_migrate.append("retail.transaction_identity.install")
for _identity_doctype in ("Sales Invoice", "POS Invoice", "Delivery Note",
                          "Purchase Invoice", "Purchase Receipt", "Stock Entry"):
    _identity_handlers = doc_events.setdefault(_identity_doctype, {}).get("before_submit", [])
    if isinstance(_identity_handlers, str):
        _identity_handlers = [_identity_handlers]
    doc_events[_identity_doctype]["before_submit"] = [
        *_identity_handlers, "retail.transaction_identity.snapshot_document",
    ]

# Record promotion master revisions and audit POS evidence without changing totals.
after_migrate.append("retail.promotions.history.install")
after_sync.append("retail.promotions.history.install")
for _promotion_type in ("Promo Price", "Buy X Get Y Promotion", "Gift Voucher Promotion"):
    _revision_handlers = doc_events.setdefault(_promotion_type, {}).get("on_update", [])
    if isinstance(_revision_handlers, str):
        _revision_handlers = [_revision_handlers]
    doc_events[_promotion_type]["on_update"] = [*_revision_handlers, "retail.promotions.history.record_revision"]
doc_events["POS Invoice"].setdefault("before_submit", []).append("retail.promotions.history.capture")

# Client administrators delegate only their own assigned access to managed staff.
override_whitelisted_methods.update({
    "frappe.core.doctype.user.user.get_all_roles": "retail.delegated_access.get_all_roles",
    "frappe.core.doctype.user.user.get_perm_info": "retail.delegated_access.get_perm_info",
})
doc_events["User"].setdefault("onload", []).append("retail.delegated_access.onload")
doc_events["User"]["validate"].append("retail.delegated_access.validate_manager")
doc_events["User"].setdefault("on_update", []).append("retail.delegated_access.sync_children")
after_sync.append("retail.delegated_access.install")
after_migrate.append("retail.delegated_access.install")

# Keep scale-derived quantities and rates precise within the sales document.
for _scale_sales_type in ("Sales Invoice", "POS Invoice", "Sales Order", "Delivery Note", "Quotation"):
    _scale_handlers = doc_events.setdefault(_scale_sales_type, {}).get("before_validate", [])
    if isinstance(_scale_handlers, str):
        _scale_handlers = [_scale_handlers]
    doc_events[_scale_sales_type]["before_validate"] = [
        *_scale_handlers, "retail.domains.item.scale_sales.prepare_precision",
    ]

# Existing POS profile selection never grants profile-document administration.
override_whitelisted_methods["frappe.client.validate_link"] = "retail.pos_privileges.validate_profile_link"

# Live ledger balances and readable loyalty document titles.
doctype_js["Loyalty Point Entry"] = "public/js/loyalty_entry_display.js"
doctype_js["POS Invoice"].append("public/js/forms/pos_invoice_layout.js")
doc_events["POS Invoice"].setdefault("onload", []).append("retail.pos_invoice_layout.onload")
after_sync.append("retail.pos_invoice_layout.execute")
after_migrate.append("retail.pos_invoice_layout.execute")

for _payment_breakdown_dt in ("Sales Invoice", "POS Invoice"):
	doctype_js[_payment_breakdown_dt].append("public/js/forms/pos_payment_breakdown.js")
	doc_events[_payment_breakdown_dt].setdefault("onload", []).append("retail.pos_payment_breakdown.onload")
after_sync.append("retail.pos_payment_breakdown.execute")
doctype_list_js["Loyalty Point Entry"] = "public/js/loyalty_entry_display.js"
after_sync.append("retail.loyalty_display.install")
after_sync.append("retail.customer_loyalty_names.install")
after_migrate.append("retail.customer_loyalty_names.install")
after_sync.append("retail.pos_payment_modifications.install")
after_migrate.append("retail.pos_payment_modifications.install")
doc_events.setdefault("Loyalty Point Entry", {})["after_insert"] = "retail.customer_loyalty_names.on_entry"
after_migrate.append("retail.loyalty_display.install")

# Retail promotional card batches: additive schema, navigation and print helpers.
after_migrate.append("retail.voucher_cards.install")
after_sync.append("retail.voucher_cards.install")
jinja["methods"].append("retail.voucher_cards.voucher_card_print_data")

# Series selection is internal for documents numbered by Retail.
after_migrate.append("retail.short_codes.hide_naming_series")
after_sync.append("retail.patches.employee_designation_required.install")
after_migrate.append("retail.patches.employee_designation_required.install")

# Native serial/batch fields directly in purchase item grids.
for _warehouse_dt in ("Sales Order", "Delivery Note", "Purchase Order", "Purchase Receipt", "Purchase Invoice", "Sales Invoice", "Stock Reconciliation"):
	_scripts = doctype_js.get(_warehouse_dt, [])
	if isinstance(_scripts, str):
		_scripts = [_scripts]
	doctype_js[_warehouse_dt] = [*_scripts, "public/js/forms/default_warehouse.js"]

doctype_js["Stock Reconciliation"] += [
	"public/js/forms/purchase_item_barcode.js",
	"public/js/forms/stock_reconciliation.js",
]

for _return_qty_dt in ("Purchase Invoice", "Purchase Receipt", "Sales Invoice", "Delivery Note", "POS Invoice", "Subcontracting Receipt"):
	_scripts = doctype_js.get(_return_qty_dt, [])
	if isinstance(_scripts, str):
		_scripts = [_scripts]
	doctype_js[_return_qty_dt] = [*_scripts, "public/js/forms/return_qty.js"]

for _purchase_identity_dt in ("Purchase Invoice", "Purchase Receipt", "Sales Invoice"):
	doctype_js[_purchase_identity_dt].append("public/js/forms/purchase_stock_identity.js")

# Item/serial/batch lookup on these lists, without overriding core endpoints.
after_sync.append("retail.pos_invoice_dates.execute")

# Defaults apply only to newly created companies, after ERPNext builds the COA.
# Installation/migration adds the marker field without backfilling existing sites.
after_sync.append("retail.accounting_defaults.install")
after_migrate.append("retail.accounting_defaults.install")
doc_events.setdefault("Company", {}).setdefault("before_insert", []).append(
	"retail.accounting_defaults.remember_company_choices"
)
doc_events.setdefault("Company", {}).setdefault("on_update", []).append(
	"retail.accounting_defaults.initialize_company"
)
doc_events.setdefault("POS Profile", {}).setdefault("before_validate", []).append(
	"retail.accounting_defaults.set_pos_profile_defaults"
)
after_migrate.append("retail.pos_invoice_dates.configure")
_pos_date_events = doc_events["POS Invoice"].get("before_validate", [])
if isinstance(_pos_date_events, str):
	_pos_date_events = [_pos_date_events]
doc_events["POS Invoice"]["before_validate"] = [*_pos_date_events, "retail.pos_invoice_dates.set_business_date"]

for _item_filter_dt in (
	"POS Invoice", "Sales Invoice", "Purchase Order", "Purchase Invoice", "Purchase Receipt",
	"Quotation", "Sales Order", "Delivery Note", "Supplier Quotation",
):
	_scripts = doctype_list_js.get(_item_filter_dt, [])
	if isinstance(_scripts, str):
		_scripts = [_scripts]
	doctype_list_js[_item_filter_dt] = [*_scripts, "public/js/list/document_item_filters.js"]
	_conditions = permission_query_conditions.get(_item_filter_dt, [])
	if isinstance(_conditions, str):
		_conditions = [_conditions]
	permission_query_conditions[_item_filter_dt] = [*_conditions, "retail.document_item_filters.query_conditions"]

# Native Administrator retains audited emergency POS corrections.
for _recovery_dt in ("POS Sync Log", "POS Accepted Transaction", "POS Settlement Allocation", "POS Settlement Exception"):
	_scripts = doctype_js.get(_recovery_dt, [])
	if isinstance(_scripts, str):
		_scripts = [_scripts]
	doctype_js[_recovery_dt] = [*_scripts, "public/js/forms/pos_admin_recovery.js"]

for _purchase_barcode_dt in ("Purchase Invoice", "Purchase Receipt"):
	doctype_js[_purchase_barcode_dt].append("public/js/forms/purchase_item_barcode.js")
after_migrate.append("retail.patches.show_purchase_item_barcode.install")
after_sync.append("retail.patches.show_purchase_item_barcode.install")

after_migrate.append("retail.patches.customer_sales_person.execute")
after_sync.append("retail.patches.customer_sales_person.execute")
after_migrate.append("retail.patches.sales_order_sales_person.execute")
after_sync.append("retail.patches.sales_order_sales_person.execute")
after_migrate.append("retail.patches.sales_person_display_name.execute")
after_sync.append("retail.patches.sales_person_display_name.execute")
after_migrate.append("retail.patches.user_pos_login_display.execute")
after_sync.append("retail.patches.user_pos_login_display.execute")
doctype_js["Sales Person"] = "public/js/forms/sales_person_identity.js"
doctype_js["Sales Order"].append("public/js/forms/sales_order_sales_person.js")

# Sales Order app diagnostics also capture pre-dispatch authentication failures.
after_request.append("retail.sales_order_api_log.after_request")
has_permission["Sales Order API Log"] = "retail.sales_order_api_log.has_permission"
permission_query_conditions["Sales Order API Log"] = "retail.sales_order_api_log.query_conditions"

after_migrate.append("retail.patches.show_item_default_supplier.execute")
after_migrate.append("retail.item_supplier.install")
after_install.append("retail.item_supplier.install")
after_sync.append("retail.patches.show_item_default_supplier.execute")

# Additive schema coverage: fresh sites skip historical migration patches.
after_sync.append("retail.site_readiness.install_schema")
after_migrate.append("retail.site_readiness.install_schema")
after_sync.append("retail.domains.item.naming.install_item_code_defaults")
after_sync.append("retail.site_readiness.initialize_item_defaults")
after_sync.append("retail.patches.make_item_shelf_life_optional.execute")
after_migrate.append("retail.patches.make_item_shelf_life_optional.execute")
after_sync.append("retail.patches.show_supplier_tax_id.execute")
after_migrate.append("retail.patches.show_supplier_tax_id.execute")
doctype_list_js["Sales Invoice"].append("public/js/list/sales_invoice_columns.js")
doctype_list_js["Purchase Invoice"].append("public/js/list/purchase_invoice_columns.js")
doc_events.setdefault("Company", {}).setdefault("on_update", []).append(
    "retail.site_readiness.initialize_item_defaults"
)

# Ranked, order-independent Item name search, owned by Retail.
standard_queries = {"Item": "retail.domains.item.desk_search.item_query"}
override_whitelisted_methods.update({
	"frappe.desk.reportview.get": "retail.domains.item.desk_search.get",
	"frappe.desk.reportview.get_count": "retail.domains.item.desk_search.get_count",
})

# A company's tax template may be created after the Company itself.
doc_events.setdefault("Item Tax Template", {}).setdefault("on_update", []).append(
    "retail.domains.item.vat_pricing.initialize_company_item_vat_defaults"
)

# POS entry business dates are descriptive; retain native posting dates.
after_sync.append("retail.pos_entry_business_dates.configure")
after_migrate.append("retail.pos_entry_business_dates.configure")
for _entry_date_dt in ("POS Opening Entry", "POS Closing Entry"):
    _entry_date_handlers = doc_events.setdefault(_entry_date_dt, {}).get("before_validate", [])
    if isinstance(_entry_date_handlers, str):
        _entry_date_handlers = [_entry_date_handlers]
    doc_events[_entry_date_dt]["before_validate"] = [*_entry_date_handlers, "retail.pos_entry_business_dates.set_business_date"]

# Default the restaurant table branch only when the site has exactly one.
boot_session.append("retail.restaurant.defaults.boot")

# Optional .NET dining type on new POS invoices; preserve existing invoice history.
after_sync.append("retail.pos_dine_in.install")

# Sales Order uses the same read-only Item barcode display as purchase grids.
doctype_js.setdefault("Sales Order", []).append("public/js/forms/purchase_item_barcode.js")
after_migrate.append("retail.patches.sales_order_item_columns.install")
after_sync.append("retail.patches.sales_order_item_columns.install")

doc_events["Sales Order"]["validate"].append("retail.sales_order_packing.apply_packing_identity")

# All transaction item tables retain the selected packing barcode.
after_sync.append("retail.transaction_barcodes.install")
after_migrate.append("retail.transaction_barcodes.install")
for _barcode_parent in ("Quotation", "Sales Order", "Sales Invoice", "POS Invoice", "Delivery Note",
    "Purchase Order", "Purchase Receipt", "Purchase Invoice", "Material Request", "Stock Entry",
    "Stock Reconciliation", "Supplier Quotation", "Request for Quotation"):
    _barcode_handlers = doc_events.setdefault(_barcode_parent, {}).get("validate", [])
    if isinstance(_barcode_handlers, str):
        _barcode_handlers = [_barcode_handlers]
    doc_events[_barcode_parent]["validate"] = [*_barcode_handlers, "retail.transaction_barcodes.validate"]

boot_session.append("retail.promotions.whole_bill.boot")
after_sync.append("retail.promotions.whole_bill.configure")
after_migrate.append("retail.promotions.whole_bill.configure")

# Show saved transaction/packing barcodes in item print rows.
jinja["methods"].append("retail.print_barcodes.item_barcode_for_print")

# Multi-BOM Repack fields are Retail-owned; standard Stock Entries retain core behavior.
after_sync.append("retail.repack.install")
after_migrate.append("retail.repack.install")

after_sync.append("retail.product_conversion.install")
after_migrate.append("retail.product_conversion.install")
doc_events["Stock Entry"].setdefault("before_cancel", []).append("retail.product_conversion.guard_stock_entry_cancel")
doc_events["Stock Entry"]["validate"].append("retail.product_conversion.finalize_stock_entry")
doc_events["Stock Entry"].setdefault("on_cancel", []).append("retail.product_conversion.allow_own_conversion_backlink")
jinja["methods"].append("retail.product_conversion.print_context")

# Item identities are display-only additions to native BOM behavior.
doctype_js.setdefault("BOM", []).append("public/js/forms/bom_item_identity.js")
after_sync.append("retail.bom_item_identity.install")
after_migrate.append("retail.bom_item_identity.install")
after_sync.append("retail.patches.supplier_incoterm.execute")
after_migrate.append("retail.patches.supplier_incoterm.execute")

# Dashboard is a named target, not a Page named dashboard-view.
_dashboard_conditions = permission_query_conditions.get("Dashboard", [])
if isinstance(_dashboard_conditions, str):
    _dashboard_conditions = [_dashboard_conditions]
permission_query_conditions["Dashboard"] = [*_dashboard_conditions, "retail.sidebar_permissions.dashboard_query_conditions"]

# Mobile van API fields must be available after upgrades as well as fresh installs.
after_migrate.append("retail.van_api_setup.ensure_van_api_fields")

# Van sync diagnostics use the same post-request audit pattern as Sales Order logs.
after_request.append("retail.van_sales_sync_log.after_request")
after_sync.append("retail.patches.sync_log_navigation.execute")
after_migrate.append("retail.patches.sync_log_navigation.execute")
boot_session.append("retail.sales_order_api_log.extend_bootinfo")

# Role Profile app classification for shared mobile authentication.
after_migrate.append("retail.app_login_setup.execute")

after_sync.append("retail.payment_entry_layout.install")
after_migrate.append("retail.payment_entry_layout.install")

after_sync.append("retail.patches.sales_invoice_update_stock.execute")
after_migrate.append("retail.patches.sales_invoice_update_stock.execute")
after_sync.append("retail.app_login_setup.execute")

# Backend invoice operation permission is separate from access administration.
after_migrate.append("retail.backend_sales_admin.install")
after_install = ([after_install] if isinstance(after_install, str) else list(after_install))
after_install.append("retail.backend_sales_admin.install")
doc_events["Sales Invoice"].setdefault("before_validate", [])
if isinstance(doc_events["Sales Invoice"]["before_validate"], str):
	doc_events["Sales Invoice"]["before_validate"] = [doc_events["Sales Invoice"]["before_validate"]]
doc_events["Sales Invoice"]["before_validate"].append("retail.backend_sales_admin.validate")
doctype_js["Sales Invoice"].append("public/js/forms/backend_sales_admin.js")
doc_events["Sales Invoice"]["before_validate"].append("retail.domains.sales.invoice_accounts.set_missing_income_accounts")
doctype_js["Sales Invoice"].append("public/js/forms/sales_invoice_accounts.js")

doc_events["Sales Invoice"].setdefault("before_insert", []).append("retail.backend_sales_admin.before_insert")
doc_events["Sales Invoice"].setdefault("after_insert", []).append("retail.backend_sales_admin.after_insert")


# Desk cache invalidation supplements existing accounting and permission handlers.
for _speed_dt in ("Sales Invoice", "POS Invoice", "Payment Entry", "Journal Entry", "Stock Entry",
                  "Purchase Invoice", "Purchase Receipt", "Stock Reconciliation", "Repost Item Valuation",
                  "GL Entry", "Payment Ledger Entry", "Stock Ledger Entry", "Bin", "Item", "Customer",
                  "Customer Group", "Company", "POS Branch Day Closing", "POS Cashier Shift", "POS Closing Entry"):
    for _speed_event in ("on_update", "on_submit", "on_cancel", "after_insert", "on_trash"):
        _speed_handlers = doc_events.setdefault(_speed_dt, {}).get(_speed_event, [])
        if isinstance(_speed_handlers, str):
            _speed_handlers = [_speed_handlers]
        doc_events[_speed_dt][_speed_event] = [*_speed_handlers, "retail.desk_speed.invalidate_values"]
for _speed_dt in ("Workspace", "Number Card", "Dashboard Chart", "Dashboard Chart Source"):
    for _speed_event in ("on_update", "on_trash"):
        _speed_handlers = doc_events.setdefault(_speed_dt, {}).get(_speed_event, [])
        if isinstance(_speed_handlers, str):
            _speed_handlers = [_speed_handlers]
        doc_events[_speed_dt][_speed_event] = [*_speed_handlers, "retail.desk_speed.invalidate_permissions"]
for _speed_dt in ("User", "Role", "Role Profile", "User Permission", "Custom DocPerm", "DocShare"):
    for _speed_event in ("on_update", "after_insert", "on_trash"):
        _speed_handlers = doc_events.setdefault(_speed_dt, {}).get(_speed_event, [])
        if isinstance(_speed_handlers, str):
            _speed_handlers = [_speed_handlers]
        doc_events[_speed_dt][_speed_event] = [*_speed_handlers, "retail.desk_speed.invalidate_permissions"]
scheduler_events.setdefault("hourly", []).append("retail.desk_speed.warmup_meta")

clear_cache = ["retail.desk_speed.clear_caches"]

# Exact page counts for the editable SI/DN formats, using the native PDF renderer.
pdf_generator = ["retail.document_print_layout.generate_pdf"]
after_sync.append("retail.document_print_layout.install")
after_sync.append("retail.patches.customer_credit_customer.execute")
after_sync.append("retail.patches.address_line_text.execute")
after_sync.append("retail.patches.item_lookup_indexes.execute")
after_migrate.append("retail.patches.item_lookup_indexes.execute")
after_migrate.append("retail.document_print_layout.install")
after_sync.append("retail.patches.employee_pos_cards.execute")
after_migrate.append("retail.patches.employee_pos_cards.execute")
page_js = {"print": "public/js/printing/numbered_documents.js"}

# Compact Cashier Shift form with expanding notes.
doctype_js.setdefault("POS Cashier Shift", []).append("public/js/forms/pos_cashier_shift_layout.js")

# General Purchase Invoice draft API retry identity (additive schema only).
after_migrate.append("retail.api.purchase_invoice.install")
after_sync.append("retail.api.purchase_invoice.install")

# User mobile controls are independent of Desk roles and sidebar selections.
after_install.append("retail.mobile_app_settings.install")
after_migrate.append("retail.mobile_app_settings.install")
auth_hooks.append("retail.mobile_app_settings.guard_request")
doctype_js["User"].append("public/js/forms/mobile_app_settings.js")
doc_events["User"]["validate"].append("retail.mobile_app_settings.validate_user")
doc_events["User"]["on_update"].append("retail.mobile_app_settings.user_updated")

# Resolve display packing names before FOC copies rows and core validates stock quantities.
_import_packing_handlers = doc_events["Purchase Invoice"].get("before_validate", [])
if isinstance(_import_packing_handlers, str):
    _import_packing_handlers = [_import_packing_handlers]
doc_events["Purchase Invoice"]["before_validate"] = [
    "retail.domains.purchase.import_packing.resolve_import_packing",
    *_import_packing_handlers,
]

# Unified diagnostics for app APIs, after existing response formatting/log hooks.
after_request.append("retail.apps_log.after_request")
# Apps Log reads the User sidebar field created earlier in after_sync.
after_sync.append("retail.apps_log.install")
after_migrate.append("retail.apps_log.install")
after_install.append("retail.api.stock_reconciliation.install")
after_migrate.append("retail.api.stock_reconciliation.install")
after_install.append("retail.api.stock_adjustment.install")
after_migrate.append("retail.api.stock_adjustment.install")

# Use the spare Purchase Invoice header space for stock and price options.
after_sync.append("retail.purchase_invoice_layout.install")
after_migrate.append("retail.purchase_invoice_layout.install")

# Manual rounding uses native Purchase Invoice accounting and payment fields.
override_doctype_class["Purchase Invoice"] = "retail.purchase_invoice_rounding.RetailPurchaseInvoice"
doctype_js["Purchase Invoice"].append("public/js/forms/purchase_invoice_rounding.js")
after_install.append("retail.purchase_invoice_rounding.install")
after_migrate.append("retail.purchase_invoice_rounding.install")

# Immediate local payment preview, after the manual-rounding totals wrapper.
doctype_js["Purchase Invoice"].append("public/js/forms/purchase_invoice_payment.js")

# Keep the complete PI appearance consistent across compatible Retail releases.
doctype_js["Purchase Invoice"].append("public/js/forms/purchase_invoice_design.js")

# Stock Status supplier follows the native Item Defaults for each company.
after_install.append("retail.stock_status_supplier.install")
after_migrate.append("retail.stock_status_supplier.install")
for _supplier_dt, _supplier_event, _supplier_handler in (
	("Bin", "before_insert", "retail.stock_status_supplier.set_supplier"),
	("Item", "on_update", "retail.stock_status_supplier.item_updated"),
	("Warehouse", "on_update", "retail.stock_status_supplier.warehouse_updated"),
):
	_supplier_handlers = doc_events.setdefault(_supplier_dt, {}).get(_supplier_event, [])
	if isinstance(_supplier_handlers, str):
		_supplier_handlers = [_supplier_handlers]
	doc_events[_supplier_dt][_supplier_event] = [*_supplier_handlers, _supplier_handler]

# Item list mirrors the native supplier editor without adding a second form control.
after_install.append("retail.item_list_supplier.install")
after_migrate.append("retail.item_list_supplier.install")
for _supplier_dt, _supplier_event, _supplier_handler in (
	("Item", "before_save", "retail.item_list_supplier.set_supplier"),
	("Global Defaults", "on_update", "retail.item_list_supplier.sync_items"),
):
	_supplier_handlers = doc_events.setdefault(_supplier_dt, {}).get(_supplier_event, [])
	if isinstance(_supplier_handlers, str):
		_supplier_handlers = [_supplier_handlers]
	doc_events[_supplier_dt][_supplier_event] = [*_supplier_handlers, _supplier_handler]

# Starter expense heads are installed after schema sync and for new company charts.
after_sync.append("retail.expense_defaults.install")
after_migrate.append("retail.expense_defaults.install")
_company_update = doc_events.setdefault("Company", {}).get("on_update", [])
if isinstance(_company_update, str):
	_company_update = [_company_update]
doc_events["Company"]["on_update"] = [*_company_update, "retail.expense_defaults.company_updated"]

# Expense IDs use dedicated counters and keep historical posted IDs intact.
after_sync.append("retail.expense_numbering.install")
after_migrate.append("retail.expense_numbering.install")

# Expenses list defaults and readable head labels on existing records.
after_sync.append("retail.expense_list.install")
after_migrate.append("retail.expense_list.install")

# Retain deleted sales items for disabled-item master synchronization.
doc_events["Item"]["after_delete"] = "retail.pos_deleted_items.item_deleted"

# Retain deleted customers for disabled-customer master synchronization.
doc_events["Customer"]["after_delete"] = "retail.pos_deleted_customers.customer_deleted"

# Editable purchase return layouts, with default A4 server/PDF fallback.
after_migrate.append("retail.purchase_return_print.install")
after_sync.append("retail.purchase_return_print.install")

# Read-only return quantities on original purchase documents.
for _return_column_dt in ("Purchase Order", "Purchase Invoice"):
	doc_events[_return_column_dt].setdefault("onload", []).append("retail.purchase_return_columns.onload")
after_sync.append("retail.purchase_return_columns.install")
after_migrate.append("retail.purchase_return_columns.install")

# Shared invoice appearance for purchase A4 and return copies.
after_migrate.append("retail.purchase_print_appearance.install")
after_sync.append("retail.purchase_print_appearance.install")
