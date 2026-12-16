const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");

const source = fs.readFileSync(
  path.join(__dirname, "../public/js/utils/scrollable_grid.js"),
  "utf8"
);
const piItemMeta = JSON.parse(
  fs.readFileSync(
    path.join(
      __dirname,
      "../../../erpnext/erpnext/accounts/doctype/purchase_invoice_item/purchase_invoice_item.json"
    ),
    "utf8"
  )
);
const piItemTemplate = fs.readFileSync(
  path.join(
    __dirname,
    "../../../erpnext/erpnext/templates/form_grid/item_grid.html"
  ),
  "utf8"
);
const nativeSource = fs
  .readFileSync(
    path.join(
      __dirname,
      "../../../frappe/frappe/public/js/frappe/form/grid.js"
    ),
    "utf8"
  )
  .replace(/^import .*;\n/gm, "")
  .replace("export default class Grid", "class Grid");

function fixture(settings = {}) {
  const handlers = {};
  const styles = {};
  const container = { setAttribute() {}, scrollLeft: 170 };
  class Query {
    constructor(element) {
      if (element) this[0] = element;
    }
    on() {
      return this;
    }
    addClass() {
      return this;
    }
    remove() {
      return this;
    }
    find(selector) {
      return new Query(
        selector === ".form-grid-container" ? container : undefined
      );
    }
    scrollLeft(value) {
      if (value === undefined) return this[0]?.scrollLeft || 0;
      if (this[0]) this[0].scrollLeft = value;
      return this;
    }
  }
  const $ = (element) => new Query(element);
  $.extend = Object.assign;
  const frappe = {
    ui: {
      form: {
        on: (doctype, events) => {
          handlers[doctype] = events;
        },
      },
    },
    utils: { debounce: (fn) => fn },
    meta: { docfield_map: {} },
    get_meta: () => piItemMeta,
    model: {
      layout_fields: ["Section Break", "Column Break"],
      user_settings: {
        "Purchase Invoice": settings,
        save: async (doctype, key, value) => {
          const current = frappe.model.user_settings[doctype] || {};
          return {
            message: { ...current, [key]: { ...current[key], ...value } },
          };
        },
      },
    },
    get_user_settings: (doctype, key) =>
      frappe.model.user_settings[doctype]?.[key] || {},
    throw: (message) => {
      throw new Error(message);
    },
  };
  const context = { frappe, $, __: (text) => text, setTimeout };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(`${nativeSource}\nglobalThis.NativeGrid = Grid;`, context);
  vm.runInContext(source, context);
  const frm = {
    doctype: "Purchase Invoice",
    wrapper: {},
    fields_dict: {},
    meta: { __form_grid_templates: { items: piItemTemplate } },
    get_perm: (level) => !level,
  };
  const fields = Array.from({ length: 16 }, (_, i) => ({
    fieldname: `field_${i}`,
    fieldtype: "Currency",
    in_list_view: 1,
    columns: 1,
    permlevel: 0,
    read_only: i === 15 ? 1 : 0,
  }));
  const grid = new context.NativeGrid({
    frm,
    df: { fieldname: "items", options: "Purchase Invoice Item" },
  });
  grid.doctype = "Purchase Invoice Item";
  grid.docfields = fields;
  grid.fields_map = Object.fromEntries(fields.map((df) => [df.fieldname, df]));
  grid.wrapper = new Query({
    style: {
      setProperty: (key, value) => {
        styles[key] = value;
      },
    },
  });
  grid.refreshes = 0;
  grid.setup_fields = function () {};
  grid.refresh = function () {
    this.refreshes++;
    this.setup_fields();
    this.setup_visible_columns();
    this.header_row = { grid: this, frm, render_selected_columns() {} };
    return "native-refresh-result";
  };
  grid.reset_grid = function () {
    this.visible_columns = [];
    this.refresh();
  };
  frm.fields_dict.items = { grid };
  return { context, handlers, frm, grid, fields, styles, container, frappe };
}

function names(grid) {
  return Array.from(grid.visible_columns, ([df]) => df.fieldname);
}

