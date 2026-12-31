const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require('node:path').join(__dirname, '../public/js/forms/purchase_invoice_item_panel.js'), 'utf8');
const method = source.slice(source.indexOf('\t\tcreateItem() {'), source.indexOf('\n\t\tclosePicker()'));
function fixture() {
 const calls = [];
 const frappe = {utils: {add_link_title(...args) {calls.push(['title', ...args]);}}, ui: {form: {
  make_quick_entry(doctype, callback) {calls.push(['popup', doctype]); this.saved = callback;}
 }}};
 const panel = {generation: 0, search: {get_label_value: () => 'New purchase item'},
  run: fn => fn(), add: choice => {calls.push(['load-details', choice.item_code]);}};
 panel.createItem = vm.runInNewContext(`({${method}}).createItem`, {frappe});
 return {panel, frappe, calls};
}
test('standalone panel opens Item Quick Entry and loads saved item details', () => {
 const {panel, frappe, calls} = fixture();
 assert.equal(panel.createItem(), false);
 assert.equal(frappe.route_options.name_field, 'New purchase item');
 assert.equal(frappe._from_link, null);
 frappe.ui.form.saved({name: 'I-NEW', item_name: 'New purchase item'});
 assert.deepEqual(calls, [['popup', 'Item'], ['title', 'Item', 'I-NEW', 'New purchase item'], ['load-details', 'I-NEW']]);
});
test('cancel does not add an item; clear or navigation ignores a late save', () => {
 const {panel, frappe, calls} = fixture();
 panel.createItem();
 assert.deepEqual(calls, [['popup', 'Item']]);
 panel.generation++;
 frappe.ui.form.saved({name: 'I-LATE'});
 assert.deepEqual(calls, [['popup', 'Item']]);
});
test('supports the full-form save callback document wrapper', () => {
 const {panel, frappe, calls} = fixture();
 panel.createItem();
 frappe.ui.form.saved({doc: {name: 'I-FULL', item_name: 'Full item'}});
 assert.deepEqual(calls.at(-1), ['load-details', 'I-FULL']);
});
