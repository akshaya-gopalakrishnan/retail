frappe.ui.form.on('Retail Expense Entry', {
    setup(frm) {
        frm.set_query('cost_center', () => ({filters: {company: frm.doc.company, is_group: 0, disabled: 0}}));
        frm.set_query('expense_head', 'items', () => ({filters: {company: frm.doc.company, disabled: 0}}));
        frm.set_query('tax_template', 'items', () => ({filters: {company: frm.doc.company, disabled: 0}}));
        frm.set_query('tax_account', 'items', () => ({filters: {company: frm.doc.company, is_group: 0, disabled: 0, root_type: ['in', ['Asset', 'Liability']], account_type: 'Tax'}}));
        frm.set_query('paid_from', 'payments', () => ({filters: {company: frm.doc.company, is_group: 0, disabled: 0, account_type: ['in', ['Cash', 'Bank']]}}));
        frm.set_query('mode_of_payment', 'payments', () => ({filters: {enabled: 1}}));
    },
    async onload(frm) {
        if (frm.is_new() && !frm.doc.company) {
            await frm.set_value('company', frappe.defaults.get_user_default('Company'));
        }
        if (frm.is_new() && frm.doc.company && !frm.doc.cost_center) await frm.trigger('company');
    },
    async company(frm) {
        if (!frm.doc.company) return;
        const company = frm.doc.company;
        const {message} = await frappe.db.get_value('Company', company, ['default_currency', 'cost_center']);
        if (message && frm.doc.company === company) {
            await frm.set_value('currency', message.default_currency);
            await frm.set_value('cost_center', message.cost_center);
        }
    },
    refresh(frm) {
        window.retail?.expenses?.present(frm);
        if (frm.doc.docstatus === 0) {
            if (frappe.model.can_create('Retail Expense Head')) {
                frm.add_custom_button(__('New Expense Head'), () => {
                    frappe.new_doc('Retail Expense Head', {company: frm.doc.company});
                });
            }
            frm.add_custom_button(__('Save & New'), async () => {
                await frm.save();
                frappe.new_doc('Retail Expense Entry', {company: frm.doc.company, cost_center: frm.doc.cost_center});
            });
        }
        if (frm.doc.docstatus === 1 && frm.doc.purchase_invoice) {
            const outstanding = frm.doc.__onload?.current_outstanding;
            if (outstanding != null) {
                frm.dashboard.add_indicator(__('Current Outstanding: {0}', [format_currency(outstanding, frm.doc.currency)]), outstanding > 0 ? 'orange' : 'green');
            }
            if (outstanding > 0) {
                frm.add_custom_button(__('Make Payment'), () => {
                    frappe.call({
                        method: 'erpnext.accounts.doctype.payment_entry.payment_entry.get_payment_entry',
                        args: {dt: 'Purchase Invoice', dn: frm.doc.purchase_invoice},
                        callback(r) {
                            if (r.message) {
                                const docs = frappe.model.sync(r.message);
                                frappe.set_route('Form', docs[0].doctype, docs[0].name);
                            }
                        }
                    });
                });
            }
            frm.add_custom_button(__('View Payments'), () => frappe.set_route('List', 'Payment Entry', {
                'Payment Entry Reference.reference_name': frm.doc.purchase_invoice
            }));
        }
    }
});

function retail_expense_totals(frm) {
    let net = 0, tax = 0;
    const precision = frappe.meta.get_field_precision(frm.fields_dict.grand_total.df, frm.doc);
    (frm.doc.items || []).forEach(row => {
        row.net_amount = flt(row.tax_inclusive ? flt(row.amount) / (1 + flt(row.tax_rate) / 100) : row.amount, precision);
        row.tax_amount = flt(row.tax_inclusive ? flt(row.amount) - row.net_amount : row.net_amount * flt(row.tax_rate) / 100, precision);
        row.total = flt(row.net_amount + row.tax_amount, precision);
        net += row.net_amount;
        tax += row.tax_amount;
    });
    const paid = flt((frm.doc.payments || []).reduce((sum, row) => sum + flt(row.amount), 0), precision);
    frm.set_value({net_total: flt(net, precision), tax_total: flt(tax, precision), grand_total: flt(net + tax, precision), total_paid: paid, outstanding: flt(net + tax - paid, precision)});
    frm.refresh_field('items');
}