test("native search cells inherit their field column widths instead of the control width", () => {
  const f = fixture();
  const values = {};
  const classes = new Set();
  const cell = {
    dataset: {},
    style: { setProperty: (key, value) => { values[key] = value; } },
    classList: {
      contains: (name) => classes.has(name),
      toggle: (name, enabled) => enabled ? classes.add(name) : classes.delete(name),
    },
  };
  f.grid.header_search = {
    search_columns: { field_0: { 0: cell } },
    row: {
      children: () => ({
        each: (callback) => callback.call(cell),
        off() {},
      }),
    },
  };
  f.handlers["Purchase Invoice"].refresh(f.frm);
  assert.equal(cell.dataset.fieldname, "field_0");
  assert.equal(values["--retail-column-width"], `${f.grid.__retail_content_widths.field_0}px`);
  assert.notEqual(values["--retail-column-width"], "40px");
  assert.ok(classes.has("retail-grid-data-column"));
});

test("registered transaction grids remove the native width budget without a prototype patch", () => {
  const f = fixture();
  const native = f.context.NativeGrid.prototype.setup_visible_columns;
  f.grid.setup_visible_columns();
  assert.equal(f.grid.visible_columns.length, 10);
  assert.deepEqual(Object.keys(f.handlers), [
    "Purchase Order", "Purchase Invoice", "Purchase Receipt", "Material Request",
    "Stock Reconciliation", "Stock Entry", "Delivery Note", "Quotation",
    "Supplier Quotation", "Request for Quotation", "Sales Order",
    "Sales Invoice", "POS Invoice", "Promo Price", "Item",
  ]);
  f.handlers["Purchase Invoice"].refresh(f.frm);
  assert.equal(f.grid.visible_columns.length, 16);
  assert.equal(f.context.NativeGrid.prototype.setup_visible_columns, native);
  assert.equal(f.grid.refresh(), "native-refresh-result");
  assert.equal(f.container.scrollLeft, 170);
  assert.equal(parseInt(f.styles["--retail-grid-width"], 10),
    138 + Object.values(f.grid.__retail_content_widths).reduce((a, b) => a + b, 0));
});

test("hidden, permission-restricted and layout fields stay excluded; read-only metadata stays intact", () => {
  const f = fixture();
  f.fields[1].hidden = 1;
  f.fields[2].permlevel = 1;
  f.fields[3].fieldtype = "Section Break";
  f.handlers["Purchase Invoice"].refresh(f.frm);
  assert.equal(f.grid.visible_columns.length, 13);
  assert.ok(!names(f.grid).includes("field_1"));
  assert.ok(!names(f.grid).includes("field_2"));
  assert.ok(!names(f.grid).includes("field_3"));
  assert.equal(f.grid.visible_columns.at(-1)[0].read_only, 1);
});

test("saved selection uses current field restrictions and preserves field order and widths", () => {
  const f = fixture({
    RetailScrollableGrid: {
      items: [
        { fieldname: "field_15", columns: 3 },
        { fieldname: "field_2", columns: 2 },
        { fieldname: "field_4", columns: 1 },
        { fieldname: "removed", columns: 1 },
      ],
    },
  });
  f.fields[2].hidden = 1;
  f.handlers["Purchase Invoice"].refresh(f.frm);
  assert.deepEqual(names(f.grid), ["field_15", "field_4"]);
  assert.equal(f.grid.visible_columns[0][1], 3);
  assert.equal(
    f.fields[15].columns,
    1,
    "saved widths must not mutate global metadata"
  );
  assert.equal(f.grid.visible_columns[0][0].read_only, 1);
});

test("selector accepts totals over ten, rejects bad individual widths and empty selection", () => {
  const f = fixture();
  f.handlers["Purchase Invoice"].refresh(f.frm);
  const header = f.grid.header_row;
  header.selected_columns_for_grid = f.fields.map((df) => ({
    fieldname: df.fieldname,
    columns: 2,
  }));
  assert.doesNotThrow(() => header.validate_columns_width());
  for (const bad of [0, -1, 13, 1.5, "invalid"]) {
    header.selected_columns_for_grid = [{ columns: bad }];
    assert.throws(() => header.validate_columns_width(), /whole number/);
  }
  header.selected_columns_for_grid = [];
  assert.throws(() => header.validate_columns_width(), /at least one/);
});

