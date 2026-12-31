const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(__dirname + '/../public/js/forms/purchase_invoice_stock_defaults.js', 'utf8');
function fixture(values = {}, isNew = true) {
    const handlers = {}, calls = [];
    vm.runInNewContext(source, {window: {}, frappe: {ui: {form: {on(dt, events) {handlers[dt] = events;}}}}});
    const frm = {doc: {docstatus: 0, update_stock: 0, items: [], ...values}, is_new: () => isNew,
        async set_value(field, value) {calls.push([field, value]); this.doc[field] = value;}};
    return {frm, calls, parent: handlers['Purchase Invoice'], child: handlers['Purchase Invoice Item']};
}
for (const is_return of [0, 1]) {
    test(`standalone invoice defaults stock on (return=${is_return})`, async () => {
        const h = fixture({is_return}); await h.parent.onload(h.frm);
        assert.equal(h.frm.doc.update_stock, 1);
    });
    test(`receipt invoice defaults stock off (return=${is_return})`, async () => {
        const h = fixture({is_return, update_stock: 1, items: [{purchase_receipt: 'PR-1'}]});
        await h.parent.onload(h.frm); assert.equal(h.frm.doc.update_stock, 0);
    });
}
test('adding receipt links after opening the new invoice switches default off', async () => {
    const h = fixture(); await h.parent.onload(h.frm);
    h.frm.doc.items = [{purchase_receipt: 'PR-1'}, {item_code: 'OTHER'}];
    await h.child.purchase_receipt(h.frm); assert.equal(h.frm.doc.update_stock, 0);
    h.frm.doc.items = []; await h.child.items_remove(h.frm); assert.equal(h.frm.doc.update_stock, 1);
});
test('refresh catches mapped items without individual field events', async () => {
    const h = fixture(); await h.parent.onload(h.frm);
    h.frm.doc.items = [{purchase_receipt: 'PR-1'}];
    await h.parent.refresh(h.frm); assert.equal(h.frm.doc.update_stock, 0);
});
test('ordinary refresh preserves a manual checkbox selection', async () => {
    const h = fixture(); await h.parent.onload(h.frm); h.frm.doc.update_stock = 0;
    await h.parent.refresh(h.frm); await h.child.items_add(h.frm);
    assert.equal(h.frm.doc.update_stock, 0); assert.equal(h.calls.length, 1);
});
test('saved draft and submitted invoices retain their setting', async () => {
    for (const docstatus of [0, 1, 2]) {
        const h = fixture({docstatus, update_stock: 0}, false);
        await h.parent.onload(h.frm); await h.parent.refresh(h.frm);
        assert.equal(h.calls.length, 0); assert.equal(h.frm.doc.update_stock, 0);
    }
});
test('creating a return applies the receipt-aware default', async () => {
    const h = fixture(); await h.parent.onload(h.frm); h.frm.doc.update_stock = 0;
    h.frm.doc.is_return = 1; await h.parent.is_return(h.frm); assert.equal(h.frm.doc.update_stock, 1);
    h.frm.doc.items = [{purchase_receipt: 'PR-1'}]; h.frm.doc.return_against = 'PI-1';
    await h.parent.return_against(h.frm); assert.equal(h.frm.doc.update_stock, 0);
});
