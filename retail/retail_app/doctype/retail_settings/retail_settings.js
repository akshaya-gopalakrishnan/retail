frappe.ui.form.on("Retail Settings", {
    after_save(frm) {
        frappe.boot.retail_packing_price_settings = {
            auto_calculate_packing_selling_price: !!cint(frm.doc.auto_calculate_packing_selling_price),
            auto_calculate_packing_purchase_price: !!cint(frm.doc.auto_calculate_packing_purchase_price),
        };
    },
});

(() => {
    const method = "retail.retail_app.doctype.retail_settings.retail_settings.";
    const fields = [
        {fieldname: "custom_default_purchase_vat_template", fieldtype: "Link", options: "Item Tax Template", label: "Default Purchase VAT Template"},
        {fieldname: "custom_default_purchase_rate_includes_vat", fieldtype: "Check", label: "Purchase Rate Includes VAT"},
        {fieldname: "custom_default_sales_vat_template", fieldtype: "Link", options: "Item Tax Template", label: "Default Sales VAT Template"},
        {fieldname: "custom_default_sales_rate_includes_vat", fieldtype: "Check", label: "Selling Rate Includes VAT"},
        {fieldname: "custom_enable_trading_sales_vat", fieldtype: "Check", label: "Enable VAT on Trading Sales Invoices"},
    ];

    function renderVATSettings(frm) {
        if (frm.__vat_editor?.doc === frm.doc) return;
        const wrapper = frm.fields_dict.company_vat_settings.$wrapper.empty();
        wrapper.append(`<div class="row"><div class="col-sm-6 vat-company"></div></div>
            <h5 class="mt-4 mb-3">${__("Item VAT Defaults")}</h5>
            <div class="row"><div class="col-sm-6 vat-purchase"></div><div class="col-sm-6 vat-sales"></div></div>
            <hr><h5 class="mb-3">${__("Trading Invoice VAT")}</h5><div class="vat-trading"></div>
            <button type="button" class="btn btn-primary btn-sm mt-3 vat-save">${__("Save VAT Settings")}</button>`);
        const editor = frm.__vat_editor = {doc: frm.doc, controls: {}, loading: true, request: 0};
        const save = wrapper.find('.vat-save');
        const company = frappe.ui.form.make_control({parent: wrapper.find('.vat-company'), render_input: true,
            df: {fieldname: "vat_company", fieldtype: "Link", options: "Company", label: __("Company"), reqd: 1,
                change: () => { if (!editor.loading) load(company.get_value()); }}});
        editor.company = company;
        for (const field of fields) {
            const parent = field.fieldname.includes('purchase') ? '.vat-purchase' : field.fieldname.includes('sales') && field.fieldname !== 'custom_enable_trading_sales_vat' ? '.vat-sales' : '.vat-trading';
            const control = frappe.ui.form.make_control({parent: wrapper.find(parent), render_input: true,
                df: {...field, label: __(field.label)}});
            if (field.options === 'Item Tax Template') {
                control.get_query = () => ({filters: {company: company.get_value(), disabled: 0}});
            }
            editor.controls[field.fieldname] = control;
        }
        async function apply(data) {
            editor.loading = true;
            editor.modified = data.modified;
            await company.set_value(data.company || '');
            await Promise.all(fields.map(async field => {
                const control = editor.controls[field.fieldname];
                control.df.read_only = !data.company || !data.can_write;
                control.refresh();
                await control.set_value(data.values[field.fieldname] ?? (field.fieldtype === 'Check' ? 0 : ''));
            }));
            save.prop('disabled', !data.company || !data.can_write);
            editor.loading = false;
        }
        async function load(selected) {
            const request = ++editor.request;
            save.prop('disabled', true);
            if (!selected && !editor.loading) {
                await apply({company: null, values: {}, can_write: false});
                return;
            }
            const response = await frappe.call({method: method + 'get_company_vat_settings', args: {company: selected || null}});
            if (request === editor.request) await apply(response.message);
        }
        save.on('click', async () => {
            save.prop('disabled', true);
            try {
                const values = Object.fromEntries(fields.map(field => [field.fieldname, editor.controls[field.fieldname].get_value()]));
                const response = await frappe.call({method: method + 'save_company_vat_settings',
                    args: {company: company.get_value(), values, modified: editor.modified}, freeze: true});
                await apply(response.message);
                frappe.show_alert({message: __("VAT settings saved"), indicator: 'green'});
            } finally {
                save.prop('disabled', editor.loading || !company.get_value());
            }
        });
        load().catch(() => { save.prop('disabled', true); });
    }
    frappe.ui.form.on('Retail Settings', {refresh: renderVATSettings});
})();
