const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
class PrintView {
    render_page() {}
    set_default_print_format() { this.fallback = true; }
}
const context = {
    frappe: {ui: {form: {PrintView}}, meta: {get_print_formats: dt => [
        `${dt} - A4`, `Purchase Return - ${dt} - A4`, 'Custom Layout'
    ]}},
    cint: n => Number(n) || 0,
};
vm.runInNewContext(fs.readFileSync('apps/retail/retail/public/js/printing/numbered_documents.js', 'utf8'), context);
for (const dt of ['Purchase Invoice', 'Purchase Receipt']) {
    const view = new PrintView();
    let selected = `${dt} - A4`;
    view.frm = {doc: {doctype: dt, is_return: 1}};
    view.print_format_selector = {val: function(value) {
        if (arguments.length) selected = value;
        return selected;
    }};
    view.set_default_print_format();
    assert.equal(selected, `Purchase Return - ${dt} - A4`);
    view.frm.doc.is_return = 0;
    view.set_default_print_format();
    assert.equal(selected, `${dt} - A4`);
    selected = 'Custom Layout';
    view.frm.doc.is_return = 1;
    view.set_default_print_format();
    assert.equal(selected, 'Custom Layout');
    assert.equal(view.fallback, true);
}
console.log('Purchase return automatic format selection: passed');
