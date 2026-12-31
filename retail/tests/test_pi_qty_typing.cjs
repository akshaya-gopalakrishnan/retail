const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../public/js/forms/purchase_invoice_item_panel.js'), 'utf8');
const scan = source.slice(source.indexOf('\t\tcaptureQtyScan(event) {'), source.indexOf('\n\t\tvatRowsSignature()'));
function fixture(doctype = "Purchase Invoice") {
 let now = 1000;
 const input = {value: '', selectionStart: 0, selectionEnd: 0,
  setSelectionRange(start, end) {this.selectionStart = start; this.selectionEnd = end;}};
 const context = {Date: {now: () => now}, setTimeout() {throw Error('Qty must not schedule a typing timer');}};
 const panel = {frm: {doc: {doctype}}, controls: {qty: {$input: [input]}},
  run(fn) {fn();}, add(value) {this.scanned = value;}};
 panel.captureQtyScan = vm.runInNewContext(`({${scan}}).captureQtyScan`, context);
 function key(key, delay = 10) {
  now += delay;
  const event = {target: input, key, preventDefault() {this.prevented = true;}, stopImmediatePropagation() {}};
  const captured = panel.captureQtyScan(event);
  if (!event.prevented && key.length === 1) {
   input.value = input.value.slice(0, input.selectionStart) + key + input.value.slice(input.selectionEnd);
   input.selectionStart += key.length; input.selectionEnd = input.selectionStart;
  }
  return captured;
 }
 return {panel, input, key};
}
test('PI quantity characters appear immediately, including decimals and pauses', () => {
 const {input, key} = fixture();
 for (const [char, delay, expected] of [['1', 10, '1'], ['2', 1000, '12'], ['.', 10, '12.'], ['0', 700, '12.0'], ['5', 10, '12.05']]) {
  assert.equal(key(char, delay), false);
  assert.equal(input.value, expected);
 }
 assert.equal(key('Enter', 1000), false);
 assert.equal(input.value, '12.05');
});
test('scanner terminator restores original quantity and adds scanned barcode', () => {
 const {panel, input, key} = fixture();
 input.value = '2.5'; input.selectionStart = 0; input.selectionEnd = 3;
 for (const char of '1234567890123') key(char);
 assert.equal(key('Enter'), true);
 assert.equal(input.value, '2.5');
 assert.equal(panel.scanned.barcode, '1234567890123');
});
test('PI qty removes native input debounce and commits on field exit', async () => {
 const start = source.indexOf('\t\t\t\tif (name === "qty" && ["Purchase Invoice", "Sales Invoice"].includes(frm.doc.doctype)) {');
 const end = source.indexOf('\n\t\t\t\tif (["batch_no", "serial_no"]', start);
 const handlers = new Map([['input', () => {throw Error('Native debounce still active');}]]);
 const commits = [];
 const control = {$input: {off(event) {handlers.delete(event);}, on(event, fn) {handlers.set(event, fn);}},
  get_input_value: () => '12.05', parse_validate_and_set_in_model(value) {commits.push(value);}};
 const panel = {};
 vm.runInNewContext(`(function() {${source.slice(start, end)}}).call(panel)`, {
  name: 'qty', frm: {doc: {doctype: 'Purchase Invoice'}}, control, panel, Promise, console,
 });
 handlers.get('input.piQtyTyping')();
 assert.equal(panel.qtyTyping, true);
 assert.equal(handlers.has('input'), false);
 assert.deepEqual(commits, []);
 handlers.get('blur.piQtyCommit')();
 assert.equal(panel.qtyTyping, false);
 assert.deepEqual(commits, ['12.05']);
});

test('SI quantity uses the same immediate, pause-preserving PI input and scanner observation', () => {
 const {input,key}=fixture('Sales Invoice');
 for(const [char,delay] of [['1',10],['2',1000],['.',10],['0',700],['5',10]])assert.equal(key(char,delay),false);
 assert.equal(input.value,'12.05');assert.equal(key('Enter',1000),false);assert.equal(input.value,'12.05');
});
