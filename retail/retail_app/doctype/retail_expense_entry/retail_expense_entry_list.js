// Default Expenses columns, matching the Accounts list layout.
(() => {
    const settings = frappe.listview_settings['Retail Expense Entry'] ||= {};
    const layout = [
        ['expense_heads', 'Expense Head', 210, 140],
        ['bill_no', 'Bill / Reference No.', 185, 165],
        ['supplier', 'Supplier', 130, 90],
        ['posting_date', 'Expense Date', 150, 140],
        ['tax_total', 'Tax', 100, 85],
        ['grand_total', 'Total Expense', 160, 150],
    ];
    settings.add_fields = [...new Set([...(settings.add_fields || []), 'currency', ...layout.map(field => field[0])])];
    settings.formatters = {...settings.formatters, expense_heads(value) {
        const text = frappe.utils.escape_html(String(value || ''));
        return `<span class="ellipsis" title="${text}">${text}</span>`;
    }};
    const onload = settings.onload;
    settings.onload = function(view) {
        onload?.call(this, view);
        if (view.retail_expense_columns) return;
        view.retail_expense_columns = true;
        const setup = view.setup_columns;
        view.setup_columns = function() {
            setup.call(this);
            const status = this.columns.find(column => column.type === 'Status') || {type:'Status'};
            this.columns = [
                {type:'Subject', df:{fieldname:'name',label:__('ID')}, retail_compact_width:100, retail_min_width:95},
                ...layout.map(([fieldname,label,width,minimum]) => ({type:'Field',
                    df:{...frappe.meta.get_docfield(this.doctype,fieldname),fieldname,label:__(label)},
                    retail_compact_width:width, retail_min_width:minimum})),
                {...status, retail_compact_width:85, retail_min_width:70}
            ];
            this.retail_fit_columns = true;
            this.retail_fit_saved_columns = true;
            this.retail_list_activity_width = 100;
            const key = `retail:list-widths:v1:${frappe.session.user}:Retail Expense Entry`;
            try {
                if (localStorage.getItem(key+':revision') !== 'expense-head-list-v1') {
                    this._retail_list_widths = {};
                    this._retail_list_order = [];
                    localStorage.removeItem(key);
                    localStorage.removeItem(key+':order');
                    localStorage.setItem(key+':revision','expense-head-list-v1');
                }
            } catch { /* The default also works when browser storage is disabled. */ }
        };
        view.setup_columns();
        view.render_header(true);
    };
})();