test("saving and resetting are isolated from standard grid preferences and other tables", async () => {
  const legacy = {
    "Purchase Invoice Item": [{ fieldname: "field_0", columns: 1 }],
  };
  const f = fixture({
    GridView: legacy,
    RetailScrollableGrid: { taxes: [{ fieldname: "tax_amount", columns: 2 }] },
  });
  f.handlers["Purchase Invoice"].refresh(f.frm);
  assert.deepEqual(names(f.grid), ["field_0"]);
  f.grid.header_row.selected_columns_for_grid = f.fields.map((df) => ({
    fieldname: df.fieldname,
    columns: 1,
  }));
  await f.grid.header_row.update_user_settings_for_grid();
  assert.equal(f.grid.visible_columns.length, 16);
  assert.deepEqual(
    f.frappe.model.user_settings["Purchase Invoice"].GridView,
    legacy
  );
  assert.equal(
    f.frappe.model.user_settings["Purchase Invoice"].RetailScrollableGrid.taxes
      .length,
    1
  );
  await f.grid.header_row.reset_user_settings_for_grid();
  assert.equal(
    f.grid.visible_columns.length,
    16,
    "reset uses all default list-view fields"
  );
  assert.deepEqual(
    f.frappe.model.user_settings["Purchase Invoice"].GridView,
    legacy
  );
});

test("repeated form refresh is idempotent and other doctypes can be registered explicitly", () => {
  const f = fixture();
  f.handlers["Purchase Invoice"].refresh(f.frm);
  const refresh = f.grid.refresh;
  f.handlers["Purchase Invoice"].refresh(f.frm);
  assert.equal(f.grid.refresh, refresh);
  f.context.retail.scrollable_grid.register("Sales Invoice", "items");
  assert.ok(f.handlers["Sales Invoice"]);
});

test("dynamic visibility changes rebuild columns and debounced refresh still configures the header", () => {
  const f = fixture();
  f.fields[2].hidden = 1;
  f.handlers["Purchase Invoice"].refresh(f.frm);
  assert.ok(!names(f.grid).includes("field_2"));
  f.fields[2].hidden = 0;
  f.grid.grid_rows = [{}];
  f.grid.debounced_refresh();
  assert.ok(names(f.grid).includes("field_2"));
  assert.equal(f.grid.grid_rows.length, 0);
  f.grid.header_row.selected_columns_for_grid = f.fields.map((df) => ({
    fieldname: df.fieldname,
    columns: 2,
  }));
  assert.doesNotThrow(() => f.grid.header_row.validate_columns_width());
  f.fields[2].hidden = 1;
  f.grid.refresh();
  assert.ok(!names(f.grid).includes("field_2"));
});

test("noneditable template-rendered grids are still left to the native renderer", () => {
  const f = fixture();
  f.grid.meta = { ...piItemMeta, editable_grid: 0 };
  const refresh = f.grid.refresh;
  f.handlers["Purchase Invoice"].refresh(f.frm);
  assert.equal(f.grid.refresh, refresh);
  assert.equal(f.grid.__retail_scroll_options, undefined);
});

for (const doctype of ["Purchase Order", "Purchase Receipt", "Material Request",
  "Stock Reconciliation", "Stock Entry", "Delivery Note", "Quotation",
    "Supplier Quotation", "Request for Quotation", "Sales Order", "Sales Invoice", "POS Invoice"]) {
  test(`${doctype} registration enables the items grid`, () => {
    const f = fixture();
    f.frm.doctype = doctype;
    f.handlers[doctype].refresh(f.frm);
    assert.equal(f.grid.visible_columns.length, 16);
    assert.ok(f.grid.__retail_scroll_options);
  });
}

 test("content-fit widths follow headings and values with a cap for long text", () => {
  const f = fixture();
  f.fields[0].label = "Qty";
  f.fields[0].columns = 12;
  f.fields[1].label = "Description";
  f.handlers["Purchase Invoice"].refresh(f.frm);
  f.grid.grid_rows = [{doc: {field_0: 2, field_1: "A".repeat(200)}}];
  f.grid.refresh();
  assert.equal(f.grid.__retail_content_widths.field_0, 64);
  assert.equal(f.grid.__retail_content_widths.field_1, 320);
  f.grid.grid_rows = [{doc: {field_0: 123456789, field_1: "Short"}}];
  f.grid.refresh();
  assert.equal(f.grid.__retail_content_widths.field_0, 95);
  assert.equal(f.grid.__retail_content_widths.field_1, 117);
 });

