import "./js/utils/prevent_history_swipe.js";
import "./js/forms/sales_document_design.js";
import "./js/forms/sales_invoice_scroll.js";
import "./js/forms/sales_invoice_duplicates.js";
import "./js/forms/purchase_item_barcode.js";
import "./js/forms/purchase_packing_search.js";
import gridDefaults from "../user_grid_view_settings.json";
import "./js/cdn_loader.js";
import "./js/workspace_boot_sidebar.js";
import "./js/doctype_dedupe.js";
import "./js/workspace_speed.js";
import "./js/business_home_charts.js";
import "./js/business_home_preload.js";
import "./js/business_home_profit_cards.js";
import "./js/invoice_search.js";
import "./js/utils/column_preferences.js";
import "./js/utils/scrollable_grid.js";
import "./js/utils/viewport_scrollbar.js";
import "./js/retail_keyboard.js";
import "./js/document_code_list.js";
import "./js/automatic_series_visibility.js";
import "./js/list_column_widths.js";
import "./js/list/stock_master_columns.js";
import "./js/retail_navigation.js";
import "./js/sales_order_log_permissions.js";
import "./js/pages/van_stock_view.js";
import "./js/van_document_wrapper.js";
import "./js/local_draft_recovery.js";
import "./js/forms/transaction_items.js";
import "./js/forms/batch_quick_entry.js";
import "./js/forms/retail_quick_entry.js";
import "./js/forms/item_quick_entry.js";
import "./js/form_shortcuts.js";
import "./js/scale_sales.js";
import "./js/zebra_label_loader.js";
import "./js/brand_theme_switcher.js";
import "./js/reports/gross_profit_item_filter.js";
import "./js/reports/pos_report_filters.js";
import "./js/reports/profitability.js";
import "./js/reports/outstanding_footer.js";

window.retail = window.retail || {};
window.retail.purchase_grid_defaults = Object.fromEntries(
	["Purchase Order", "Purchase Invoice", "Purchase Receipt"].map(doctype => [doctype, gridDefaults[doctype]])
);

import "./js/reports/pos_printing.js";

import "./js/forms/restaurant_table.js";

import "./js/forms/whole_bill_promotions.js";
import "./js/forms/address_line_growth.js";

import "./js/forms/expense_dialog.js";
