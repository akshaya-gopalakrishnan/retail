// Use the exact paginated PDF for the two numbered A4 document formats.
(() => {
    const proto = frappe.ui.form.PrintView.prototype;
    if (proto.__retail_numbered_documents) return;
    proto.__retail_numbered_documents = true;
    const render = proto.render_page;
    proto.render_page = function (method, printit = false) {
        const format = this.get_print_format();
        if (printit && method === '/printview?' && format.pdf_generator === 'retail-numbered'
            && ['Sales Invoice - A4', 'Delivery Note - A4', 'Purchase Order - A4', 'Purchase Invoice - A4', 'Purchase Receipt - A4', 'Purchase Return - Purchase Invoice - A4', 'Purchase Return - Purchase Receipt - A4'].includes(format.name)) {
            return render.call(this, '/api/method/frappe.utils.print_format.download_pdf?', false);
        }
        return render.call(this, method, printit);
    };
})();

// Select the matching return layout when entering print preview.
(() => {
    const proto = frappe.ui.form.PrintView.prototype;
    if (proto.__retail_purchase_return_print) return;
    proto.__retail_purchase_return_print = true;
    const set_default = proto.set_default_print_format;
    proto.set_default_print_format = function () {
        const doc = this.frm.doc;
        if (["Purchase Receipt", "Purchase Invoice"].includes(doc.doctype)) {
            const normal = `${doc.doctype} - A4`;
            const returns = `Purchase Return - ${doc.doctype} - A4`;
            const selected = this.print_format_selector.val();
            const formats = frappe.meta.get_print_formats(doc.doctype);
            const wanted = cint(doc.is_return) ? returns : normal;
            if ((!selected || selected === normal || selected === returns)
                && formats.includes(wanted)) {
                this.print_format_selector.val(wanted);
                return;
            }
        }
        return set_default.apply(this, arguments);
    };
})();