test("packing columns honor saved order and widths", async () => {
  const f = fixture();
  f.frm.doctype = "Item";
  f.grid.df.fieldname = "custom_retail_packing_detail";
  f.frm.fields_dict.custom_retail_packing_detail = { grid: f.grid };
  f.handlers.Item.refresh(f.frm);
  assert.equal(f.grid.visible_columns.length, 16);
  f.grid.header_row.selected_columns_for_grid = [
    { fieldname: "field_4", columns: 6 },
    { fieldname: "field_0", columns: 2 },
  ];
  await f.grid.header_row.update_user_settings_for_grid();
  assert.deepEqual(names(f.grid), ["field_4", "field_0"]);
  assert.equal(f.grid.__retail_content_widths.field_4, 480);
  assert.equal(f.grid.__retail_content_widths.field_0, 160);
  assert.equal(f.fields[4].columns, 1);
  await f.grid.header_row.reset_user_settings_for_grid();
  assert.equal(f.grid.visible_columns.length, 16);
});

test("direct header drag saves reordered columns and edge drag saves widths", async () => {
  const f = fixture();
  const events = {};
  const handles = [];
  const cells = Array.from({length: 16}, (_, index) => index).map(index => ({
    dataset: { fieldname: `field_${index}` },
    addEventListener(name, callback) { this[name] = callback; },
    appendChild(handle) { handles.push(handle); },
    getBoundingClientRect() { return { width: f.grid.__retail_content_widths?.[`field_${index}`] || 160 }; },
  }));
  f.context.document = {
    createElement(type) {
      return type === "canvas" ? {getContext: () => null} : {
        addEventListener(name, callback) { this[name] = callback; },
      };
    },
    addEventListener(name, callback) { events[name] = callback; },
    removeEventListener(name) { delete events[name]; },
  };
  f.frappe.utils.is_rtl = () => false;
  const refresh = f.grid.refresh;
  f.grid.refresh = function () {
    const result = refresh.call(this);
    const children = { each() { return this; }, off() {} };
    this.header_row.row = {0: {children: cells, querySelectorAll: () => cells}, children: () => children};
    return result;
  };
  f.handlers["Purchase Invoice"].refresh(f.frm);
  const event = {preventDefault() {}, dataTransfer: {setData() {}}};
  cells[0].dragstart(event);
  cells[1].drop(event);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(names(f.grid).slice(0, 2), ["field_1", "field_0"]);
  handles[16].pointerdown({clientX: 100, preventDefault() {}, stopPropagation() {}});
  events.pointermove({clientX: 137});
  events.pointerup();
  await new Promise(resolve => setImmediate(resolve));
  const saved = f.frappe.model.user_settings["Purchase Invoice"].RetailScrollableGrid.items;
  assert.equal(saved.find(column => column.fieldname === "field_0").width_px, 117);
  assert.equal(events.pointermove, undefined);
});

test('purchase defaults render when both browser settings are empty', () => {
  for (const settings of [{}, {RetailScrollableGrid: {items: []}, GridView: {}}]) {
    const f = fixture(settings);
    const defaults = JSON.parse(fs.readFileSync(path.join(__dirname, '../user_grid_view_settings.json')));
    f.context.retail.purchase_grid_defaults = defaults;
    f.grid.docfields = piItemMeta.fields.map(df => ({...df}));
    f.grid.fields_map = Object.fromEntries(f.grid.docfields.map(df => [df.fieldname, df]));
    f.handlers['Purchase Invoice'].refresh(f.frm);
    assert.deepEqual(names(f.grid).slice(0, 2), ['item_code', 'item_name']);
    const uom = names(f.grid).indexOf('uom');
    assert.deepEqual(names(f.grid).slice(uom + 1, uom + 3), ['serial_no', 'batch_no']);
    assert.deepEqual(f.frappe.model.user_settings['Purchase Invoice'], settings);
  }
});

test('purchase fallback preserves an existing saved selection and pixel widths', () => {
  const selected = [{fieldname: 'field_2', columns: 3, width_px: 217}];
  for (const settings of [
    {RetailScrollableGrid: {items: selected}},
    {RetailScrollableGrid: {items: []}, GridView: {'Purchase Invoice Item': selected}},
  ]) {
    const f = fixture(settings);
    f.context.retail.purchase_grid_defaults = {'Purchase Invoice': {'Purchase Invoice Item': [{fieldname: 'field_0', columns: 1}]}};
    f.handlers['Purchase Invoice'].refresh(f.frm);
    assert.deepEqual(names(f.grid), ['field_2']);
    assert.equal(f.grid.visible_columns[0][0].width_px, 217);
  }
});

