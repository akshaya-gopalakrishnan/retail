frappe.ui.form.on('Retail Expense Head', {
    async tax_template(frm) {
        const name = frm.doc.tax_template;
        if (!name) return frm.set_value({tax_account: null, tax_rate: 0});
        const {message} = await frappe.call({
            method: 'retail.retail_app.doctype.retail_expense_entry.retail_expense_entry.get_tax_code',
            args: {name, company: frm.doc.company}
        });
        if (name === frm.doc.tax_template) await frm.set_value(message);
    },
    setup(frm) {
        frm.set_query('tax_template', () => ({filters: {company: frm.doc.company, disabled: 0}}));
        frm.set_query('expense_account', () => ({filters: {company: frm.doc.company, root_type: 'Expense', is_group: 0, disabled: 0}}));
        frm.set_query('tax_account', () => ({filters: {company: frm.doc.company, root_type: ['in', ['Asset', 'Liability']], account_type: 'Tax', is_group: 0, disabled: 0}}));
    }
});
