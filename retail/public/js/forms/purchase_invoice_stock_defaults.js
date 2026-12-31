/* Show stock defaults while entering a new invoice, before server validation. */
(() => {
    if (window.__retail_pi_stock_defaults) return;
    window.__retail_pi_stock_defaults = true;
    const defaults = new WeakMap();

    function setDefault(frm) {
        if (!frm.is_new() || Number(frm.doc.docstatus) !== 0) return;
        const fromReceipt = (frm.doc.items || []).some(row => Boolean(row.purchase_receipt));
        const context = JSON.stringify([fromReceipt, Boolean(frm.doc.is_return), frm.doc.return_against || ""]);
        if (defaults.get(frm.doc) === context) return;
        defaults.set(frm.doc, context);
        return frm.set_value("update_stock", fromReceipt ? 0 : 1);
    }

    frappe.ui.form.on("Purchase Invoice", {
        onload: setDefault,
        refresh: setDefault,
        is_return: setDefault,
        return_against: setDefault,
    });
    frappe.ui.form.on("Purchase Invoice Item", {
        purchase_receipt: setDefault,
        items_add: setDefault,
        items_remove: setDefault,
    });
})();