test('empty purchase settings keep Item Name and reveal batch/serial columns when stock updating is enabled', async () => {
  const f = fixture();
  f.context.retail.purchase_grid_defaults = JSON.parse(fs.readFileSync(path.join(__dirname, '../user_grid_view_settings.json')));
  f.grid.docfields = piItemMeta.fields.map(df => ({...df}));
  f.grid.fields_map = Object.fromEntries(f.grid.docfields.map(df => [df.fieldname, df]));
  f.grid.grid_rows = [];
  f.frm.doc = {items: [], update_stock: 0};
  f.frappe.db = {get_list: async () => [
    {name: 'tracked-batch', has_batch_no: 1, has_serial_no: 0},
    {name: 'tracked-serial', has_batch_no: 0, has_serial_no: 1},
  ]};
  f.handlers['Purchase Invoice'].refresh(f.frm);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/js/forms/purchase_stock_identity.js'), 'utf8'), f.context);
  await f.handlers['Purchase Invoice'].refresh(f.frm);
  assert.ok(names(f.grid).includes('item_name'));
  assert.ok(!names(f.grid).includes('serial_no'));
  assert.ok(!names(f.grid).includes('batch_no'));
  f.frm.doc.items = [{item_code: 'tracked-batch'}, {item_code: 'tracked-serial'}];
  await f.handlers['Purchase Invoice Item'].item_code(f.frm);
  assert.ok(!names(f.grid).includes('batch_no'));
  f.frm.doc.update_stock = 1;
  await f.handlers['Purchase Invoice'].update_stock(f.frm);
  assert.ok(names(f.grid).includes('item_name'));
  assert.ok(names(f.grid).includes('serial_no'));
  assert.ok(names(f.grid).includes('batch_no'));
});

test('Purchase Receipt uses shipped identity columns when browser layouts are empty', async () => {
  const f = fixture();
  const meta = JSON.parse(fs.readFileSync(path.join(__dirname, '../../../erpnext/erpnext/stock/doctype/purchase_receipt_item/purchase_receipt_item.json')));
  f.frm.doctype = 'Purchase Receipt';
  f.grid.doctype = 'Purchase Receipt Item';
  f.grid.df.options = 'Purchase Receipt Item';
  f.frm.doc = {items: []};
  f.grid.docfields = meta.fields.map(df => ({...df}));
  f.grid.fields_map = Object.fromEntries(f.grid.docfields.map(df => [df.fieldname, df]));
  f.grid.grid_rows = [];
  f.context.retail.purchase_grid_defaults = JSON.parse(fs.readFileSync(path.join(__dirname, '../user_grid_view_settings.json')));
  f.frappe.db = {get_list: async () => [{name: 'tracked-batch', has_batch_no: 1, has_serial_no: 0}]};
  f.handlers['Purchase Receipt'].refresh(f.frm);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/js/forms/purchase_stock_identity.js'), 'utf8'), f.context);
  await f.handlers['Purchase Receipt'].refresh(f.frm);
  assert.ok(names(f.grid).includes('item_name'));
  assert.ok(!names(f.grid).includes('batch_no'));
  f.frm.doc.items = [{item_code: 'tracked-batch'}];
  await f.handlers['Purchase Receipt Item'].item_code(f.frm);
  assert.ok(names(f.grid).includes('item_name'));
  assert.ok(names(f.grid).includes('batch_no'));
});

