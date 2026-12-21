/* Manual final-total rounding: synchronous arithmetic, no RPCs. */
(() => {
    const number = value => flt(value).toFixed(6);
    function basis(doc) {
        return JSON.stringify([
            ["company", "currency", "apply_discount_on"].map(k => doc[k] || ""),
            ["conversion_rate", "grand_total", "discount_amount", "additional_discount_percentage"].map(k => number(doc[k])),
            (doc.items || []).map(row => [row.item_code || "", row.uom || "",
                ...["qty", "rate", "conversion_factor", "net_amount", "discount_percentage", "discount_amount"].map(k => number(row[k]))]),
            (doc.taxes || []).map(row => [row.account_head || "", row.charge_type || "", row.category || "", row.add_deduct_tax || "",
                ...["rate", "tax_amount_after_discount_amount"].map(k => number(row[k]))]),
        ]);
    }
    function apply(frm) {
        const doc = frm.doc;
        if (!doc.custom_manual_rounding || doc.docstatus !== 0) return;
        if (doc.custom_manual_rounding_basis && doc.custom_manual_rounding_basis !== basis(doc)) {
            doc.disable_rounded_total = cint(doc.custom_manual_rounding_previous_disabled);
            doc.custom_manual_rounding = 0;
            frm.set_df_property("disable_rounded_total", "read_only", false);
            frm.cscript.set_rounded_total();
            doc.custom_manual_rounded_total = 0;
            doc.custom_manual_rounding_basis = "";
            frm.refresh_field(["custom_manual_rounding", "custom_manual_rounded_total", "disable_rounded_total"]);
            frm.dirty();
            frappe.show_alert({message: __("Invoice amounts changed. Enter Manual Rounded Total again."), indicator: "orange"});
            return;
        }
        const target = flt(doc.custom_manual_rounded_total, precision("rounded_total", doc));
        if (!doc.custom_manual_rounding_basis || target <= 0) return;
        doc.rounded_total = target;
        doc.rounding_adjustment = flt(target - doc.grand_total, precision("rounding_adjustment", doc));
        frm.cscript.set_in_company_currency(doc, ["rounding_adjustment", "rounded_total"]);
    }
    function protectInput(frm) {
        const control = frm.fields_dict.custom_manual_rounded_total;
        if (!control || control.__retail_preserve_typing) return;
        const native = control.refresh_input;
        control.refresh_input = function (...args) {
            const input = this.$input?.[0];
            // Currency controls commit on blur. A background totals refresh must
            // not replace uncommitted keystrokes with the older document value.
            const preserve = input && document.activeElement === input &&
                frm.doc.docstatus === 0 && frm.doc.custom_manual_rounding &&
                this.docname === frm.doc.name && this.value === frm.doc.custom_manual_rounded_total;
            const draft = preserve ? {text: input.value, start: input.selectionStart,
                end: input.selectionEnd, direction: input.selectionDirection} : null;
            const result = native.apply(this, args);
            if (draft && frm.doc.custom_manual_rounding && this.$input?.[0] === input &&
                document.activeElement === input && !input.disabled && !input.readOnly) {
                input.value = draft.text;
                input.setSelectionRange(draft.start, draft.end, draft.direction || "none");
            }
            return result;
        };
        // Layout.refresh otherwise selects all numeric text after refreshing
        // controls, which would replace the previous digits on the next key.
        const numericActive = frm.layout.is_numeric_field_active;
        frm.layout.is_numeric_field_active = function (...args) {
            if (frm.doc.docstatus === 0 && frm.doc.custom_manual_rounding &&
                document.activeElement === control.$input?.[0]) return false;
            return numericActive.apply(this, args);
        };
        control.__retail_preserve_typing = true;
    }
    function install(frm) {
        protectInput(frm);
        if (frm.cscript.__retail_manual_rounding) return;
        const native = frm.cscript.calculate_total_advance;
        if (!native) return;
        frm.cscript.calculate_total_advance = function (...args) {
            apply(frm);
            return native.apply(this, args);
        };
        frm.cscript.__retail_manual_rounding = true;
    }
    function update(frm) {
        if (frm.doc.docstatus !== 0) return;
        install(frm);
        // Restore native rounding first, then apply the manual final total.
        frm.cscript.set_rounded_total();
        frm.cscript.calculate_total_advance(false);
        frm.refresh_field(["custom_manual_rounding", "custom_manual_rounded_total",
            "rounded_total", "base_rounded_total", "rounding_adjustment", "base_rounding_adjustment",
            "outstanding_amount", "paid_amount", "base_paid_amount", "total_advance", "disable_rounded_total",
            "use_company_roundoff_cost_center"]);
    }
    frappe.ui.form.on("Purchase Invoice", {
        setup: install,
        refresh(frm) {
            install(frm);
            frm.set_df_property("disable_rounded_total", "read_only", !!frm.doc.custom_manual_rounding);
        },
        custom_manual_rounding(frm) {
            if (frm.doc.custom_manual_rounding) {
                if (frm.doc.is_return || frm.doc.company === frm.doc.represents_company) {
                    frm.doc.custom_manual_rounding = 0;
                    frm.refresh_field("custom_manual_rounding");
                    frappe.throw(__("Manual Round Off is supported on ordinary Purchase Invoices only."));
                }
                frm.doc.custom_manual_rounding_previous_disabled = cint(frm.doc.disable_rounded_total);
                frm.doc.disable_rounded_total = 0;
                frm.doc.use_company_roundoff_cost_center = 1;
            } else {
                frm.doc.disable_rounded_total = cint(frm.doc.custom_manual_rounding_previous_disabled);
                frm.doc.custom_manual_rounded_total = 0;
                frm.doc.custom_manual_rounding_basis = "";
            }
            frm.set_df_property("disable_rounded_total", "read_only", !!frm.doc.custom_manual_rounding);
            update(frm);
        },
        custom_manual_rounded_total(frm) {
            if (frm.doc.docstatus !== 0) return;
            frm.doc.custom_manual_rounding_basis = basis(frm.doc);
            update(frm);
        },
    });
})();