async function retail_expense_default_vat(frm, cdt, cdn) {
    const row = locals[cdt][cdn];
    if (!row.tax_inclusive || row.tax_template || !frm.doc.company) return;
    const company = frm.doc.company;
    const {message} = await frappe.call({
        method: 'retail.retail_app.doctype.retail_expense_entry.retail_expense_entry.get_default_inclusive_tax',
        args: {company}
    });
    if (frm.doc.company === company && row.tax_inclusive && !row.tax_template) {
        await frappe.model.set_value(cdt, cdn, message);
    }
}

frappe.ui.form.on('Retail Expense Item', {
    async expense_head(frm, cdt, cdn) {
        const row = locals[cdt][cdn];
        if (!row.expense_head) return;
        const selected = row.expense_head;
        const {message} = await frappe.db.get_value('Retail Expense Head', selected, ['expense_head', 'expense_account', 'tax_account', 'tax_rate', 'tax_template']);
        if (row.expense_head === selected && message) {
            const {expense_head: title, ...defaults} = message;
            frappe.utils.add_link_title('Retail Expense Head', selected, title);
            await frappe.model.set_value(cdt, cdn, defaults);
            await retail_expense_default_vat(frm, cdt, cdn);
            retail_expense_totals(frm);
            const gridRow = frm.fields_dict.items.grid.grid_rows_by_docname[cdn];
            gridRow?.refresh_field('expense_head');
            await gridRow?.on_grid_fields_dict.expense_head?.set_link_title(selected);
        }
    },
    async tax_template(frm, cdt, cdn) {
        const row = locals[cdt][cdn];
        const selected = row.tax_template;
        if (!selected) {
            await frappe.model.set_value(cdt, cdn, {tax_rate: 0, tax_account: null});
        } else {
            const {message} = await frappe.call({
                method: 'retail.retail_app.doctype.retail_expense_entry.retail_expense_entry.get_tax_code',
                args: {name: selected, company: frm.doc.company}
            });
            if (row.tax_template === selected) await frappe.model.set_value(cdt, cdn, message);
        }
        retail_expense_totals(frm);
    },
    amount: retail_expense_totals,
    tax_rate: retail_expense_totals,
    async tax_inclusive(frm, cdt, cdn) {
        await retail_expense_default_vat(frm, cdt, cdn);
        retail_expense_totals(frm);
    },
    items_remove: retail_expense_totals
});

async function retail_expense_default_payment(frm, cdt, cdn) {
    const row = locals[cdt][cdn];
    // Default only an empty new payment; preserve every existing partial amount.
    if (!row.mode_of_payment || flt(row.amount)) return;
    const precision = frappe.meta.get_field_precision(frm.fields_dict.grand_total.df, frm.doc);
    const otherPayments = (frm.doc.payments || []).reduce((sum, payment) =>
        sum + (payment.name === row.name ? 0 : flt(payment.amount)), 0);
    const remaining = flt(flt(frm.doc.grand_total) - otherPayments, precision);
    if (remaining > 0) await frappe.model.set_value(cdt, cdn, 'amount', remaining);
}

frappe.ui.form.on('Retail Expense Payment', {
    async mode_of_payment(frm, cdt, cdn) {
        const row = locals[cdt][cdn];
        if (!row.mode_of_payment || !frm.doc.company) return;
        const selected = row.mode_of_payment;
        const company = frm.doc.company;
        await retail_expense_default_payment(frm, cdt, cdn);
        const {message} = await frappe.call({method: 'retail.retail_app.doctype.retail_expense_entry.retail_expense_entry.get_payment_account',
            args: {mode_of_payment: selected, company}});
        if (row.mode_of_payment === selected && frm.doc.company === company) {
            await frappe.model.set_value(cdt, cdn, 'paid_from', message?.account || null);
            await retail_expense_default_payment(frm, cdt, cdn);
        }
    },
    amount: retail_expense_totals,
    payments_remove: retail_expense_totals
});