test('omitted tracking columns appear after UOM while saved purchase widths remain intact', async()=>{
 const columns=[{fieldname:'item_code',columns:2,width_px:101},{fieldname:'item_name',columns:2,width_px:106},
  {fieldname:'uom',columns:1,width_px:64},{fieldname:'qty',columns:1,width_px:142}];
 const settings={RetailScrollableGrid:{items:columns}};
 const f=fixture(settings);
 const before=JSON.stringify(settings);
 const meta=JSON.parse(fs.readFileSync(path.join(__dirname,'../../../erpnext/erpnext/accounts/doctype/purchase_invoice_item/purchase_invoice_item.json')));
 f.grid.docfields=meta.fields.map(df=>({...df}));
 f.grid.fields_map=Object.fromEntries(f.grid.docfields.map(df=>[df.fieldname,df]));
 f.grid.grid_rows=[];f.frm.doc={items:[],update_stock:1};
 f.frappe.db={get_list:async()=>[{name:'serial',has_serial_no:1,has_batch_no:0},{name:'batch',has_serial_no:0,has_batch_no:1}]};
 f.handlers['Purchase Invoice'].refresh(f.frm);
 vm.runInContext(fs.readFileSync(path.join(__dirname,'../public/js/forms/purchase_stock_identity.js'),'utf8'),f.context);
 await f.handlers['Purchase Invoice'].refresh(f.frm);
 assert.deepEqual(names(f.grid),['item_code','item_name','uom','qty']);
 f.frm.doc.items=[{item_code:'serial'},{item_code:'batch'}];
 await f.handlers['Purchase Invoice Item'].item_code(f.frm);
 assert.deepEqual(names(f.grid),['item_code','item_name','uom','serial_no','batch_no','qty']);
 assert.equal(f.grid.visible_columns[0][0].width_px,101);
 assert.equal(f.grid.visible_columns.at(-1)[0].width_px,142);
 assert.equal(JSON.stringify(settings),before);
 f.frm.doc.items=[];await f.handlers['Purchase Invoice Item'].items_remove(f.frm);
 assert.deepEqual(names(f.grid),['item_code','item_name','uom','qty']);
});


test('Barcode follows Item Name even when an existing layout omits both columns', () => {
  const selected = [{fieldname:'item_code',columns:3,width_px:210},{fieldname:'field_2',columns:1}];
  const f = fixture({RetailScrollableGrid:{items:selected}});
  Object.assign(f.grid.fields_map, {
    item_code:{fieldname:'item_code',fieldtype:'Link',options:'Item',in_list_view:1},
    item_name:{fieldname:'item_name',fieldtype:'Data'},
    custom_item_barcode:{fieldname:'custom_item_barcode',fieldtype:'Data',read_only:1},
  });
  f.handlers['Purchase Invoice'].refresh(f.frm);
  assert.deepEqual(names(f.grid), ['item_code','item_name','custom_item_barcode','field_2']);
  assert.equal(f.grid.visible_columns[0][0].width_px,210);
  assert.equal(f.grid.visible_columns[2][0].read_only,1);
});


test('native Item Name metadata without in_list_view remains visible before Barcode', () => {
  const f = fixture();
  f.grid.docfields = [
    {fieldname:'item_code',fieldtype:'Link',options:'Item',in_list_view:1},
    {fieldname:'item_name',fieldtype:'Data',in_list_view:0},
    {fieldname:'custom_item_barcode',fieldtype:'Data',in_list_view:1,read_only:1},
  ];
  f.grid.fields_map = Object.fromEntries(f.grid.docfields.map(df => [df.fieldname,df]));
  f.handlers['Purchase Invoice'].refresh(f.frm);
  assert.deepEqual(names(f.grid),['item_code','item_name','custom_item_barcode']);
  assert.equal(f.grid.fields_map.item_name.in_list_view,0);
});

test('Sales Invoice restores UOM directly after barcode in a saved layout',()=>{
 const f=fixture();f.frm.doctype='Sales Invoice';f.grid.doctype='Sales Invoice Item';
 const fields=[{fieldname:'item_code',fieldtype:'Link',options:'Item'},{fieldname:'item_name',fieldtype:'Data'},{fieldname:'custom_item_barcode',fieldtype:'Data'},{fieldname:'uom',fieldtype:'Link',options:'UOM',hidden:1},{fieldname:'qty',fieldtype:'Float'}].map(df=>({...df,in_list_view:1,columns:1}));
 f.grid.docfields=fields;f.grid.fields_map=Object.fromEntries(fields.map(df=>[df.fieldname,df]));
 f.frappe.model.user_settings['Sales Invoice']={RetailScrollableGrid:{items:[{fieldname:'item_code',columns:2},{fieldname:'qty',columns:3}]}};
 f.handlers['Sales Invoice'].refresh(f.frm);
 assert.deepEqual(names(f.grid),['item_code','item_name','custom_item_barcode','uom','qty']);
 assert.equal(f.grid.visible_columns.find(([df])=>df.fieldname==='qty')[0].columns,3);
});

