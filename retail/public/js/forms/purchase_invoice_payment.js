/* Preview paid purchases locally; native ERPNext still validates/posts payment. */
(() => {
    const fields = ["paid_amount", "base_paid_amount", "outstanding_amount"];
    function ordinaryDraft(frm) {
        return frm.doc.docstatus === 0 && !frm.doc.is_return &&
            frm.doc.company !== frm.doc.represents_company;
    }
    function state(frm) {
        if (frm.__retail_paid_preview?.name !== frm.doc.name) {
            frm.__retail_paid_preview = {name: frm.doc.name, automatic: false};
        }
        return frm.__retail_paid_preview;
    }
    function requirements(frm) {
        if (!ordinaryDraft(frm)) return;
        frm.set_df_property("cash_bank_account", "reqd", !!cint(frm.doc.is_paid));
    }
    function sync(frm) {
        const doc = frm.doc;
        if (!ordinaryDraft(frm) || !cint(doc.is_paid) || !state(frm).automatic) return;
        // Outstanding is in the supplier account currency. Native calculation
        // has already deducted advances/write-off and the current payment.
        const sameCurrency = !doc.party_account_currency || doc.party_account_currency === doc.currency;
        const conversion = sameCurrency ? 1 : flt(doc.conversion_rate);
        if (!conversion) return;
        const paid = sameCurrency ? flt(doc.paid_amount) : flt(doc.base_paid_amount);
        doc.paid_amount = Math.max(0, flt((flt(doc.outstanding_amount) + paid) / conversion,
            precision("paid_amount", doc)));
        frm.cscript.set_in_company_currency(doc, ["paid_amount"]);
        frm.cscript.calculate_outstanding_amount(false);
        frm.refresh_field(fields);
    }
    function install(frm) {
        if (frm.cscript.__retail_paid_preview) return;
        const native = frm.cscript.calculate_total_advance;
        if (!native) return;
        // Manual rounding's wrapper runs first; this sees its final payable total.
        frm.cscript.calculate_total_advance = function (...args) {
            const result = native.apply(this, args);
            sync(frm);
            return result;
        };
        frm.cscript.__retail_paid_preview = true;
    }
    frappe.ui.form.on("Purchase Invoice", {
        setup: install,
        refresh(frm) {
            install(frm);
            requirements(frm);
        },
        is_paid(frm) {
            if (!ordinaryDraft(frm)) return;
            install(frm);
            state(frm).automatic = !!cint(frm.doc.is_paid);
            requirements(frm);
            if (frm.doc.is_paid && frm.doc.company) frm.cscript.calculate_total_advance(false);
        },
        paid_amount(frm) {
            // Programmatic autofill assigns fields directly, so this event means
            // the operator/API has explicitly chosen an amount (possibly partial).
            state(frm).automatic = false;
        },
    });
})();


// Retail Purchase Invoice header payment card.
(() => {
    function headerPayment(frm) {
        const anchor = frm.fields_dict.is_paid?.$wrapper;
        const controls = ["mode_of_payment", "cash_bank_account", "paid_amount"]
            .map(name => frm.fields_dict[name]);
        if (!anchor?.length || controls.some(control => !control?.$wrapper?.length)) return;
        // Group the existing native controls: values, account lookup and events
        // remain attached to the same inputs, with no duplicate payment editor.
        const column = anchor.closest(".form-column");
        if (controls.some(control => !control.$wrapper.closest(".form-column").is(column))) return;
        if (!document.getElementById("retail-pi-header-payment-style")) {
            $("<style>", {id: "retail-pi-header-payment-style"}).text(`
                .retail-pi-header-payment {
                    margin: 10px 0 12px; padding: 12px 14px 2px;
                    border: 1px solid var(--border-color, #dfe5ed); border-radius: 10px;
                    background: var(--card-bg, #fff); min-width: 0;
                }
                .retail-pi-header-payment-title {
                    margin-bottom: 10px; font-size: 12px; font-weight: 600;
                    color: var(--text-muted, #687585);
                }
                .retail-pi-header-payment > .frappe-control { margin-bottom: 10px; }
                .retail-pi-header-payment .control-label { font-size: 12px; }
                .retail-pi-header-payment .control-input { min-width: 0; }
                .retail-pi-header-payment [data-fieldname="paid_amount"] input {
                    font-weight: 600; background-color: var(--subtle-fg, #f5f7fa);
                }
                .retail-pi-header-payment .help-box:empty { display: none; }
            `).appendTo(document.head);
        }
        let group = column.find(".retail-pi-header-payment").first();
        if (!group.length) {
            group = $('<div class="retail-pi-header-payment"></div>').insertBefore(controls[0].$wrapper);
            $('<div class="retail-pi-header-payment-title"></div>').text(__("Payment Details")).appendTo(group);
            for (const control of controls) group.append(control.$wrapper);
        }
        group.toggle(!!cint(frm.doc.is_paid));
    }
    frappe.ui.form.on("Purchase Invoice", {refresh: headerPayment, is_paid: headerPayment});
})();