test('Stock Reconciliation defaults show the stock-take columns in order',()=>{
 const f=fixture();
 const meta=JSON.parse(fs.readFileSync(path.join(__dirname,'../../../erpnext/erpnext/stock/doctype/stock_reconciliation_item/stock_reconciliation_item.json')));
 f.frm.doctype='Stock Reconciliation';
 f.grid.docfields=meta.fields.map(df=>({...df}));
 f.grid.fields_map=Object.fromEntries(f.grid.docfields.map(df=>[df.fieldname,df]));
 f.grid.fields_map.custom_item_barcode={fieldname:'custom_item_barcode',fieldtype:'Data',in_list_view:1,columns:2};
 f.handlers['Stock Reconciliation'].refresh(f.frm);
 assert.deepEqual(names(f.grid),['item_code','item_name','custom_item_barcode','warehouse','current_qty','valuation_rate','amount','qty','quantity_difference','current_amount','amount_difference','stock_uom','use_serial_batch_fields','serial_no','batch_no','add_serial_batch_bundle','serial_and_batch_bundle']);
 assert.equal(f.grid.fields_map.current_qty.read_only,1);
});

test('Stock Reconciliation exposes native tracking controls while preserving saved columns',()=>{
 const settings={RetailScrollableGrid:{items:[{fieldname:'item_code',columns:2,width_px:101},{fieldname:'item_name',columns:2},{fieldname:'stock_uom',columns:1},{fieldname:'qty',columns:1,width_px:142}]}};
 const f=fixture(settings);const before=JSON.stringify(settings);
 const meta=JSON.parse(fs.readFileSync(path.join(__dirname,'../../../erpnext/erpnext/stock/doctype/stock_reconciliation_item/stock_reconciliation_item.json')));
 f.frm.doctype='Stock Reconciliation';
 f.frappe.model.user_settings['Stock Reconciliation']=settings;
 f.grid.docfields=meta.fields.map(df=>({...df}));
 f.grid.fields_map=Object.fromEntries(f.grid.docfields.map(df=>[df.fieldname,df]));
 f.grid.fields_map.custom_item_barcode={fieldname:'custom_item_barcode',fieldtype:'Data',in_list_view:1,columns:2};
 f.handlers['Stock Reconciliation'].refresh(f.frm);
 const columns=names(f.grid);
 assert.equal(columns[columns.indexOf('item_name')+1],'custom_item_barcode');
 for(const field of ['use_serial_batch_fields','serial_no','batch_no','add_serial_batch_bundle','serial_and_batch_bundle'])assert.ok(columns.includes(field),field);
 assert.equal(f.grid.visible_columns[0][0].width_px,101);
 assert.equal(JSON.stringify(settings),before);
});

test("page changes restyle the visible row when off-page slots are holes", () => {
  const f = fixture();
  const widths = {};
  const cell = {
    dataset: { fieldname: "field_0" },
    style: { setProperty: (key, value) => { widths[key] = value; } },
    classList: { contains: () => false, toggle() {} },
  };
  const visible = {
    doc: { name: "row-51", field_0: 1 },
    row: {
      0: { children: [cell] },
      children: () => ({
        each(callback) { callback.call(cell); },
        off() {},
      }),
    },
  };
  const original = f.context.NativeGrid.prototype.render_result_rows;
  let rendered = 0;
  f.context.NativeGrid.prototype.render_result_rows = function () {
    rendered += 1;
    const rows = [];
    rows[50] = visible;
    this.grid_rows = rows;
    return "page-rendered";
  };
  try {
    f.handlers["Purchase Invoice"].refresh(f.frm);
    assert.equal(f.grid.render_result_rows(), "page-rendered");
    assert.equal(rendered, 1);
    assert.equal(widths["--retail-column-width"], `${f.grid.__retail_content_widths.field_0}px`);
    f.grid.wrapper.addClass = () => { throw new Error("style failed"); };
    assert.equal(f.grid.render_result_rows(), "page-rendered");
    assert.equal(rendered, 2);
  } finally {
    f.context.NativeGrid.prototype.render_result_rows = original;
  }
});
