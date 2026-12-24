(() => {
  var __defProp = Object.defineProperty;
  var __defProps = Object.defineProperties;
  var __getOwnPropDescs = Object.getOwnPropertyDescriptors;
  var __getOwnPropSymbols = Object.getOwnPropertySymbols;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __propIsEnum = Object.prototype.propertyIsEnumerable;
  var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
  var __spreadValues = (a, b) => {
    for (var prop in b || (b = {}))
      if (__hasOwnProp.call(b, prop))
        __defNormalProp(a, prop, b[prop]);
    if (__getOwnPropSymbols)
      for (var prop of __getOwnPropSymbols(b)) {
        if (__propIsEnum.call(b, prop))
          __defNormalProp(a, prop, b[prop]);
      }
    return a;
  };
  var __spreadProps = (a, b) => __defProps(a, __getOwnPropDescs(b));
  var __objRest = (source, exclude) => {
    var target = {};
    for (var prop in source)
      if (__hasOwnProp.call(source, prop) && exclude.indexOf(prop) < 0)
        target[prop] = source[prop];
    if (source != null && __getOwnPropSymbols)
      for (var prop of __getOwnPropSymbols(source)) {
        if (exclude.indexOf(prop) < 0 && __propIsEnum.call(source, prop))
          target[prop] = source[prop];
      }
    return target;
  };

  // ../retail/retail/public/js/utils/prevent_history_swipe.js
  (() => {
    if (window.retail_history_swipe_guard)
      return;
    window.retail_history_swipe_guard = true;
    document.addEventListener("wheel", (event) => {
      if (!event.cancelable || event.ctrlKey || event.defaultPrevented)
        return;
      if (Math.abs(event.deltaX) <= Math.abs(event.deltaY))
        return;
      for (const element of event.composedPath()) {
        if (!(element instanceof Element))
          continue;
        const style = getComputedStyle(element);
        if (!/^(auto|scroll|overlay)$/.test(style.overflowX))
          continue;
        const extent = element.scrollWidth - element.clientWidth;
        if (extent <= 1)
          continue;
        const minimum = style.direction === "rtl" ? -extent : 0;
        const maximum = style.direction === "rtl" ? 0 : extent;
        if (event.deltaX < 0 && element.scrollLeft > minimum + 1)
          return;
        if (event.deltaX > 0 && element.scrollLeft < maximum - 1)
          return;
      }
      event.preventDefault();
    }, { passive: false, capture: true });
  })();

  // ../retail/retail/public/js/forms/sales_document_design.js
  (() => {
    if (!document.getElementById("retail-sales-document-design")) {
      const style = document.createElement("style");
      style.id = "retail-sales-document-design";
      style.textContent = `
            .retail-sales-document-design .form-grid { border-radius: var(--border-radius-md); }
            .retail-sales-document-design .grid-heading-row { background: var(--control-bg); font-weight: 600; }
            .retail-sales-document-design .grid-body .data-row { min-height: 38px; }
            .retail-sales-document-design .grid-body .grid-row:nth-child(odd):not(.editable-row) .data-row { background: var(--subtle-fg); }
            .retail-sales-document-design .form-section .section-head { font-weight: 600; }
        `;
      document.head.appendChild(style);
    }
    for (const doctype of ["Sales Invoice", "Delivery Note"])
      frappe.ui.form.on(doctype, {
        refresh(frm) {
          frm.wrapper.classList.add("retail-sales-document-design");
        }
      });
  })();

  // ../retail/retail/public/js/forms/sales_invoice_scroll.js
  (() => {
    function snapshot(grid) {
      var _a;
      const nodes = /* @__PURE__ */ new Set();
      let node = (_a = grid.wrapper) == null ? void 0 : _a[0];
      if (!node)
        return [];
      node.querySelectorAll(".form-grid-container").forEach((element) => nodes.add(element));
      while (node) {
        nodes.add(node);
        node = node.parentElement;
      }
      if (document.scrollingElement)
        nodes.add(document.scrollingElement);
      return [...nodes].map((element) => ({ element, top: element.scrollTop, left: element.scrollLeft }));
    }
    function restore(positions) {
      for (const { element, top, left } of positions) {
        if (element.scrollTop !== top)
          element.scrollTop = top;
        if (element.scrollLeft !== left)
          element.scrollLeft = left;
      }
    }
    function install(frm) {
      var _a;
      const grid = (_a = frm.fields_dict.items) == null ? void 0 : _a.grid;
      if (!grid || grid.__retail_keep_position)
        return;
      grid.__retail_keep_position = true;
      const refresh = grid.refresh;
      grid.refresh = function(...args) {
        const positions = snapshot(this);
        try {
          return refresh.apply(this, args);
        } finally {
          restore(positions);
        }
      };
      const nativeFocus = grid.set_focus_on_row;
      grid.set_focus_on_row = function(idx) {
        if (!this.allow_on_grid_editing())
          return nativeFocus.call(this, idx);
        setTimeout(() => {
          const row = this.grid_rows[idx == null ? this.grid_rows.length - 1 : idx];
          if (!row)
            return;
          const positions = snapshot(this);
          row.toggle_editable_row(true);
          const input = row.row.find('input[type="Text"],textarea,select').filter(":visible:first")[0];
          input == null ? void 0 : input.focus({ preventScroll: true });
          restore(positions);
        }, 100);
      };
    }
    for (const doctype of ["Purchase Order", "Purchase Receipt", "Purchase Invoice", "Sales Invoice", "Delivery Note"]) {
      frappe.ui.form.on(doctype, { refresh: install });
    }
  })();

  // ../retail/retail/public/js/forms/sales_invoice_duplicates.js
  (() => {
    window.retail = window.retail || {};
    const protectedRow = (row) => [
      "sales_order",
      "delivery_note",
      "sales_invoice",
      "serial_no",
      "batch_no",
      "serial_and_batch_bundle",
      "custom_foc_parent"
    ].some((key) => row[key]);
    const same = (a, b) => a !== b && a.item_code === b.item_code && !protectedRow(a) && !protectedRow(b) && ["uom", "warehouse", "custom_packing_detail", "item_tax_template", "pricing_rules"].every((key) => (a[key] || "") === (b[key] || "")) && ["conversion_factor", "rate", "discount_percentage", "discount_amount"].every((key) => Number(a[key] || 0) === Number(b[key] || 0));
    const enabled = (frm) => frm.doc.doctype === "Sales Invoice" && Number(frm.doc.docstatus || 0) === 0 && !frm.doc.is_return;
    async function removeDuplicate(frm, row) {
      if (!row || !enabled(frm) || !frm.doc.items.includes(row))
        return;
      await frm.script_manager.trigger("before_items_remove", row.doctype, row.name);
      frappe.model.clear_doc(row.doctype, row.name);
      frm.doc.items = frm.doc.items.filter((item) => item !== row);
      frm.doc.items.forEach((item, i) => {
        item.idx = i + 1;
      });
      await frm.script_manager.trigger("items_remove", row.doctype, row.name);
      frm.dirty();
      frm.refresh_field("items");
    }
    function offer(frm, existing, duplicate = null, initialQty = 1, matches = (a, b) => a.item_code === b.item_code && ["uom", "warehouse", "custom_packing_detail"].every((key) => (a[key] || "") === (b[key] || ""))) {
      if (!enabled(frm) || frm.__retail_duplicate_dialog)
        return false;
      const valid = () => enabled(frm) && frm.doc.items.includes(existing) && (!duplicate || frm.doc.items.includes(duplicate) && matches(existing, duplicate));
      let accepted = false, applying = false;
      const duplicateCodes = /* @__PURE__ */ new Set([(duplicate == null ? void 0 : duplicate.item_code) || "", existing.item_code]);
      const dialog = new frappe.ui.Dialog({
        title: __("Already added"),
        fields: [
          { fieldtype: "HTML", fieldname: "notice", options: `<p>${frappe.utils.escape_html(existing.item_name || existing.item_code)} \u2014 ${__("Already added in row {0}. Enter a positive quantity to add or a negative quantity to subtract.", [existing.idx])}</p>` },
          { fieldtype: "Float", fieldname: "qty", label: __("Quantity change"), default: initialQty, reqd: 1 }
        ],
        primary_action_label: __("Update Quantity"),
        primary_action: async (values) => {
          const change = Number(values.qty);
          if (!Number.isFinite(change) || change === 0) {
            frappe.msgprint(__("Enter a positive quantity to add or a negative quantity to subtract."));
            return;
          }
          const nextQty = Number(existing.qty || 0) + change;
          if (!(nextQty > 0)) {
            frappe.msgprint(__("The resulting item quantity must be greater than zero."));
            return;
          }
          if (!valid()) {
            frappe.msgprint(__("The item or packing changed. Select the item again."));
            return;
          }
          dialog.disable_primary_action();
          try {
            applying = true;
            await removeDuplicate(frm, duplicate);
            await frappe.model.set_value(existing.doctype, existing.name, "qty", nextQty);
            accepted = true;
            frm.dirty();
            frm.refresh_field("items");
            dialog.hide();
          } finally {
            applying = false;
            dialog.enable_primary_action();
          }
        }
      });
      frm.__retail_duplicate_dialog = dialog;
      dialog.on_hide = () => {
        if (frm.__retail_duplicate_dialog === dialog)
          delete frm.__retail_duplicate_dialog;
        if (!accepted && !applying && duplicate && duplicateCodes.has(duplicate.item_code || "")) {
          dialog.__retail_cleanup = removeDuplicate(frm, duplicate).catch((error) => {
            frappe.msgprint(__("Could not remove the duplicate row. Please remove it from the Items table."));
            console.error(error);
          });
        }
      };
      dialog.show();
      return true;
    }
    function preflight(frm, row, choice) {
      if (!enabled(frm) || row && protectedRow(row))
        return false;
      const existing = frm.doc.items.find((other) => other !== row && !protectedRow(other) && other.item_code === choice.item_code && other.uom === choice.uom && (other.custom_packing_detail || "") === (choice.packing_id || "") && (!(row == null ? void 0 : row.warehouse) || other.warehouse === row.warehouse));
      if (!existing)
        return false;
      const originalCode = (row == null ? void 0 : row.item_code) || "";
      return offer(
        frm,
        existing,
        row,
        Number(row == null ? void 0 : row.qty) > 0 ? Number(row.qty) : 1,
        (original, added) => [originalCode || "", choice.item_code].includes(added.item_code || "") && original.item_code === choice.item_code && original.uom === choice.uom && (original.custom_packing_detail || "") === (choice.packing_id || "")
      );
    }
    function schedule(frm, row) {
      if (!enabled(frm) || !(row == null ? void 0 : row.item_code))
        return;
      const pending = frm.__retail_duplicate_checks || (frm.__retail_duplicate_checks = /* @__PURE__ */ new Map());
      clearTimeout(pending.get(row.name));
      pending.set(row.name, setTimeout(async () => {
        var _a;
        await frappe.after_ajax();
        if (!pending.has(row.name))
          return;
        if (((_a = frm.__retail_purchase_action) == null ? void 0 : _a.active) || row.__retail_vat_syncing || row.__retail_selecting_packing) {
          schedule(frm, row);
          return;
        }
        pending.delete(row.name);
        if (!enabled(frm) || !frm.doc.items.includes(row))
          return;
        const existing = frm.doc.items.find((other) => Number(other.idx) < Number(row.idx) && same(other, row));
        if (existing)
          offer(frm, existing, row, Number(row.qty) > 0 ? Number(row.qty) : 1);
      }, 200));
    }
    frappe.ui.form.on("Sales Invoice", { refresh(frm) {
      const manager = frm.script_manager;
      if (manager.__retail_duplicate_items)
        return;
      manager.__retail_duplicate_items = true;
      const trigger = manager.trigger;
      manager.trigger = function(event, cdt, cdn, ...args) {
        var _a;
        const entering = (_a = locals[cdt]) == null ? void 0 : _a[cdn];
        if (event === "item_code" && cdt === "Sales Invoice Item" && (entering == null ? void 0 : entering.item_code) && !entering.__retail_selecting_packing && !entering.item_name && preflight(frm, entering, { item_code: entering.item_code, uom: entering.uom, packing_id: entering.custom_packing_detail || "" })) {
          return Promise.resolve();
        }
        const result = trigger.call(this, event, cdt, cdn, ...args);
        if (cdt !== "Sales Invoice Item")
          return result;
        return Promise.resolve(result).then((value) => {
          var _a2, _b;
          const row = (_a2 = locals[cdt]) == null ? void 0 : _a2[cdn];
          if (event === "item_code" || ((_b = frm.__retail_duplicate_checks) == null ? void 0 : _b.has(cdn)) && ["uom", "barcode"].includes(event))
            schedule(frm, row);
          return value;
        });
      };
    } });
    window.retail.sales_invoice_duplicates = { same, offer, preflight };
  })();

  // ../retail/retail/public/js/forms/purchase_item_barcode.js
  (() => {
    window.retail = window.retail || {};
    if (window.retail.transaction_barcodes)
      return;
    window.retail.transaction_barcodes = true;
    const parents = [
      "Quotation",
      "Sales Order",
      "Sales Invoice",
      "POS Invoice",
      "Delivery Note",
      "Purchase Order",
      "Purchase Receipt",
      "Purchase Invoice",
      "Material Request",
      "Stock Entry",
      "Stock Reconciliation",
      "Supplier Quotation",
      "Request for Quotation"
    ];
    const signature = (row) => JSON.stringify([row.item_code, row.uom, row.barcode, row.custom_packing_detail, row.custom_item_barcode]);
    const resolved = /* @__PURE__ */ new WeakMap();
    window.retail.remember_transaction_barcode = (row) => resolved.set(row, signature(row));
    async function refresh(frm) {
      var _a, _b, _c, _d, _e;
      if (frm.doc.docstatus !== 0)
        return;
      const generation = frm.__retail_barcode_generation = (frm.__retail_barcode_generation || 0) + 1;
      const rows = (frm.doc.items || []).filter((row) => row.item_code && frappe.meta.has_field(row.doctype, "custom_item_barcode") && resolved.get(row) !== signature(row));
      if (!rows.length)
        return;
      const snapshots = new Map(rows.map((row) => [row.name, signature(row)]));
      const { message } = await frappe.call({
        method: "retail.transaction_barcodes.get_barcodes",
        args: { rows: rows.map((row) => ({
          name: row.name,
          item_code: row.item_code,
          uom: row.uom,
          barcode: row.barcode,
          custom_packing_detail: row.custom_packing_detail,
          custom_item_barcode: row.custom_item_barcode
        })) },
        no_spinner: true
      });
      if (generation !== frm.__retail_barcode_generation)
        return;
      const painted = [];
      for (const row of rows) {
        if (snapshots.get(row.name) !== signature(row) || !(row.name in (message || {})))
          continue;
        if (row.custom_item_barcode !== message[row.name]) {
          row.custom_item_barcode = message[row.name];
          painted.push(row);
        }
        resolved.set(row, signature(row));
      }
      const grid = (_b = (_a = frm.fields_dict) == null ? void 0 : _a.items) == null ? void 0 : _b.grid;
      for (const row of painted) {
        (_e = (_d = (_c = grid == null ? void 0 : grid.grid_rows_by_docname) == null ? void 0 : _c[row.name]) == null ? void 0 : _d.refresh_field) == null ? void 0 : _e.call(_d, "custom_item_barcode");
      }
    }
    function schedule(frm) {
      clearTimeout(frm.__retail_barcode_timer);
      frm.__retail_barcode_timer = setTimeout(() => {
        var _a;
        if ((_a = frm.__retail_purchase_action) == null ? void 0 : _a.active)
          return schedule(frm);
        return refresh(frm);
      }, 100);
    }
    window.retail.refresh_transaction_barcodes = schedule;
    for (const parent of parents) {
      frappe.ui.form.on(parent, { refresh: schedule });
      frappe.ui.form.on(parent, { setup(frm) {
        for (const table of frm.meta.fields.filter((df) => df.fieldtype === "Table")) {
          const child = table.options;
          const key = "__retail_barcode_" + child;
          if (window.retail[key] || !frappe.meta.has_field(child, "custom_item_barcode"))
            continue;
          window.retail[key] = true;
          frappe.ui.form.on(child, {
            item_code(frm2, cdt, cdn) {
              var _a;
              const row = (_a = locals[cdt]) == null ? void 0 : _a[cdn];
              if (row) {
                const choice = row.__retail_packing_choice;
                row.custom_packing_detail = (choice == null ? void 0 : choice.packing_id) || "";
                row.custom_item_barcode = (choice == null ? void 0 : choice.barcode) || "";
              }
              schedule(frm2);
            },
            uom: schedule,
            barcode: schedule
          });
        }
      } });
    }
  })();

  // ../retail/retail/public/js/forms/purchase_packing_search.js
  (() => {
    var _a, _b;
    window.retail = window.retail || {};
    if (window.retail.purchase_packing_search)
      return;
    const esc = (value) => frappe.utils.escape_html(String(value != null ? value : ""));
    const columns = (values) => `<span class="retail-packing-cells">${values.map((value) => `<span>${esc(value)}</span>`).join("")}</span>`;
    function standardOptions(control, args) {
      var _a2, _b2;
      const options = [];
      const formatted = control.df.filter_description || args.filters && control.get_filter_description(structuredClone(args.filters));
      const description = formatted && window.strip_html(formatted);
      if (description)
        options.push({
          value: "filters__link_option",
          label: description,
          html: `<span class="text-muted">${esc(description)}</span>`,
          action() {
          }
        });
      if (!control.df.only_select) {
        if (frappe.model.can_create("Item"))
          options.push({
            value: "create_new__link_option",
            label: __("Create a new {0}", [__("Item")]),
            action: control.new_doc
          });
        options.push(...((_b2 = (_a2 = frappe.ui.form.ControlLink).link_options) == null ? void 0 : _b2.call(_a2, control)) || []);
        if (locals.DocType)
          options.push({
            value: "advanced_search__link_option",
            label: __("Advanced Search"),
            action: control.open_advanced_search
          });
      }
      return options;
    }
    function bind(control, select, selling = false) {
      if (!(control == null ? void 0 : control.awesomplete))
        return;
      if (control.__retail_packing_search) {
        control.__retail_select_packing = select;
        return;
      }
      control.__retail_packing_search = true;
      control.__retail_select_packing = select;
      const awesome = control.awesomplete;
      const stockEnabled = () => {
        var _a2, _b2;
        return ((_b2 = (_a2 = control.frm) == null ? void 0 : _a2.doc) == null ? void 0 : _b2.doctype) === "Sales Invoice";
      };
      const warehouse = () => {
        var _a2, _b2, _c, _d, _e;
        return ((_a2 = control.doc) == null ? void 0 : _a2.warehouse) || ((_c = (_b2 = control.frm) == null ? void 0 : _b2.doc) == null ? void 0 : _c.set_warehouse) || ((_e = (_d = control.frm) == null ? void 0 : _d.doc) == null ? void 0 : _e.custom_van_warehouse) || "";
      };
      let stockVersion = 0;
      let stockCache = {}, stockContext = "";
      let stockWatch;
      async function loadStock(rows, version) {
        if (!stockEnabled())
          return;
        const wh = warehouse(), token = ++stockVersion;
        const context = `${control.$input.val()}
${wh}`;
        if (context !== stockContext) {
          stockCache = {};
          stockContext = context;
        }
        clearInterval(stockWatch);
        stockWatch = setInterval(() => {
          if (version !== request || !awesome.opened || !control.$input.is(":focus")) {
            clearInterval(stockWatch);
            return;
          }
          if (wh !== warehouse()) {
            $(awesome.ul).find("[data-retail-stock-index]").text("\u2026");
            void loadStock(rows, version);
          }
        }, 100);
        const cells = () => $(awesome.ul).find("[data-retail-stock-index]");
        const valid = () => version === request && token === stockVersion && wh === warehouse() && control.$input.is(":focus");
        if (!wh) {
          cells().text(__("Select warehouse"));
          return;
        }
        try {
          const codes = [...new Set(rows.map((row) => row.item_code))].filter((code) => !Object.hasOwn(stockCache, code));
          const message = __spreadValues({}, stockCache);
          for (let offset = 0; offset < codes.length; offset += 50) {
            const response = await frappe.call({
              method: "retail.domains.purchase.packing_search.stock_quantities",
              args: { item_codes: codes.slice(offset, offset + 50), warehouse: wh },
              no_spinner: true
            });
            if (!valid())
              return;
            Object.assign(message, response.message || {});
          }
          if (!valid())
            return;
          stockCache = message;
          cells().each(function() {
            const row = rows[Number(this.dataset.retailStockIndex)], qty = message[row.item_code];
            const factor = Number(row.conversion_factor);
            this.textContent = !Object.hasOwn(message, row.item_code) ? __("Unavailable") : qty == null ? "\u2014" : factor > 0 ? format_number(Number(qty) / factor, null, frappe.boot.sysdefaults.float_precision || 3) : __("Unavailable");
            this.title = qty == null ? __("No stock balance") : `${__("Warehouse stock in this row's UOM; snapshot, before reservations")}: ${wh}`;
          });
        } catch (error) {
          if (valid())
            cells().text(__("Unavailable"));
        }
      }
      $(awesome.ul).addClass("retail-packing-results");
      awesome.item = function(item, _value, index) {
        const result = this.get_item(item.value);
        const choice = result.packing;
        if (!choice)
          return $("<li role='option'>").html(result.html || esc(result.label || result.value)).get(0);
        const option = $("<li role='option'>").html(columns([
          choice.item_name,
          choice.packing_name || choice.item_name,
          choice.barcode,
          choice.packing_uom,
          choice.conversion_factor
        ])).attr("title", choice.item_code);
        if (stockEnabled()) {
          option.find(".retail-packing-cells").addClass("retail-packing-stock").append($("<span>").attr("data-retail-stock-index", index).text("\u2026"));
        }
        if (index === 0)
          $("<div class='retail-packing-heading'>").html(columns([
            __("Item Name"),
            __("Packing Name"),
            __("Barcode"),
            __("UOM"),
            __("UOM Factor")
          ])).on("mousedown click", (event) => {
            event.preventDefault();
            event.stopPropagation();
          }).prependTo(option);
        if (stockEnabled() && index === 0)
          option.find(".retail-packing-heading .retail-packing-cells").addClass("retail-packing-stock").append($("<span>").text(__("Stock Qty")));
        return option.get(0);
      };
      let request = 0;
      let timer;
      const pageSize = 20;
      async function loadPage(txt, args, version, existing = []) {
        var _a2, _b2;
        try {
          if (!existing.length) {
            stockCache = {};
            stockContext = "";
          }
          const { message } = await frappe.call({
            method: "retail.domains.purchase.packing_search.search",
            args: {
              txt,
              start: existing.length,
              page_length: pageSize + 1,
              filters: args.filters,
              query: args.query,
              reference_doctype: control.get_reference_doctype(),
              transaction_type: selling === null ? "all" : selling ? "selling" : "buying"
            },
            no_spinner: true
          });
          if (version !== request || !control.$input.is(":focus"))
            return;
          const rows = message || [];
          const allRows = existing.concat(rows.slice(0, pageSize));
          for (const packing of allRows)
            (_b2 = (_a2 = frappe.utils).add_link_title) == null ? void 0 : _b2.call(_a2, "Item", packing.item_code, packing.item_name);
          const choices = allRows.map((packing) => ({
            value: JSON.stringify([packing.item_code, packing.packing_id]),
            label: packing.item_name,
            packing
          }));
          if (rows.length > pageSize)
            choices.push({
              value: "load_more__retail_packing",
              label: __("Load more results"),
              action() {
                const next = ++request;
                control.$input.trigger("focus");
                loadPage(txt, args, next, allRows);
              }
            });
          choices.push(...standardOptions(control, args));
          awesome.maxItems = choices.length;
          awesome.list = choices;
          void loadStock(allRows, version);
        } catch (error) {
          if (version === request)
            awesome.close();
          console.error(error);
        }
      }
      const onPackingKeydown = (event) => {
        if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.isComposing)
          return;
        if (!["Enter", "Tab"].includes(event.key))
          return;
        if (!awesome.opened) {
          const row = control.doc;
          const incomplete = ["Purchase Invoice Item", "Purchase Receipt Item", "Purchase Order Item"].includes(row == null ? void 0 : row.doctype) && row.item_code && (!row.item_name || !row.uom);
          const retry = control.__retail_failed_packing_choice || (incomplete ? {
            item_code: row.item_code,
            uom: row.uom,
            barcode: row.custom_item_barcode || row.barcode
          } : null);
          if (event.key !== "Enter" || !retry)
            return;
          event.preventDefault();
          event.stopImmediatePropagation();
          selectPacking(retry);
          return true;
        }
        if (!awesome.selected && event.key === "Enter") {
          const first = awesome._list.findIndex((result) => result.packing);
          if (first >= 0)
            awesome.goto(first);
        }
        if (!awesome.selected)
          return;
        event.preventDefault();
        event.stopImmediatePropagation();
        awesome.select(void 0, void 0, event);
        return true;
      };
      control.$input[0].__retail_packing_keydown = onPackingKeydown;
      control.$input[0].addEventListener("keydown", onPackingKeydown, true);
      control.$input.off("input").on("input.retailPacking", () => {
        clearTimeout(timer);
        const version = ++request;
        const txt = control.$input.val();
        awesome.close();
        awesome.list = [];
        timer = setTimeout(() => {
          const args = {};
          control.set_custom_query(args);
          loadPage(txt, args, version);
        }, 200);
      });
      control.$input.off("awesomplete-select").on("awesomplete-select.retailPacking", (event) => {
        var _a2;
        const result = awesome.get_item(event.originalEvent.text.value);
        const choice = result == null ? void 0 : result.packing;
        event.preventDefault();
        if (control.__retail_packing_busy)
          return;
        ++request;
        clearTimeout(timer);
        awesome.close();
        if (!choice) {
          (_a2 = result == null ? void 0 : result.action) == null ? void 0 : _a2.call(control);
          return;
        }
        selectPacking(choice);
      });
      function selectPacking(choice) {
        if (control.__retail_packing_busy)
          return;
        control.set_input(choice.item_code);
        control.__retail_packing_busy = true;
        control.__retail_packing_selection = Promise.resolve().then(() => control.__retail_select_packing(choice)).then(() => {
          delete control.__retail_failed_packing_choice;
        }).catch((error) => {
          var _a2;
          control.__retail_failed_packing_choice = choice;
          control.set_input(((_a2 = control.get_model_value) == null ? void 0 : _a2.call(control)) || "");
          console.error(error);
          frappe.msgprint({
            title: __("Could not load Item"),
            indicator: "red",
            message: __("The Item details could not be loaded. Check the error above, then press Enter in the Item field to retry.")
          });
        }).finally(() => {
          control.__retail_packing_busy = false;
        });
      }
    }
    const selector = (_a = frappe.ui.form.LinkSelector) == null ? void 0 : _a.prototype;
    if (selector && !selector.__retail_packing_search) {
      selector.__retail_packing_search = true;
      const nativeSearch = selector.search;
      selector.search = async function() {
        var _a2, _b2, _c, _d, _e, _f, _g, _h;
        if (this.doctype !== "Item")
          return nativeSearch.call(this);
        clearTimeout(this.__retail_search_timer);
        if (!this.__retail_live_search) {
          this.__retail_live_search = true;
          const field = this.dialog.fields_dict.txt;
          field.df.label = __("Search Item");
          field.refresh();
          field.$input.attr("placeholder", __("Type item name, packing name or barcode"));
          field.$input.on("input.retailPackingSelector", () => {
            clearTimeout(this.__retail_search_timer);
            this.__retail_request = (this.__retail_request || 0) + 1;
            this.start = 0;
            this.dialog.fields_dict.results.$wrapper.empty();
            this.dialog.fields_dict.more.$wrapper.hide();
            this.__retail_search_timer = setTimeout(() => this.search(), 200);
          });
          this.dialog.$wrapper.on("hidden.bs.modal.retailPackingSelector", () => {
            clearTimeout(this.__retail_search_timer);
            this.__retail_request = (this.__retail_request || 0) + 1;
          });
        }
        const args = {};
        (_b2 = (_a2 = this.target).set_custom_query) == null ? void 0 : _b2.call(_a2, args);
        if (this.target.is_grid) {
          const query = (_d = (_c = this.target.fieldinfo) == null ? void 0 : _c[this.fieldname]) == null ? void 0 : _d.get_query;
          Object.assign(args, typeof query === "function" ? query(this.target.frm.doc) : query);
        }
        const parent = ((_f = (_e = this.target.frm) == null ? void 0 : _e.doc) == null ? void 0 : _f.doctype) || ((_h = (_g = this.target).get_reference_doctype) == null ? void 0 : _h.call(_g)) || "";
        const version = this.__retail_request = (this.__retail_request || 0) + 1;
        const start = this.start;
        const { message = [] } = await frappe.call({
          method: "retail.domains.purchase.packing_search.search",
          args: {
            txt: this.dialog.get_value("txt"),
            start,
            page_length: this.page_length,
            filters: args.filters,
            query: args.query,
            reference_doctype: parent,
            transaction_type: /^(Sales|Delivery|Quotation|POS)/.test(parent) ? "selling" : /^(Purchase|Supplier)/.test(parent) ? "buying" : "all"
          },
          btn: this.dialog.get_primary_btn()
        });
        if (version !== this.__retail_request)
          return;
        this.dialog.$wrapper.find(".modal-dialog").css("max-width", "900px");
        const wrapper = this.dialog.fields_dict.results.$wrapper;
        if (!start) {
          wrapper.empty();
          $("<div class='retail-packing-heading'>").html(columns([
            __("Item Name"),
            __("Packing Name"),
            __("Barcode"),
            __("UOM"),
            __("UOM Factor")
          ])).appendTo(wrapper);
        }
        for (const choice of message) {
          $("<button type='button' class='btn btn-default'>").css({ display: "block", width: "100%", textAlign: "left", marginBottom: "4px" }).attr("title", choice.item_code).html(columns([
            choice.item_name,
            choice.packing_name || choice.item_name,
            choice.barcode,
            choice.packing_uom,
            choice.conversion_factor
          ])).appendTo(wrapper).on("click", async () => {
            if (this.target.is_grid) {
              const frm = this.target.frm;
              if ((frm == null ? void 0 : frm.doc.doctype) === "Sales Invoice") {
                const existing = (frm.doc[this.target.df.fieldname] || []).find((row) => {
                  var _a3;
                  return row[this.fieldname] === choice.item_code && row.uom === choice.uom && (row.custom_packing_detail || "") === (choice.packing_id || "") && ((_a3 = window.retail.sales_invoice_duplicates) == null ? void 0 : _a3.same(row, __spreadValues({}, row)));
                });
                if (existing && window.retail.sales_invoice_duplicates.offer(frm, existing))
                  return;
              }
              const add = async (qty) => {
                var _a3, _b3;
                const grid = this.target;
                const row = (grid.frm.doc[grid.df.fieldname] || []).find((row2) => row2[this.fieldname] === choice.item_code && row2.uom === choice.uom && (row2.custom_packing_detail || "") === (choice.packing_id || "")) || grid.add_new_row();
                const seed = !row[this.fieldname] && grid.frm.doc.doctype === "Sales Invoice" && !grid.frm.doc.is_internal_customer && !grid.frm.doc.is_return;
                if (seed) {
                  Object.assign(row, {
                    uom: choice.uom,
                    barcode: choice.barcode || "",
                    custom_item_barcode: choice.barcode || "",
                    custom_packing_detail: choice.packing_id || ""
                  });
                  row.__retail_selecting_packing = true;
                  row.__retail_packing_choice = choice;
                }
                try {
                  if (!row[this.fieldname]) {
                    row.uom = choice.uom;
                    await frappe.model.set_value(row.doctype, row.name, this.fieldname, choice.item_code);
                  }
                  if (seed)
                    row.barcode = choice.barcode || "";
                  await this.apply_packing_choice(row, choice);
                } finally {
                  if (seed) {
                    delete row.__retail_selecting_packing;
                    delete row.__retail_packing_choice;
                  }
                }
                if (this.qty_fieldname)
                  await frappe.model.set_value(row.doctype, row.name, this.qty_fieldname, qty);
                (_b3 = (_a3 = window.retail).remember_transaction_barcode) == null ? void 0 : _b3.call(_a3, row);
                grid.refresh();
              };
              if (this.qty_fieldname && (frm == null ? void 0 : frm.doc.doctype) === "Sales Invoice") {
                if (this.__retail_qty_dialog || this.__retail_adding)
                  return;
                const dialog = new frappe.ui.Dialog({
                  title: __("Set Quantity"),
                  fields: [{ fieldname: "qty", fieldtype: "Float", label: __("Qty"), default: 1, reqd: 1 }],
                  primary_action_label: __("Set Quantity"),
                  primary_action: (values) => {
                    if (this.__retail_adding)
                      return;
                    this.__retail_adding = true;
                    dialog.disable_primary_action();
                    dialog.$wrapper.one("hidden.bs.modal.retailPackingAdd", () => {
                      Promise.resolve().then(() => add(values.qty)).catch((error) => {
                        console.error(error);
                        frappe.msgprint(__("Could not finish adding the item. Check the Items table before trying again."));
                      }).finally(() => {
                        this.__retail_adding = false;
                      });
                    });
                    dialog.hide();
                  }
                });
                this.__retail_qty_dialog = dialog;
                dialog.on_hide = () => {
                  delete this.__retail_qty_dialog;
                };
                dialog.show();
              } else if (this.qty_fieldname)
                frappe.prompt(
                  { fieldname: "qty", fieldtype: "Float", label: __("Qty"), default: 1, reqd: 1 },
                  (data) => add(data.qty),
                  __("Set Quantity"),
                  __("Set Quantity")
                );
              else
                await add(1);
            } else {
              if (this.target.__retail_select_packing)
                await this.target.__retail_select_packing(choice);
              else {
                await this.target.set_value(choice.item_code);
                if (this.target.doc)
                  await this.apply_packing_choice(this.target.doc, choice);
              }
              this.dialog.hide();
            }
          });
        }
        if (!message.length && !start) {
          $("<p class='text-muted'>").text(__("No Results")).appendTo(wrapper);
          if (frappe.model.can_create("Item"))
            $("<button type='button' class='btn btn-default btn-sm'>").text(__("Create a new {0}", [__("Item")])).appendTo(wrapper).on("click", () => frappe.new_doc("Item"));
        }
        this.dialog.fields_dict.more.$wrapper.toggle(message.length >= this.page_length);
      };
      selector.apply_packing_choice = async function(row, choice) {
        for (const [field, value] of Object.entries({
          uom: choice.uom,
          barcode: choice.barcode || "",
          custom_item_barcode: choice.barcode || "",
          custom_packing_detail: choice.packing_id || ""
        })) {
          if (frappe.meta.has_field(row.doctype, field))
            await frappe.model.set_value(row.doctype, row.name, field, value);
        }
      };
    }
    function installScanner(frm) {
      var _a2;
      const scanner = (_a2 = frm.cscript) == null ? void 0 : _a2.barcode_scanner;
      if (!scanner || scanner.__retail_packing_input)
        return;
      scanner.__retail_packing_input = true;
      const pending = /* @__PURE__ */ new Map();
      const update = scanner.update_table;
      const setBarcode = scanner.set_barcode;
      const enabled = () => frm.doc.docstatus === 0 && !frm.doc.is_return && !frm.doc.is_internal_supplier;
      scanner.update_table = async function(data, ...args) {
        if (!enabled() || !(data == null ? void 0 : data.barcode) || !data.item_code || !data.uom)
          return update.call(this, data, ...args);
        const key = data.barcode;
        let entry = pending.get(key);
        if (!entry) {
          entry = __spreadProps(__spreadValues({}, data), { count: 0 });
          pending.set(key, entry);
        }
        entry.count++;
        try {
          return await update.call(this, data, ...args);
        } finally {
          if (--entry.count === 0)
            pending.delete(key);
        }
      };
      scanner.set_barcode = async function(row, barcode, ...args) {
        const data = pending.get(barcode);
        if (!enabled() || !data)
          return setBarcode.call(this, row, barcode, ...args);
        const previousUom = row.uom;
        if (!row.item_code)
          row.uom = data.uom;
        try {
          return await setBarcode.call(this, row, barcode, ...args);
        } catch (error) {
          if (!row.item_code)
            row.uom = previousUom;
          throw error;
        }
      };
    }
    window.retail.purchase_packing_search = { bind, installScanner };
    const makeControl = frappe.ui.form.make_control;
    if (makeControl)
      frappe.ui.form.make_control = function(options) {
        var _a2, _b2, _c;
        const grid = options.grid || ((_a2 = options.layout) == null ? void 0 : _a2.grid);
        const code = (_b2 = grid == null ? void 0 : grid.fields_map) == null ? void 0 : _b2.item_code;
        if (options.df.fieldname !== "item_name" || options.df.fieldtype !== "Data" || options.df.read_only || (code == null ? void 0 : code.options) !== "Item" || code.fieldtype !== "Link") {
          return makeControl.call(this, options);
        }
        const field = makeControl.call(this, __spreadProps(__spreadValues({}, options), {
          df: __spreadProps(__spreadValues({}, code), { label: options.df.label, formatter: void 0 }),
          value: (_c = options.doc) == null ? void 0 : _c.item_code
        }));
        field.get_query = (...args) => {
          const query = grid.get_field("item_code").get_query;
          return typeof query === "function" ? query(...args) : query;
        };
        field.is_title_link = () => true;
        return field;
      };
    const link = (_b = frappe.ui.form.ControlLink) == null ? void 0 : _b.prototype;
    if (link) {
      const setup = link.setup_awesomeplete;
      link.setup_awesomeplete = function(...args) {
        const result = setup.apply(this, args);
        if (this.df.fieldtype !== "Link" || this.df.options !== "Item")
          return result;
        this.$input.off("input");
        this.$input.on("focus.retailSitePacking", () => {
          var _a2, _b2, _c;
          if (this.get_options() !== "Item" || this.__retail_packing_search)
            return;
          const control = this;
          const row = control.doc || (control.doctype && control.docname ? (_a2 = locals[control.doctype]) == null ? void 0 : _a2[control.docname] : null);
          const parent = ((_c = (_b2 = control.frm) == null ? void 0 : _b2.doc) == null ? void 0 : _c.doctype) || control.get_reference_doctype() || "";
          const mode = /^(Sales|Delivery|Quotation|POS)/.test(parent) ? true : /^(Purchase|Supplier)/.test(parent) ? false : null;
          bind(control, async (choice) => {
            const has = (field) => row && frappe.meta.has_field(row.doctype, field);
            const previous = row && { uom: row.uom };
            const seed = has("uom") && !row[control.df.fieldname];
            if (seed)
              row.uom = choice.uom;
            try {
              await control.set_value(choice.item_code);
            } catch (error) {
              if (seed && !row[control.df.fieldname])
                Object.assign(row, previous);
              throw error;
            }
            for (const [field, value] of Object.entries({
              uom: choice.uom,
              barcode: choice.barcode || "",
              custom_item_barcode: choice.barcode || "",
              custom_packing_detail: choice.packing_id || ""
            })) {
              if (has(field) && field !== control.df.fieldname) {
                await frappe.model.set_value(row.doctype, row.name, field, value);
              }
            }
          }, mode);
          this.$input.trigger("input");
        });
        return result;
      };
    }
    const purchaseParents = ["Purchase Receipt", "Purchase Invoice", "Purchase Order"];
    const detailSkip = /* @__PURE__ */ new Set(["name", "idx", "doctype", "parent", "parentfield", "parenttype", "owner", "creation", "modified", "docstatus"]);
    function lineEligible(frm) {
      var _a2;
      return purchaseParents.includes((_a2 = frm == null ? void 0 : frm.doc) == null ? void 0 : _a2.doctype) && Number(frm.doc.docstatus || 0) === 0 && !frm.doc.is_return && !frm.doc.is_internal_supplier;
    }
    function lineCandidates(frm, scan) {
      const uom = scan == null ? void 0 : scan.uom;
      if (!(scan == null ? void 0 : scan.item_code) || !uom)
        return [];
      return (frm.doc.items || []).filter((row) => row.item_code === scan.item_code && row.uom === uom && !row.custom_foc_parent && !row.serial_and_batch_bundle && !flt(row.rejected_qty) && (frm.doc.doctype === "Quotation" || (row.warehouse || "") === (frm.doc.set_warehouse || "")) && (!scan.batch_no || !row.batch_no || row.batch_no === scan.batch_no));
    }
    function lineMatch(frm, scan) {
      const rows = lineCandidates(frm, scan);
      return rows.length === 1 ? rows[0] : null;
    }
    function blankRow(frm) {
      return (frm.doc.items || []).find((row) => !row.item_code && !row.custom_foc_parent) || null;
    }
    function money(value) {
      return flt(value, 2);
    }
    function applyVatDisplay(row, vatRate) {
      if (!frappe.meta.has_field(row.doctype, "custom_rate_including_vat"))
        return;
      const rate = flt(row.rate);
      const qty = flt(row.qty);
      const inclusive = money(rate * (1 + flt(vatRate) / 100));
      row.custom_rate_including_vat = inclusive;
      if (frappe.meta.has_field(row.doctype, "custom_amount_including_vat")) {
        row.custom_amount_including_vat = money(qty * inclusive);
      }
      if (frappe.meta.has_field(row.doctype, "custom_vat_amount")) {
        row.custom_vat_amount = money(qty * rate * flt(vatRate) / 100);
      }
    }
    function applySelling(row, scan) {
      if (["Sales Invoice Item", "Sales Order Item", "Quotation Item"].includes(row.doctype))
        return;
      if (!frappe.meta.has_field(row.doctype, "custom_cur_sell_rate"))
        return;
      const current = flt(scan.selling_rate);
      row.custom_cur_sell_rate = current;
      if (row.custom_upd_sell_price && !flt(row.custom_new_sell_rate))
        row.custom_new_sell_rate = current;
      const exclusive = flt(row.custom_new_sell_rate || row.custom_cur_sell_rate);
      if (frappe.meta.has_field(row.doctype, "custom_new_sell_incl")) {
        row.custom_new_sell_incl = money(exclusive * (1 + flt(scan.selling_vat_rate) / 100));
      }
      if (!frappe.meta.has_field(row.doctype, "custom_sell_margin"))
        return;
      const purchase = flt(row.rate || row.net_rate);
      const selling = flt(row.custom_new_sell_rate || row.custom_cur_sell_rate);
      const margin = selling ? selling - purchase : 0;
      row.custom_sell_margin = money(margin);
      row.custom_sell_margin_pct = selling ? flt(margin / selling * 100, 3) : 0;
    }
    function applyVatTax(frm, setup) {
      if (!setup)
        return;
      const managed = (row) => String((row == null ? void 0 : row.description) || "").trim().startsWith("Purchase Tax [");
      (frm.doc.taxes || []).filter(managed).forEach((row) => frappe.model.clear_doc(row.doctype, row.name));
      frm.doc.taxes = (frm.doc.taxes || []).filter((row) => !managed(row));
      (setup.tax_rows || []).forEach((values) => Object.assign(frm.add_child("taxes"), values));
      Object.entries(setup.item_tax_rates || {}).forEach(([name, itemTaxRate]) => {
        const item = (frm.doc.items || []).find((row) => row.name === name);
        if (item && item.item_tax_rate !== void 0)
          item.item_tax_rate = itemTaxRate || "{}";
      });
      frm.refresh_field("taxes");
    }
    function rememberItem(frm, item) {
      if (!(item == null ? void 0 : item.name))
        return;
      const state = frm.__retail_purchase_tracking || (frm.__retail_purchase_tracking = { items: /* @__PURE__ */ new Map(), generation: 0 });
      state.items.set(item.name, item);
    }
    function rememberBarcode(frm, barcode, row) {
      if (!barcode || !(row == null ? void 0 : row.name))
        return;
      (frm.__retail_barcode_rows || (frm.__retail_barcode_rows = /* @__PURE__ */ new Map())).set(barcode, row.name);
    }
    function cachedRow(frm, barcode) {
      var _a2;
      const name = (_a2 = frm.__retail_barcode_rows) == null ? void 0 : _a2.get(barcode);
      return (frm.doc.items || []).find((row) => row.name === name && row.item_code) || null;
    }
    function finishLine(frm) {
      var _a2, _b2, _c;
      let calculated = false;
      try {
        if (typeof ((_a2 = frm.cscript) == null ? void 0 : _a2.calculate_taxes_and_totals) === "function") {
          const pending = frm.cscript.calculate_taxes_and_totals();
          calculated = true;
          (_b2 = pending == null ? void 0 : pending.catch) == null ? void 0 : _b2.call(pending, () => frm.refresh_field("items"));
        }
      } catch (error) {
        console.error(error);
      }
      (_c = frm.dirty) == null ? void 0 : _c.call(frm);
      if (!calculated)
        frm.refresh_field("items");
    }
    function stockFields(row) {
      row.stock_qty = flt(flt(row.qty) * flt(row.conversion_factor || 1));
      if (frappe.meta.has_field(row.doctype, "custom_total_stock_qty")) {
        row.custom_total_stock_qty = flt(row.qty) + flt(row.custom_foc_qty);
      }
    }
    function bump(frm, row, scan = {}) {
      if (scan.serial_no && String(row.serial_no || "").split(/\s*\n\s*/).includes(scan.serial_no)) {
        frappe.throw(__("This serial number is already in the receipt."));
      }
      const previous = flt(row.qty);
      const barcode = String(scan.barcode || scan.search_value || "").trim();
      const requested = flt(scan.qty);
      const increment = requested > 0 && String(Math.round(requested)) !== barcode ? requested : 1;
      row.qty = previous + increment;
      if (row.received_qty != null && flt(row.received_qty) === previous)
        row.received_qty = row.qty;
      stockFields(row);
      row.amount = money(flt(row.qty) * flt(row.rate));
      if (row.custom_rate_including_vat != null && frappe.meta.has_field(row.doctype, "custom_amount_including_vat")) {
        row.custom_amount_including_vat = money(flt(row.qty) * flt(row.custom_rate_including_vat));
      }
      if (previous && row.custom_vat_amount != null) {
        row.custom_vat_amount = money(flt(row.custom_vat_amount) / previous * flt(row.qty));
      }
      if (scan.serial_no) {
        row.serial_no = [...new Set(`${row.serial_no || ""}
${scan.serial_no}`.split(/\s*\n\s*/).filter(Boolean))].join("\n");
      }
      if (scan.batch_no && !row.batch_no)
        row.batch_no = scan.batch_no;
      if (barcode) {
        row.barcode = barcode;
        row.custom_item_barcode = barcode;
        rememberBarcode(frm, barcode, row);
      }
      finishLine(frm);
      return row;
    }
    const preparedLineReady = /* @__PURE__ */ new WeakMap();
    function applyLine(frm, row, scan, preview = false) {
      var _a2, _b2, _c, _d, _e, _f, _g, _h, _i, _j, _k, _l, _m;
      const details = scan.details || {};
      const schedule = frm.doc.doctype === "Purchase Order" ? row.schedule_date : null;
      for (const [key, value] of Object.entries(details)) {
        if (!detailSkip.has(key) && value != null)
          row[key] = value;
      }
      if (schedule)
        row.schedule_date = schedule;
      row.item_code = scan.item_code;
      row.uom = details.uom || scan.uom || row.uom;
      row.qty = flt(scan.qty || row.qty) || 1;
      if (!flt(row.rate) && flt(row.price_list_rate)) {
        const list = flt(row.price_list_rate);
        const margin = row.margin_type === "Percentage" ? list * flt(row.margin_rate_or_amount) / 100 : flt(row.margin_rate_or_amount);
        const withMargin = list + margin;
        const discounted = flt(row.discount_amount) > 0 ? withMargin - flt(row.discount_amount) : withMargin * (1 - flt(row.discount_percentage) / 100);
        const digits = typeof precision === "function" ? precision("rate", row) : 2;
        row.rate_with_margin = flt(withMargin, digits);
        row.rate = flt(discounted, digits);
      }
      if (frm.doc.doctype === "Sales Invoice" && frm.doc.custom_van_warehouse)
        row.warehouse = frm.doc.custom_van_warehouse;
      else if (frm.doc.set_warehouse)
        row.warehouse = frm.doc.set_warehouse;
      const barcode = scan.barcode || scan.search_value || details.barcode || "";
      if (barcode) {
        row.barcode = barcode;
        row.custom_item_barcode = barcode;
        if (!preview)
          rememberBarcode(frm, barcode, row);
      }
      if (scan.batch_no)
        row.batch_no = scan.batch_no;
      if (scan.serial_no)
        row.serial_no = scan.serial_no;
      const item = scan.item || {};
      if (item.has_serial_no || item.has_batch_no)
        row.use_serial_batch_fields = 1;
      if (!preview)
        rememberItem(frm, item);
      stockFields(row);
      if (row.rate != null)
        row.amount = money(flt(row.qty) * flt(row.rate));
      applyVatDisplay(row, scan.purchase_vat_rate);
      applySelling(row, scan);
      if (preview) {
        if (row.item_name)
          (_b2 = (_a2 = frappe.utils).add_link_title) == null ? void 0 : _b2.call(_a2, "Item", row.item_code, row.item_name);
        return row;
      }
      const gridRow = (_f = (_e = (_d = (_c = frm.fields_dict) == null ? void 0 : _c.items) == null ? void 0 : _d.grid) == null ? void 0 : _e.grid_rows_by_docname) == null ? void 0 : _f[row.name];
      for (const field of ["custom_cur_sell_rate", "custom_new_sell_rate", "custom_new_sell_incl", "custom_sell_margin", "custom_sell_margin_pct"]) {
        (_g = gridRow == null ? void 0 : gridRow.refresh_field) == null ? void 0 : _g.call(gridRow, field);
      }
      try {
        if (!["Sales Invoice", "Sales Order", "Quotation"].includes(frm.doc.doctype))
          applyVatTax(frm, scan.vat_tax);
      } catch (error) {
        console.error(error);
      }
      if (row.item_name)
        (_i = (_h = frappe.utils).add_link_title) == null ? void 0 : _i.call(_h, "Item", row.item_code, row.item_name);
      if (Array.isArray(row.free_item_data) && row.free_item_data.length)
        (_k = (_j = frm.cscript) == null ? void 0 : _j.apply_product_discount) == null ? void 0 : _k.call(_j, row);
      finishLine(frm);
      preparedLineReady.set(row, Promise.resolve((_m = (_l = frm.script_manager) == null ? void 0 : _l.trigger) == null ? void 0 : _m.call(_l, "items_add", row.doctype, row.name)));
      return row;
    }
    function discardRow(frm, row) {
      if (!row || row.item_code)
        return;
      frappe.model.clear_doc(row.doctype, row.name);
      frm.doc.items = (frm.doc.items || []).filter((item) => item.name !== row.name);
    }
    async function fill(frm, scan, target) {
      var _a2;
      if ((scan == null ? void 0 : scan.item_code) && !scan.uom && !(target == null ? void 0 : target.item_code)) {
        const same = (frm.doc.items || []).filter((row2) => row2.item_code === scan.item_code && !row2.custom_foc_parent && !row2.serial_and_batch_bundle && !flt(row2.rejected_qty));
        if (same.length === 1)
          scan = Object.assign({}, scan, { uom: same[0].uom });
      }
      const barcode = (scan == null ? void 0 : scan.barcode) || (scan == null ? void 0 : scan.search_value);
      if (!(target == null ? void 0 : target.item_code)) {
        const known = (scan == null ? void 0 : scan.item_code) && (scan == null ? void 0 : scan.uom) ? lineMatch(frm, scan) : null;
        if (known)
          return { row: bump(frm, known, scan), bumped: true, item: scan.item };
        if (!(scan == null ? void 0 : scan.item_code) && barcode) {
          const cached = cachedRow(frm, barcode);
          if (cached)
            return { row: bump(frm, cached, scan), bumped: true };
        }
      }
      let row = target && (frm.doc.items || []).includes(target) ? target : null;
      let created = false;
      if (!(row == null ? void 0 : row.item_code))
        row = row || blankRow(frm);
      if (!row) {
        row = frm.add_child("items");
        created = true;
      }
      try {
        const { message } = await frappe.call({
          method: "retail.domains.purchase.line_fill.fill_line",
          args: {
            doc: frm.doc,
            item_code: scan.item_code,
            barcode: scan.barcode,
            uom: scan.uom,
            search_value: scan.search_value,
            child_name: row.name,
            qty: flt(row.qty) || flt(scan.qty) || 1
          }
        });
        if ((message == null ? void 0 : message.warehouse) && !message.item_code) {
          if (created)
            discardRow(frm, row);
          return { warehouse: message.warehouse };
        }
        if (message == null ? void 0 : message.scale_barcode_type) {
          frappe.throw(__("Use the full {0} for this scale barcode.", [frm.doc.doctype]));
        }
        if (!(message == null ? void 0 : message.item_code)) {
          if (created)
            discardRow(frm, row);
          return null;
        }
        const resolved = Object.assign({}, scan, message);
        if (resolved.serial_no && (frm.doc.items || []).some((other) => other !== row && String(other.serial_no || "").split(/\s*\n\s*/).includes(resolved.serial_no))) {
          frappe.throw(__("This serial number is already in the receipt."));
        }
        const elsewhere = !row.item_code && lineMatch(frm, {
          item_code: resolved.item_code,
          uom: resolved.uom || ((_a2 = message.details) == null ? void 0 : _a2.uom),
          batch_no: resolved.batch_no
        });
        if (elsewhere && elsewhere !== row) {
          if (created)
            discardRow(frm, row);
          return { row: bump(frm, elsewhere, resolved), bumped: true, item: message.item };
        }
        return { row: applyLine(frm, row, resolved), bumped: false, item: message.item };
      } catch (error) {
        if (created)
          discardRow(frm, row);
        throw error;
      }
    }
    function installFastScan() {
      var _a2, _b2, _c;
      const proto = (_c = (_b2 = (_a2 = window.erpnext) == null ? void 0 : _a2.utils) == null ? void 0 : _b2.BarcodeScanner) == null ? void 0 : _c.prototype;
      if (!proto || proto.__retail_fast_scan)
        return;
      proto.__retail_fast_scan = true;
      const original = proto.process_scan;
      proto.process_scan = function() {
        var _a3, _b3, _c2, _d, _e;
        const frm = this.frm;
        const dialogOpen = (_d = (_c2 = (_b3 = (_a3 = frm.__quick_receipt) == null ? void 0 : _a3.dialog) == null ? void 0 : _b3.$wrapper) == null ? void 0 : _c2.is) == null ? void 0 : _d.call(_c2, ":visible");
        if (!lineEligible(frm) || dialogOpen)
          return original.call(this);
        if (this.__retail_scan_lock)
          return Promise.resolve();
        const input = String(((_e = this.scan_barcode_field) == null ? void 0 : _e.value) || "").trim();
        if (!input)
          return original.call(this);
        this.__retail_scan_lock = true;
        frm.__retail_scan_token = (frm.__retail_scan_token || 0) + 1;
        const token = frm.__retail_scan_token;
        frm.__retail_purchase_scan_active = true;
        this.scan_barcode_field.set_value("");
        const scanner = this;
        const restoreScan = () => {
          var _a4, _b4, _c3;
          return (_c3 = (_b4 = (_a4 = frm.fields_dict) == null ? void 0 : _a4.scan_barcode) == null ? void 0 : _b4.set_focus) == null ? void 0 : _c3.call(_b4);
        };
        return fill(frm, { search_value: input, barcode: input }).then((result) => {
          if (result == null ? void 0 : result.warehouse) {
            scanner.handle_warehouse_scan({ warehouse: result.warehouse });
            scanner.play_success_sound();
            return;
          }
          if (!(result == null ? void 0 : result.row)) {
            scanner.show_alert(__("Cannot find Item with this Barcode"), "red");
            scanner.play_fail_sound();
            return;
          }
          scanner.show_scan_message(result.row.idx, Boolean(result.bumped), 1);
          scanner.play_success_sound();
        }).catch((error) => {
          scanner.play_fail_sound();
          throw error;
        }).finally(() => {
          scanner.__retail_scan_lock = false;
          restoreScan();
          setTimeout(() => {
            if (frm.__retail_scan_token !== token)
              return;
            restoreScan();
            frm.__retail_purchase_scan_active = false;
          }, 500);
        });
      };
    }
    window.retail.purchaseLine = {
      fill,
      bump,
      cachedRow,
      lineMatch,
      previewRow(frm, scan) {
        const empty = blankRow(frm);
        const row = __spreadProps(__spreadValues({}, empty), { name: "", doctype: frm.doc.doctype + " Item", qty: 1 });
        return applyLine(frm, row, __spreadProps(__spreadValues({}, scan), { qty: 1 }), true);
      },
      previewAmounts(row, scan) {
        stockFields(row);
        row.amount = money(flt(row.qty) * flt(row.rate));
        applyVatDisplay(row, scan.purchase_vat_rate);
        applySelling(row, scan);
      },
      applyPrepared: applyLine,
      ready: (row) => preparedLineReady.get(row) || Promise.resolve()
    };
    if (!document.getElementById("retail-packing-search-style")) {
      $("<style id='retail-packing-search-style'>").text(`
			.awesomplete > ul.retail-packing-results { width: min(560px, 90vw); min-width: min(560px, 90vw); max-width: 90vw; max-height: 360px; overflow: auto; }
			body .awesomplete > ul.retail-packing-results > li:hover { background: #c6ddf6 !important; color: #102a43 !important; }
			.retail-packing-cells { display: grid; grid-template-columns: minmax(0, 1.5fr) minmax(0, 1.5fr) minmax(0, 1.2fr) minmax(0, .7fr) minmax(0, .6fr); gap: 6px; padding: 4px; }
			.retail-packing-cells > span { min-width: 0; white-space: normal; overflow-wrap: anywhere; }
			.retail-packing-cells.retail-packing-stock { grid-template-columns: minmax(0, 1.5fr) minmax(0, 1.5fr) minmax(0, 1.2fr) minmax(0, .7fr) minmax(0, .6fr) minmax(0, .9fr); }
			.retail-packing-heading { background: var(--fg-color); color: var(--text-color); font-weight: 600; border-bottom: 1px solid var(--border-color); }
		`).appendTo(document.head);
    }
    installFastScan();
    for (const doctype of ["Purchase Receipt", "Purchase Invoice", "Purchase Order", "Sales Order", "Sales Invoice"])
      frappe.ui.form.on(doctype, {
        scan_barcode(frm) {
          if (purchaseParents.includes(doctype)) {
            installScanner(frm);
            installFastScan();
          }
        },
        refresh(frm) {
          if (purchaseParents.includes(doctype)) {
            installScanner(frm);
            installFastScan();
          }
          if (frm.__retail_packing_focus)
            return;
          frm.__retail_packing_focus = true;
          frm.wrapper.addEventListener("focus", (event) => {
            var _a2, _b2, _c, _d, _e, _f, _g, _h, _i, _j;
            const input = event.target;
            if (!input.matches('[data-fieldname="item_code"] input, [data-fieldname="item_name"] input'))
              return;
            if (frm.doc.docstatus !== 0 || frm.doc.is_return || !((_b2 = (_a2 = frm.perm) == null ? void 0 : _a2[0]) == null ? void 0 : _b2.write))
              return;
            const grid = (_c = frm.fields_dict.items) == null ? void 0 : _c.grid;
            const rowName = $(input).closest(".grid-row").attr("data-name");
            const gridRow = (_d = grid == null ? void 0 : grid.grid_rows_by_docname) == null ? void 0 : _d[rowName];
            const control = [
              (_e = gridRow == null ? void 0 : gridRow.on_grid_fields_dict) == null ? void 0 : _e.item_code,
              (_f = gridRow == null ? void 0 : gridRow.on_grid_fields_dict) == null ? void 0 : _f.item_name,
              (_h = (_g = gridRow == null ? void 0 : gridRow.grid_form) == null ? void 0 : _g.fields_dict) == null ? void 0 : _h.item_code,
              (_j = (_i = gridRow == null ? void 0 : gridRow.grid_form) == null ? void 0 : _i.fields_dict) == null ? void 0 : _j.item_name
            ].find((field) => {
              var _a3;
              return ((_a3 = field == null ? void 0 : field.$input) == null ? void 0 : _a3[0]) === input && field.df.options === "Item";
            });
            window.retail.purchase_packing_search.bind(control, async (choice) => {
              var _a3, _b3, _c2, _d2;
              const row = gridRow.doc;
              frm.__retail_selecting_count = (frm.__retail_selecting_count || 0) + 1;
              try {
                if (doctype === "Sales Invoice" && !row.item_code && ((_a3 = window.retail.sales_invoice_duplicates) == null ? void 0 : _a3.preflight(frm, row, choice)))
                  return;
                row.__retail_selecting_packing = true;
                if (doctype === "Sales Invoice") {
                  row.__retail_packing_choice = choice;
                  row.custom_item_barcode = choice.barcode || "";
                  (_b3 = gridRow.refresh_field) == null ? void 0 : _b3.call(gridRow, "custom_item_barcode");
                }
                try {
                  if (lineEligible(frm)) {
                    const result = await window.retail.purchaseLine.fill(frm, {
                      item_code: choice.item_code,
                      uom: choice.uom,
                      barcode: choice.barcode
                    }, row);
                    if (!(result == null ? void 0 : result.row))
                      frappe.throw(__("Could not load the selected Item."));
                    result.row.custom_packing_detail = choice.packing_id || "";
                    result.row.custom_item_barcode = choice.barcode || "";
                    frm.refresh_field("items");
                    return;
                  }
                  const seed = !row.item_code && choice.barcode && !frm.doc.is_internal_supplier && !frm.doc.is_internal_customer;
                  const previous = { uom: row.uom, barcode: row.barcode };
                  if (seed)
                    Object.assign(row, { uom: choice.uom, barcode: choice.barcode });
                  try {
                    await control.set_value(choice.item_code);
                  } catch (error) {
                    if (seed && !row.item_code)
                      Object.assign(row, previous);
                    throw error;
                  }
                  while (row.__retail_vat_syncing || row.__retail_sell_price_syncing)
                    await new Promise((resolve) => setTimeout(resolve, 16));
                  await frappe.model.set_value(row.doctype, row.name, "uom", choice.uom);
                  row.barcode = choice.barcode || "";
                  row.custom_item_barcode = choice.barcode || "";
                  row.custom_packing_detail = choice.packing_id || "";
                  if (doctype === "Sales Order") {
                    row.custom_packing_detail = choice.packing_id || "";
                    row.item_name = choice.packing_name || choice.item_name;
                  }
                  (_d2 = (_c2 = window.retail).remember_transaction_barcode) == null ? void 0 : _d2.call(_c2, row);
                  frm.dirty();
                  frm.refresh_field("items");
                } finally {
                  delete row.__retail_selecting_packing;
                  delete row.__retail_packing_choice;
                }
              } finally {
                frm.__retail_selecting_count = Math.max(0, (frm.__retail_selecting_count || 1) - 1);
              }
            }, ["Sales Order", "Sales Invoice"].includes(doctype));
          }, true);
        }
      });
  })();

  // ../retail/retail/user_grid_view_settings.json
  var user_grid_view_settings_default = {
    Item: {
      "Retail Packing Detail": [
        {
          columns: 2,
          fieldname: "packing_name"
        },
        {
          columns: 1,
          fieldname: "barcode"
        },
        {
          columns: 1,
          fieldname: "packing_uom"
        },
        {
          columns: 1,
          fieldname: "conversion_factor"
        },
        {
          columns: 1,
          fieldname: "purchase_net_rate"
        },
        {
          columns: 1,
          fieldname: "purchase_gross_rate"
        },
        {
          columns: 1,
          fieldname: "selling_net_rate"
        },
        {
          columns: 1,
          fieldname: "selling_gross_rate"
        },
        {
          columns: 1,
          fieldname: "is_fast_plu_item"
        },
        {
          columns: 1,
          fieldname: "disabled"
        }
      ]
    },
    "POS Invoice": {
      "POS Invoice Item": [
        {
          columns: 4,
          fieldname: "item_code"
        },
        {
          columns: 2,
          fieldname: "item_name"
        },
        {
          columns: 2,
          fieldname: "qty"
        },
        {
          columns: 1,
          fieldname: "custom_foc_qty"
        },
        {
          columns: 1,
          fieldname: "custom_total_stock_qty"
        },
        {
          columns: 2,
          fieldname: "rate"
        },
        {
          columns: 2,
          fieldname: "custom_rate_including_vat"
        },
        {
          columns: 2,
          fieldname: "custom_amount_including_vat"
        },
        {
          columns: 2,
          fieldname: "amount"
        },
        {
          columns: 2,
          fieldname: "custom_vat_amount"
        },
        {
          columns: 0,
          fieldname: "warehouse"
        },
        {
          columns: 0,
          fieldname: "serial_no"
        }
      ]
    },
    "Promotional Scheme": {
      "Promotional Scheme Product Discount": [
        {
          columns: 1,
          fieldname: "min_qty"
        },
        {
          columns: 1,
          fieldname: "max_qty"
        },
        {
          columns: 1,
          fieldname: "min_amount"
        },
        {
          columns: 1,
          fieldname: "max_amount"
        },
        {
          columns: 2,
          fieldname: "free_item"
        },
        {
          columns: 1,
          fieldname: "free_qty"
        },
        {
          columns: 3,
          fieldname: "rule_description"
        }
      ]
    },
    "Purchase Invoice": {
      "Purchase Invoice Item": [
        {
          columns: 2,
          fieldname: "item_code"
        },
        {
          columns: 2,
          fieldname: "item_name"
        },
        {
          columns: 2,
          fieldname: "custom_item_barcode"
        },
        {
          columns: 1,
          fieldname: "uom"
        },
        {
          columns: 2,
          fieldname: "serial_no"
        },
        {
          columns: 2,
          fieldname: "batch_no"
        },
        {
          columns: 1,
          fieldname: "qty"
        },
        {
          fieldname: "custom_foc_qty"
        },
        {
          fieldname: "custom_total_stock_qty"
        },
        {
          columns: 2,
          fieldname: "rate"
        },
        {
          columns: 2,
          fieldname: "custom_rate_including_vat"
        },
        {
          columns: 2,
          fieldname: "amount"
        },
        {
          columns: 2,
          fieldname: "custom_vat_amount"
        },
        {
          columns: 2,
          fieldname: "custom_amount_including_vat"
        },
        {
          columns: 1,
          fieldname: "vat_rate"
        },
        {
          columns: 1,
          fieldname: "vat_amount"
        },
        {
          columns: 1,
          fieldname: "custom_upd_sell_price"
        },
        {
          columns: 1,
          fieldname: "custom_cur_sell_rate"
        },
        {
          columns: 1,
          fieldname: "custom_new_sell_rate"
        },
        {
          columns: 1,
          fieldname: "custom_new_sell_incl"
        },
        {
          columns: 1,
          fieldname: "custom_sell_margin_pct"
        }
      ]
    },
    "Purchase Order": {
      "Purchase Order Item": [
        {
          columns: 2,
          fieldname: "item_code"
        },
        {
          columns: 2,
          fieldname: "item_name"
        },
        {
          columns: 1,
          fieldname: "uom"
        },
        {
          columns: 1,
          fieldname: "schedule_date"
        },
        {
          columns: 1,
          fieldname: "qty"
        },
        {
          columns: 1,
          fieldname: "custom_foc_qty"
        },
        {
          columns: 1,
          fieldname: "custom_total_stock_qty"
        },
        {
          columns: 1,
          fieldname: "custom_rate_including_vat"
        },
        {
          columns: 1,
          fieldname: "rate"
        },
        {
          columns: 1,
          fieldname: "amount"
        }
      ]
    },
    "Purchase Receipt": {
      "Purchase Receipt Item": [
        {
          columns: 2,
          fieldname: "item_code"
        },
        {
          columns: 2,
          fieldname: "item_name"
        },
        {
          columns: 2,
          fieldname: "custom_item_barcode"
        },
        {
          columns: 1,
          fieldname: "uom"
        },
        {
          columns: 2,
          fieldname: "serial_no"
        },
        {
          columns: 2,
          fieldname: "batch_no"
        },
        {
          columns: 1,
          fieldname: "qty"
        },
        {
          fieldname: "custom_foc_qty"
        },
        {
          fieldname: "custom_total_stock_qty"
        },
        {
          fieldname: "warehouse"
        },
        {
          columns: 2,
          fieldname: "rate"
        },
        {
          columns: 2,
          fieldname: "custom_rate_including_vat"
        },
        {
          columns: 2,
          fieldname: "amount"
        },
        {
          columns: 2,
          fieldname: "custom_vat_amount"
        },
        {
          columns: 2,
          fieldname: "custom_amount_including_vat"
        },
        {
          columns: 1,
          fieldname: "vat_rate"
        },
        {
          columns: 1,
          fieldname: "vat_amount"
        },
        {
          columns: 1,
          fieldname: "custom_upd_sell_price"
        },
        {
          columns: 1,
          fieldname: "custom_cur_sell_rate"
        },
        {
          columns: 1,
          fieldname: "custom_new_sell_rate"
        },
        {
          columns: 1,
          fieldname: "custom_new_sell_incl"
        },
        {
          columns: 1,
          fieldname: "custom_sell_margin_pct"
        }
      ]
    },
    Quotation: {
      "Quotation Item": [
        {
          columns: 2,
          fieldname: "item_code"
        },
        {
          columns: 1,
          fieldname: "qty"
        },
        {
          columns: 2,
          fieldname: "rate"
        },
        {
          columns: 2,
          fieldname: "custom_rate_including_vat"
        },
        {
          columns: 1,
          fieldname: "amount"
        },
        {
          columns: 2,
          fieldname: "custom_vat_amount"
        },
        {
          columns: 2,
          fieldname: "custom_amount_including_vat"
        }
      ]
    },
    "Sales Invoice": {
      "Sales Invoice Item": [
        {
          columns: 1,
          fieldname: "item_code"
        },
        {
          columns: 2,
          fieldname: "item_name"
        },
        {
          columns: 2,
          fieldname: "custom_item_barcode"
        },
        {
          columns: 1,
          fieldname: "uom"
        },
        {
          columns: 1,
          fieldname: "qty"
        },
        {
          columns: 1,
          fieldname: "custom_foc_qty"
        },
        {
          columns: 1,
          fieldname: "rate"
        },
        {
          columns: 1,
          fieldname: "custom_rate_including_vat"
        },
        {
          columns: 1,
          fieldname: "amount"
        },
        {
          columns: 2,
          fieldname: "custom_amount_including_vat"
        },
        {
          columns: 2,
          fieldname: "custom_vat_amount"
        }
      ]
    },
    "Sales Order": {
      "Sales Order Item": [
        {
          columns: 1,
          fieldname: "item_code"
        },
        {
          columns: 1,
          fieldname: "item_name"
        },
        {
          columns: 2,
          fieldname: "custom_item_barcode"
        },
        {
          columns: 1,
          fieldname: "delivery_date"
        },
        {
          columns: 1,
          fieldname: "qty"
        },
        {
          columns: 1,
          fieldname: "custom_foc_qty"
        },
        {
          columns: 1,
          fieldname: "custom_total_stock_qty"
        },
        {
          columns: 1,
          fieldname: "rate"
        },
        {
          columns: 1,
          fieldname: "custom_rate_including_vat"
        },
        {
          columns: 1,
          fieldname: "amount"
        },
        {
          columns: 2,
          fieldname: "custom_vat_amount"
        },
        {
          columns: 1,
          fieldname: "custom_amount_including_vat"
        }
      ]
    },
    "Stock Entry": {
      "Stock Entry Detail": [
        {
          columns: 2,
          fieldname: "s_warehouse"
        },
        {
          columns: 2,
          fieldname: "t_warehouse"
        },
        {
          columns: 2,
          fieldname: "item_name"
        },
        {
          columns: 1,
          fieldname: "item_code"
        },
        {
          columns: 1,
          fieldname: "qty"
        },
        {
          columns: 1,
          fieldname: "custom_foc_qty"
        },
        {
          columns: 1,
          fieldname: "custom_total_stock_qty"
        }
      ]
    }
  };

  // ../retail/retail/public/js/cdn_loader.js
  (function() {
    var _a;
    const fallbacks = (_a = frappe.boot) == null ? void 0 : _a.retail_cdn_local_assets;
    if (!fallbacks || window.__retailCdnLoader)
      return;
    window.__retailCdnLoader = true;
    const original = frappe.require;
    async function download(remote, local) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5e3);
      try {
        const response = await fetch(remote, { credentials: "omit", signal: controller.signal });
        if (!response.ok)
          throw new Error(`Asset response ${response.status}`);
        return { content: await response.text(), url: remote };
      } catch (error) {
        const response = await fetch(local, { credentials: "same-origin" });
        if (!response.ok)
          throw new Error(`Local asset response ${response.status}`);
        return { content: await response.text(), url: new URL(local, window.location.origin).href };
      } finally {
        clearTimeout(timer);
      }
    }
    frappe.require = function(items, callback) {
      const paths = (typeof items === "string" ? [items] : items).map((path) => frappe.assets.bundled_asset(path));
      if (!paths.some((path) => fallbacks[path]))
        return original.call(this, items, callback);
      frappe.dom.freeze();
      return Promise.all(paths.map((path) => download(path, fallbacks[path] || path))).then((contents) => {
        paths.forEach((path, index) => {
          let content = contents[index].content;
          if (frappe.assets.extn(path) === "css") {
            content = content.replace(
              /url\(\s*(["']?)([^"')]+)\1\s*\)/g,
              (match, quote, url) => /^(data:|#)/i.test(url.trim()) ? match : `url("${new URL(url.trim(), contents[index].url).href}")`
            );
          }
          frappe.assets.eval_assets(path, content);
        });
        callback == null ? void 0 : callback();
      }).finally(() => frappe.dom.unfreeze());
    };
  })();

  // ../retail/retail/public/js/workspace_boot_sidebar.js
  (() => {
    function install() {
      var _a, _b;
      const prototype = (_b = (_a = frappe.views) == null ? void 0 : _a.Workspace) == null ? void 0 : _b.prototype;
      if (!(prototype == null ? void 0 : prototype.get_pages) || prototype.get_pages.retail_boot_sidebar)
        return;
      const get_pages = prototype.get_pages;
      let available = true;
      function from_boot() {
        const boot = frappe.boot;
        if (available && (boot == null ? void 0 : boot.retail_workspace_sidebar_access) && Array.isArray(boot.allowed_workspaces)) {
          available = false;
          return Promise.resolve(__spreadProps(__spreadValues({}, boot.retail_workspace_sidebar_access), {
            pages: JSON.parse(JSON.stringify(boot.allowed_workspaces))
          }));
        }
        available = false;
        return get_pages.apply(this, arguments);
      }
      from_boot.retail_boot_sidebar = true;
      prototype.get_pages = from_boot;
    }
    install();
    $(document).on("startup", install);
  })();

  // ../retail/retail/public/js/doctype_dedupe.js
  (() => {
    const original = frappe.model.with_doctype;
    if (original.retail_dedupe)
      return;
    const pending = /* @__PURE__ */ new Map();
    function with_doctype(doctype, callback, async) {
      if (async === false || locals.DocType[doctype])
        return original.apply(this, arguments);
      if (!pending.has(doctype)) {
        const request = Promise.resolve().then(() => original.call(this, doctype, null, async));
        const shared = request.finally(() => {
          if (pending.get(doctype) === shared)
            pending.delete(doctype);
        });
        pending.set(doctype, shared);
      }
      return pending.get(doctype).then((response) => {
        callback && callback(response);
        return response;
      });
    }
    with_doctype.retail_dedupe = true;
    frappe.model.with_doctype = with_doctype;
  })();

  // ../retail/retail/public/js/workspace_speed.js
  frappe.provide("retail.workspace_speed");
  retail.workspace_speed.names = /* @__PURE__ */ new Set([
    "Business Home",
    "Items",
    "Sales",
    "Purchases",
    "Stocks",
    "Accounts",
    "POS",
    "Reports",
    "Promotions",
    "Settings"
  ]);
  retail.workspace_speed.active = function() {
    const route = frappe.get_route() || [];
    return route[0] === "Workspaces" && retail.workspace_speed.names.has(route[1]);
  };

  // ../retail/retail/public/js/business_home_charts.js
  (() => {
    const pending = /* @__PURE__ */ new Map();
    function with_metadata(doctype) {
      if (pending.has(doctype))
        return pending.get(doctype);
      if (locals.DocType[doctype])
        return Promise.resolve();
      const request = Promise.resolve().then(() => frappe.model.with_doctype(doctype)).then((response) => {
        if ((response == null ? void 0 : response.exc) || !locals.DocType[doctype]) {
          throw new Error(`Unable to load metadata for ${doctype}`);
        }
      });
      const shared = request.finally(() => {
        if (pending.get(doctype) === shared)
          pending.delete(doctype);
      });
      pending.set(doctype, shared);
      return shared;
    }
    frappe.provide("retail.business_home_charts");
    retail.business_home_charts.with_metadata = with_metadata;
    function install() {
      var _a;
      const factory = (_a = frappe.widget) == null ? void 0 : _a.widget_factory;
      if (!(factory == null ? void 0 : factory.chart) || factory.chart.retail_business_home)
        return;
      const ChartWidget = factory.chart;
      class BusinessHomeChart extends ChartWidget {
        constructor(opts) {
          super(opts);
          const route = frappe.get_route();
          this.retail_business_home = route[0] === "Workspaces" && retail.workspace_speed.names.has(route[1]);
        }
        is_retail_workspace_chart() {
          var _a2;
          return this.retail_business_home && this.chart_doc && (!this.chart_doc.value_based_on || ((_a2 = this.chart_doc.__onload) == null ? void 0 : _a2.retail_value_field) || this.chart_doc.chart_type === "Custom");
        }
        get_chart_args() {
          var _a2, _b, _c, _d;
          if (!this.is_retail_workspace_chart() || this.chart_doc.value_based_on && !((_a2 = this.chart_doc.__onload) == null ? void 0 : _a2.retail_value_field)) {
            return super.get_chart_args();
          }
          const chart_doc = this.chart_doc;
          this.chart_doc = __spreadProps(__spreadValues({}, chart_doc), { document_type: null });
          try {
            const args = super.get_chart_args();
            const field = (_b = chart_doc.__onload) == null ? void 0 : _b.retail_value_field;
            if (field && !chart_doc.currency && !(chart_doc.chart_type === "Report" && ((_d = (_c = this.report_result) == null ? void 0 : _c.chart) == null ? void 0 : _d.fieldtype)) && !(chart_doc.chart_type === "Custom" && chart_doc.custom_options)) {
              args.tooltipOptions = { formatTooltipY: (value) => frappe.format(
                value,
                field,
                { always_show_decimals: true, inline: true }
              ) };
            }
            return args;
          } finally {
            this.chart_doc = chart_doc;
          }
        }
        create_filter_group_and_add_filters() {
          if (!this.retail_business_home)
            return super.create_filter_group_and_add_filters();
          const open = async (event) => {
            event.stopImmediatePropagation();
            try {
              await with_metadata(this.chart_doc.document_type);
              super.create_filter_group_and_add_filters();
              this.filter_button.trigger("click");
            } catch (error) {
              this.filter_button.one("click.retail_lazy_filters", open);
            }
          };
          this.filter_button.off("click.retail_lazy_filters").one("click.retail_lazy_filters", open);
        }
        async render() {
          var _a2;
          if (!this.is_retail_workspace_chart())
            return super.render();
          if (this.chart_doc.value_based_on && !((_a2 = this.chart_doc.__onload) == null ? void 0 : _a2.retail_value_field)) {
            await with_metadata(this.chart_doc.document_type);
            return super.render();
          }
          if (!this.data || !this.data.labels || !Object.keys(this.data).length) {
            this.chart_wrapper.hide();
            this.loading.hide();
            this.$summary && this.$summary.hide();
            this.empty.show();
            return;
          }
          this.loading.hide();
          this.empty.hide();
          this.chart_wrapper.show();
          const chart_args = this.get_chart_args();
          if (!this.dashboard_chart) {
            this.dashboard_chart = frappe.utils.make_chart(this.chart_wrapper[0], chart_args);
          } else {
            this.dashboard_chart.update(this.data);
          }
          this.width == "Full" && this.summary && this.set_summary();
          this.chart_doc.type == "Heatmap" && this.render_heatmap_legend();
        }
      }
      BusinessHomeChart.retail_business_home = true;
      factory.chart = BusinessHomeChart;
    }
    install();
    $(document).on("startup", install);
  })();

  // ../retail/retail/public/js/business_home_preload.js
  (() => {
    function install() {
      var _a, _b;
      const prototype = (_b = (_a = frappe.views) == null ? void 0 : _a.Workspace) == null ? void 0 : _b.prototype;
      if (!prototype || prototype.get_data.retail_widget_preload)
        return;
      const get_data = prototype.get_data;
      function with_definitions(page) {
        return get_data.apply(this, arguments).then((result) => {
          var _a2, _b2, _c, _d, _e, _f, _g;
          if (retail.workspace_speed.names.has(page.name)) {
            for (const definition of ((_a2 = this.page_data) == null ? void 0 : _a2.retail_widget_definitions) || []) {
              try {
                frappe.model.sync(definition);
              } catch (error) {
                for (const doc of definition.docs || []) {
                  frappe.model.clear_doc(doc.doctype, doc.name);
                }
              }
            }
            for (const [source, config] of Object.entries(((_b2 = this.page_data) == null ? void 0 : _b2.retail_chart_source_configs) || {})) {
              if ((_d = (_c = frappe.dashboards) == null ? void 0 : _c.chart_sources) == null ? void 0 : _d[source])
                continue;
              try {
                frappe.dom.eval(config);
              } catch (error) {
                if ((_e = frappe.dashboards) == null ? void 0 : _e.chart_sources)
                  delete frappe.dashboards.chart_sources[source];
              }
            }
            (_f = this.page_data) == null ? true : delete _f.retail_widget_definitions;
            (_g = this.page_data) == null ? true : delete _g.retail_chart_source_configs;
          }
          return result;
        });
      }
      with_definitions.retail_widget_preload = true;
      prototype.get_data = with_definitions;
    }
    install();
    $(document).on("startup", install);
  })();

  // ../retail/retail/public/js/business_home_profit_cards.js
  (() => {
    var _a;
    const prefix = "retail.retail_app.retail_dashboard.";
    const cards = {
      "Today's Sales": ["get_today_sales", "sales", false],
      "Today's Profit": ["get_profit_number_card", "profit", false],
      "Invoice Count Today": ["get_invoice_count_today", "count", true],
      "Return Amount Today": ["get_return_amount_today", "returns", true]
    };
    const workspace_methods = /* @__PURE__ */ new Set([
      prefix + "get_damage_amount_today",
      prefix + "get_cash_in_hand_today",
      "retail.retail_app.report.low_stock_reorder_report.low_stock_reorder_report.get_low_stock_items_count",
      "retail.retail_app.report.low_stock_reorder_report.low_stock_reorder_report.get_out_of_stock_items_count"
    ]);
    let pending = /* @__PURE__ */ new Map();
    let queue = [];
    let scheduled = false;
    function request_context(context) {
      return new Promise((resolve, reject) => {
        queue.push({ context, resolve, reject });
        if (scheduled)
          return;
        scheduled = true;
        setTimeout(async () => {
          const batch = queue;
          queue = [];
          scheduled = false;
          try {
            const results = await frappe.xcall(prefix + "get_business_home_profit_cards", {
              contexts: batch.map((entry) => entry.context)
            });
            batch.forEach((entry, index) => entry.resolve(results[index]));
          } catch (error) {
            batch.forEach((entry) => entry.reject(error));
          }
        }, 0);
      });
    }
    (_a = frappe.router) == null ? void 0 : _a.on("change", () => {
      pending = /* @__PURE__ */ new Map();
    });
    function install() {
      var _a2;
      const factory = (_a2 = frappe.widget) == null ? void 0 : _a2.widget_factory;
      if (!(factory == null ? void 0 : factory.number_card) || factory.number_card.retail_shared_profit)
        return;
      const Base = factory.number_card;
      class BusinessHomeNumberCard extends Base {
        get_number_for_custom_card(res) {
          var _a3;
          const result = super.get_number_for_custom_card(res);
          if (((_a3 = this.card_doc) == null ? void 0 : _a3.name) === "Today's Sales" && this.card_doc.method === prefix + "get_today_sales") {
            const value = typeof res === "object" ? res == null ? void 0 : res.value : res;
            if (typeof value === "number" && Number.isFinite(value)) {
              this.formatted_number = value.toFixed(2);
            }
          }
          return result;
        }
        get_number_for_doctype_card(res) {
          var _a3, _b;
          const field = (_a3 = this.card_doc) == null ? void 0 : _a3.aggregate_function_based_on;
          const types = { "Bin.stock_value": "Currency" };
          const fieldtype = types[`${(_b = this.card_doc) == null ? void 0 : _b.document_type}.${field}`];
          if (retail.workspace_speed.active() && this.card_doc.function === "Sum" && fieldtype) {
            this.number = res;
            return this.set_formatted_number({ fieldtype });
          }
          return super.get_number_for_doctype_card(res);
        }
        async get_data() {
          var _a3;
          const card = cards[(_a3 = this.card_doc) == null ? void 0 : _a3.name];
          if (!retail.workspace_speed.active())
            return super.get_data();
          const legacy_card = card && this.card_doc.type === "Custom" && this.settings.method === prefix + card[0];
          const workspace_card = this.card_doc.type === "Document Type" && this.settings.method === "frappe.desk.doctype.number_card.number_card.get_result" || this.card_doc.type === "Custom" && workspace_methods.has(this.settings.method);
          if (!legacy_card && !workspace_card)
            return super.get_data();
          const args = this.settings.args || {};
          const context = legacy_card ? {
            company: args.company || null,
            today_only: card[2],
            from_date: !card[2] && args.from_date || null,
            to_date: !card[2] && args.to_date || null,
            branch: !card[2] && args.branch || null,
            counter: !card[2] && args.counter || null
          } : { card_name: this.card_doc.name, filters: args.filters || [] };
          const key = JSON.stringify(__spreadProps(__spreadValues({}, context), { today_only: void 0 }));
          if (this.retail_profit_loaded)
            pending = /* @__PURE__ */ new Map();
          this.retail_profit_loaded = true;
          const requests = pending;
          if (!requests.has(key)) {
            const request = request_context(context);
            const shared = request.catch((error) => {
              requests.delete(key);
              throw error;
            });
            requests.set(key, shared);
          }
          const result = await requests.get(key);
          this.data = result[legacy_card ? card[1] : "value"];
          return this.settings.get_number(this.data);
        }
      }
      BusinessHomeNumberCard.retail_shared_profit = true;
      factory.number_card = BusinessHomeNumberCard;
    }
    install();
    $(document).on("startup", install);
  })();

  // ../retail/retail/public/js/invoice_search.js
  frappe.provide("retail");
  retail.show_invoice_search = function() {
    const esc = (value) => frappe.utils.escape_html(String(value != null ? value : ""));
    const dialog = new frappe.ui.Dialog({
      title: __("Find Invoice"),
      size: "extra-large",
      fields: [
        { fieldname: "bill_number", fieldtype: "Data", label: __("Bill Number"), description: __("Exact POS bill number or ERP invoice number. Keep leading zeros.") },
        { fieldname: "invoice_type", fieldtype: "Select", label: __("Invoice Type"), options: "All\nPOS Invoice\nSales Invoice", default: "All" },
        { fieldtype: "Section Break", label: __("Filter by Purchase Details") },
        { fieldname: "from_datetime", fieldtype: "Datetime", label: __("From Date & Time") },
        { fieldname: "customer", fieldtype: "Link", options: "Customer", label: __("Customer Name") },
        { fieldname: "branch", fieldtype: "Link", options: "Branch", label: __("Branch Name"), onchange: () => dialog.set_value("counter", "") },
        { fieldtype: "Column Break" },
        { fieldname: "to_datetime", fieldtype: "Datetime", label: __("To Date & Time") },
        { fieldname: "cashier", fieldtype: "Link", options: "Employee", label: __("Cashier Name") },
        { fieldname: "counter", fieldtype: "Link", options: "POS Branch Counter", label: __("Counter Name"), get_query: () => ({ filters: dialog.get_value("branch") ? { branch: dialog.get_value("branch") } : {} }) },
        { fieldtype: "Section Break" },
        { fieldname: "results", fieldtype: "HTML" }
      ],
      primary_action_label: __("Search"),
      primary_action: async () => {
        const filters = dialog.get_values();
        if (!filters)
          return;
        const wrapper = dialog.fields_dict.results.$wrapper;
        dialog.get_primary_btn().prop("disabled", true);
        wrapper.empty().text(__("Searching\u2026"));
        try {
          const { message } = await frappe.call({ method: "retail.invoice_search.search_invoices", args: { filters } });
          const rows = message.invoices;
          wrapper.empty();
          if (!rows.length) {
            wrapper.text(__("No matching invoices found. Try changing the filters."));
            return;
          }
          const headers = ["Bill Number", "Invoice", "Type", "Sale Date & Time", "Customer", "Cashier", "Counter", "Branch", "Total", "Status", "Accounting Invoice", "POS Receipt"];
          const table = $(`<div style="overflow-x:auto"><table class="table table-bordered"><thead><tr>${headers.map((label) => `<th>${esc(__(label))}</th>`).join("")}</tr></thead><tbody></tbody></table></div>`);
          for (const row of rows) {
            const tr = $("<tr>");
            const cell = (value) => $("<td>").text(value || "\u2014").appendTo(tr);
            const link = (doctype, name) => {
              const td = $("<td>").appendTo(tr);
              if (!name)
                return td.text("\u2014");
              $("<button type='button' class='btn btn-link btn-xs'>").text(name).on("click", () => {
                dialog.hide();
                frappe.set_route("Form", doctype, name);
              }).appendTo(td);
            };
            cell(row.pos_bill_no);
            link(row.invoice_type, row.name);
            cell(__(row.invoice_type));
            cell(`${row.posting_date} ${row.posting_time}`);
            cell(row.customer_name || row.customer);
            cell(row.cashier_name || row.pos_cashier_employee || row.pos_cashier);
            cell(row.counter_name || row.pos_counter);
            cell(row.pos_branch);
            $("<td>").html(format_currency(row.grand_total, row.currency)).appendTo(tr);
            cell(row.docstatus === 2 ? __("Cancelled") : row.docstatus === 0 ? __("Draft") : __(row.status));
            link("Sales Invoice", row.consolidated_invoice);
            link("POS Invoice", row.pos_invoice);
            tr.appendTo(table.find("tbody"));
          }
          wrapper.append(table);
          $("<p class='text-muted'>").text(message.has_more ? __("Showing the newest 100 matches. Narrow your filters to find older invoices.") : __("{0} invoice(s) found.", [rows.length])).appendTo(wrapper);
        } catch (error) {
          wrapper.empty().text(__("Search failed. Check your filters and permissions, then try again."));
        } finally {
          dialog.get_primary_btn().prop("disabled", false);
        }
      }
    });
    dialog.show();
    dialog.fields_dict.results.$wrapper.text(__("Enter a bill number or combine the filters above, then click Search. Times use the system time zone."));
  };
  (() => {
    var _a, _b, _c;
    function install_list_patch() {
      var _a2;
      if (!((_a2 = frappe.views) == null ? void 0 : _a2.ListView))
        return;
      const prototype = frappe.views.ListView.prototype;
      if (prototype.retail_invoice_finder)
        return;
      prototype.retail_invoice_finder = true;
      const setup_view = prototype.setup_view;
      prototype.setup_view = function() {
        const result = setup_view.apply(this, arguments);
        if (["POS Invoice", "Sales Invoice"].includes(this.doctype)) {
          this.page.add_inner_button(__("Find Invoice"), retail.show_invoice_search);
        }
        return result;
      };
    }
    function install_form_handlers() {
      var _a2, _b2, _c2;
      const prototype = (_c2 = (_b2 = (_a2 = frappe.ui) == null ? void 0 : _a2.form) == null ? void 0 : _b2.Form) == null ? void 0 : _c2.prototype;
      if (!prototype || !frappe.ui.form.on || prototype.retail_invoice_finder)
        return;
      prototype.retail_invoice_finder = true;
      for (const doctype of ["POS Invoice", "Sales Invoice"]) {
        frappe.ui.form.on(doctype, { refresh(frm) {
          frm.add_custom_button(__("Find Invoice"), retail.show_invoice_search);
        } });
      }
    }
    function install() {
      install_list_patch();
      install_form_handlers();
    }
    install();
    if ((!((_a = frappe.views) == null ? void 0 : _a.ListView) || !((_c = (_b = frappe.ui) == null ? void 0 : _b.form) == null ? void 0 : _c.Form)) && !retail.invoice_finder_init_pending) {
      retail.invoice_finder_init_pending = true;
      $(function() {
        retail.invoice_finder_init_pending = false;
        install();
      });
    }
  })();

  // ../retail/retail/public/js/utils/column_preferences.js
  (() => {
    window.retail = window.retail || {};
    if (retail.column_preferences)
      return;
    const supported = /* @__PURE__ */ new Set();
    function save(doctype, key, value) {
      if (!supported.has(doctype) || !["GridView", "RetailScrollableGrid"].includes(key)) {
        return Promise.reject(new Error("Unsupported Retail column preferences"));
      }
      return frappe.call({
        method: "retail.column_preferences.save",
        type: "POST",
        args: { doctype, key, value: JSON.stringify(value != null ? value : null) }
      }).then((r) => {
        frappe.model.user_settings[doctype] = r.message;
        return r;
      });
    }
    function configureHeader(grid) {
      const row = grid.header_row;
      if (!row || row.__retail_durable_columns || grid.__retail_scroll_options)
        return;
      row.__retail_durable_columns = true;
      row.update_user_settings_for_grid = function() {
        if (!this.selected_columns_for_grid || !this.frm)
          return;
        return save(this.frm.doctype, "GridView", {
          [this.grid.doctype]: this.selected_columns_for_grid
        }).then(() => this.grid.reset_grid());
      };
      row.reset_user_settings_for_grid = function() {
        return save(this.frm.doctype, "GridView", null).then(() => this.grid.reset_grid());
      };
    }
    function enable(frm) {
      for (const control of Object.values(frm.fields_dict)) {
        const grid = control.grid;
        if (!grid || grid.__retail_durable_columns)
          continue;
        grid.__retail_durable_columns = true;
        const makeHead = grid.make_head;
        grid.make_head = function(...args) {
          const result = makeHead.apply(this, args);
          configureHeader(this);
          return result;
        };
        configureHeader(grid);
      }
    }
    retail.column_preferences = { save, supports: (doctype) => supported.has(doctype) };
    function boot() {
      var _a, _b, _c;
      if (!((_c = (_b = (_a = window.frappe) == null ? void 0 : _a.ui) == null ? void 0 : _b.form) == null ? void 0 : _c.on) || !frappe.boot) {
        setTimeout(boot, 100);
        return;
      }
      for (const doctype of frappe.boot.retail_column_doctypes || []) {
        supported.add(doctype);
        frappe.ui.form.on(doctype, { refresh: enable });
      }
    }
    boot();
  })();

  // ../retail/retail/public/js/utils/scrollable_grid.js
  (() => {
    window.retail = window.retail || {};
    if (retail.scrollable_grid)
      return;
    const SETTINGS = "RetailScrollableGrid";
    const registrations = /* @__PURE__ */ new Set();
    function compactRateLabel(grid, df) {
      if (!["items", "custom_retail_packing_detail"].includes(grid.df.fieldname))
        return df;
      const labels = {
        purchase_net_rate: "PR Excl VAT",
        purchase_gross_rate: "PR Incl VAT",
        selling_net_rate: "SR Excl VAT",
        selling_gross_rate: "SR Incl VAT",
        custom_purchase_net_rate: "PR Excl VAT",
        custom_purchase_gross_rate: "PR Incl VAT",
        custom_sales_net_rate: "SR Excl VAT",
        custom_sales_gross_rate: "SR Incl VAT",
        custom_amount_including_vat: "Amt Incl VAT",
        custom_vat_amount: "VAT Amt"
      };
      if (grid.df.fieldname === "custom_retail_packing_detail") {
        Object.assign(labels, { packing_name: "Pack Name", conversion_factor: "Conv fac" });
      }
      const type = grid.frm.doctype;
      const prefix = ["Purchase Order", "Purchase Receipt", "Purchase Invoice", "Supplier Quotation"].includes(type) ? "PR" : ["Sales Order", "Delivery Note", "Sales Invoice", "POS Invoice", "Quotation"].includes(type) ? "SR" : null;
      if (prefix) {
        labels.rate = `${prefix} Excl VAT`;
        labels.custom_rate_including_vat = `${prefix} Incl VAT`;
      }
      return labels[df.fieldname] ? __spreadProps(__spreadValues({}, df), { label: labels[df.fieldname] }) : df;
    }
    function setupColumns() {
      var _a, _b, _c, _d, _e, _f, _g;
      if ((_a = this.visible_columns) == null ? void 0 : _a.length)
        return;
      const own = frappe.get_user_settings(this.frm.doctype, SETTINGS) || {};
      const legacy = frappe.get_user_settings(this.frm.doctype, "GridView") || {};
      let saved = Object.prototype.hasOwnProperty.call(own, this.df.fieldname) ? own[this.df.fieldname] : legacy[this.doctype];
      const defaults = (_c = (_b = retail.purchase_grid_defaults) == null ? void 0 : _b[this.frm.doctype]) == null ? void 0 : _c[this.doctype];
      if (defaults && (!Array.isArray(saved) || !saved.length)) {
        const native = legacy[this.doctype];
        saved = Array.isArray(native) && native.length ? native : defaults;
      }
      if (this.frm.doctype === "Stock Reconciliation" && this.df.fieldname === "items" && (!Array.isArray(saved) || !saved.length)) {
        const barcode = this.fields_map.custom_item_barcode ? "custom_item_barcode" : "barcode";
        saved = [
          "item_code",
          "item_name",
          barcode,
          "warehouse",
          "current_qty",
          "valuation_rate",
          "amount",
          "qty",
          "quantity_difference",
          "current_amount",
          "amount_difference",
          "stock_uom",
          "use_serial_batch_fields",
          "serial_no",
          "batch_no",
          "add_serial_batch_bundle",
          "serial_and_batch_bundle"
        ].map((fieldname) => ({ fieldname, columns: 2 }));
      }
      this.user_defined_columns = (Array.isArray(saved) ? saved : []).flatMap((entry) => {
        const df = this.fields_map[entry.fieldname];
        return df ? [__spreadProps(__spreadValues({}, df), { columns: entry.columns, width_px: entry.width_px, in_list_view: 1 })] : [];
      });
      let fields = this.user_defined_columns.length ? this.user_defined_columns : this.editable_fields || this.docfields;
      if (((_d = this.fields_map.item_code) == null ? void 0 : _d.options) === "Item" && this.fields_map.custom_item_barcode) {
        fields = fields.map((field) => typeof field === "string" ? this.fields_map[field] : field).filter(Boolean);
        const existingName = fields.find((field) => field.fieldname === "item_name") || this.fields_map.item_name;
        const name = existingName && __spreadProps(__spreadValues({}, existingName), { in_list_view: 1, columns: existingName.columns || 2 });
        const existingBarcode = fields.find((field) => field.fieldname === "custom_item_barcode") || this.fields_map.custom_item_barcode;
        const barcode = __spreadProps(__spreadValues({}, existingBarcode), { in_list_view: 1, columns: existingBarcode.columns || 2 });
        fields = fields.filter((field) => field.fieldname !== "custom_item_barcode");
        let index = fields.findIndex((field) => field.fieldname === "item_name");
        if (name && index < 0) {
          index = fields.findIndex((field) => field.fieldname === "item_code") + 1;
          fields.splice(index, 0, name);
        } else if (name)
          fields[index] = name;
        if (index >= 0)
          fields.splice(index + 1, 0, barcode);
        if (this.user_defined_columns.length)
          this.user_defined_columns = fields;
      }
      if (this.frm.doctype === "Sales Invoice" && this.df.fieldname === "items" && this.fields_map.uom) {
        const existing = fields.find((field) => field.fieldname === "uom") || this.fields_map.uom;
        const uom = __spreadProps(__spreadValues({}, existing), { hidden: 0, in_list_view: 1, columns: existing.columns || 1 });
        fields = fields.filter((field) => field.fieldname !== "uom");
        const index = fields.findIndex((field) => field.fieldname === "custom_item_barcode");
        fields.splice(index + 1, 0, uom);
        if (this.user_defined_columns.length)
          this.user_defined_columns = fields;
      }
      if (this.frm.doctype === "Sales Invoice" && this.df.fieldname === "items" && this.fields_map.custom_amount_including_vat) {
        fields = fields.map((field) => typeof field === "string" ? this.fields_map[field] : field).filter(Boolean);
        const existing = fields.find((field) => field.fieldname === "custom_amount_including_vat") || this.fields_map.custom_amount_including_vat;
        const inclusive = __spreadProps(__spreadValues({}, existing), { in_list_view: 1, columns: existing.columns || 2 });
        fields = fields.filter((field) => field.fieldname !== "custom_amount_including_vat");
        const index = fields.findIndex((field) => field.fieldname === "amount");
        if (index >= 0)
          fields.splice(index + 1, 0, inclusive);
        if (this.user_defined_columns.length)
          this.user_defined_columns = fields;
      }
      if (this.retail_purchase_tracking || this.frm.doctype === "Stock Reconciliation") {
        const names = this.frm.doctype === "Stock Reconciliation" ? ["use_serial_batch_fields", "serial_no", "batch_no", "add_serial_batch_bundle", "serial_and_batch_bundle"] : ["serial_no", "batch_no"];
        const identity = names.map((name) => fields.find((field) => field.fieldname === name) || this.fields_map[name] && __spreadProps(__spreadValues({}, this.fields_map[name]), { columns: 2, in_list_view: 1 })).filter(Boolean).map((field) => __spreadProps(__spreadValues({}, field), { in_list_view: 1, columns: field.columns || 2 }));
        fields = fields.filter((field) => !names.includes(field.fieldname));
        let anchor = fields.findIndex((field) => field.fieldname === "uom");
        if (this.frm.doctype === "Stock Reconciliation")
          anchor = fields.findIndex((field) => field.fieldname === "stock_uom");
        if (anchor < 0)
          anchor = fields.findIndex((field) => field.fieldname === "item_name");
        if (anchor < 0)
          anchor = fields.findIndex((field) => field.fieldname === "item_code");
        fields.splice(anchor + 1, 0, ...identity);
        if (this.user_defined_columns.length)
          this.user_defined_columns = fields;
      }
      const target = this.retail_promotion_target;
      if (target && this.fields_map[target]) {
        fields = [this.fields_map[target], ...fields.filter((field) => (typeof field === "string" ? field : field.fieldname) !== target)];
        if (this.user_defined_columns.length)
          this.user_defined_columns = fields;
      }
      if (this.frm.doctype === "Product Conversion" && this.df.fieldname === "items" && this.fields_map.bom_no) {
        const bom = fields.find((field) => field.fieldname === "bom_no") || this.fields_map.bom_no;
        fields = fields.filter((field) => (typeof field === "string" ? field : field.fieldname) !== "bom_no");
        fields.push(__spreadProps(__spreadValues({}, bom), { in_list_view: 1, columns: bom.columns || 2 }));
        if (this.user_defined_columns.length)
          this.user_defined_columns = fields;
      }
      if (this.frm.doctype === "BOM" && this.df.fieldname === "items" && this.fields_map.custom_item_barcode) {
        const names = ["item_name", "custom_item_barcode"];
        const identity = names.map((name) => __spreadProps(__spreadValues({}, fields.find((field) => field.fieldname === name) || this.fields_map[name]), { in_list_view: 1, columns: 2 }));
        fields = fields.filter((field) => !names.includes(typeof field === "string" ? field : field.fieldname));
        const index = fields.findIndex((field) => (typeof field === "string" ? field : field.fieldname) === "item_code");
        fields.splice(index + 1, 0, ...identity);
        if (this.user_defined_columns.length)
          this.user_defined_columns = fields;
      }
      this.visible_columns = [];
      const seen = /* @__PURE__ */ new Set();
      for (const field of fields) {
        const original = typeof field === "string" ? this.fields_map[field] : field;
        const df = original && compactRateLabel(this, original);
        if (!df || seen.has(df.fieldname) || df.hidden || !(this.editable_fields || df.in_list_view) || !this.frm.get_perm(df.permlevel, "read") || frappe.model.layout_fields.includes(df.fieldtype))
          continue;
        seen.add(df.fieldname);
        this.update_default_colsize(df);
        df.colsize = Math.max(1, Math.min(12, Number(df.columns) || df.colsize || 1));
        if (df.fieldtype === "Link" && !df.formatter && df.parent) {
          const formatter = (_f = (_e = frappe.meta.docfield_map[df.parent]) == null ? void 0 : _e[df.fieldname]) == null ? void 0 : _f.formatter;
          if (formatter)
            df.formatter = formatter;
        }
        if (df.fieldname === "item_code" && df.fieldtype === "Link" && df.options === "Item") {
          const title = (_g = this.__retail_scroll_options) == null ? void 0 : _g.item_code_as_title;
          df.formatter = (value, field2, options, doc) => frappe.form.formatters.Link(value, field2, __spreadProps(__spreadValues({}, options), {
            label: title ? (doc == null ? void 0 : doc.item_name) || frappe.utils.get_link_title("Item", value) || value : value
          }), doc);
        }
        this.visible_columns.push([df, df.colsize]);
      }
    }
    function saveColumns(row, columns) {
      var _a;
      const save = ((_a = retail.column_preferences) == null ? void 0 : _a.supports(row.frm.doctype)) ? retail.column_preferences.save : frappe.model.user_settings.save.bind(frappe.model.user_settings);
      return save(row.frm.doctype, SETTINGS, {
        [row.grid.df.fieldname]: columns
      }).then((r) => {
        frappe.model.user_settings[row.frm.doctype] = r.message || r;
        row.grid.reset_grid();
      });
    }
    function configureHeader(grid) {
      const row = grid.header_row;
      if (!row || row.__retail_scroll_header)
        return;
      row.__retail_scroll_header = true;
      row.validate_columns_width = function() {
        var _a;
        if (!((_a = this.selected_columns_for_grid) == null ? void 0 : _a.length)) {
          frappe.throw(__("Select at least one column."));
        }
        for (const entry of this.selected_columns_for_grid) {
          const width = Number(entry.columns);
          if (!Number.isInteger(width) || width < 1 || width > 12) {
            frappe.throw(__("Each column width must be a whole number from 1 to 12."));
          }
        }
      };
      row.update_user_settings_for_grid = function() {
        return saveColumns(this, this.selected_columns_for_grid);
      };
      row.reset_user_settings_for_grid = function() {
        return saveColumns(this, []);
      };
      const render = row.render_selected_columns;
      row.render_selected_columns = function(...args) {
        const result = render.apply(this, args);
        for (const entry of this.selected_columns_for_grid || []) {
          $(this.fields_html_wrapper).find(".column-width").filter(function() {
            return this.dataset.fieldname === entry.fieldname;
          }).val(entry.columns).attr("value", entry.columns);
        }
        $(this.fields_html_wrapper).find(".column-width").on("change.retailPixels", (event) => {
          const entry = this.selected_columns_for_grid.find((column) => column.fieldname === event.target.dataset.fieldname);
          if (entry)
            delete entry.width_px;
        });
        return result;
      };
      const sortColumns = row.sort_columns;
      if (sortColumns)
        row.sort_columns = function(...args) {
          const pixels = new Map((this.selected_columns_for_grid || []).map((entry) => [entry.fieldname, entry.width_px]));
          const result = sortColumns.apply(this, args);
          for (const entry of this.selected_columns_for_grid) {
            if (Number.isFinite(pixels.get(entry.fieldname)))
              entry.width_px = pixels.get(entry.fieldname);
          }
          return result;
        };
      const setupDialog = row.setup_columns_for_dialog;
      if (setupDialog)
        row.setup_columns_for_dialog = function(...args) {
          var _a;
          const result = setupDialog.apply(this, args);
          for (const entry of this.selected_columns_for_grid) {
            const df = (_a = grid.visible_columns.find(([df2]) => df2.fieldname === entry.fieldname)) == null ? void 0 : _a[0];
            if (Number.isFinite(df == null ? void 0 : df.width_px))
              entry.width_px = df.width_px;
          }
          return result;
        };
    }
    function gridRows(grid) {
      return (grid.grid_rows || []).filter((row) => (row == null ? void 0 : row.doc) || (row == null ? void 0 : row.row));
    }
    function widthSignature(grid) {
      var _a, _b;
      const parts = [];
      const measured = [];
      const packing = grid.df.fieldname === "custom_retail_packing_detail";
      for (const [df] of grid.visible_columns || []) {
        parts.push(df.fieldname, df.label, df.columns, df.colsize, df.width_px);
        const compact = compactRateLabel(grid, df) !== df;
        if (packing && [
          "packing_name",
          "barcode",
          "packing_uom",
          "conversion_factor",
          "purchase_net_rate",
          "purchase_gross_rate",
          "selling_net_rate",
          "selling_gross_rate",
          "is_fast_plu_item"
        ].includes(df.fieldname))
          continue;
        if (!compact && (Number.isFinite(df.width_px) || ((_a = grid.user_defined_columns) == null ? void 0 : _a.some((column) => column.fieldname === df.fieldname))))
          continue;
        measured.push(df);
      }
      for (const row of gridRows(grid)) {
        for (const df of measured)
          parts.push((_b = row.doc) == null ? void 0 : _b[df.fieldname]);
      }
      return parts.join("");
    }
    function contentWidths(grid) {
      var _a, _b;
      const widths = {};
      const canvas = typeof document !== "undefined" ? document.createElement("canvas") : null;
      const context = canvas == null ? void 0 : canvas.getContext("2d");
      const font = typeof getComputedStyle === "function" ? getComputedStyle(grid.wrapper[0]).font : "14px sans-serif";
      if (context)
        context.font = font || "14px sans-serif";
      const measure = (text) => {
        const lines = String(text != null ? text : "").split(/\r?\n/);
        return Math.max(0, ...lines.map((line) => context ? context.measureText(line).width : line.length * 7));
      };
      const packingWidths = grid.df.fieldname === "custom_retail_packing_detail" ? {
        packing_name: 260,
        barcode: 200,
        packing_uom: 72,
        conversion_factor: 90,
        purchase_net_rate: 112,
        purchase_gross_rate: 112,
        selling_net_rate: 112,
        selling_gross_rate: 112,
        is_fast_plu_item: 72
      } : {};
      for (const [df] of grid.visible_columns || []) {
        if (packingWidths[df.fieldname]) {
          widths[df.fieldname] = packingWidths[df.fieldname];
          continue;
        }
        const compact = compactRateLabel(grid, df) !== df;
        if (!compact && Number.isFinite(df.width_px)) {
          widths[df.fieldname] = df.width_px;
          continue;
        }
        if (!compact && ((_a = grid.user_defined_columns) == null ? void 0 : _a.some((column) => column.fieldname === df.fieldname))) {
          widths[df.fieldname] = Math.max(1, Math.min(12, Number(df.columns) || df.colsize || 1)) * 80;
          continue;
        }
        let width = measure(__(df.label || df.fieldname)) + 40;
        for (const row of gridRows(grid)) {
          const value = (_b = row.doc) == null ? void 0 : _b[df.fieldname];
          let text = value != null ? value : "";
          if (frappe.format && value != null) {
            const html = frappe.format(value, df, { inline: true }, row.doc);
            const element = document.createElement("div");
            element.innerHTML = html;
            text = element.textContent || "";
          }
          width = Math.max(width, measure(text) + 32);
        }
        widths[df.fieldname] = Math.ceil(Math.min(320, Math.max(64, width)));
      }
      return widths;
    }
    function styleRow(grid, row) {
      var _a, _b, _c, _d, _e, _f, _g, _h, _i, _j, _k, _l, _m, _n, _o, _p;
      if (!(row == null ? void 0 : row.row))
        return;
      if (row.doc && !row.__retail_item_name_search && ((_a = grid.fields_map.item_code) == null ? void 0 : _a.options) === "Item") {
        row.__retail_item_name_search = true;
        const makeControl = row.make_control;
        row.make_control = function(column) {
          var _a2;
          if (column.df.fieldname !== "item_name")
            return makeControl.call(this, column);
          if (column.field)
            return;
          const df = __spreadProps(__spreadValues({}, grid.fields_map.item_code), { label: column.df.label, formatter: void 0 });
          const field = frappe.ui.form.make_control({
            df,
            parent: column.field_area,
            only_input: true,
            with_link_btn: true,
            doc: this.doc,
            doctype: this.doc.doctype,
            docname: this.doc.name,
            frm: grid.frm,
            grid,
            grid_row: this
          });
          field.get_query = (...args) => {
            const query = grid.get_field("item_code").get_query;
            return typeof query === "function" ? query(...args) : query;
          };
          field.is_title_link = () => true;
          field.refresh();
          (_a2 = field.$input) == null ? void 0 : _a2.addClass("input-sm").attr("placeholder", __("Search Item Name"));
          this.set_arrow_keys(field);
          column.field = field;
          this.on_grid_fields_dict.item_name = field;
          this.on_grid_fields.push(field);
        };
      }
      const itemColumn = (grid.visible_columns || []).find(([df]) => df.fieldname === "item_code" && df.fieldtype === "Link" && df.options === "Item");
      if (row.doc && ((_b = itemColumn == null ? void 0 : itemColumn[0]) == null ? void 0 : _b.formatter)) {
        const field = (_c = row.docfields) == null ? void 0 : _c.find((df) => df.fieldname === "item_code");
        if (field)
          field.formatter = itemColumn[0].formatter;
        const cell = (_e = (_d = row.columns) == null ? void 0 : _d.item_code) == null ? void 0 : _e.static_area;
        const html = itemColumn[0].formatter(row.doc.item_code, itemColumn[0], {}, row.doc);
        if (cell && cell.html() !== html)
          cell.html(html);
      }
      if (!row.doc) {
        (_k = (_j = (_i = (_h = (_g = (_f = row.row) == null ? void 0 : _f.find) == null ? void 0 : _g.call(_f, "[tabindex]")) == null ? void 0 : _h.removeAttr) == null ? void 0 : _i.call(_h, "tabindex")) == null ? void 0 : _j.off) == null ? void 0 : _k.call(_j, "focus");
        for (const [df] of grid.visible_columns || []) {
          if (compactRateLabel(grid, df) === df)
            continue;
          const cell = (_l = row.columns) == null ? void 0 : _l[df.fieldname];
          (_m = cell == null ? void 0 : cell.static_area) == null ? void 0 : _m.text(__(df.label));
          cell == null ? void 0 : cell.attr("title", __(((_n = grid.fields_map[df.fieldname]) == null ? void 0 : _n.label) || df.label));
        }
      }
      const options = grid.__retail_scroll_options;
      for (const [fieldname, cell] of Object.entries(row.search_columns || {})) {
        if (cell == null ? void 0 : cell[0])
          cell[0].dataset.fieldname = fieldname;
      }
      const cells = ((_o = row.row[0]) == null ? void 0 : _o.children) && Array.from(row.row[0].children);
      const signature = JSON.stringify([
        grid.__retail_content_widths,
        options == null ? void 0 : options.pin_field,
        grid.__retail_resizing,
        (grid.visible_columns || []).map(([df]) => df.fieldname)
      ]);
      if (cells && row.__retail_cell_style === signature && ((_p = row.__retail_styled_cells) == null ? void 0 : _p.length) === cells.length && cells.every((cell, index) => cell === row.__retail_styled_cells[index]))
        return;
      row.row.children(".col").each(function() {
        var _a2, _b2, _c2, _d2;
        const fieldname = this.dataset.fieldname;
        const column = (grid.visible_columns || []).find(([df]) => df.fieldname === fieldname);
        const width = column ? ((_a2 = grid.__retail_content_widths) == null ? void 0 : _a2[fieldname]) || 80 : this.classList.contains("row-index") ? 56 : 40;
        this.style.setProperty("--retail-column-width", `${width}px`);
        const grow = grid.df.fieldname === "custom_retail_packing_detail" ? { packing_name: 2, barcode: 1 }[fieldname] || 0 : width;
        this.style.setProperty("--retail-column-grow", column && fieldname !== grid.__retail_resizing ? String(grow) : "0");
        this.classList.toggle("retail-grid-data-column", Boolean(column));
        this.classList.toggle("retail-grid-pinned", fieldname === (options == null ? void 0 : options.pin_field) && ((_d2 = (_c2 = (_b2 = grid.visible_columns) == null ? void 0 : _b2[0]) == null ? void 0 : _c2[0]) == null ? void 0 : _d2.fieldname) === fieldname);
      });
      row.row.children("[data-fieldname]").off("touchmove");
      if (cells) {
        row.__retail_cell_style = signature;
        row.__retail_styled_cells = cells;
      }
    }
    function currentColumns(grid) {
      return grid.visible_columns.map(([df]) => __spreadValues({
        fieldname: df.fieldname,
        columns: Math.max(1, Math.min(12, Number(df.columns) || df.colsize || 1))
      }, Number.isFinite(df.width_px) ? { width_px: df.width_px } : {}));
    }
    function configureDirectColumns(grid) {
      var _a;
      const header = grid.header_row;
      if (!((_a = header == null ? void 0 : header.row) == null ? void 0 : _a[0]) || header.__retail_direct_columns)
        return;
      header.__retail_direct_columns = true;
      let dragged;
      for (const cell of header.row[0].querySelectorAll(".retail-grid-data-column")) {
        cell.draggable = true;
        cell.title = __("Drag to move column; drag the edge to resize.");
        cell.addEventListener("dragstart", (event) => {
          dragged = cell.dataset.fieldname;
          event.dataTransfer.setData("text/plain", dragged);
          event.dataTransfer.effectAllowed = "move";
        });
        cell.addEventListener("dragover", (event) => {
          if (dragged) {
            event.preventDefault();
            event.dataTransfer.dropEffect = "move";
          }
        });
        cell.addEventListener("drop", (event) => {
          if (!dragged)
            return;
          event.preventDefault();
          const columns = currentColumns(grid);
          const source = columns.findIndex((column) => column.fieldname === dragged);
          const target = columns.findIndex((column) => column.fieldname === cell.dataset.fieldname);
          if (source >= 0 && target >= 0 && source !== target) {
            columns.splice(target, 0, columns.splice(source, 1)[0]);
            saveColumns(header, columns);
          }
          dragged = null;
        });
        cell.addEventListener("dragend", () => {
          dragged = null;
        });
        const handle = document.createElement("span");
        handle.className = "retail-grid-resize-handle";
        handle.title = __("Drag to resize column");
        handle.addEventListener("pointerdown", (event) => {
          event.preventDefault();
          event.stopPropagation();
          cell.draggable = false;
          const start = event.clientX;
          const width = cell.getBoundingClientRect().width;
          const columns = currentColumns(grid);
          const column = columns.find((column2) => column2.fieldname === cell.dataset.fieldname);
          for (const entry of columns) {
            const heading = Array.from(header.row[0].children).find((element) => element.dataset.fieldname === entry.fieldname);
            entry.width_px = Math.round((heading == null ? void 0 : heading.getBoundingClientRect().width) || grid.__retail_content_widths[entry.fieldname]);
            grid.__retail_content_widths[entry.fieldname] = entry.width_px;
          }
          grid.__retail_resizing = column.fieldname;
          const direction = frappe.utils.is_rtl() ? -1 : 1;
          const move = (event2) => {
            const pixels = Math.round(Math.max(64, Math.min(960, width + direction * (event2.clientX - start))));
            column.width_px = pixels;
            grid.__retail_content_widths[column.fieldname] = pixels;
            grid.wrapper[0].style.setProperty("--retail-grid-width", `${138 + Object.values(grid.__retail_content_widths).reduce((sum, value) => sum + value, 0)}px`);
            [header, grid.header_search, ...gridRows(grid)].forEach((row) => styleRow(grid, row));
          };
          const finish = () => {
            document.removeEventListener("pointermove", move);
            document.removeEventListener("pointerup", finish);
            document.removeEventListener("pointercancel", cancel);
            cell.draggable = true;
            for (const entry of columns) {
              const heading = Array.from(header.row[0].children).find((element) => element.dataset.fieldname === entry.fieldname);
              entry.width_px = Math.round((heading == null ? void 0 : heading.getBoundingClientRect().width) || entry.width_px);
            }
            delete grid.__retail_resizing;
            saveColumns(header, columns);
          };
          const cancel = () => {
            document.removeEventListener("pointermove", move);
            document.removeEventListener("pointerup", finish);
            document.removeEventListener("pointercancel", cancel);
            cell.draggable = true;
            delete grid.__retail_resizing;
            safeLayout(grid);
          };
          document.addEventListener("pointermove", move);
          document.addEventListener("pointerup", finish);
          document.addEventListener("pointercancel", cancel);
        });
        cell.appendChild(handle);
      }
    }
    function layout(grid) {
      if (!grid.wrapper || grid.__retail_resizing)
        return;
      grid.wrapper.addClass("retail-scrollable-grid");
      const container = grid.wrapper.find(".form-grid-container")[0];
      if (!container)
        return;
      container.setAttribute("aria-label", __("Scrollable table"));
      container.setAttribute("tabindex", "0");
      const signature = widthSignature(grid);
      if (signature !== grid.__retail_width_signature || !grid.__retail_content_widths) {
        grid.__retail_content_widths = contentWidths(grid);
        grid.__retail_width_signature = signature;
      }
      const totalWidth = 138 + (grid.visible_columns || []).reduce(
        (sum, [df]) => {
          var _a;
          return sum + (((_a = grid.__retail_content_widths) == null ? void 0 : _a[df.fieldname]) || 0);
        },
        0
      );
      grid.wrapper[0].style.setProperty("--retail-grid-width", `${totalWidth}px`);
      configureHeader(grid);
      [grid.header_row, grid.header_search, ...gridRows(grid)].forEach(
        (row) => styleRow(grid, row)
      );
      configureDirectColumns(grid);
    }
    function scrollPositions(grid) {
      var _a;
      const nodes = [];
      const add = (element) => {
        if (element && typeof element.scrollTop === "number" && !nodes.includes(element))
          nodes.push(element);
      };
      const root = (_a = grid.wrapper) == null ? void 0 : _a[0];
      if (root == null ? void 0 : root.querySelectorAll)
        root.querySelectorAll(".form-grid-container").forEach(add);
      let node = root;
      while (node) {
        add(node);
        node = node.parentElement;
      }
      if (typeof document !== "undefined")
        add(document.scrollingElement);
      return nodes.map((element) => ({ element, top: element.scrollTop || 0, left: element.scrollLeft || 0 }));
    }
    function restoreScroll(positions) {
      for (const { element, top, left } of positions || []) {
        if (element.scrollTop !== top)
          element.scrollTop = top;
        if (element.scrollLeft !== left)
          element.scrollLeft = left;
      }
    }
    function pageScroll() {
      const scrolling = typeof document !== "undefined" ? document.scrollingElement : null;
      return { x: window.scrollX || 0, y: window.scrollY || (scrolling == null ? void 0 : scrolling.scrollTop) || 0 };
    }
    function holdPage(positions, page) {
      var _a, _b, _c, _d;
      const jq = globalThis.jQuery || globalThis.$;
      try {
        (_b = (_a = jq == null ? void 0 : jq("html, body")) == null ? void 0 : _a.stop) == null ? void 0 : _b.call(_a, true, false);
      } catch (error) {
        (_d = (_c = globalThis.console) == null ? void 0 : _c.error) == null ? void 0 : _d.call(_c, error);
      }
      restoreScroll(positions);
      if (!page || typeof window.scrollTo !== "function")
        return;
      const x = window.scrollX || 0;
      const y = window.scrollY || 0;
      if (x !== page.x || y !== page.y)
        window.scrollTo(page.x, page.y);
    }
    function keepPlace(positions, page) {
      holdPage(positions, page);
      for (const delay of [0, 120, 280])
        setTimeout(() => holdPage(positions, page), delay);
    }
    function stripHeadingJump(grid) {
      var _a, _b, _c, _d, _e, _f, _g;
      (_g = (_f = (_e = (_d = (_c = (_b = (_a = grid.header_row) == null ? void 0 : _a.row) == null ? void 0 : _b.find) == null ? void 0 : _c.call(_b, "[tabindex]")) == null ? void 0 : _d.removeAttr) == null ? void 0 : _e.call(_d, "tabindex")) == null ? void 0 : _f.off) == null ? void 0 : _g.call(_f, "focus");
    }
    function parkFocus(grid) {
      var _a, _b, _c, _d, _e, _f, _g, _h, _i;
      const active = (_a = globalThis.document) == null ? void 0 : _a.activeElement;
      const root = (_b = grid.wrapper) == null ? void 0 : _b[0];
      if (!active || active === document.body || !((_c = root == null ? void 0 : root.contains) == null ? void 0 : _c.call(root, active)))
        return;
      const row = (_d = active.closest) == null ? void 0 : _d.call(active, ".grid-row");
      grid.__retail_active_row = {
        name: ((_e = row == null ? void 0 : row.getAttribute) == null ? void 0 : _e.call(row, "data-name")) || "",
        field: ((_f = active.getAttribute) == null ? void 0 : _f.call(active, "data-fieldname")) || ((_i = (_h = (_g = active.closest) == null ? void 0 : _g.call(active, "[data-fieldname]")) == null ? void 0 : _h.getAttribute) == null ? void 0 : _i.call(_h, "data-fieldname")) || ""
      };
      let park = document.getElementById("retail-focus-park");
      if (!park) {
        park = document.createElement("div");
        park.id = "retail-focus-park";
        park.tabIndex = -1;
        park.setAttribute("aria-hidden", "true");
        park.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;pointer-events:none";
        document.body.appendChild(park);
      }
      try {
        park.focus({ preventScroll: true });
      } catch (error) {
        park.focus();
      }
    }
    function refocusEdited(grid) {
      var _a, _b, _c, _d, _e, _f, _g, _h, _i, _j;
      const kept = grid.__retail_active_row;
      if (!(kept == null ? void 0 : kept.name))
        return;
      const row = (_a = grid.grid_rows_by_docname) == null ? void 0 : _a[kept.name];
      const input = kept.field && ((_d = (_c = (_b = row == null ? void 0 : row.on_grid_fields_dict) == null ? void 0 : _b[kept.field]) == null ? void 0 : _c.$input) == null ? void 0 : _d[0]) || ((_i = (_h = (_g = (_f = (_e = row == null ? void 0 : row.row) == null ? void 0 : _e.find) == null ? void 0 : _f.call(_e, "input,textarea,select")) == null ? void 0 : _g.filter) == null ? void 0 : _h.call(_g, ":visible:first")) == null ? void 0 : _i[0]);
      if (!input || document.activeElement === input)
        return;
      try {
        input.focus({ preventScroll: true });
      } catch (error) {
        (_j = input.focus) == null ? void 0 : _j.call(input);
      }
    }
    function silenceScroll(grid) {
      var _a;
      if (typeof frappe === "undefined")
        return;
      frappe.flags = frappe.flags || {};
      const previous = frappe.flags.disable_auto_scroll;
      frappe.flags.disable_auto_scroll = true;
      (_a = globalThis.clearTimeout) == null ? void 0 : _a.call(globalThis, grid.__retail_scroll_release);
      grid.__retail_scroll_release = setTimeout(() => {
        frappe.flags.disable_auto_scroll = previous;
      }, 400);
    }
    function safeLayout(grid) {
      var _a, _b;
      try {
        layout(grid);
      } catch (error) {
        (_b = (_a = globalThis.console) == null ? void 0 : _a.error) == null ? void 0 : _b.call(_a, error);
      }
    }
    function bindInteractions(grid) {
      let popup;
      const closePopup = () => {
        if (!popup)
          return;
        popup.parent.appendChild(popup.list);
        popup.host.remove();
        popup = null;
        window.removeEventListener("scroll", reposition, true);
        window.removeEventListener("resize", reposition);
      };
      const reposition = () => {
        if (!popup)
          return;
        if (!popup.input.isConnected || popup.list.hidden) {
          closePopup();
          return;
        }
        const rect = popup.input.getBoundingClientRect();
        const viewport = grid.wrapper.find(".form-grid-container")[0].getBoundingClientRect();
        if (rect.right < viewport.left || rect.left > viewport.right || rect.bottom < 0 || rect.top > innerHeight) {
          popup.input.dispatchEvent(new Event("blur"));
          closePopup();
          return;
        }
        const width = Math.min(Math.max(
          rect.width,
          popup.list.classList.contains("retail-packing-results") ? 560 : 280
        ), innerWidth - 16);
        const below = innerHeight - rect.bottom - 12;
        const above = below < 180 && rect.top > below;
        Object.assign(popup.host.style, {
          width: `${width}px`,
          left: `${Math.max(8, Math.min(rect.left, innerWidth - width - 8))}px`,
          top: above ? "auto" : `${rect.bottom}px`,
          bottom: above ? `${innerHeight - rect.top}px` : "auto"
        });
        popup.list.style.maxHeight = `${Math.max(
          60,
          Math.min(300, above ? rect.top - 12 : below)
        )}px`;
      };
      grid.wrapper.on("awesomplete-open.retailScroll", "input", function() {
        if (!this.closest(".data-row"))
          return;
        closePopup();
        const parent = this.closest(".awesomplete");
        const list = parent == null ? void 0 : parent.querySelector("ul");
        if (!list)
          return;
        const host = document.createElement("div");
        host.className = "awesomplete retail-grid-autocomplete";
        document.body.appendChild(host);
        host.appendChild(list);
        popup = { input: this, parent, list, host };
        reposition();
        window.addEventListener("scroll", reposition, true);
        window.addEventListener("resize", reposition);
      }).on("awesomplete-close.retailScroll", "input", closePopup);
      grid.wrapper.on(
        "focusin.retailScroll",
        ".data-row input, .data-row select, .data-row textarea",
        function() {
          const cell = this.closest(".col");
          if (!cell || cell.classList.contains("retail-grid-pinned"))
            return;
          const container = grid.wrapper.find(".form-grid-container")[0];
          const bounds = container.getBoundingClientRect();
          const rect = cell.getBoundingClientRect();
          const pinned = this.closest(".data-row").querySelector(".retail-grid-pinned");
          const inset = innerWidth > 767 ? 96 + ((pinned == null ? void 0 : pinned.offsetWidth) || 0) : 0;
          const rtl = frappe.utils.is_rtl();
          const left = bounds.left + (rtl ? 0 : inset);
          const right = bounds.right - (rtl ? inset : 0);
          if (rect.left < left)
            container.scrollLeft -= left - rect.left;
          else if (rect.right > right)
            container.scrollLeft += rect.right - right;
        }
      );
    }
    function enable(frm, fieldname, options = {}) {
      var _a, _b;
      const grid = (_a = frm.fields_dict[fieldname]) == null ? void 0 : _a.grid;
      if (!grid || grid.__retail_scroll_options || grid.template && !((_b = grid.meta) == null ? void 0 : _b.editable_grid))
        return;
      grid.__retail_scroll_options = __spreadValues({ pin_field: "item_code" }, options);
      grid.setup_visible_columns = setupColumns;
      const setupFields = grid.setup_fields;
      grid.setup_fields = function(...args) {
        var _a2;
        const previous = JSON.stringify(
          (this.visible_columns || []).map(([df, width]) => [df.fieldname, width])
        );
        const result = setupFields.apply(this, args);
        this.visible_columns = [];
        this.setup_visible_columns();
        const current = JSON.stringify(
          this.visible_columns.map(([df, width]) => [df.fieldname, width])
        );
        if (previous !== current && ((_a2 = this.grid_rows) == null ? void 0 : _a2.length)) {
          this.grid_rows = [];
          this.wrapper.find(".grid-body .grid-row").remove();
        }
        return result;
      };
      const renderResultRows = grid.render_result_rows;
      if (typeof renderResultRows === "function" && !renderResultRows.__retail_page_layout) {
        grid.render_result_rows = function(...args) {
          parkFocus(this);
          silenceScroll(this);
          const positions = scrollPositions(this);
          const page = pageScroll();
          const result = renderResultRows.apply(this, args);
          stripHeadingJump(this);
          safeLayout(this);
          keepPlace(positions, page);
          return result;
        };
        grid.render_result_rows.__retail_page_layout = true;
      }
      const makeHead = grid.make_head;
      if (typeof makeHead === "function" && !makeHead.__retail_no_header_jump) {
        grid.make_head = function(...args) {
          const result = makeHead.apply(this, args);
          stripHeadingJump(this);
          return result;
        };
        grid.make_head.__retail_no_header_jump = true;
      }
      grid.scroll_to_top = () => {
      };
      const pagination = grid.grid_pagination;
      if ((pagination == null ? void 0 : pagination.go_to_last_page_to_add_row) && !pagination.__retail_keep_place) {
        pagination.__retail_keep_place = true;
        const goToLast = pagination.go_to_last_page_to_add_row;
        pagination.go_to_last_page_to_add_row = function(...args) {
          const scrollTo = frappe.utils.scroll_to;
          frappe.utils.scroll_to = () => {
          };
          try {
            return goToLast.apply(this, args);
          } finally {
            frappe.utils.scroll_to = scrollTo;
          }
        };
      }
      const focusRow = grid.set_focus_on_row;
      if (typeof focusRow === "function" && !focusRow.__retail_keep_place) {
        grid.set_focus_on_row = function(idx) {
          var _a2, _b2, _c, _d, _e;
          if (!((_a2 = this.allow_on_grid_editing) == null ? void 0 : _a2.call(this)))
            return focusRow.call(this, idx);
          let index = idx == null && idx !== 0 ? (((_b2 = this.grid_rows) == null ? void 0 : _b2.length) || 1) - 1 : idx;
          const keptName = idx === 0 ? (_c = this.__retail_active_row) == null ? void 0 : _c.name : "";
          if (keptName) {
            const found = (this.grid_rows || []).findIndex((row2) => {
              var _a3;
              return ((_a3 = row2 == null ? void 0 : row2.doc) == null ? void 0 : _a3.name) === keptName;
            });
            if (found > 0)
              index = found;
          }
          const positions = scrollPositions(this);
          const page = pageScroll();
          const row = (_d = this.grid_rows) == null ? void 0 : _d[index];
          if (!(row == null ? void 0 : row.toggle_editable_row))
            return;
          const field = (_e = this.__retail_active_row) == null ? void 0 : _e.field;
          setTimeout(() => {
            var _a3, _b3, _c2, _d2, _e2, _f, _g, _h, _i, _j;
            if (!row.row)
              return;
            row.toggle_editable_row(true);
            const input = field && ((_c2 = (_b3 = (_a3 = row.on_grid_fields_dict) == null ? void 0 : _a3[field]) == null ? void 0 : _b3.$input) == null ? void 0 : _c2[0]) || ((_h = (_g = (_f = (_e2 = (_d2 = row.row).find) == null ? void 0 : _e2.call(_d2, 'input[type="Text"],textarea,select')) == null ? void 0 : _f.filter) == null ? void 0 : _g.call(_f, ":visible:first")) == null ? void 0 : _h[0]);
            try {
              (_i = input == null ? void 0 : input.focus) == null ? void 0 : _i.call(input, { preventScroll: true });
            } catch (error) {
              (_j = input == null ? void 0 : input.focus) == null ? void 0 : _j.call(input);
            }
            holdPage(positions, page);
          }, 100);
        };
        grid.set_focus_on_row.__retail_keep_place = true;
      }
      const refresh = grid.refresh;
      grid.refresh = function(...args) {
        var _a2, _b2, _c, _d;
        try {
          parkFocus(this);
          silenceScroll(this);
          const positions = scrollPositions(this);
          const page = pageScroll();
          const scroll = ((_a2 = this.wrapper) == null ? void 0 : _a2.find(".form-grid-container").scrollLeft()) || 0;
          const result = refresh.apply(this, args);
          stripHeadingJump(this);
          safeLayout(this);
          (_b2 = this.wrapper) == null ? void 0 : _b2.find(".form-grid-container").scrollLeft(scroll);
          keepPlace(positions, page);
          refocusEdited(this);
          holdPage(positions, page);
          return result;
        } catch (error) {
          (_d = (_c = globalThis.console) == null ? void 0 : _c.error) == null ? void 0 : _d.call(_c, error);
        }
      };
      const fitColumns = frappe.utils.debounce(() => safeLayout(grid), 100);
      grid.__retail_fit_columns = fitColumns;
      const refreshField = grid.refresh_field;
      if (refreshField) {
        grid.refresh_field = function(...args) {
          const result = refreshField.apply(this, args);
          fitColumns();
          return result;
        };
      }
      grid.debounced_refresh = frappe.utils.debounce(grid.refresh.bind(grid), 100);
      $(frm.wrapper).on(`grid-row-render.retailScroll_${fieldname}`, (_event, row) => {
        var _a2, _b2;
        if (row.grid !== grid)
          return;
        try {
          styleRow(grid, row);
        } catch (error) {
          (_b2 = (_a2 = globalThis.console) == null ? void 0 : _a2.error) == null ? void 0 : _b2.call(_a2, error);
        }
        fitColumns();
      });
      grid.reset_grid();
      bindInteractions(grid);
    }
    function register(doctype, fieldname, options = {}) {
      const key = `${doctype}:${fieldname}`;
      if (registrations.has(key))
        return;
      registrations.add(key);
      frappe.ui.form.on(doctype, {
        refresh(frm) {
          enable(frm, fieldname, options);
        }
      });
    }
    retail.scrollable_grid = {
      enable,
      register,
      scheduleLayout(grid) {
        var _a;
        (_a = grid.__retail_fit_columns) == null ? void 0 : _a.call(grid);
      }
    };
    function boot() {
      var _a, _b, _c;
      if (!((_c = (_b = (_a = window.frappe) == null ? void 0 : _a.ui) == null ? void 0 : _b.form) == null ? void 0 : _c.on)) {
        setTimeout(boot, 100);
        return;
      }
      register("Purchase Order", "items");
      register("Purchase Invoice", "items");
      register("Purchase Receipt", "items");
      register("Material Request", "items");
      register("Stock Reconciliation", "items");
      register("Stock Entry", "items");
      register("Delivery Note", "items");
      register("Quotation", "items");
      register("Supplier Quotation", "items");
      register("Request for Quotation", "items");
      register("Sales Order", "items");
      register("Sales Invoice", "items");
      register("POS Invoice", "items");
      register("Promo Price", "products", { pin_field: "item" });
      register("Item", "custom_retail_packing_detail", {
        pin_field: "barcode"
      });
    }
    boot();
  })();

  // ../retail/retail/public/js/utils/viewport_scrollbar.js
  (() => {
    const selector = ".form-grid-container, .report-wrapper .dt-scrollable, .report-wrapper .table-responsive, .report-content .dt-scrollable, .report-content .table-responsive";
    const entries = /* @__PURE__ */ new Map();
    let queued = false;
    const assign = (style, key, value) => {
      if (style[key] !== value)
        style[key] = value;
    };
    function schedule() {
      if (queued)
        return;
      queued = true;
      requestAnimationFrame(update);
    }
    function attach(source) {
      const bar = document.createElement("div");
      bar.className = "retail-viewport-scrollbar";
      bar.setAttribute("role", "region");
      bar.setAttribute("aria-label", "Scroll table columns");
      bar.tabIndex = 0;
      const spacer = bar.appendChild(document.createElement("div"));
      bar.hidden = true;
      document.body.appendChild(bar);
      const fromSource = () => {
        bar.scrollLeft = source.scrollLeft;
      };
      bar.addEventListener("scroll", () => {
        if (!bar.hidden && Math.abs(source.scrollLeft - bar.scrollLeft) > 1)
          source.scrollLeft = bar.scrollLeft;
      }, { passive: true });
      source.addEventListener("scroll", fromSource, { passive: true });
      const resize = new ResizeObserver(schedule);
      resize.observe(source);
      entries.set(source, { bar, spacer, resize, fromSource });
    }
    function update() {
      queued = false;
      document.querySelectorAll(selector).forEach((source) => {
        if (!entries.has(source))
          attach(source);
      });
      for (const [source, entry] of entries) {
        const { bar, spacer } = entry;
        if (!source.isConnected) {
          entry.resize.disconnect();
          source.removeEventListener("scroll", entry.fromSource);
          bar.remove();
          entries.delete(source);
          continue;
        }
        const rect = source.getBoundingClientRect();
        let left = Math.max(0, rect.left + source.clientLeft);
        let right = Math.min(innerWidth, rect.left + source.clientLeft + source.clientWidth);
        let top = Math.max(0, rect.top);
        let bottom = Math.min(innerHeight, rect.bottom);
        for (let parent = source.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
          const css = getComputedStyle(parent);
          const bounds = parent.getBoundingClientRect();
          if (/(auto|scroll|hidden|clip)/.test(css.overflowY)) {
            top = Math.max(top, bounds.top);
            bottom = Math.min(bottom, bounds.bottom);
          }
          if (/(auto|scroll|hidden|clip)/.test(css.overflowX)) {
            left = Math.max(left, bounds.left);
            right = Math.min(right, bounds.right);
          }
        }
        const visible = source.getClientRects().length && source.scrollWidth > source.clientWidth + 2 && bottom - top > 48 && right - left > 80 && !source.querySelector(".grid-row-open") && /auto|scroll/.test(getComputedStyle(source).overflowX);
        bar.hidden = !visible;
        if (!visible)
          continue;
        assign(bar.style, "left", `${left}px`);
        assign(bar.style, "top", `${bottom - 18}px`);
        assign(bar.style, "width", `${right - left}px`);
        assign(bar.style, "direction", getComputedStyle(source).direction);
        assign(bar.style, "zIndex", source.closest(".modal") ? "1060" : "1035");
        assign(spacer.style, "width", `${source.scrollWidth - source.clientWidth + right - left}px`);
        bar.scrollLeft = source.scrollLeft;
      }
    }
    function boot() {
      if (!document.body)
        return document.addEventListener("DOMContentLoaded", boot, { once: true });
      new MutationObserver((records) => {
        if (records.some((record) => {
          var _a, _b;
          return !((_b = (_a = record.target).closest) == null ? void 0 : _b.call(_a, ".retail-viewport-scrollbar"));
        }))
          schedule();
      }).observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["class", "style", "hidden"]
      });
      window.addEventListener("scroll", schedule, { capture: true, passive: true });
      window.addEventListener("resize", schedule, { passive: true });
      schedule();
    }
    boot();
  })();

  // ../retail/retail/public/js/retail_keyboard.js
  (() => {
    frappe.provide("retail.keyboard");
    const api = retail.keyboard;
    if (api.installed)
      return;
    api.installed = true;
    api.doctypes || (api.doctypes = {});
    api.children || (api.children = {});
    const scanNames = ["scan_barcode", "barcode", "item_barcode"];
    const native = "textarea,select,button,a,[contenteditable]:not([contenteditable=false]),[role=button]";
    let generation = 0;
    let pending = 0;
    const visible = (el) => !!el && $(el).is(":visible");
    const enabled = (el) => visible(el) && !el.disabled && !el.readOnly && !el.closest('[aria-disabled="true"],.disabled');
    const frozen = () => $("#freeze:not(.grid-form):visible,.freeze:not(.grid-form):visible").length;
    const blocked = (includeFreeze = true) => window.cur_dialog || includeFreeze && frozen() || $(".modal:visible,.dropdown-menu:visible,[role=listbox]:visible,.awesomplete > ul:visible,.datepicker.active:visible").length;
    const current = () => {
      const frm = window.cur_frm;
      return frappe.get_route()[0] === "Form" && visible(frm == null ? void 0 : frm.wrapper) ? frm : null;
    };
    const scanField = (frm) => {
      var _a;
      const override = (_a = api.doctypes[frm.doctype]) == null ? void 0 : _a.scan_field;
      return (override === false ? [] : override ? [override] : scanNames).map((name) => frm.fields_dict[name]).find((field) => {
        var _a2;
        return field && !field.df.hidden && !field.df.read_only && !field.grid && enabled((_a2 = field.$input) == null ? void 0 : _a2[0]);
      });
    };
    function reveal(input) {
      var _a, _b, _c;
      if (!(input == null ? void 0 : input.getBoundingClientRect))
        return;
      const margin = 12;
      if (((_a = input.closest) == null ? void 0 : _a.call(input, ".form-grid-container")) || ((_b = input.closest) == null ? void 0 : _b.call(input, ".retail-scrollable-grid")) || ((_c = input.closest) == null ? void 0 : _c.call(input, ".form-grid"))) {
        const container = input.closest(".retail-scrollable-grid .form-grid-container");
        const row = input.closest(".data-row");
        if (!container || !row || input.closest(".retail-grid-pinned"))
          return;
        const bounds = container.getBoundingClientRect();
        let left = Math.max(0, bounds.left) + margin;
        let right = Math.min(window.innerWidth, bounds.right) - margin;
        for (const pinned of row.querySelectorAll(".row-check, .row-index, .retail-grid-pinned")) {
          if (getComputedStyle(pinned).position !== "sticky")
            continue;
          const pin = pinned.getBoundingClientRect();
          if (getComputedStyle(container).direction === "rtl")
            right = Math.min(right, pin.left - margin);
          else
            left = Math.max(left, pin.right + margin);
        }
        const cell = input.getBoundingClientRect();
        const dx = cell.left < left ? cell.left - left : cell.right > right ? cell.right - right : 0;
        if (dx)
          container.scrollBy({ left: dx, top: 0, behavior: "instant" });
        return;
      }
      if (!input.scrollIntoView)
        return;
      input.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
      const viewportHeight = window.innerHeight;
      let top = margin;
      const rect = input.getBoundingClientRect();
      for (const bar of Array.from(document.querySelectorAll(".sticky-top, .navbar, .page-head, .form-tabs-list")).sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)) {
        const style = getComputedStyle(bar);
        const bounds = bar.getBoundingClientRect();
        if (!["fixed", "sticky"].includes(style.position) || style.visibility === "hidden" || !bounds.height || bounds.bottom <= 0 || bounds.top > top || bounds.right <= rect.left || bounds.left >= rect.right)
          continue;
        top = Math.max(top + bounds.height, bounds.bottom + margin);
      }
      const dy = rect.top < top ? rect.top - top : rect.bottom > viewportHeight - margin ? rect.bottom - viewportHeight + margin : 0;
      if (dy)
        window.scrollBy({ top: dy, left: 0, behavior: "instant" });
    }
    const focus = (field) => {
      var _a, _b;
      const input = (_a = field == null ? void 0 : field.$input) == null ? void 0 : _a[0];
      if (enabled(input)) {
        input.focus({ preventScroll: true });
        (_b = input.select) == null ? void 0 : _b.call(input);
        reveal(input);
      }
    };
    const consume = (event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    let selected = null;
    const expanded = (row) => {
      var _a;
      return visible((_a = row.grid_form) == null ? void 0 : _a.wrapper);
    };
    const controls = (row) => {
      const config = api.children[row.doc.doctype] || {};
      const fields = expanded(row) ? (row.grid_form.fields || Object.values(row.grid_form.fields_dict)).map((field) => ({ df: field.df, field, cell: field.$wrapper || field.wrapper })) : (row.columns_list || []).map((column) => ({ df: column.df, field: column.field, cell: column }));
      return fields.filter(
        ({ df, field, cell }) => {
          var _a, _b, _c, _d, _e, _f;
          return !df.hidden && !df.hidden_due_to_dependency && !df.read_only && !df.disabled && !df.is_virtual && !((_a = config.skip) == null ? void 0 : _a.includes(df.fieldname)) && !((_b = frappe.model.no_value_type) == null ? void 0 : _b.includes(df.fieldtype)) && !["Read Only", "Table", "Table MultiSelect"].includes(df.fieldtype) && visible($(cell)[0]) && !((_d = (_c = field == null ? void 0 : field.$input) == null ? void 0 : _c[0]) == null ? void 0 : _d.disabled) && !((_f = (_e = field == null ? void 0 : field.$input) == null ? void 0 : _e[0]) == null ? void 0 : _f.readOnly) && (!(field == null ? void 0 : field.get_status) || field.get_status() === "Write");
        }
      );
    };
    $('<style id="retail-keyboard-style">.retail-keyboard-selected{outline:2px solid var(--primary,#2490ef)!important;outline-offset:-2px;background-color:var(--control-bg,#f4f5f6)}</style>').appendTo(document.head);
    const clearSelection = () => {
      $(".retail-keyboard-selected").each(function() {
        const previous = $(this).data("retail-keyboard-tabindex");
        if (previous == null)
          $(this).removeAttr("tabindex");
        else
          $(this).attr("tabindex", previous);
      }).removeClass("retail-keyboard-selected");
      selected = null;
    };
    const select = (row, name) => {
      var _a;
      if (!expanded(row))
        row.toggle_editable_row(false);
      const entry = controls(row).find(({ df }) => df.fieldname === name);
      if (!entry) {
        clearSelection();
        return;
      }
      clearSelection();
      selected = { grid: row.grid, name: row.doc.name, fieldname: name };
      $(entry.cell).data("retail-keyboard-tabindex", (_a = $(entry.cell).attr("tabindex")) != null ? _a : null).addClass("retail-keyboard-selected").attr("tabindex", "-1")[0].focus({ preventScroll: true });
      reveal($(entry.cell)[0]);
    };
    const edit = (row, name) => {
      var _a;
      clearSelection();
      if (!expanded(row)) {
        if (row.grid.allow_on_grid_editing())
          row.activate();
        else {
          row.toggle_view(true);
          const token = generation;
          setTimeout(() => {
            var _a2;
            if (token === generation && expanded(row) && current() === row.grid.frm) {
              focus((_a2 = controls(row).find(({ df }) => df.fieldname === name)) == null ? void 0 : _a2.field);
            }
          }, 550);
        }
      }
      focus((_a = controls(row).find(({ df }) => df.fieldname === name)) == null ? void 0 : _a.field);
    };
    $(document).on("grid-row-render.retailKeyboard", (event, row) => {
      if ((selected == null ? void 0 : selected.grid) !== row.grid || selected.name !== row.doc.name)
        return;
      const name = selected.fieldname;
      queueMicrotask(() => {
        if ((selected == null ? void 0 : selected.name) === row.doc.name && selected.fieldname === name && (document.activeElement === document.body || document.activeElement.classList.contains("retail-keyboard-selected"))) {
          select(row.grid.grid_rows_by_docname[row.doc.name] || row, name);
        }
      });
    });
    async function settled(frm, field, token, scan = false) {
      var _a;
      pending++;
      try {
        await Promise.resolve();
        if (scan && ((_a = api.doctypes[frm.doctype]) == null ? void 0 : _a.when_scan_complete)) {
          await api.doctypes[frm.doctype].when_scan_complete(frm);
        }
        if (!scan) {
          for (let elapsed = 0; elapsed < 3e4; elapsed += 16) {
            if (token !== generation || current() !== frm || blocked(false))
              return false;
            if (!frozen() && !(field == null ? void 0 : field.inside_change_event))
              return true;
            await new Promise((resolve) => setTimeout(resolve, 16));
          }
          return false;
        }
        let quiet = 0;
        for (let elapsed = 0; elapsed < 3e4; elapsed += 100) {
          await new Promise((resolve) => setTimeout(resolve, 100));
          if (token !== generation || current() !== frm || blocked(false))
            return false;
          quiet = frozen() || frappe.request.ajax_count || (field == null ? void 0 : field.inside_change_event) || frappe.flags.trigger_from_barcode_scanner ? 0 : quiet + 100;
          if (quiet >= 700)
            return true;
        }
        return false;
      } finally {
        pending--;
      }
    }
    const headerFields = (frm) => (frm.fields || Object.values(frm.fields_dict)).filter((field) => {
      var _a;
      return !field.grid && !field.df.hidden && !field.df.hidden_due_to_dependency && !field.df.read_only && !field.df.disabled && !field.df.is_virtual && enabled((_a = field.$input) == null ? void 0 : _a[0]) && (!field.get_status || field.get_status() === "Write");
    });
    async function commit(frm, field, target, token, requireValue = true) {
      var _a;
      const value = (field == null ? void 0 : field.get_input_value) ? field.get_input_value() : target.value;
      if (requireValue && (field == null ? void 0 : field.df.reqd) && (value == null || String(value).trim() === "")) {
        (_a = frappe.show_alert) == null ? void 0 : _a.call(frappe, { message: __("Please fill {0}", [__(field.df.label || field.df.fieldname)]), indicator: "orange" });
        focus(field);
        return false;
      }
      try {
        if ((field == null ? void 0 : field.inside_change_event) && !await settled(frm, field, token))
          return false;
        if (field == null ? void 0 : field.parse_validate_and_set_in_model) {
          await field.parse_validate_and_set_in_model(value);
        }
        if (token !== generation || current() !== frm)
          return false;
        if ((field == null ? void 0 : field.df.invalid) || requireValue && (field == null ? void 0 : field.df.reqd) && (field == null ? void 0 : field.get_model_value) && [field.get_model_value()].some((v) => v == null || v === "")) {
          focus(field);
          return false;
        }
        if (token !== generation || current() !== frm)
          return false;
        target.blur();
        return await settled(frm, field, token);
      } catch (error) {
        if (token === generation && current() === frm)
          focus(field);
        console.error(error);
        return false;
      }
    }
    function firstCell(row) {
      var _a;
      const entries = controls(row);
      const preferred = (_a = api.children[row.doc.doctype]) == null ? void 0 : _a.first_field;
      return entries.find(({ df }) => df.fieldname === preferred) || entries[0];
    }
    async function focusItems(frm, token) {
      var _a, _b, _c, _d;
      const grid = (_b = frm.fields_dict[((_a = api.doctypes[frm.doctype]) == null ? void 0 : _a.items_field) || "items"]) == null ? void 0 : _b.grid;
      if (!(grid == null ? void 0 : grid.is_editable()) || ((_c = api.children[grid.df.options]) == null ? void 0 : _c.enabled) === false)
        return;
      let row = (_d = grid.grid_rows) == null ? void 0 : _d.find((row2) => row2.doc && firstCell(row2));
      if (!row && !grid.get_data().length && !grid.cannot_add_rows && !grid.df.cannot_add_rows) {
        const doc = grid.add_new_row(null, null, false);
        if (!doc || !await settled(frm, null, token))
          return;
        row = grid.grid_rows_by_docname[doc.name];
      }
      const first = row && firstCell(row);
      if (first)
        edit(row, first.df.fieldname);
    }
    async function nextCell(frm, row, name, token) {
      const grid = row.grid;
      const live = grid.grid_rows_by_docname[row.doc.name];
      if (!live || !grid.is_editable())
        return;
      const entries = controls(live);
      const index = entries.findIndex(({ df }) => df.fieldname === name);
      if (index < 0)
        return;
      if (entries[index + 1])
        return edit(live, entries[index + 1].df.fieldname);
      if (!live.doc.item_code && grid.docfields.some((df) => df.fieldname === "item_code")) {
        const first2 = firstCell(live);
        if (first2)
          edit(live, first2.df.fieldname);
        return;
      }
      if (grid.cannot_add_rows || grid.df.cannot_add_rows)
        return;
      if (expanded(live))
        live.toggle_view(false);
      const doc = grid.add_new_row(live.doc.idx + 1, null, false);
      if (!doc || !await settled(frm, null, token))
        return;
      if (!grid.grid_rows_by_docname[doc.name] && grid.grid_pagination) {
        const size = grid.grid_pagination.page_length;
        if (size)
          grid.grid_pagination.go_to_page(Math.ceil(doc.idx / size));
      }
      const added = grid.grid_rows_by_docname[doc.name];
      const first = added && firstCell(added);
      if (first)
        edit(added, first.df.fieldname);
    }
    function arrowEntries(frm) {
      const headers = new Set(headerFields(frm));
      return (frm.fields || Object.values(frm.fields_dict)).flatMap((field) => {
        var _a, _b, _c;
        const grid = field.grid;
        if (!grid)
          return headers.has(field) ? [{ field }] : [];
        if (field.df.hidden || field.df.hidden_due_to_dependency || !grid.is_editable() || ((_a = api.children[grid.df.options]) == null ? void 0 : _a.enabled) === false)
          return [];
        const entries = (grid.grid_rows || []).flatMap((row) => row.doc ? controls(row).map(({ df }) => ({ row, name: df.fieldname })) : []);
        if (!entries.length && !grid.get_data().length && field.df.fieldname === (((_b = api.doctypes[frm.doctype]) == null ? void 0 : _b.items_field) || "items") && !grid.cannot_add_rows && !grid.df.cannot_add_rows && visible(((_c = field.$wrapper) == null ? void 0 : _c[0]) || field.wrapper))
          return [{ grid }];
        return entries;
      });
    }
    function entryRect(entry) {
      var _a, _b, _c, _d;
      const element = ((_b = (_a = entry.field) == null ? void 0 : _a.$input) == null ? void 0 : _b[0]) || (entry.grid ? $(entry.grid.wrapper)[0] : $((_c = controls(entry.row).find(({ df }) => df.fieldname === entry.name)) == null ? void 0 : _c.cell)[0]);
      return (_d = element == null ? void 0 : element.getBoundingClientRect) == null ? void 0 : _d.call(element);
    }
    function arrowDestination(frm, row, name, field, key) {
      const entries = arrowEntries(frm);
      const origin = entries.find((entry) => row ? entry.row === row && entry.name === name : entry.field === field);
      if (!origin)
        return;
      const from = entryRect(origin);
      if (!from)
        return;
      const horizontal = ["ArrowLeft", "ArrowRight"].includes(key);
      const forward = ["ArrowDown", "ArrowRight"].includes(key);
      const center = (rect, axis) => axis === "x" ? (rect.left + rect.right) / 2 : (rect.top + rect.bottom) / 2;
      let best, bestScore = Infinity;
      for (const entry of entries) {
        if (entry === origin)
          continue;
        const rect = entryRect(entry);
        if (!rect || rect.right <= rect.left || rect.bottom <= rect.top)
          continue;
        const overlap = horizontal ? Math.min(from.bottom, rect.bottom) - Math.max(from.top, rect.top) : Math.min(from.right, rect.right) - Math.max(from.left, rect.left);
        if (overlap <= 0)
          continue;
        const delta = center(rect, horizontal ? "x" : "y") - center(from, horizontal ? "x" : "y");
        if (forward ? delta <= 1 : delta >= -1)
          continue;
        const deviation = Math.abs(center(rect, horizontal ? "y" : "x") - center(from, horizontal ? "y" : "x"));
        const score = Math.abs(delta) + deviation * 0.25;
        if (score < bestScore) {
          best = entry;
          bestScore = score;
        }
      }
      return best;
    }
    async function focusArrowEntry(next, frm, token) {
      if (next.grid)
        return focusItems(frm, token);
      if (next.row) {
        const live = next.row.grid.grid_rows_by_docname[next.row.doc.name];
        if (live)
          edit(live, next.name);
      } else
        focus(next.field);
    }
    document.addEventListener("focusin", (event) => {
      var _a;
      const frm = current();
      if (!frm || ((_a = api.doctypes[frm.doctype]) == null ? void 0 : _a.enabled) === false || window.cur_dialog || !frm.wrapper.contains(event.target))
        return;
      queueMicrotask(() => {
        if (document.activeElement === event.target && current() === frm)
          reveal(event.target);
      });
    }, true);
    document.addEventListener("pointerdown", () => {
      generation++;
      clearSelection();
    }, true);
    frappe.router.on("change", () => {
      generation++;
      clearSelection();
    });
    document.addEventListener("keydown", (event) => {
      var _a, _b, _c, _d, _e, _f, _g, _h, _i, _j, _k;
      const repeatedEnter = event.repeat && event.key === "Enter";
      const token = repeatedEnter ? generation : ++generation;
      const frm = current();
      if (!frm || ((_a = api.doctypes[frm.doctype]) == null ? void 0 : _a.enabled) === false || event.isComposing || event.keyCode === 229)
        return;
      if (event.ctrlKey || event.metaKey || event.altKey || event.key === "Tab")
        return;
      if (event.shiftKey && event.key !== "Enter")
        return;
      if (!["Enter", "ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "Escape"].includes(event.key))
        return;
      const target = event.target;
      const purchaseGrid = (_d = (_c = (_b = frm.fields_dict.items) == null ? void 0 : _b.grid) == null ? void 0 : _c.wrapper) == null ? void 0 : _d[0];
      if (["Enter", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key) && ["Purchase Receipt", "Purchase Invoice"].includes(frm.doctype) && (purchaseGrid == null ? void 0 : purchaseGrid.__retail_row_enter) && purchaseGrid.contains(target) && target.closest(".grid-row") && target.matches("input, select"))
        return;
      const arrow = event.key.startsWith("Arrow");
      const returnToScan = event.shiftKey && event.key === "Enter";
      const blockedHere = returnToScan ? window.cur_dialog || frozen() || $(".modal:visible").length : blocked();
      if (blockedHere)
        return;
      const enterSelect = event.key === "Enter" && (((_e = api.doctypes[frm.doctype]) == null ? void 0 : _e.enter_selects) || []).includes((_f = target.dataset) == null ? void 0 : _f.fieldname) && target.matches("select");
      if (!returnToScan && (!frm.wrapper.contains(target) || !enterSelect && target.closest(arrow ? "button,a,[role=button],[contenteditable]:not([contenteditable=false])" : native)))
        return;
      if (returnToScan && target !== document.body && !frm.wrapper.contains(target))
        return;
      if (repeatedEnter) {
        consume(event);
        return;
      }
      const scan = scanField(frm);
      if (event.key === "Enter" && !event.shiftKey && target === (scan == null ? void 0 : scan.$input[0])) {
        settled(frm, scan, token, true).then((ok) => ok && focus(scanField(frm))).catch(console.error);
        return;
      }
      const row = $(target).closest(".grid-row").data("grid_row");
      const fields = (row == null ? void 0 : row.doc) ? controls(row) : [];
      const entry = fields.find(({ field: field2, cell }) => {
        var _a2, _b2;
        return ((_a2 = field2 == null ? void 0 : field2.$input) == null ? void 0 : _a2[0]) === target || $(cell)[0] === target || ((_b2 = $(cell)[0]) == null ? void 0 : _b2.contains(target));
      });
      const field = (entry == null ? void 0 : entry.field) || headerFields(frm).find((field2) => field2.$input[0] === target);
      if (!returnToScan && row && (((_g = api.children[row.doc.doctype]) == null ? void 0 : _g.enabled) === false || !row.grid.is_editable()))
        return;
      if (returnToScan) {
        if (!scan)
          return;
        consume(event);
        (_h = field == null ? void 0 : field.awesomplete) == null ? void 0 : _h.close();
        (_i = field == null ? void 0 : field.datepicker) == null ? void 0 : _i.hide();
        (async () => {
          if (field && !await commit(frm, field, target, token, false))
            return;
          if (row && expanded(row))
            row.toggle_view(false);
          clearSelection();
          focus(scanField(frm));
        })().catch(console.error);
        return;
      }
      if (event.key === "Enter" && target.type === "checkbox" && field && enabled(target)) {
        consume(event);
        target.click();
        return;
      }
      if (arrow && (entry || field)) {
        const next = arrowDestination(frm, (row == null ? void 0 : row.doc) ? row : null, entry == null ? void 0 : entry.df.fieldname, field, event.key);
        consume(event);
        if (!next)
          return;
        (async () => {
          var _a2;
          if (((_a2 = field == null ? void 0 : field.$input) == null ? void 0 : _a2[0]) === target && !await commit(frm, field, target, token, false))
            return;
          await focusArrowEntry(next, frm, token);
        })().catch(console.error);
        return;
      }
      if ((row == null ? void 0 : row.doc) && entry) {
        const name = entry.df.fieldname;
        const isInput = ((_k = (_j = entry.field) == null ? void 0 : _j.$input) == null ? void 0 : _k[0]) === target;
        if (event.key === "Escape") {
          consume(event);
          target.blur();
          select(row, name);
          return;
        }
        consume(event);
        if (!isInput)
          return edit(row, name);
        (async () => {
          if (await commit(frm, field, target, token))
            await nextCell(frm, row, name, token);
        })().catch(console.error);
        return;
      }
      if (event.key !== "Enter" || !field)
        return;
      consume(event);
      (async () => {
        var _a2;
        if (!await commit(frm, field, target, token))
          return;
        const headers = headerFields(frm);
        const index = headers.findIndex((candidate) => candidate.df.fieldname === field.df.fieldname);
        const enterFields = ((_a2 = api.doctypes[frm.doctype]) == null ? void 0 : _a2.enter_fields) || [];
        const next = headers.slice(index + 1).find((candidate) => (candidate.df.reqd || enterFields.includes(candidate.df.fieldname)) && candidate !== scanField(frm));
        if (next)
          return focus(next);
        if (scanField(frm))
          return focus(scanField(frm));
        await focusItems(frm, token);
      })().catch(console.error);
    }, true);
  })();

  // ../retail/retail/public/js/document_code_list.js
  (() => {
    var _a, _b, _c;
    frappe.provide("retail");
    function code_field(listview) {
      if (listview.meta.fields.some((df) => df.fieldname === "custom_document_code")) {
        return "custom_document_code";
      }
      return listview.doctype === "Item" ? "item_code" : "name";
    }
    function code_label() {
      return __("ID");
    }
    function add_code_filter(listview) {
      var _a2, _b2;
      const fieldname = code_field(listview);
      const label = code_label(listview);
      const fields = listview.page.fields_dict;
      if (fieldname === "custom_document_code" && fields.name) {
        const identity_label = listview.doctype === "User" ? __("Login") : __("Name");
        fields.name.df.label = identity_label;
        (_a2 = fields.name.$input) == null ? void 0 : _a2.attr("placeholder", identity_label);
      }
      const existing = fields[fieldname];
      const value = (existing == null ? void 0 : existing.get_value()) || "";
      const wrapper = listview.filter_area.standard_filters_wrapper;
      if ((existing == null ? void 0 : existing.df.fieldtype) === "Autocomplete") {
        existing.df.label = label;
        (_b2 = existing.$input) == null ? void 0 : _b2.attr("placeholder", label);
        existing.$wrapper.find(".control-label").text(label);
        existing.$wrapper.prependTo(wrapper);
        return;
      }
      existing == null ? void 0 : existing.$wrapper.remove();
      delete fields[fieldname];
      const control = listview.page.add_field({
        fieldname,
        fieldtype: "Autocomplete",
        label,
        condition: "like",
        ignore_validation: true,
        onchange: () => listview.filter_area.debounced_refresh_list_view()
      }, wrapper);
      control.set_input(value);
      control.$wrapper.prependTo(wrapper);
      let request = 0;
      const suggest = frappe.utils.debounce(async () => {
        const sequence = ++request;
        const term = control.$input.val() || "";
        const rows = await frappe.db.get_list(listview.doctype, {
          fields: [fieldname],
          filters: [[fieldname, "like", `%${term}%`]],
          order_by: `${fieldname} asc`,
          limit: 30
        });
        if (sequence !== request || term !== control.$input.val())
          return;
        control.set_data(rows.filter((row) => row[fieldname]).map((row) => ({
          value: row[fieldname],
          label: frappe.utils.escape_html(row[fieldname])
        })));
        if (control.$input.is(":focus"))
          control.awesomplete.evaluate();
      }, 200);
      control.$input.on("input focus", suggest);
      listview.page.show_form();
    }
    function install_list_patch() {
      var _a2;
      if (!((_a2 = frappe.views) == null ? void 0 : _a2.ListView))
        return;
      const prototype = frappe.views.ListView.prototype;
      if (prototype.retail_document_codes)
        return;
      prototype.retail_document_codes = true;
      const set_fields = prototype.set_fields;
      prototype.set_fields = async function() {
        const fieldname = code_field(this);
        this.settings.add_fields = [.../* @__PURE__ */ new Set([...this.settings.add_fields || [], fieldname])];
        return set_fields.call(this);
      };
      const codes_checked = /* @__PURE__ */ new Set();
      const refresh = prototype.refresh;
      prototype.refresh = async function(...args) {
        if (code_field(this) === "custom_document_code" && !codes_checked.has(this.doctype)) {
          const doctype = this.doctype;
          codes_checked.add(doctype);
          frappe.call({ method: "retail.document_codes.ensure_codes", args: { doctype } }).then((response) => {
            if (response.exc)
              codes_checked.delete(doctype);
          }).catch(() => codes_checked.delete(doctype));
        }
        return refresh.apply(this, args);
      };
      const setup_columns = prototype.setup_columns;
      prototype.setup_columns = function() {
        setup_columns.call(this);
        const fieldname = code_field(this);
        this.columns = this.columns.filter((column) => {
          var _a3, _b2, _c2, _d, _e;
          if (this.doctype === "Item Group" && ((_a3 = column.df) == null ? void 0 : _a3.fieldname) === "name")
            return false;
          if (this.doctype === "Sales Person" && ["name", "sales_person_name"].includes((_b2 = column.df) == null ? void 0 : _b2.fieldname))
            return false;
          if (((_c2 = column.df) == null ? void 0 : _c2.fieldname) === fieldname)
            return false;
          if (((_d = column.df) == null ? void 0 : _d.fieldname) === "name" && fieldname === "item_code")
            return false;
          if (((_e = column.df) == null ? void 0 : _e.fieldname) === "name" && fieldname === "custom_document_code") {
            if (this.doctype !== "User" && this.meta.title_field && this.meta.title_field !== "name")
              return false;
            column.df = __spreadProps(__spreadValues({}, column.df), { label: this.doctype === "User" ? __("Login") : __("Name") });
          }
          return true;
        });
        const subject = this.columns.find((column) => column.type === "Subject");
        if (subject)
          subject.type = "Field";
        this.columns.unshift({
          type: "Subject",
          df: { fieldname, label: code_label(this), fieldtype: "Data" }
        });
      };
      const setup_view = prototype.setup_view;
      prototype.setup_view = function() {
        setup_view.call(this);
        add_code_filter(this);
      };
    }
    function install_form_patch() {
      var _a2, _b2;
      if (!((_b2 = (_a2 = frappe.ui) == null ? void 0 : _a2.form) == null ? void 0 : _b2.Toolbar))
        return;
      const prototype = frappe.ui.form.Toolbar.prototype;
      if (prototype.retail_document_codes)
        return;
      prototype.retail_document_codes = true;
      const set_title = prototype.set_title;
      prototype.set_title = function() {
        var _a3;
        set_title.call(this);
        const code = (_a3 = this.frm.doc) == null ? void 0 : _a3.custom_document_code;
        if (code && !this.frm.is_new()) {
          if (!this.page.$sub_title_area.length) {
            this.page.$sub_title_area = this.page.$title_area.find(".sub-heading");
          }
          this.page.set_title_sub(frappe.utils.escape_html(code));
          this.page.$sub_title_area.css("cursor", "copy").off("click").on("click.retail_code", (event) => {
            event.stopImmediatePropagation();
            frappe.utils.copy_to_clipboard(code);
          });
        }
      };
    }
    function install() {
      install_list_patch();
      install_form_patch();
    }
    install();
    if ((!((_a = frappe.views) == null ? void 0 : _a.ListView) || !((_c = (_b = frappe.ui) == null ? void 0 : _b.form) == null ? void 0 : _c.Toolbar)) && !retail.document_codes_init_pending) {
      retail.document_codes_init_pending = true;
      $(function() {
        retail.document_codes_init_pending = false;
        install();
      });
    }
  })();

  // ../retail/retail/public/js/automatic_series_visibility.js
  (() => {
    function install() {
      var _a, _b, _c, _d;
      if (!((_a = window.erpnext) == null ? void 0 : _a.toggle_naming_series) || !((_c = (_b = window.frappe) == null ? void 0 : _b.boot) == null ? void 0 : _c.retail_native_code_doctypes) || !((_d = frappe.ui) == null ? void 0 : _d.form)) {
        setTimeout(install, 150);
        return;
      }
      if (erpnext.toggle_naming_series.__retail_automatic_series)
        return;
      const managed = new Set(frappe.boot.retail_native_code_doctypes);
      const original = erpnext.toggle_naming_series;
      erpnext.toggle_naming_series = function(...args) {
        const frm = window.cur_frm;
        if (frm && managed.has(frm.doctype) && frm.fields_dict.naming_series) {
          frm.toggle_display("naming_series", false);
          return;
        }
        return original.apply(this, args);
      };
      erpnext.toggle_naming_series.__retail_automatic_series = true;
      for (const doctype of managed) {
        frappe.ui.form.on(doctype, {
          refresh(frm) {
            if (frm.fields_dict.naming_series)
              frm.toggle_display("naming_series", false);
          }
        });
      }
    }
    install();
  })();

  // ../retail/retail/public/js/list_column_widths.js
  (() => {
    const clamp = (width) => Math.max(70, Math.min(1200, Math.round(width)));
    const key = (view) => `retail:list-widths:v1:${frappe.session.user}:${view.doctype}`;
    const column_key = (column) => {
      var _a;
      return `${column.type}:${column.identity_field || column.balance_field || ((_a = column.df) == null ? void 0 : _a.fieldname) || column.type}`;
    };
    const order_key = (view) => `${key(view)}:order`;
    function column_order(view) {
      if (!view._retail_list_order) {
        try {
          const saved = JSON.parse(localStorage.getItem(order_key(view)) || "[]");
          view._retail_list_order = Array.isArray(saved) ? [...new Set(saved.filter((value) => typeof value === "string"))] : [];
        } catch (e) {
          view._retail_list_order = [];
        }
      }
      const available = view.columns.map(column_key);
      if (!view._retail_list_order.length) {
        const is_status = (column) => {
          var _a;
          return column.type === "Status" || ((_a = column.df) == null ? void 0 : _a.fieldname) === "status";
        };
        return [
          ...view.columns.filter((column) => !is_status(column)),
          ...view.columns.filter(is_status)
        ].map(column_key);
      }
      return [...view._retail_list_order.filter((name) => available.includes(name)), ...available.filter((name) => !view._retail_list_order.includes(name))];
    }
    function save_order(view) {
      try {
        localStorage.setItem(order_key(view), JSON.stringify(view._retail_list_order));
      } catch (e) {
        frappe.show_alert({ message: __("Column order could not be saved in this browser."), indicator: "orange" });
      }
    }
    function move_column(view, source, target) {
      const order = column_order(view);
      if (source === target || !order.includes(source) || !order.includes(target))
        return;
      const source_index = order.indexOf(source), target_index = order.indexOf(target);
      [order[source_index], order[target_index]] = [order[target_index], order[source_index]];
      view._retail_list_order = order;
      save_order(view);
      apply(view);
    }
    function preferences(view) {
      if (view._retail_list_widths)
        return view._retail_list_widths;
      try {
        const saved = JSON.parse(localStorage.getItem(key(view)) || "{}");
        view._retail_list_widths = Object.fromEntries(Object.entries(saved || {}).filter(([, value]) => Number.isFinite(value)).map(([name, value]) => [name, clamp(value)]));
      } catch (e) {
        view._retail_list_widths = {};
      }
      return view._retail_list_widths;
    }
    function save(view) {
      try {
        localStorage.setItem(key(view), JSON.stringify(preferences(view)));
      } catch (e) {
        frappe.show_alert({ message: __("Column widths could not be saved in this browser."), indicator: "orange" });
      }
    }
    function default_width(column) {
      const df = column.df || {};
      if (column.retail_compact_width)
        return column.retail_compact_width;
      if (column.type === "Status")
        return 110;
      if (column.type === "Subject" && ["name", "item_code", "custom_document_code"].includes(df.fieldname))
        return 140;
      if (frappe.model.is_numeric_field(df))
        return 145;
      return 190;
    }
    function apply(view) {
      if (view.view_name !== "List" || !view.$result || !view.columns)
        return;
      const root = view.$result[0];
      const head = root.querySelector(".list-row-head > .level-left:not(.checkbox-actions)");
      if (!head)
        return;
      view.$result.addClass("retail-list-widths");
      const saved = preferences(view);
      let order = column_order(view);
      if (view.retail_status_last) {
        const status = view.columns.filter((column) => {
          var _a;
          return column.type === "Status" || ((_a = column.df) == null ? void 0 : _a.fieldname) === "status";
        }).map(column_key);
        order = order.filter((key2) => !status.includes(key2)).concat(status);
      }
      if (view.retail_last_field) {
        const last = view.columns.filter((column) => {
          var _a;
          return ((_a = column.df) == null ? void 0 : _a.fieldname) === view.retail_last_field;
        }).map(column_key);
        order = order.filter((key2) => !last.includes(key2)).concat(last);
      }
      const headers = Array.from(head.children).filter((el) => el.classList.contains("list-row-col"));
      const widths = view.columns.map((column) => saved[column_key(column)] || default_width(column));
      const visible = headers.map((el, index) => ({ el, index })).filter(({ el }) => getComputedStyle(el).display !== "none");
      const header_style = getComputedStyle(head.parentElement);
      const root_style = getComputedStyle(root);
      const pixels = (value) => parseFloat(value) || 0;
      const gutter = pixels(header_style.marginLeft) + pixels(header_style.marginRight);
      const available_width = Math.max(0, root.clientWidth - pixels(root_style.paddingLeft) - pixels(root_style.paddingRight) - gutter);
      root.style.setProperty("--retail-list-gutter", `${gutter}px`);
      const activity_width = view.retail_list_activity_width || 130;
      const reserved_width = activity_width + 40;
      root.style.setProperty("--retail-list-activity-width", `${activity_width}px`);
      if (view.retail_fit_columns) {
        let excess = visible.reduce((sum, { index }) => sum + widths[index] + 15, 0) + reserved_width - available_width;
        const adjustable = visible.filter(({ index }) => view.retail_fit_saved_columns || !saved[column_key(view.columns[index])]);
        const capacity = adjustable.reduce((sum, { index }) => sum + Math.max(0, widths[index] - (view.columns[index].retail_min_width || 70)), 0);
        for (const { index } of adjustable) {
          const room = Math.max(0, widths[index] - (view.columns[index].retail_min_width || 70));
          if (excess > 0 && capacity > 0)
            widths[index] -= Math.min(excess, capacity) * room / capacity;
        }
      }
      const spare = Math.max(0, available_width - reserved_width - visible.reduce((sum, { index }) => sum + widths[index] + 15, 0));
      const flexible = visible.filter(({ index }) => {
        var _a;
        return !view.columns[index].retail_compact_width && !saved[column_key(view.columns[index])] && !frappe.model.is_numeric_field(view.columns[index].df || {}) && view.columns[index].type !== "Status" && !["name", "item_code", "custom_document_code"].includes((_a = view.columns[index].df) == null ? void 0 : _a.fieldname);
      });
      for (const { index } of flexible)
        widths[index] += spare / flexible.length;
      root.style.setProperty("--retail-list-width", `${Math.floor(reserved_width + visible.reduce((sum, { index }) => sum + widths[index] + 15, 0))}px`);
      for (const row of root.querySelectorAll(".list-row > .level-left, .list-row-head > .level-left:not(.checkbox-actions)")) {
        const cells = Array.from(row.children).filter((el) => el.classList.contains("list-row-col"));
        cells.forEach((cell, index) => {
          if (widths[index])
            cell.style.setProperty("--retail-list-column-width", `${widths[index]}px`);
          if (view.columns[index])
            cell.style.setProperty("--retail-list-column-order", order.indexOf(column_key(view.columns[index])));
        });
      }
      headers.forEach((cell, index) => {
        var _a, _b;
        if (!view.columns[index] || cell.querySelector(".retail-list-resize"))
          return;
        const name = column_key(view.columns[index]);
        const grip = document.createElement("span");
        grip.className = "retail-list-reorder";
        grip.textContent = "\u22EE\u22EE";
        grip.draggable = true;
        grip.tabIndex = 0;
        grip.setAttribute("role", "button");
        grip.setAttribute("aria-label", __("Move {0}", [((_a = view.columns[index].df) == null ? void 0 : _a.label) || view.columns[index].type]));
        grip.title = __("Drag to move this column. Use arrow keys to move one position.");
        grip.addEventListener("click", (event) => {
          event.preventDefault();
          event.stopPropagation();
        });
        grip.addEventListener("dragstart", (event) => {
          if (window.innerWidth < 768) {
            event.preventDefault();
            return;
          }
          event.stopPropagation();
          view._retail_drag_column = name;
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData("text/plain", name);
        });
        const clear_drag = () => {
          view._retail_drag_column = null;
          for (const header of headers)
            header.classList.remove("retail-list-drop-target");
        };
        grip.addEventListener("dragend", clear_drag);
        cell.addEventListener("dragover", (event) => {
          if (!view._retail_drag_column || view._retail_drag_column === name)
            return;
          event.preventDefault();
          event.stopPropagation();
          event.dataTransfer.dropEffect = "move";
          cell.classList.add("retail-list-drop-target");
        });
        cell.addEventListener("dragleave", () => cell.classList.remove("retail-list-drop-target"));
        cell.addEventListener("drop", (event) => {
          if (!view._retail_drag_column)
            return;
          event.preventDefault();
          event.stopPropagation();
          move_column(view, view._retail_drag_column, name);
          clear_drag();
        });
        grip.addEventListener("keydown", (event) => {
          if (!["ArrowLeft", "ArrowRight"].includes(event.key))
            return;
          event.preventDefault();
          event.stopPropagation();
          const visible_order = column_order(view).filter((key2) => {
            const index2 = view.columns.findIndex((column) => column_key(column) === key2);
            return headers[index2] && getComputedStyle(headers[index2]).display !== "none";
          });
          const direction = getComputedStyle(root).direction === "rtl" ? -1 : 1;
          const step = (event.key === "ArrowRight" ? 1 : -1) * direction;
          const target = visible_order[visible_order.indexOf(name) + step];
          if (!target)
            return;
          move_column(view, name, target);
        });
        cell.append(grip);
        const handle = document.createElement("span");
        handle.className = "retail-list-resize";
        handle.tabIndex = 0;
        handle.setAttribute("role", "separator");
        handle.setAttribute("aria-orientation", "vertical");
        handle.setAttribute("aria-label", __("Resize {0}", [((_b = view.columns[index].df) == null ? void 0 : _b.label) || view.columns[index].type]));
        handle.title = __("Drag to resize. Use arrow keys to adjust. Double-click to reset this column.");
        const change = (width) => {
          preferences(view)[column_key(view.columns[index])] = clamp(width);
          apply(view);
        };
        handle.addEventListener("click", (event) => {
          event.preventDefault();
          event.stopPropagation();
        });
        handle.addEventListener("dblclick", (event) => {
          event.stopPropagation();
          delete preferences(view)[column_key(view.columns[index])];
          save(view);
          apply(view);
        });
        handle.addEventListener("keydown", (event) => {
          if (!["ArrowLeft", "ArrowRight"].includes(event.key))
            return;
          event.preventDefault();
          event.stopPropagation();
          const direction = getComputedStyle(root).direction === "rtl" ? -1 : 1;
          change(cell.getBoundingClientRect().width + (event.key === "ArrowRight" ? 10 : -10) * direction);
          save(view);
        });
        handle.addEventListener("pointerdown", (event) => {
          if (event.button !== 0)
            return;
          event.preventDefault();
          event.stopPropagation();
          const start = event.clientX, width = cell.getBoundingClientRect().width;
          const direction = getComputedStyle(root).direction === "rtl" ? -1 : 1;
          handle.setPointerCapture(event.pointerId);
          const move = (e) => change(width + (e.clientX - start) * direction);
          const finish = () => {
            handle.removeEventListener("pointermove", move);
            handle.removeEventListener("pointerup", finish);
            handle.removeEventListener("pointercancel", finish);
            save(view);
          };
          handle.addEventListener("pointermove", move);
          handle.addEventListener("pointerup", finish);
          handle.addEventListener("pointercancel", finish);
        });
        cell.append(handle);
      });
      if (!view._retail_width_controls) {
        view._retail_width_controls = true;
        view.page.add_menu_item(__("Reset Column Widths"), () => {
          view._retail_list_widths = {};
          save(view);
          apply(view);
        });
        view.page.add_menu_item(__("Reset Column Order"), () => {
          view._retail_list_order = [];
          save_order(view);
          apply(view);
        });
        if (window.ResizeObserver) {
          view._retail_width_observer = new ResizeObserver(() => apply(view));
          view._retail_width_observer.observe(root);
        }
      }
    }
    function install() {
      var _a, _b;
      const prototype = (_b = (_a = frappe.views) == null ? void 0 : _a.ListView) == null ? void 0 : _b.prototype;
      if (!prototype || prototype._retail_widths_installed)
        return;
      prototype._retail_widths_installed = true;
      const show_list_settings = prototype.show_list_settings;
      prototype.show_list_settings = async function(...args) {
        if (this._retail_loading_list_settings)
          return;
        this._retail_loading_list_settings = true;
        try {
          const response = await frappe.call({
            method: "frappe.desk.form.load.getdoctype",
            type: "GET",
            args: { doctype: "List View Settings" }
          });
          if (response.exc)
            return;
          frappe.model.set_in_localstorage("List View Settings", response.docs);
          return show_list_settings.apply(this, args);
        } finally {
          this._retail_loading_list_settings = false;
        }
      };
      for (const method of ["render_header", "render_list"]) {
        const original = prototype[method];
        prototype[method] = function(...args) {
          const result = original.apply(this, args);
          apply(this);
          return result;
        };
      }
    }
    install();
    $(install);
  })();

  // ../retail/retail/public/js/list/stock_master_columns.js
  (() => {
    const layouts = {
      "Stock Reconciliation": [
        ["name", "ID", 120, 90],
        ["purpose", "Purpose", 240, 170],
        ["difference_amount", "Difference Amount", 180, 130],
        ["posting_date", "Posting Date", 180, 110],
        ["posting_time", "Posting Time", 180, 110]
      ],
      Batch: [
        ["batch_id", "Batch ID", 135, 80],
        ["item_name", "Item Name", 240, 120],
        ["stock_uom", "UOM", 110, 75],
        ["batch_qty", "Qty", 120, 75],
        ["manufacturing_date", "Mfg Date", 130, 95],
        ["expiry_date", "Expiry", 130, 95],
        ["supplier", "Supplier", 180, 90]
      ],
      BOM: [
        ["name", "BOM ID", 190, 110],
        ["item_name", "Item Name", 250, 120],
        ["quantity", "Quantity", 110, 65],
        ["uom", "UOM", 90, 55],
        ["total_cost", "Total Cost", 140, 90],
        ["is_active", "Active", 85, 55],
        ["is_default", "Default", 85, 55]
      ]
    };
    function install() {
      var _a, _b;
      const proto = (_b = (_a = frappe.views) == null ? void 0 : _a.ListView) == null ? void 0 : _b.prototype;
      if (!proto || proto._retail_stock_master_columns)
        return;
      proto._retail_stock_master_columns = true;
      const setup = proto.setup_columns;
      proto.setup_columns = function(...args) {
        setup.apply(this, args);
        const layout = layouts[this.doctype];
        if (!layout || this.view_name !== "List")
          return;
        this.retail_fit_columns = true;
        this.retail_list_activity_width = 70;
        const tag = this.columns.find((column) => column.type === "Tag");
        const status = this.columns.find((column) => column.type === "Status");
        this.columns = layout.map(([fieldname, label, width, minimum], index) => ({
          type: index ? "Field" : "Subject",
          df: __spreadProps(__spreadValues({}, frappe.meta.get_docfield(this.doctype, fieldname) || { fieldname }), { label: __(label) }),
          retail_compact_width: width,
          retail_min_width: minimum
        }));
        if (tag)
          this.columns.splice(1, 0, tag);
        if (status && ["BOM", "Stock Reconciliation"].includes(this.doctype)) {
          status.retail_compact_width = 105;
          status.retail_min_width = 65;
          this.columns.push(status);
        }
      };
      const set_fields = proto.set_fields;
      proto.set_fields = function(...args) {
        const layout = layouts[this.doctype];
        if (layout)
          this.settings.add_fields = [.../* @__PURE__ */ new Set([
            ...this.settings.add_fields || [],
            ...layout.map((field) => field[0])
          ])];
        return set_fields.apply(this, args);
      };
    }
    install();
    $(install);
  })();

  // ../retail/retail/public/js/retail_navigation.js
  (function() {
    var _a, _b, _c;
    if (window.retailNavigationLoaded)
      return;
    window.retailNavigationLoaded = true;
    if (window.location.pathname === "/app/business-home-desk") {
      window.location.replace("/app/business-home");
      return;
    }
    const DEBUG = false;
    const debugLog = (...args) => DEBUG && console.log(...args);
    debugLog("retail_navigation: script loaded", { host: window.location.host, readyState: document.readyState });
    const OPEN_WORK_STORAGE_KEY = "retail_open_work_tabs_v3";
    const OPEN_SIDEBAR_STORAGE_KEY = "retail_open_sidebar_groups_v1";
    const OPEN_WORK_TTL_MS = 12 * 60 * 60 * 1e3;
    const ICON_MAP = {
      "apps logs": { icon: "fa fa-list-alt", cls: "color-settings" },
      "van sales sync logs": { icon: "fa fa-refresh", cls: "color-sales" },
      "sales order api logs": { icon: "fa fa-list-alt", cls: "color-sales" },
      "restaurant": { icon: "fa fa-cutlery", cls: "color-sales" },
      "table location": { icon: "fa fa-map-marker", cls: "color-sales" },
      "tables": { icon: "fa fa-table", cls: "color-sales" },
      "loyalty program list": { icon: "fa fa-list", cls: "color-sales" },
      "loyalty program": { icon: "fa fa-star", cls: "color-sales" },
      "loyalty program report": { icon: "fa fa-bar-chart", cls: "color-sales" },
      "loyalty point entry": { icon: "fa fa-book", cls: "color-sales" },
      "loyalty point entry report": { icon: "fa fa-line-chart", cls: "color-sales" },
      "promotions": { icon: "fa fa-gift", cls: "color-sales" },
      "promo price": { icon: "fa fa-tag", cls: "color-purchase" },
      "buy x get y promotion": { icon: "fa fa-gift", cls: "color-purchase" },
      "gift voucher promotion": { icon: "fa fa-gift", cls: "color-purchase" },
      "gift voucher ledger": { icon: "fa fa-book", cls: "color-purchase" },
      "voucher cards": { icon: "fa fa-credit-card", cls: "color-purchase" },
      "voucher card batch": { icon: "fa fa-credit-card", cls: "color-purchase" },
      "pricing rule": { icon: "fa fa-percent", cls: "color-purchase" },
      "promotional scheme": { icon: "fa fa-tags", cls: "color-purchase" },
      "home": { icon: "fa fa-home", cls: "color-settings" },
      "business home": { icon: "fa fa-home", cls: "color-settings" },
      "items": { icon: "fa fa-cubes", cls: "color-items" },
      "sales": { icon: "fa fa-shopping-cart", cls: "color-sales" },
      "pos": { icon: "fa fa-desktop", cls: "color-sales" },
      "hr": { icon: "fa fa-users", cls: "color-hr" },
      "recruitment": { icon: "fa fa-user-plus", cls: "color-hr-recruitment" },
      "employee lifecycle": { icon: "fa fa-random", cls: "color-hr-lifecycle" },
      "performance": { icon: "fa fa-star", cls: "color-hr-performance" },
      "shift & attendance": { icon: "fa fa-calendar-check-o", cls: "color-hr-attendance" },
      "expense claims": { icon: "fa fa-money", cls: "color-hr-expenses" },
      "leaves": { icon: "fa fa-calendar", cls: "color-hr-leaves" },
      "purchases": { icon: "fa fa-cart-arrow-down", cls: "color-purchase" },
      "stocks": { icon: "fa fa-archive", cls: "color-stock" },
      "manufacturing": { icon: "fa fa-industry", cls: "color-manufacturing" },
      "van sales": { icon: "fa fa-truck", cls: "color-sales" },
      "fleet": { icon: "fa fa-truck", cls: "color-sales" },
      "van fleet": { icon: "fa fa-truck", cls: "color-sales" },
      "van sales fleet link": { icon: "fa fa-truck", cls: "color-sales" },
      "driver": { icon: "fa fa-id-card-o", cls: "color-sales" },
      "van driver": { icon: "fa fa-id-card-o", cls: "color-sales" },
      "van sales driver link": { icon: "fa fa-id-card-o", cls: "color-sales" },
      "van session": { icon: "fa fa-clock-o", cls: "color-sales" },
      "van sessions": { icon: "fa fa-clock-o", cls: "color-sales" },
      "van sales sessions link": { icon: "fa fa-clock-o", cls: "color-sales" },
      "stock request": { icon: "fa fa-list-alt", cls: "color-stock" },
      "van stock request": { icon: "fa fa-list-alt", cls: "color-stock" },
      "van sales stock request link": { icon: "fa fa-list-alt", cls: "color-stock" },
      "van stock entries": { icon: "fa fa-exchange", cls: "color-stock" },
      "van sales stock entries link": { icon: "fa fa-exchange", cls: "color-stock" },
      "van stock view": { icon: "fa fa-cubes", cls: "color-stock" },
      "van sales stock view link": { icon: "fa fa-cubes", cls: "color-stock" },
      "van sales invoice": { icon: "fa fa-file-text", cls: "color-sales" },
      "van sales invoice link": { icon: "fa fa-file-text", cls: "color-sales" },
      "van payments": { icon: "fa fa-money", cls: "color-accounts" },
      "van sales payments link": { icon: "fa fa-money", cls: "color-accounts" },
      "van customers": { icon: "fa fa-users", cls: "color-sales" },
      "van sales customers link": { icon: "fa fa-users", cls: "color-sales" },
      "van items": { icon: "fa fa-cubes", cls: "color-items" },
      "van sales items link": { icon: "fa fa-cubes", cls: "color-items" },
      "van warehouses": { icon: "fa fa-archive", cls: "color-stock" },
      "van sales warehouses link": { icon: "fa fa-archive", cls: "color-stock" },
      "van sales reports": { icon: "fa fa-bar-chart", cls: "color-sales" },
      "van sales reports link": { icon: "fa fa-bar-chart", cls: "color-sales" },
      "van daily sales summary": { icon: "fa fa-bar-chart", cls: "color-sales" },
      "van daily stock summary": { icon: "fa fa-bar-chart", cls: "color-stock" },
      "van detailed sales summary": { icon: "fa fa-list-alt", cls: "color-sales" },
      "van profit report": { icon: "fa fa-line-chart", cls: "color-accounts" },
      "van wastage report": { icon: "fa fa-exclamation-triangle", cls: "color-stock" },
      "van outstanding collection summary": { icon: "fa fa-money", cls: "color-accounts" },
      "daily stock summary": { icon: "fa fa-bar-chart", cls: "color-stock" },
      "detailed sales summary": { icon: "fa fa-list-alt", cls: "color-sales" },
      "profit report": { icon: "fa fa-line-chart", cls: "color-accounts" },
      "wastage report": { icon: "fa fa-exclamation-triangle", cls: "color-stock" },
      "outstanding / collection summary": { icon: "fa fa-money", cls: "color-accounts" },
      "bom": { icon: "fa fa-sitemap", cls: "color-manufacturing" },
      "production plan": { icon: "fa fa-calendar-check-o", cls: "color-manufacturing" },
      "work orders": { icon: "fa fa-tasks", cls: "color-manufacturing" },
      "job cards": { icon: "fa fa-id-card-o", cls: "color-manufacturing" },
      "stock entries": { icon: "fa fa-exchange", cls: "color-manufacturing" },
      "quality inspection": { icon: "fa fa-check-square-o", cls: "color-manufacturing" },
      "manufacturing reports": { icon: "fa fa-line-chart", cls: "color-manufacturing" },
      "manufacturing setup": { icon: "fa fa-cogs", cls: "color-manufacturing" },
      "setup": { icon: "fa fa-cogs", cls: "color-manufacturing" },
      "manufacturing child reports": { icon: "fa fa-line-chart", cls: "color-manufacturing" },
      "manufacturing child setup": { icon: "fa fa-cogs", cls: "color-manufacturing" },
      "operations": { icon: "fa fa-cogs", cls: "color-manufacturing" },
      "workstations": { icon: "fa fa-building-o", cls: "color-manufacturing" },
      "routing": { icon: "fa fa-code-fork", cls: "color-manufacturing" },
      "bom creator": { icon: "fa fa-plus-square-o", cls: "color-manufacturing" },
      "manufacturing settings": { icon: "fa fa-sliders", cls: "color-manufacturing" },
      "bom stock report": { icon: "fa fa-bar-chart", cls: "color-manufacturing" },
      "work order stock report": { icon: "fa fa-bar-chart", cls: "color-manufacturing" },
      "open work orders": { icon: "fa fa-folder-open-o", cls: "color-manufacturing" },
      "work orders in progress": { icon: "fa fa-spinner", cls: "color-manufacturing" },
      "completed work orders": { icon: "fa fa-check-circle-o", cls: "color-manufacturing" },
      "work order summary": { icon: "fa fa-list-alt", cls: "color-manufacturing" },
      "job card summary": { icon: "fa fa-list-alt", cls: "color-manufacturing" },
      "production analytics": { icon: "fa fa-area-chart", cls: "color-manufacturing" },
      "accounts": { icon: "fa fa-university", cls: "color-accounts" },
      "reports": { icon: "fa fa-bar-chart", cls: "color-accounts" },
      "settings": { icon: "fa fa-cog", cls: "color-settings" },
      "material request": { icon: "fa fa-clipboard", cls: "color-purchase" },
      "material requests": { icon: "fa fa-clipboard", cls: "color-purchase" },
      "request for quotation": { icon: "fa fa-question-circle", cls: "color-purchase" },
      "request for quotations": { icon: "fa fa-question-circle", cls: "color-purchase" },
      "supplier quotation": { icon: "fa fa-comments-o", cls: "color-purchase" },
      "supplier quotations": { icon: "fa fa-comments-o", cls: "color-purchase" },
      "purchase orders": { icon: "fa fa-file-text", cls: "color-purchase" },
      "purchase receipts": { icon: "fa fa-file-text", cls: "color-purchase" },
      "purchase invoice": { icon: "fa fa-money", cls: "color-purchase" },
      "purchase invoices": { icon: "fa fa-money", cls: "color-purchase" },
      "purchase bills": { icon: "fa fa-money", cls: "color-purchase" },
      "purchase returns": { icon: "fa fa-undo", cls: "color-purchase" },
      "suppliers": { icon: "fa fa-building", cls: "color-purchase" },
      "items list": { icon: "fa fa-cubes", cls: "color-items" },
      "item family list": { icon: "fa fa-sitemap", cls: "color-items" },
      "item groups": { icon: "fa fa-th-large", cls: "color-items" },
      "price lists": { icon: "fa fa-tags", cls: "color-items" },
      "brands": { icon: "fa fa-bookmark", cls: "color-items" },
      "product conversion": { icon: "fa fa-exchange", cls: "color-items" },
      "product conversion link": { icon: "fa fa-exchange", cls: "color-items" },
      "customers": { icon: "fa fa-users", cls: "color-sales" },
      "quotation": { icon: "fa fa-file-text-o", cls: "color-sales" },
      "quotations": { icon: "fa fa-file-text-o", cls: "color-sales" },
      "sales orders": { icon: "fa fa-shopping-cart", cls: "color-sales" },
      "sales invoices": { icon: "fa fa-file-text", cls: "color-sales" },
      "sales returns": { icon: "fa fa-undo", cls: "color-sales" },
      "delivery notes": { icon: "fa fa-truck", cls: "color-sales" },
      "warehouses": { icon: "fa fa-archive", cls: "color-stock" },
      "stock adjustments": { icon: "fa fa-wrench", cls: "color-stock" },
      "stock take": { icon: "fa fa-clipboard", cls: "color-stock" },
      "serials & batches": { icon: "fa fa-barcode", cls: "color-stock" },
      "stock status": { icon: "fa fa-bar-chart", cls: "color-stock" },
      "bank accounts": { icon: "fa fa-university", cls: "color-accounts" },
      "payments": { icon: "fa fa-money", cls: "color-accounts" },
      "taxes": { icon: "fa fa-percent", cls: "color-accounts" },
      "journal entries": { icon: "fa fa-book", cls: "color-accounts" },
      "expenses": { icon: "fa fa-file-text-o", cls: "color-accounts" },
      "accounts receivable": { icon: "fa fa-arrow-circle-down", cls: "color-accounts" },
      "accounts payable": { icon: "fa fa-arrow-circle-up", cls: "color-accounts" },
      "business profile": { icon: "fa fa-building", cls: "color-settings" },
      "staff & users": { icon: "fa fa-user", cls: "color-settings" },
      "user list": { icon: "fa fa-users", cls: "color-settings" },
      "employee list": { icon: "fa fa-id-badge", cls: "color-hr" },
      "retail settings": { icon: "fa fa-sliders", cls: "color-settings" },
      "branding": { icon: "fa fa-paint-brush", cls: "color-settings" },
      "system rules": { icon: "fa fa-gavel", cls: "color-settings" },
      "counters": { icon: "fa fa-arrow-up", cls: "color-settings" },
      "pos counters": { icon: "fa fa-desktop", cls: "color-pos-counters" },
      "pos invoices": { icon: "fa fa-file-text", cls: "color-pos-invoices" },
      "pos profiles": { icon: "fa fa-id-card", cls: "color-pos-profiles" },
      "pos profile": { icon: "fa fa-id-card", cls: "color-settings" },
      "pos cashier shifts": { icon: "fa fa-user", cls: "color-pos-cashier-shifts" },
      "pos cashier shift": { icon: "fa fa-user", cls: "color-pos-cashier-shifts" },
      "pos counter sessions": { icon: "fa fa-desktop", cls: "color-pos-counter-sessions" },
      "pos counter session": { icon: "fa fa-desktop", cls: "color-pos-counter-sessions" },
      "pos opening entries": { icon: "fa fa-sign-in", cls: "color-pos-opening" },
      "pos opening entry": { icon: "fa fa-sign-in", cls: "color-accounts" },
      "pos closing entries": { icon: "fa fa-sign-out", cls: "color-pos-closing" },
      "pos closing entry": { icon: "fa fa-sign-out", cls: "color-accounts" },
      "pos branch day closings": { icon: "fa fa-calendar-check-o", cls: "color-pos-day-closing" },
      "pos branch day closing": { icon: "fa fa-calendar-check-o", cls: "color-pos-day-closing" },
      "pos sync logs": { icon: "fa fa-exchange", cls: "color-pos-sync" },
      "pos sync log": { icon: "fa fa-exchange", cls: "color-settings" },
      "pos reports": { icon: "fa fa-bar-chart", cls: "color-pos-reports" },
      "mode of payment": { icon: "fa fa-credit-card", cls: "color-accounts" },
      "pos invoice profit": { icon: "fa fa-file-text", cls: "color-pos-reports" },
      "pos invoice report": { icon: "fa fa-file-text", cls: "color-pos-reports" },
      "pos sales summary": { icon: "fa fa-bar-chart", cls: "color-accounts" },
      "pos transaction log": { icon: "fa fa-list", cls: "color-accounts" },
      "pos item-wise sales": { icon: "fa fa-cubes", cls: "color-sales" },
      "pos category/item group sales": { icon: "fa fa-sitemap", cls: "color-sales" },
      "pos category item group sales": { icon: "fa fa-sitemap", cls: "color-sales" },
      "pos hourly sales": { icon: "fa fa-clock-o", cls: "color-sales" },
      "pos return report": { icon: "fa fa-undo", cls: "color-sales" },
      "cashier wise sales": { icon: "fa fa-user", cls: "color-pos-cashier-shifts" },
      "counter wise sales": { icon: "fa fa-desktop", cls: "color-pos-counters" },
      "shift closing variance": { icon: "fa fa-balance-scale", cls: "color-pos-closing" },
      "payment mode summary": { icon: "fa fa-credit-card", cls: "color-accounts" },
      "pos payment mode summary": { icon: "fa fa-credit-card", cls: "color-accounts" },
      "pos discount report": { icon: "fa fa-tags", cls: "color-sales" },
      "pos price override report": { icon: "fa fa-pencil-square-o", cls: "color-sales" },
      "pos daily closing summary": { icon: "fa fa-calendar-check-o", cls: "color-pos-day-closing" },
      "pos cash movement report": { icon: "fa fa-money", cls: "color-accounts" },
      "sales reports": { icon: "fa fa-line-chart", cls: "color-sales" },
      "purchase reports": { icon: "fa fa-area-chart", cls: "color-purchase" },
      "stock reports": { icon: "fa fa-bar-chart", cls: "color-stock" },
      "accounts reports": { icon: "fa fa-pie-chart", cls: "color-accounts" },
      "pos sales reports": { icon: "fa fa-bar-chart", cls: "color-pos-reports" },
      "manufacturing module reports": { icon: "fa fa-industry", cls: "color-manufacturing" },
      "item group sales analysis": { icon: "fa fa-sitemap", cls: "color-sales" },
      "daily sales summary": { icon: "fa fa-line-chart", cls: "color-sales" },
      "counter performance": { icon: "fa fa-desktop", cls: "color-pos-counters" },
      "daily transaction log": { icon: "fa fa-list", cls: "color-sales" },
      "sales payment mode summary": { icon: "fa fa-credit-card", cls: "color-sales" },
      "daily profit report": { icon: "fa fa-money", cls: "color-sales" },
      "gross profit": { icon: "fa fa-area-chart", cls: "color-sales" },
      "sales tax report": { icon: "fa fa-percent", cls: "color-accounts" },
      "sales day wise tax report": { icon: "fa fa-calendar", cls: "color-accounts" },
      "purchase register": { icon: "fa fa-book", cls: "color-purchase" },
      "purchase tax report": { icon: "fa fa-percent", cls: "color-purchase" },
      "purchase day wise tax report": { icon: "fa fa-calendar", cls: "color-purchase" },
      "supplier wise returns": { icon: "fa fa-undo", cls: "color-purchase" },
      "stock balance": { icon: "fa fa-archive", cls: "color-stock" },
      "stock ledger": { icon: "fa fa-list-alt", cls: "color-stock" },
      "packing stock balance": { icon: "fa fa-cubes", cls: "color-stock" },
      "packing stock ledger": { icon: "fa fa-list", cls: "color-stock" },
      "stock movement summary": { icon: "fa fa-exchange", cls: "color-stock" },
      "stock adjustment history": { icon: "fa fa-history", cls: "color-stock" },
      "low stock reorder report": { icon: "fa fa-warning", cls: "color-stock" },
      "fast moving items": { icon: "fa fa-forward", cls: "color-items" },
      "slow moving items": { icon: "fa fa-hourglass-half", cls: "color-items" },
      "negative stock report": { icon: "fa fa-minus-circle", cls: "color-stock" },
      "near expiry report": { icon: "fa fa-clock-o", cls: "color-stock" },
      "expiry loss": { icon: "fa fa-trash-o", cls: "color-stock" },
      "general ledger": { icon: "fa fa-book", cls: "color-accounts" },
      "trial balance": { icon: "fa fa-balance-scale", cls: "color-accounts" },
      "balance sheet": { icon: "fa fa-table", cls: "color-accounts" },
      "profit and loss statement": { icon: "fa fa-line-chart", cls: "color-accounts" },
      "tax report": { icon: "fa fa-percent", cls: "color-accounts" },
      "tax reports": { icon: "fa fa-percent", cls: "color-accounts" },
      "tax payable report summary": { icon: "fa fa-calculator", cls: "color-accounts" }
    };
    const DESKTOP_MEDIA = "(min-width: 992px)";
    const DIRECT_MAPPING = ((_a = frappe.boot) == null ? void 0 : _a.retail_sidebar_routes) || {};
    const DOCTYPE_TO_WORKSPACE = {
      "Retail Settings": "Settings",
      "Voucher Card Batch": "Promotions",
      "Voucher Card Transaction": "Promotions",
      "Loyalty Program": "Promotions",
      "Loyalty Point Entry": "Promotions",
      "Item": "Items",
      "Item Group": "Items",
      "Price List": "Items",
      "Item Price": "Items",
      "Brand": "Items",
      "Product Conversion": "Stocks",
      "Customer": "Sales",
      "Quotation": "Sales",
      "Sales Order": "Sales",
      "Sales Invoice": "Sales",
      "Table Location": "Restaurant",
      "Restaurant Table": "Restaurant",
      "POS Invoice": "POS",
      "POS Profile": "POS",
      "POS Cashier Shift": "POS",
      "POS Counter Session": "POS",
      "POS Opening Entry": "POS",
      "POS Closing Entry": "POS",
      "POS Branch Day Closing": "POS",
      "POS Sync Log": "POS",
      "Van Sales Sync Log": "Van Sales",
      "Van Sales Sync Logs": "Van Sales",
      "Sales Order API Log": "Sales",
      "Sales Order API Logs": "Sales",
      "Delivery Note": "Sales",
      "Supplier": "Purchases",
      "Material Request": "Purchases",
      "Request for Quotation": "Purchases",
      "Supplier Quotation": "Purchases",
      "Purchase Order": "Purchases",
      "Purchase Receipt": "Purchases",
      "Purchase Invoice": "Purchases",
      "BOM": "Manufacturing",
      "Production Plan": "Manufacturing",
      "Work Order": "Manufacturing",
      "Job Card": "Manufacturing",
      "Quality Inspection": "Manufacturing",
      "Operation": "Manufacturing",
      "Workstation": "Manufacturing",
      "Routing": "Manufacturing",
      "BOM Creator": "Manufacturing",
      "Manufacturing Settings": "Manufacturing",
      "Warehouse": "Stocks",
      "Stock Entry": "Stocks",
      "Stock Reconciliation": "Stocks",
      "Serial and Batch Bundle": "Stocks",
      "Bin": "Stocks",
      "Bank Account": "Accounts",
      "Payment Entry": "Accounts",
      "Sales Taxes and Charges Template": "Accounts",
      "Journal Entry": "Accounts",
      "Apps Log": "Settings",
      "Company": "Settings",
      "User": "Settings",
      "Employee": "Settings",
      "POS Operator Privilege": "Settings",
      "Letter Head": "Settings",
      "Document Naming Rule": "Settings",
      "POS Branch Counter": "POS",
      "Van Fleet": "Van Sales",
      "Driver": "Van Sales",
      "Van Session": "Van Sales"
    };
    const DOCTYPE_TO_CHILD = {
      "Retail Settings": "Retail Settings Link",
      "Apps Log": "Apps Logs",
      "Voucher Card Batch": "Promotions Voucher Card Batch Link",
      "Voucher Card Transaction": "Promotions Voucher Card Batch Link",
      "Loyalty Program": "Promotions Loyalty Program Link",
      "Loyalty Point Entry": "Promotions Loyalty Point Entry Link",
      "Item": "Items List",
      "Item Group": "Item Groups",
      "Price List": "Price Lists",
      "Item Price": "Price Lists",
      "Brand": "Brands",
      "Product Conversion": "Product Conversion Link",
      "Customer": "Customers",
      "Quotation": "Quotations",
      "Sales Order": "Sales Orders",
      "Sales Invoice": "Sales Invoices",
      "POS Invoice": "POS Invoices",
      "POS Profile": "POS Profile",
      "POS Cashier Shift": "POS Cashier Shifts",
      "POS Counter Session": "POS Counter Sessions",
      "POS Opening Entry": "POS Opening Entry",
      "POS Closing Entry": "POS Closing Entry",
      "POS Branch Day Closing": "POS Branch Day Closing",
      "POS Sync Log": "POS Sync Log",
      "Van Sales Sync Log": "Van Sales Sync Logs",
      "Sales Order API Log": "Sales Order API Logs",
      "Delivery Note": "Delivery Notes",
      "Supplier": "Suppliers",
      "Material Request": "Material Requests",
      "Request for Quotation": "Request for Quotations",
      "Supplier Quotation": "Supplier Quotations",
      "Purchase Order": "Purchase Orders",
      "Purchase Receipt": "Purchase Receipts",
      "Purchase Invoice": "Purchase Invoices",
      "BOM": "BOM",
      "Production Plan": "Production Plan",
      "Work Order": "Work Orders",
      "Job Card": "Job Cards",
      "Quality Inspection": "Quality Inspection",
      "Operation": "Manufacturing Setup",
      "Workstation": "Manufacturing Setup",
      "Routing": "Manufacturing Setup",
      "BOM Creator": "Manufacturing Setup",
      "Manufacturing Settings": "Manufacturing Setup",
      "Warehouse": "Warehouses",
      "Stock Entry": "Stock Adjustments",
      "Stock Reconciliation": "Stock Take",
      "Serial and Batch Bundle": "Serials & Batches",
      "Bin": "Stock Status",
      "Bank Account": "Bank Accounts",
      "Payment Entry": "Payments",
      "Sales Taxes and Charges Template": "Taxes",
      "Journal Entry": "Journal Entries",
      "Retail Expense Entry": "Expenses",
      "Retail Expense Head": "Expense Heads",
      "Company": "Business Profile",
      "User": "User List",
      "Employee": "Employee List",
      "POS Operator Privilege": "Employee List",
      "Letter Head": "Branding",
      "Document Naming Rule": "System Rules",
      "POS Branch Counter": "POS Counters",
      "Van Fleet": "Van Fleet",
      "Driver": "Van Driver",
      "Van Session": "Van Sessions"
    };
    const CHILD_TO_PARENT = Object.freeze({
      "Restaurant Table Locations Link": "Restaurant",
      "Restaurant Tables Link": "Restaurant",
      "Promotions Loyalty Program Link": "Promotions",
      "Promotions Loyalty Program List Link": "Promotions Loyalty Program Link",
      "Promotions Loyalty Program Report Link": "Promotions Loyalty Program Link",
      "Promotions Loyalty Point Entry Link": "Promotions Loyalty Program Link",
      "Promotions Loyalty Point Entry Report Link": "Promotions Loyalty Program Link",
      "Promotions Promo Price Link": "Promotions",
      "Promotions Buy X Get Y Promotion Link": "Promotions",
      "Promotions Gift Voucher Promotion Link": "Promotions",
      "Promotions Gift Voucher Ledger Link": "Promotions",
      "Promotions Voucher Card Batch Link": "Promotions",
      "Voucher Card Batch": "Promotions",
      "Promo Price": "Promotions",
      "Buy X Get Y Promotion": "Promotions",
      "Gift Voucher Promotion": "Promotions",
      "Gift Voucher Ledger": "Promotions",
      "Items List": "Items",
      "Item Groups": "Items",
      "Price Lists": "Items",
      "Brands": "Items",
      "Product Conversion Link": "Stocks",
      "Customers": "Sales",
      "Quotation": "Sales",
      "Quotations": "Sales",
      "Sales Orders": "Sales",
      "Sales Invoices": "Sales",
      "Sales Returns": "Sales",
      "Trading Invoices": "Sales",
      "All Sales Invoices": "Sales",
      "POS Invoices": "POS",
      "POS Profile": "POS",
      "POS Profiles": "POS",
      "POS Cashier Shifts": "POS",
      "POS Counter Sessions": "POS",
      "POS Opening Entry": "POS",
      "POS Opening Entries": "POS",
      "POS Closing Entry": "POS",
      "POS Closing Entries": "POS",
      "POS Branch Day Closing": "POS",
      "POS Branch Day Closings": "POS",
      "POS Counters": "POS",
      "POS Sync Log": "POS",
      "Van Sales Sync Log": "Van Sales",
      "Van Sales Sync Logs": "Van Sales",
      "Sales Order API Log": "Sales",
      "Sales Order API Logs": "Sales",
      "POS Sync Logs": "POS",
      "Mode of Payment": "POS",
      "POS Payments": "POS",
      "POS Reports": "POS",
      "POS Invoice Profit": "POS Reports",
      "POS Sales Summary": "POS Reports",
      "POS Transaction Log": "POS Reports",
      "POS Item-wise Sales": "POS Reports",
      "POS Category/Item Group Sales": "POS Reports",
      "POS Category Item Group Sales": "POS Reports",
      "POS Hourly Sales": "POS Reports",
      "POS Return Report": "POS Reports",
      "Cashier Wise Sales": "POS Reports",
      "Counter Wise Sales": "POS Reports",
      "Shift Closing Variance": "POS Reports",
      "Payment Mode Summary": "POS Reports",
      "POS Discount Report": "POS Reports",
      "POS Price Override Report": "POS Reports",
      "POS Daily Closing Summary": "POS Reports",
      "POS Cash Movement Report": "POS Reports",
      "Counter Performance": "POS",
      "Delivery Notes": "Sales",
      "Suppliers": "Purchases",
      "Material Request": "Purchases",
      "Material Requests": "Purchases",
      "Request for Quotation": "Purchases",
      "Request for Quotations": "Purchases",
      "Supplier Quotation": "Purchases",
      "Supplier Quotations": "Purchases",
      "Purchase Orders": "Purchases",
      "Purchase Receipts": "Purchases",
      "Purchase Invoice": "Purchases",
      "Purchase Invoices": "Purchases",
      "Purchase Bills": "Purchases",
      "Purchase Returns": "Purchases",
      "BOM": "Manufacturing",
      "Production Plan": "Manufacturing",
      "Work Orders": "Manufacturing",
      "Job Cards": "Manufacturing",
      "Stock Entries": "Manufacturing",
      "Quality Inspection": "Manufacturing",
      "Manufacturing Reports": "Manufacturing",
      "Manufacturing Setup": "Manufacturing",
      "BOM Stock Report": "Manufacturing",
      "Work Order Stock Report": "Manufacturing",
      "Open Work Orders": "Manufacturing",
      "Work Orders in Progress": "Manufacturing",
      "Completed Work Orders": "Manufacturing",
      "Work Order Summary": "Manufacturing",
      "Job Card Summary": "Manufacturing",
      "Production Analytics": "Manufacturing",
      "Operations": "Manufacturing",
      "Workstations": "Manufacturing",
      "Routing": "Manufacturing",
      "BOM Creator": "Manufacturing",
      "Manufacturing Settings": "Manufacturing",
      "Warehouses": "Stocks",
      "Stock Adjustments": "Stocks",
      "Stock Take": "Stocks",
      "Serials & Batches": "Stocks",
      "Stock Status": "Stocks",
      "Bank Accounts": "Accounts",
      "Payments": "Accounts",
      "Taxes": "Accounts",
      "Journal Entries": "Accounts",
      "Expenses": "Accounts",
      "Expense Heads": "Accounts",
      "Accounts Receivable": "Accounts",
      "Accounts Payable": "Accounts",
      "Business Profile": "Settings",
      "Staff & Users": "Settings",
      "User List": "Settings",
      "Employee List": "Settings",
      "Branding": "Settings",
      "Apps Logs": "Settings",
      "System Rules": "Settings",
      "Retail Settings Link": "Settings",
      "Van Fleet": "Van Sales",
      "Fleet": "Van Sales",
      "Van Driver": "Van Sales",
      "Driver": "Van Sales",
      "Van Sessions": "Van Sales",
      "Stock Request": "Van Sales",
      "Van Stock Request": "Van Sales",
      "Van Stock Entries": "Van Sales",
      "Van Stock View": "Van Sales",
      "Van Sales Invoice": "Van Sales",
      "Van Payments": "Van Sales",
      "Van Customers": "Van Sales",
      "Van Items": "Van Sales",
      "Van Warehouses": "Van Sales",
      "Van Sales Fleet Link": "Van Sales",
      "Van Sales Driver Link": "Van Sales",
      "Van Sales Sessions Link": "Van Sales",
      "Van Sales Stock Entries Link": "Van Sales",
      "Van Sales Stock View Link": "Van Sales",
      "Van Sales Invoice Link": "Van Sales",
      "Van Sales Payments Link": "Van Sales",
      "Van Sales Customers Link": "Van Sales",
      "Van Sales Items Link": "Van Sales",
      "Van Sales Warehouses Link": "Van Sales",
      "Van Sales Reports": "Van Sales",
      "Van Sales Reports Link": "Van Sales",
      "Van Daily Sales Summary": "Van Sales Reports",
      "Van Daily Stock Summary": "Van Sales Reports",
      "Van Detailed Sales Summary": "Van Sales Reports",
      "Van Profit Report": "Van Sales Reports",
      "Van Wastage Report": "Van Sales Reports",
      "Van Outstanding Collection Summary": "Van Sales Reports",
      "Daily Stock Summary": "Van Sales",
      "Detailed Sales Summary": "Van Sales",
      "Profit Report": "Van Sales",
      "Wastage Report": "Van Sales",
      "Outstanding / Collection Summary": "Van Sales"
    });
    const ROUTE_ALIAS_TO_CHILD = Object.freeze({
      "Fleet": "Van Sales Fleet Link",
      "Van Fleet": "Van Sales Fleet Link",
      "Driver": "Van Sales Driver Link",
      "Van Driver": "Van Sales Driver Link",
      "Van Session": "Van Sales Sessions Link",
      "Van Sessions": "Van Sales Sessions Link",
      "Van Items": "Van Sales Items Link",
      "Van Warehouses": "Van Sales Warehouses Link",
      "Van Sales Reports": "Van Sales Reports Link",
      "BOM Stock Report": "Manufacturing Reports",
      "Work Order Stock Report": "Manufacturing Reports",
      "Open Work Orders": "Manufacturing Reports",
      "Work Orders in Progress": "Manufacturing Reports",
      "Completed Work Orders": "Manufacturing Reports",
      "Work Order Summary": "Manufacturing Reports",
      "Job Card Summary": "Manufacturing Reports",
      "Production Analytics": "Manufacturing Reports",
      "Operations": "Manufacturing Setup",
      "Workstations": "Manufacturing Setup",
      "Routing": "Manufacturing Setup",
      "BOM Creator": "Manufacturing Setup",
      "Manufacturing Settings": "Manufacturing Setup"
    });
    const WORKSPACE_ROUTE_NAMES = Object.freeze({
      "Home": "Business Home",
      "Manufacturing Reports": "Manufacturing Reports",
      "Manufacturing Setup": "Manufacturing Setup"
    });
    const WORKSPACE_DISPLAY_LABELS = Object.freeze(((_b = frappe.boot) == null ? void 0 : _b.retail_sidebar_labels) || {});
    const ROLE_SIDEBAR_WORKSPACES = Object.freeze({
      "Van Sales User": ["Van Sales"],
      "Van Sales Manager": ["Van Sales"],
      "Sales User": ["Sales"],
      "Sales Manager": ["Sales"],
      "Sales Master Manager": ["Sales"],
      "Item Manager": ["Items"],
      "Retail Price Manager": ["Items"],
      "Stock User": ["Stocks"],
      "Stock Manager": ["Stocks"],
      "Purchase User": ["Purchases"],
      "Purchase Manager": ["Purchases"],
      "Purchase Master Manager": ["Purchases"],
      "Accounts User": ["Accounts"],
      "Accounts Manager": ["Accounts"],
      "POS User": ["POS"],
      "POS Manager": ["POS", "Restaurant"],
      "POS Integration User": ["POS"],
      "Manufacturing User": ["Manufacturing"],
      "Manufacturing Manager": ["Manufacturing"],
      "Report Manager": ["Reports"],
      "Analytics": ["Reports"],
      "Fleet Manager": ["Van Sales"]
    });
    const TOP_LEVEL_WORKSPACES = /* @__PURE__ */ new Set([
      "Restaurant",
      "Promotions",
      "Business Home",
      "Items",
      "Sales",
      "POS",
      "Purchases",
      "Stocks",
      "Manufacturing",
      "Van Sales",
      "Accounts",
      "Reports",
      "Settings"
    ]);
    const ALWAYS_VISIBLE_WORKSPACES = /* @__PURE__ */ new Set(["Business Home"]);
    const HIDDEN_SIDEBAR_LABELS = /* @__PURE__ */ new Set([
      "Sales Stock View",
      "Stock View"
    ]);
    const WORKSPACE_TO_MODULE = Object.freeze({
      "Restaurant": "Restaurant",
      "Restaurant Table Locations Link": "Restaurant",
      "Restaurant Tables Link": "Restaurant",
      "Business Home": "",
      "Items": "Stock",
      "Items List": "Stock",
      "Item Family List": "Stock",
      "Item Groups": "Stock",
      "Price Lists": "Stock",
      "Brands": "Stock",
      "Product Conversion Link": "Stock",
      "Stocks": "Stock",
      "Warehouses": "Stock",
      "Stock Adjustments": "Stock",
      "Stock Take": "Stock",
      "Serials & Batches": "Stock",
      "Stock Status": "Stock",
      "Delivery Notes": "Stock",
      "Purchase Receipts": "Stock",
      "Material Requests": "Stock",
      "Sales": "Selling",
      "Customers": "Selling",
      "Quotations": "Selling",
      "Sales Orders": "Selling",
      "Sales Invoices": "Selling",
      "Sales Returns": "Selling",
      "POS": "Accounts",
      "POS Invoices": "Accounts",
      "POS Profile": "Accounts",
      "POS Profiles": "Accounts",
      "POS Counters": "Accounts",
      "POS Opening Entry": "Accounts",
      "POS Opening Entries": "Accounts",
      "POS Closing Entry": "Accounts",
      "POS Closing Entries": "Accounts",
      "POS Cashier Shifts": "Accounts",
      "POS Counter Sessions": "Accounts",
      "POS Branch Day Closing": "Accounts",
      "POS Branch Day Closings": "Accounts",
      "POS Sync Log": "Accounts",
      "POS Sync Logs": "Accounts",
      "Van Sales Sync Log": "Van Sales",
      "Van Sales Sync Logs": "Van Sales",
      "Sales Order API Log": "Selling",
      "Sales Order API Logs": "Selling",
      "Mode of Payment": "Accounts",
      "POS Reports": "Accounts",
      "POS Sales Summary": "Accounts",
      "POS Transaction Log": "Accounts",
      "POS Item-wise Sales": "Accounts",
      "POS Category/Item Group Sales": "Accounts",
      "POS Category Item Group Sales": "Accounts",
      "POS Hourly Sales": "Accounts",
      "POS Return Report": "Accounts",
      "Cashier Wise Sales": "Accounts",
      "Counter Wise Sales": "Accounts",
      "Shift Closing Variance": "Accounts",
      "Payment Mode Summary": "Accounts",
      "POS Discount Report": "Accounts",
      "POS Price Override Report": "Accounts",
      "POS Daily Closing Summary": "Accounts",
      "POS Cash Movement Report": "Accounts",
      "Purchases": "Buying",
      "Suppliers": "Buying",
      "Request for Quotations": "Buying",
      "Supplier Quotations": "Buying",
      "Purchase Orders": "Buying",
      "Purchase Invoices": "Accounts",
      "Purchase Returns": "Accounts",
      "Manufacturing": "Manufacturing",
      "BOM": "Manufacturing",
      "Production Plan": "Manufacturing",
      "Work Orders": "Manufacturing",
      "Job Cards": "Manufacturing",
      "Stock Entries": "Manufacturing",
      "Quality Inspection": "Manufacturing",
      "Manufacturing Reports": "Manufacturing",
      "Manufacturing Setup": "Manufacturing",
      "Accounts": "Accounts",
      "Bank Accounts": "Accounts",
      "Payments": "Accounts",
      "Taxes": "Accounts",
      "Journal Entries": "Accounts",
      "Expenses": "Accounts",
      "Expense Heads": "Accounts",
      "Accounts Receivable": "Accounts",
      "Accounts Payable": "Accounts",
      "Reports": "Accounts",
      "Settings": "Setup",
      "Business Profile": "Setup",
      "Branding": "Setup",
      "Apps Logs": "Setup",
      "System Rules": "Setup",
      "User List": "Setup",
      "Employee List": "HR",
      "Van Sales": "",
      "Van Fleet": "",
      "Van Driver": "",
      "Van Sessions": "",
      "Stock Request": "",
      "Van Stock Request": "",
      "Van Stock Entries": "",
      "Van Stock View": "",
      "Van Sales Invoice": "",
      "Van Payments": "",
      "Van Customers": "",
      "Van Items": "",
      "Van Warehouses": "",
      "Van Sales Fleet Link": "",
      "Van Sales Driver Link": "",
      "Van Sales Sessions Link": "",
      "Van Sales Stock Entries Link": "",
      "Van Sales Stock View Link": "",
      "Van Sales Invoice Link": "",
      "Van Sales Payments Link": "",
      "Van Sales Customers Link": "",
      "Van Sales Items Link": "",
      "Van Sales Warehouses Link": "",
      "Van Sales Reports": "",
      "Van Sales Reports Link": ""
    });
    const REPORT_TO_WORKSPACE = Object.freeze({
      "Daily Sales Summary": "Sales",
      "Counter Performance": "Sales",
      "Daily Transaction Log": "Sales",
      "Daily Profit Report": "Sales",
      "Gross Profit": "Sales",
      "Low Stock Reorder Report": "Stocks",
      "Stock Movement Summary": "Stocks",
      "Stock Adjustment History": "Stocks",
      "Stock Balance": "Stocks",
      "Stock Ledger": "Stocks",
      "Packing Stock Balance": "Stocks",
      "Packing Stock Ledger": "Stocks",
      "Fast Moving Items": "Items",
      "Slow Moving Items": "Items",
      "Accounts Receivable": "Accounts",
      "Accounts Payable": "Accounts",
      "General Ledger": "Accounts",
      "Trial Balance": "Accounts",
      "Balance Sheet": "Accounts",
      "Profit and Loss Statement": "Accounts",
      "POS Sales Summary": "POS Reports",
      "POS Transaction Log": "POS Reports",
      "POS Item-wise Sales": "POS Reports",
      "POS Category Item Group Sales": "POS Reports",
      "POS Category/Item Group Sales": "POS Reports",
      "POS Hourly Sales": "POS Reports",
      "POS Return Report": "POS Reports",
      "Cashier Wise Sales": "POS Reports",
      "Counter Wise Sales": "POS Reports",
      "Shift Closing Variance": "POS Reports",
      "POS Payment Mode Summary": "POS Reports",
      "Payment Mode Summary": "POS Reports",
      "POS Discount Report": "POS Reports",
      "POS Price Override Report": "POS Reports",
      "POS Daily Closing Summary": "POS Reports",
      "POS Cash Movement Report": "POS Reports",
      "BOM Stock Report": "Manufacturing",
      "Work Order Stock Report": "Manufacturing",
      "Open Work Orders": "Manufacturing",
      "Work Orders in Progress": "Manufacturing",
      "Completed Work Orders": "Manufacturing",
      "Work Order Summary": "Manufacturing",
      "Job Card Summary": "Manufacturing",
      "Production Analytics": "Manufacturing",
      "Van Daily Sales Summary": "Van Sales Reports",
      "Van Daily Stock Summary": "Van Sales Reports",
      "Van Detailed Sales Summary": "Van Sales Reports",
      "Van Profit Report": "Van Sales Reports",
      "Van Wastage Report": "Van Sales Reports",
      "Van Outstanding Collection Summary": "Van Sales Reports"
    });
    const VAN_PAGE_TO_CHILD = Object.freeze({
      "retail-van-sales-invoice": "Van Sales Invoice",
      "van-payments": "Van Payments",
      "van-stock-request": "Stock Request",
      "van-stock-entries": "Van Stock Entries",
      "van-stock-view": "Van Stock View",
      "van-customers": "Van Customers"
    });
    const VAN_PAGE_ROUTES = new Set(Object.keys(VAN_PAGE_TO_CHILD));
    const REQUIRED_VAN_SALES_CHILDREN = Object.freeze([
      {
        name: "Stock Request",
        title: "Stock Request",
        parent_page: "Van Sales",
        icon: "list",
        public: 1,
        is_hidden: 0
      },
      {
        name: "Van Sales Stock View Link",
        title: "Van Stock View",
        parent_page: "Van Sales",
        icon: "stock",
        public: 1,
        is_hidden: 0,
        insert_after: ["Van Stock Entries", "Stock Request", "Van Sessions"]
      }
    ]);
    let sidebarItemsPromise = null;
    let sidebarItemsCache = null;
    let persistentSidebar = null;
    let observerRefreshTimer = null;
    let routeRefreshTimer = null;
    let sidebarRenderRetryCount = 0;
    let sidebarRenderRetryTimer = null;
    let useBootSidebarItems = true;
    let sidebarItemsGeneration = 0;
    let workspaceCustomCardsPatched = false;
    let workspaceSidebarRoutesPatched = false;
    const dynamicSidebarItems = /* @__PURE__ */ new Map();
    const manuallyClosedSidebarGroups = /* @__PURE__ */ new Set();
    let lastSidebarStateRouteKey = null;
    let openWorkClearedRouteKey = null;
    function redirectStandardHomeToBusinessHome() {
      var _a2, _b2;
      if (Array.isArray((_a2 = frappe.boot) == null ? void 0 : _a2.retail_sidebar_selection) && !workspaceIsAllowed("Business Home"))
        return false;
      const route = ((_b2 = frappe.get_route) == null ? void 0 : _b2.call(frappe)) || [];
      const routeName = route[0] === "private" ? route[1] : route[0];
      if (frappe.router.slug(routeName || "") !== "home")
        return false;
      const target = getWorkspaceUrl("Business Home", true).replace(/^\/app\//, "");
      if (route.join("/") === target)
        return false;
      frappe.set_route(target);
      return true;
    }
    function bindNavbarHomeToBusinessHome() {
      var _a2;
      if (Array.isArray((_a2 = frappe.boot) == null ? void 0 : _a2.retail_sidebar_selection) && !workspaceIsAllowed("Business Home"))
        return;
      const businessHomeUrl = getWorkspaceUrl("Business Home", true);
      const businessHomeRoute = businessHomeUrl.replace(/^\/app\//, "");
      document.querySelectorAll(".navbar .navbar-home").forEach((link) => {
        if (link.tagName === "A") {
          link.setAttribute("href", businessHomeUrl);
        }
      });
      if (!window.__retail_business_home_navbar_bound) {
        window.__retail_business_home_navbar_bound = true;
        document.addEventListener("click", (event) => {
          var _a3, _b2, _c2;
          const homeLink = (_b2 = (_a3 = event.target) == null ? void 0 : _a3.closest) == null ? void 0 : _b2.call(_a3, ".navbar .navbar-home");
          if (!homeLink)
            return;
          event.preventDefault();
          event.stopPropagation();
          (_c2 = event.stopImmediatePropagation) == null ? void 0 : _c2.call(event);
          frappe.set_route(businessHomeRoute);
        }, true);
      }
      if (!window.jQuery)
        return;
      $(document).off("click.retailBusinessHome", ".navbar .navbar-home").on("click.retailBusinessHome", ".navbar .navbar-home", (event) => {
        event.preventDefault();
        event.stopPropagation();
        frappe.set_route(businessHomeRoute);
        return false;
      });
    }
    function normalizeText(text) {
      return (text || "").toString().trim().toLowerCase().replace(/\s+/g, " ");
    }
    function getBlockedModules() {
      var _a2;
      return new Set(((_a2 = frappe.boot) == null ? void 0 : _a2.retail_blocked_modules) || []);
    }
    function moduleIsAllowed(moduleName) {
      var _a2, _b2, _c2;
      if (((_b2 = (_a2 = frappe.boot) == null ? void 0 : _a2.retail_module_access) == null ? void 0 : _b2[moduleName]) === false)
        return false;
      if (Array.isArray((_c2 = frappe.boot) == null ? void 0 : _c2.retail_sidebar_selection))
        return true;
      return !moduleName || !getBlockedModules().has(moduleName);
    }
    function getWorkspaceModule(workspaceName) {
      var _a2;
      if (!workspaceName)
        return "";
      const modules = ((_a2 = frappe.boot) == null ? void 0 : _a2.retail_workspace_modules) || {};
      if (Object.prototype.hasOwnProperty.call(modules, workspaceName))
        return modules[workspaceName];
      return WORKSPACE_TO_MODULE[workspaceName] || "";
    }
    function getCurrentUserRoles() {
      var _a2, _b2;
      return frappe.user_roles || ((_b2 = (_a2 = frappe.boot) == null ? void 0 : _a2.user) == null ? void 0 : _b2.roles) || [];
    }
    function getRoleAllowedSidebarWorkspaces() {
      var _a2, _b2;
      if (((_a2 = frappe.session) == null ? void 0 : _a2.user) === "Administrator")
        return null;
      const roles = getCurrentUserRoles();
      if (roles.includes("System Manager"))
        return null;
      const bootAllowed = (_b2 = frappe.boot) == null ? void 0 : _b2.retail_allowed_sidebar_workspaces;
      if (Array.isArray(bootAllowed))
        return new Set(bootAllowed);
      const allowed = /* @__PURE__ */ new Set();
      roles.forEach((role) => {
        (ROLE_SIDEBAR_WORKSPACES[role] || []).forEach((workspace) => allowed.add(workspace));
      });
      ALWAYS_VISIBLE_WORKSPACES.forEach((workspace) => allowed.add(workspace));
      return allowed;
    }
    function getSidebarGroup(workspaceName) {
      var _a2, _b2;
      if (!workspaceName)
        return "";
      if ((_a2 = dynamicSidebarItems.get(workspaceName)) == null ? void 0 : _a2.sidebar_group) {
        return dynamicSidebarItems.get(workspaceName).sidebar_group;
      }
      const bootGroups = ((_b2 = frappe.boot) == null ? void 0 : _b2.retail_workspace_sidebar_groups) || {};
      if (bootGroups[workspaceName])
        return bootGroups[workspaceName];
      let current = workspaceName;
      const seen = /* @__PURE__ */ new Set();
      while (current && !seen.has(current)) {
        seen.add(current);
        if (TOP_LEVEL_WORKSPACES.has(current))
          return current;
        current = CHILD_TO_PARENT[current];
      }
      return workspaceName;
    }
    function sidebarWorkspaceIsAllowed(...names) {
      if (names.filter(Boolean).some((name) => ALWAYS_VISIBLE_WORKSPACES.has(name)))
        return true;
      const allowed = getRoleAllowedSidebarWorkspaces();
      if (allowed === null)
        return true;
      return names.filter(Boolean).some((name) => allowed.has(getSidebarGroup(name)));
    }
    function workspaceIsAllowed(workspaceName) {
      var _a2;
      const selection = (_a2 = frappe.boot) == null ? void 0 : _a2.retail_sidebar_selection;
      if (Array.isArray(selection)) {
        const entries = (frappe.boot.retail_sidebar_registry || []).flatMap((group) => [group, ...group.children]);
        const entry = entries.find((entry2) => entry2.workspace === workspaceName || entry2.workspace === WORKSPACE_DISPLAY_LABELS[workspaceName]);
        if (entry && !selection.includes(entry.id))
          return false;
      }
      if (workspaceName && !sidebarWorkspaceIsAllowed(workspaceName))
        return false;
      let current = workspaceName;
      const seen = /* @__PURE__ */ new Set();
      while (current && !seen.has(current)) {
        seen.add(current);
        if (!Array.isArray(selection) && !moduleIsAllowed(getWorkspaceModule(current)))
          return false;
        current = CHILD_TO_PARENT[current];
      }
      return true;
    }
    function checklistTargetIsAllowed(kind, target) {
      var _a2, _b2;
      if ((_a2 = frappe.boot) == null ? void 0 : _a2.retail_sidebar_unrestricted_targets)
        return true;
      const selection = (_b2 = frappe.boot) == null ? void 0 : _b2.retail_sidebar_selection;
      if (!Array.isArray(selection))
        return true;
      const entries = (frappe.boot.retail_sidebar_registry || []).flatMap((group) => [group, ...group.children]);
      const candidates = entries.filter((entry) => (entry.targets || []).some((pair) => pair[0] === kind && pair[1] === target));
      return !candidates.length || candidates.some((entry) => selection.includes(entry.id));
    }
    function doctypeIsAllowed(doctype) {
      var _a2, _b2, _c2, _d;
      if (!doctype)
        return true;
      if (!checklistTargetIsAllowed("doctype", doctype))
        return false;
      let canRead = true;
      const bootCanRead = (_b2 = (_a2 = frappe.boot) == null ? void 0 : _a2.user) == null ? void 0 : _b2.can_read;
      if (Array.isArray(bootCanRead)) {
        canRead = bootCanRead.includes(doctype);
      } else if ((_c2 = frappe.model) == null ? void 0 : _c2.can_read) {
        canRead = frappe.model.can_read(doctype);
      }
      if (!canRead)
        return false;
      if (Array.isArray((_d = frappe.boot) == null ? void 0 : _d.retail_sidebar_selection))
        return true;
      if (doctype === "Driver")
        return true;
      const workspace = DOCTYPE_TO_CHILD[doctype] || DOCTYPE_TO_WORKSPACE[doctype];
      return workspace ? workspaceIsAllowed(workspace) : true;
    }
    function pageIsAllowed(pageName) {
      var _a2;
      if (!pageName)
        return true;
      if (!checklistTargetIsAllowed("page", pageName))
        return false;
      if (["point-of-sale", "pos"].includes(pageName) && !moduleIsAllowed("POS"))
        return false;
      if ((pageName.startsWith("van-") || pageName === "retail-van-sales-invoice") && !moduleIsAllowed("Van Sales"))
        return false;
      const allowedPages = (_a2 = frappe.boot) == null ? void 0 : _a2.allowed_pages;
      return !Array.isArray(allowedPages) || !allowedPages.length || allowedPages.includes(pageName);
    }
    function reportIsAllowed(reportName, report) {
      var _a2, _b2, _c2, _d, _e;
      if (!checklistTargetIsAllowed("report", reportName))
        return false;
      if (((reportName == null ? void 0 : reportName.startsWith("POS ")) || ["Cashier Wise Sales", "Counter Wise Sales", "Shift Closing Variance", "Item Group Sales Analysis"].includes(reportName)) && !moduleIsAllowed("POS"))
        return false;
      if ((reportName == null ? void 0 : reportName.startsWith("Van ")) && !moduleIsAllowed("Van Sales"))
        return false;
      if (workspaceIsAllowed("Reports") && ((_b2 = (_a2 = frappe.boot) == null ? void 0 : _a2.retail_allowed_workspace_reports) == null ? void 0 : _b2.includes(reportName)))
        return true;
      if (!reportName)
        return true;
      const reports = (_d = (_c2 = frappe.boot) == null ? void 0 : _c2.user) == null ? void 0 : _d.all_reports;
      if (reports && !reports[reportName])
        return false;
      if (Array.isArray((_e = frappe.boot) == null ? void 0 : _e.retail_sidebar_selection))
        return true;
      const workspace = REPORT_TO_WORKSPACE[reportName];
      if (workspace)
        return workspaceIsAllowed(workspace);
      return doctypeIsAllowed(report == null ? void 0 : report.ref_doctype);
    }
    function routeIsAllowed(route) {
      var _a2, _b2, _c2, _d;
      if (!Array.isArray(route) || !route.length)
        return true;
      const view = route[0];
      if (VAN_PAGE_TO_CHILD[view]) {
        return workspaceIsAllowed("Van Sales") && (pageIsAllowed(view) || VAN_PAGE_ROUTES.has(view));
      }
      if (view === "List" || view === "Form" || view === "Tree") {
        return doctypeIsAllowed(route[1]);
      }
      if (view === "dashboard-view") {
        const access = ((_a2 = frappe.boot) == null ? void 0 : _a2.retail_sidebar_dashboard_access) || {};
        if (Object.prototype.hasOwnProperty.call(access, route[1]))
          return access[route[1]];
        return checklistTargetIsAllowed("dashboard", route[1]);
      }
      if (view === "query-report") {
        return reportIsAllowed(route[1], (_d = (_c2 = (_b2 = frappe.boot) == null ? void 0 : _b2.user) == null ? void 0 : _c2.all_reports) == null ? void 0 : _d[route[1]]);
      }
      if (view === "Workspaces" || view === "workspace" || view === "private") {
        const workspaceName = view === "private" ? route[1] : route[1];
        return workspaceIsAllowed(routeNameToWorkspaceTitle(workspaceName));
      }
      if (typeof view === "string") {
        return pageIsAllowed(view);
      }
      return true;
    }
    function getSidebarTarget(item) {
      var _a2;
      const title = (item == null ? void 0 : item.title) || (item == null ? void 0 : item.name) || "";
      const displayTitle = WORKSPACE_DISPLAY_LABELS[item == null ? void 0 : item.name] || title;
      return (item == null ? void 0 : item.route) || ((_a2 = dynamicSidebarItems.get((item == null ? void 0 : item.name) || title)) == null ? void 0 : _a2.route) || DIRECT_MAPPING[title] || DIRECT_MAPPING[item == null ? void 0 : item.name] || DIRECT_MAPPING[displayTitle];
    }
    function workspaceHasAllowedChildren(workspaceName) {
      if (!workspaceName)
        return false;
      if (Array.from(dynamicSidebarItems.values()).some((item) => item.parent_page === workspaceName && sidebarItemIsAllowed(item)))
        return true;
      return Object.entries(CHILD_TO_PARENT).some(([child, parent]) => {
        if (parent !== workspaceName)
          return false;
        if (!sidebarWorkspaceIsAllowed(child))
          return false;
        if (!workspaceIsAllowed(child))
          return false;
        const childTarget = getSidebarTarget({ name: child, title: child });
        if (childTarget)
          return routeIsAllowed(childTarget);
        return workspaceHasAllowedChildren(child);
      });
    }
    function sidebarItemIsAllowed(item) {
      var _a2;
      const title = (item == null ? void 0 : item.title) || (item == null ? void 0 : item.name) || "";
      if (Array.isArray((_a2 = frappe.boot) == null ? void 0 : _a2.retail_sidebar_selection)) {
        const entries = (frappe.boot.retail_sidebar_registry || []).flatMap((group) => [group, ...group.children]);
        const entry = entries.find((entry2) => entry2.workspace === (item == null ? void 0 : item.name) || entry2.workspace === title || entry2.workspace === WORKSPACE_DISPLAY_LABELS[item == null ? void 0 : item.name]);
        if (entry && !frappe.boot.retail_sidebar_selection.includes(entry.id))
          return false;
      }
      const target = getSidebarTarget(item);
      const reportItem = dynamicSidebarItems.get((item == null ? void 0 : item.name) || title);
      if (reportItem) {
        if (reportItem.is_report_link) {
          const reportRoute = reportItem.route || target;
          const reportName = Array.isArray(reportRoute) && reportRoute[0] === "query-report" ? reportRoute[1] : reportItem.link_to || title;
          return workspaceIsAllowed("Reports") && reportIsAllowed(reportName, reportItem);
        }
        return workspaceIsAllowed("Reports") && workspaceHasAllowedChildren(reportItem.name);
      }
      if (ALWAYS_VISIBLE_WORKSPACES.has(item == null ? void 0 : item.name) || ALWAYS_VISIBLE_WORKSPACES.has(title))
        return true;
      if (!sidebarWorkspaceIsAllowed(item == null ? void 0 : item.name, title))
        return false;
      if (!workspaceIsAllowed(title) || !workspaceIsAllowed(item == null ? void 0 : item.name))
        return false;
      if ((item == null ? void 0 : item.is_workspace_link) || ((item == null ? void 0 : item.name) || title) === "Reports")
        return true;
      if (target)
        return routeIsAllowed(target);
      return workspaceHasAllowedChildren((item == null ? void 0 : item.name) || title);
    }
    function registerSidebarItems(items) {
      (items || []).forEach((item) => {
        if (item.is_report_link || item.is_report_group) {
          dynamicSidebarItems.set(item.name || item.title, item);
        }
      });
      return items;
    }
    function optionIsAllowed(option) {
      var _a2;
      if (!option)
        return true;
      if (option.match && typeof option.match === "string") {
        const entries = (((_a2 = frappe.boot) == null ? void 0 : _a2.retail_sidebar_registry) || []).flatMap((group) => [group, ...group.children]);
        const registeredDoctype = entries.some((entry) => (entry.targets || []).some(
          (pair) => pair[0] === "doctype" && pair[1] === option.match
        ));
        if (registeredDoctype || DOCTYPE_TO_CHILD[option.match] || DOCTYPE_TO_WORKSPACE[option.match]) {
          return doctypeIsAllowed(option.match);
        }
        if (WORKSPACE_TO_MODULE[option.match]) {
          return workspaceIsAllowed(option.match);
        }
      }
      return routeIsAllowed(option.route);
    }
    function routeNameToWorkspaceTitle(routeName) {
      const decoded = decodeURIComponent(String(routeName || "")).replace(/-/g, " ");
      const normalized = normalizeText(decoded);
      const known = Object.keys(WORKSPACE_TO_MODULE).find((name) => normalizeText(name) === normalized);
      return known || decoded.replace(/\b\w/g, (char) => char.toUpperCase());
    }
    function filterSearchResults(results) {
      if (!Array.isArray(results))
        return results;
      return results.filter(optionIsAllowed);
    }
    function filterGlobalResultSets(resultSets) {
      if (!Array.isArray(resultSets))
        return resultSets;
      return resultSets.map((set) => Object.assign({}, set, { results: filterSearchResults(set.results || []) })).filter((set) => doctypeIsAllowed(set.title) && set.results.length);
    }
    function installModuleAwareSearchFilters() {
      var _a2;
      const utils = (_a2 = frappe.search) == null ? void 0 : _a2.utils;
      if (!utils || utils.__retail_module_filters_installed)
        return !!utils;
      [
        "get_recent_pages",
        "get_frequent_links",
        "get_search_in_list",
        "get_creatables",
        "get_doctypes",
        "get_reports",
        "get_pages",
        "get_workspaces",
        "get_dashboards",
        "get_executables"
      ].forEach((methodName) => {
        const original = utils[methodName];
        if (typeof original !== "function")
          return;
        utils[methodName] = function(...args) {
          return filterSearchResults(original.apply(this, args));
        };
      });
      const originalGetGlobalResults = utils.get_global_results;
      if (typeof originalGetGlobalResults === "function") {
        utils.get_global_results = function(...args) {
          return originalGetGlobalResults.apply(this, args).then(filterGlobalResultSets);
        };
      }
      utils.__retail_module_filters_installed = true;
      return true;
    }
    function waitForSearchFilters() {
      if (installModuleAwareSearchFilters())
        return;
      let attempts = 0;
      const timer = setInterval(() => {
        attempts += 1;
        if (installModuleAwareSearchFilters() || attempts >= 40)
          clearInterval(timer);
      }, 250);
    }
    function enforceAllowedRoute() {
      var _a2, _b2;
      if (routeIsAllowed(((_a2 = frappe.get_route) == null ? void 0 : _a2.call(frappe)) || []))
        return false;
      frappe.show_alert({
        message: __("You do not have permission to access this module."),
        indicator: "orange"
      });
      if (Array.isArray((_b2 = frappe.boot) == null ? void 0 : _b2.retail_sidebar_selection)) {
        const permitted = (frappe.boot.allowed_workspaces || []).find((item) => item.route || DIRECT_MAPPING[item.name]);
        const target = permitted && (permitted.route || DIRECT_MAPPING[permitted.name]);
        if (target)
          frappe.set_route(target);
      } else {
        frappe.set_route(getWorkspaceUrl("Business Home", true).replace(/^\/app\//, ""));
      }
      return true;
    }
    function findIconConfig(labelText) {
      const displayLabel = WORKSPACE_DISPLAY_LABELS[labelText] || labelText;
      const name = normalizeText(displayLabel);
      if (!name)
        return null;
      if (ICON_MAP[name])
        return ICON_MAP[name];
      if (ICON_MAP[name + "s"])
        return ICON_MAP[name + "s"];
      return null;
    }
    function createIconElement(config) {
      const iconEl = document.createElement("i");
      let iconClasses = (config.icon || "").replace(/\bfa-(?:solid|regular|brands|light|duotone)\b/g, "fa").replace(/\bfas\b|\bfar\b|\bfal\b/g, "fa");
      if (!/\bfa\b/.test(iconClasses)) {
        iconClasses = `fa ${iconClasses}`.trim();
      }
      iconEl.className = `${iconClasses} ${config.cls} retail-icon`;
      iconEl.setAttribute("aria-hidden", "true");
      return iconEl;
    }
    function isDesktop() {
      return window.matchMedia(DESKTOP_MEDIA).matches;
    }
    function isMobile() {
      return !isDesktop();
    }
    function isWorkspaceRoute(route) {
      var _a2, _b2, _c2;
      const view = (_a2 = route == null ? void 0 : route[0]) == null ? void 0 : _a2.toLowerCase();
      const routeSlug = frappe.router.slug(
        (route == null ? void 0 : route[0]) === "private" ? (route == null ? void 0 : route[1]) || "" : (route == null ? void 0 : route[0]) || ""
      );
      const currentPage = getCurrentPage();
      return view === "workspaces" || view === "workspace" || !!(routeSlug && ((_b2 = frappe.workspaces) == null ? void 0 : _b2[routeSlug])) || ((_c2 = currentPage == null ? void 0 : currentPage.dataset) == null ? void 0 : _c2.pageRoute) === "Workspaces";
    }
    function isItemFamilyPageRoute(route = frappe.get_route()) {
      return Array.isArray(route) && route[0] === "retail-item-family-l";
    }
    function suppressCustomDocumentCards() {
      var _a2, _b2;
      const workspacePrototype = (_b2 = (_a2 = frappe.views) == null ? void 0 : _a2.Workspace) == null ? void 0 : _b2.prototype;
      if (!workspacePrototype || workspaceCustomCardsPatched)
        return !!workspacePrototype;
      const addCustomCards = workspacePrototype.add_custom_cards_in_content;
      if (typeof addCustomCards !== "function")
        return false;
      workspacePrototype.add_custom_cards_in_content = function() {
        addCustomCards.call(this);
        this.content = (this.content || []).filter(
          (block) => {
            var _a3;
            return !(block.type === "card" && ((_a3 = block.data) == null ? void 0 : _a3.card_name) === "Custom Documents");
          }
        );
      };
      workspaceCustomCardsPatched = true;
      return true;
    }
    function patchWorkspaceSidebarRoutes() {
      var _a2, _b2;
      const workspacePrototype = (_b2 = (_a2 = frappe.views) == null ? void 0 : _a2.Workspace) == null ? void 0 : _b2.prototype;
      if (!workspacePrototype)
        return false;
      if (workspaceSidebarRoutesPatched)
        return true;
      const renderItem = workspacePrototype.sidebar_item_container;
      const getPages = workspacePrototype.get_pages;
      if (typeof renderItem !== "function" || typeof getPages !== "function")
        return false;
      workspacePrototype.get_pages = function(...args) {
        return Promise.resolve(getPages.apply(this, args)).then((result) => {
          registerSidebarItems((result == null ? void 0 : result.pages) || []);
          return result;
        });
      };
      workspacePrototype.sidebar_item_container = function(item) {
        registerSidebarItems([item]);
        const $container = renderItem.call(this, item);
        const container = $container.get(0);
        container.setAttribute("item-workspace-name", item.name || item.title);
        if (item.is_report_group)
          container.dataset.retailReportGroup = "1";
        if (item.is_report_link)
          container.dataset.retailReportLink = "1";
        const target = getSidebarTarget(item);
        const anchor = container.querySelector(":scope > .desk-sidebar-item > .item-anchor");
        if (item.is_report_group) {
          configureReportGroupAnchor(anchor);
        } else if (anchor && target) {
          anchor.setAttribute("href", getTargetUrl(target));
          setAnchorRouteTarget(anchor, target);
        }
        return $container;
      };
      workspaceSidebarRoutesPatched = true;
      return true;
    }
    function waitForWorkspaceModule() {
      if (suppressCustomDocumentCards() && patchWorkspaceSidebarRoutes())
        return;
      let attempts = 0;
      const timer = setInterval(() => {
        attempts += 1;
        const ready = suppressCustomDocumentCards() && patchWorkspaceSidebarRoutes();
        if (ready || attempts >= 40)
          clearInterval(timer);
      }, 250);
    }
    function isReturnFilter(value) {
      return value === true || value === 1 || value === "1" || value === "true";
    }
    function getRouteParts(route) {
      return (route || []).filter((part) => !$.isPlainObject(part));
    }
    function getTargetRouteParts(target) {
      return getRouteParts(target);
    }
    function getTargetFilters(target) {
      return (target == null ? void 0 : target.find((part) => $.isPlainObject(part))) || {};
    }
    function getRouteFilters(route) {
      const queryFilters = {};
      new URLSearchParams(window.location.search).forEach((value, field) => {
        queryFilters[field] = value;
      });
      return Object.assign(
        {},
        (route == null ? void 0 : route.find((part) => $.isPlainObject(part))) || {},
        queryFilters,
        frappe.route_options || {}
      );
    }
    function normalizeFilterValue(value) {
      if (value === true)
        return "1";
      if (value === false)
        return "0";
      if (value === void 0 || value === null)
        return "";
      return String(value);
    }
    function routePartsMatch(currentParts, targetParts) {
      if (!currentParts.length || currentParts.length < targetParts.length)
        return false;
      return targetParts.every((part, index) => currentParts[index] === part);
    }
    function targetFiltersMatch(currentFilters, targetFilters) {
      return Object.entries(targetFilters).every(([field, value]) => normalizeFilterValue(currentFilters[field]) === normalizeFilterValue(value));
    }
    const SIDEBAR_CONTEXT_KEY = "retail_sidebar_context_v1";
    function getStoredSidebarChild(matches, visibleLabels) {
      let stored = null;
      try {
        stored = JSON.parse(sessionStorage.getItem(SIDEBAR_CONTEXT_KEY) || "null");
      } catch (e) {
        stored = null;
      }
      const child = stored == null ? void 0 : stored.child;
      if (!child || !visibleLabels.has(child))
        return null;
      const matchLabels = new Set(matches.map(([label]) => label));
      const aliasMatches = matches.some(([label]) => ROUTE_ALIAS_TO_CHILD[label] === child);
      return matchLabels.has(child) || aliasMatches ? child : null;
    }
    function rememberSidebarContext(label) {
      const child = ROUTE_ALIAS_TO_CHILD[label] || (getParentLabel(label) ? label : null);
      const main = child ? getTopParentLabel(child) : TOP_LEVEL_WORKSPACES.has(label) ? label : null;
      if (!main)
        return;
      try {
        sessionStorage.setItem(SIDEBAR_CONTEXT_KEY, JSON.stringify({ main, child, ts: Date.now() }));
      } catch (e) {
      }
    }
    function getMappedChildFromRoute(route, filters) {
      var _a2;
      const currentParts = getRouteParts(route);
      const visibleLabels = getVisibleSidebarLabels();
      const matches = Object.entries(DIRECT_MAPPING).sort((a, b) => Object.keys(getTargetFilters(b[1])).length - Object.keys(getTargetFilters(a[1])).length).filter(([, target]) => routePartsMatch(currentParts, getTargetRouteParts(target)) && targetFiltersMatch(filters, getTargetFilters(target)));
      const storedChild = getStoredSidebarChild(matches, visibleLabels);
      if (storedChild)
        return storedChild;
      const visibleMatch = (_a2 = matches.find(([label]) => visibleLabels.has(label))) == null ? void 0 : _a2[0];
      if (visibleMatch)
        return visibleMatch;
      const aliasMatch = matches.map(([label]) => ROUTE_ALIAS_TO_CHILD[label]).find((child) => child && visibleLabels.has(child));
      if (aliasMatch)
        return aliasMatch;
      return matches[0] ? ROUTE_ALIAS_TO_CHILD[matches[0][0]] || matches[0][0] : null;
    }
    function getTargetUrl(target) {
      const route = target.filter((part) => !$.isPlainObject(part));
      const filters = target.find((part) => $.isPlainObject(part));
      let url = frappe.router.make_url(frappe.router.convert_from_standard_route(route));
      if (filters && Object.keys(filters).length) {
        const params = new URLSearchParams(filters);
        url = `${url}?${params.toString()}`;
      }
      return url;
    }
    function clearListFilter(doctype, fieldname) {
      var _a2;
      if (((_a2 = window.cur_list) == null ? void 0 : _a2.doctype) !== doctype)
        return false;
      const filterArea = window.cur_list.filter_area;
      if (!(filterArea == null ? void 0 : filterArea.get().some((filter) => filter[1] === fieldname)))
        return false;
      filterArea.remove(fieldname);
      return true;
    }
    function resetSalesInvoiceListFilters() {
      var _a2, _b2;
      return [
        (_b2 = (_a2 = window.cur_list) == null ? void 0 : _a2.retail_reset_invoice_source) == null ? void 0 : _b2.call(_a2),
        clearListFilter("Sales Invoice", "is_return"),
        clearListFilter("Sales Invoice", "custom_is_van_sale")
      ].some(Boolean);
    }
    function clearSalesInvoiceListState(keepFields = []) {
      var _a2, _b2, _c2;
      const blockedFields = /* @__PURE__ */ new Set(["is_return", "custom_is_van_sale"]);
      keepFields.forEach((field) => blockedFields.delete(field));
      frappe.route_options = null;
      if (((_a2 = window.cur_list) == null ? void 0 : _a2.doctype) === "Sales Invoice") {
        let changed = Boolean((_c2 = (_b2 = window.cur_list).retail_reset_invoice_source) == null ? void 0 : _c2.call(_b2));
        blockedFields.forEach((field) => {
          changed = clearListFilter("Sales Invoice", field) || changed;
        });
        if (Array.isArray(window.cur_list.filters)) {
          const nextFilters = window.cur_list.filters.filter((filter) => !blockedFields.has(filter == null ? void 0 : filter[1]));
          changed = changed || nextFilters.length !== window.cur_list.filters.length;
          window.cur_list.filters = nextFilters;
        }
        return changed;
      }
      return false;
    }
    function normalizeSalesInvoiceListRoute(route, filters) {
      if (route[0] !== "List" || route[1] !== "Sales Invoice")
        return null;
      const hasFilters = filters && Object.keys(filters).length;
      if (hasFilters) {
        clearSalesInvoiceListState();
        return getTargetUrl(targetWithFilters(route, filters));
      }
      clearSalesInvoiceListState();
      return getTargetUrl(route);
    }
    function targetWithFilters(route, filters) {
      return filters && Object.keys(filters).length ? [...route, filters] : [...route];
    }
    function isVanSalesInvoiceWrapperRoute() {
      return Array.isArray(frappe.get_route()) && frappe.get_route()[0] === "retail-van-sales-invoice";
    }
    function routeToTarget(target) {
      const route = target.filter((part) => !$.isPlainObject(part));
      const filters = target.find((part) => $.isPlainObject(part));
      const salesInvoiceUrl = normalizeSalesInvoiceListRoute(route, filters);
      if (salesInvoiceUrl) {
        if (isVanSalesInvoiceWrapperRoute()) {
          window.location.href = salesInvoiceUrl;
          return Promise.resolve();
        }
        return routeToUrl(salesInvoiceUrl).then(() => {
          var _a2;
          const changed = !filters || !Object.keys(filters).length ? clearSalesInvoiceListState() : clearSalesInvoiceListState(Object.keys(filters));
          if (changed && ((_a2 = window.cur_list) == null ? void 0 : _a2.doctype) === "Sales Invoice") {
            return window.cur_list.refresh();
          }
        });
      }
      if (filters && Object.keys(filters).length) {
        return routeToUrl(getTargetUrl(target));
      }
      if (route[0] === "van-stock-view" || route[0] === "van-stock-request") {
        return routeToUrl(`/app/${route[0]}`);
      }
      const resetInvoiceFilters = route[0] === "List" && route[1] === "Sales Invoice" ? resetSalesInvoiceListFilters() : false;
      frappe.route_options = filters || null;
      return frappe.set_route(...route).then(() => {
        var _a2;
        if (resetInvoiceFilters && ((_a2 = window.cur_list) == null ? void 0 : _a2.doctype) === "Sales Invoice") {
          return window.cur_list.refresh();
        }
      });
    }
    function bindViewWebsiteToRetailHome() {
      var _a2, _b2;
      const websiteUrl = "/retail-home";
      if ((_b2 = (_a2 = window.frappe) == null ? void 0 : _a2.ui) == null ? void 0 : _b2.toolbar) {
        frappe.ui.toolbar.view_website = function() {
          const websiteTab = window.open();
          if (!websiteTab) {
            window.location.href = websiteUrl;
            return;
          }
          websiteTab.opener = null;
          websiteTab.location = websiteUrl;
        };
      }
      if (!window.__retail_view_website_bound) {
        window.__retail_view_website_bound = true;
        document.addEventListener("click", (event) => {
          var _a3, _b3, _c2;
          const item = (_b3 = (_a3 = event.target) == null ? void 0 : _a3.closest) == null ? void 0 : _b3.call(_a3, ".dropdown-menu a, .dropdown-menu button");
          if (!item || normalizeText(item.textContent) !== "view website")
            return;
          event.preventDefault();
          event.stopPropagation();
          (_c2 = event.stopImmediatePropagation) == null ? void 0 : _c2.call(event);
          const websiteTab = window.open(websiteUrl);
          if (websiteTab) {
            websiteTab.opener = null;
          } else {
            window.location.href = websiteUrl;
          }
        }, true);
      }
      document.querySelectorAll(".dropdown-menu a, .dropdown-menu button").forEach((item) => {
        if (normalizeText(item.textContent) !== "view website")
          return;
        if (item.dataset.retailViewWebsiteBound === "1")
          return;
        item.dataset.retailViewWebsiteBound = "1";
        if (item.tagName === "A") {
          item.setAttribute("href", websiteUrl);
        }
        item.addEventListener("click", (event) => {
          event.preventDefault();
          event.stopPropagation();
          const websiteTab = window.open(websiteUrl);
          if (websiteTab) {
            websiteTab.opener = null;
          } else {
            window.location.href = websiteUrl;
          }
        }, { capture: true });
      });
    }
    function getAnchorRouteTarget(anchor) {
      var _a2;
      const routeTarget = (_a2 = anchor == null ? void 0 : anchor.dataset) == null ? void 0 : _a2.retailRouteTarget;
      if (!routeTarget)
        return null;
      try {
        return JSON.parse(routeTarget);
      } catch (e) {
        return null;
      }
    }
    function setAnchorRouteTarget(anchor, target) {
      if (!anchor || !target)
        return;
      anchor.dataset.retailRouteTarget = JSON.stringify(target);
    }
    function getAnchorAppUrl(anchor) {
      const href = anchor == null ? void 0 : anchor.getAttribute("href");
      if (!href || href === "#")
        return "";
      const url = new URL(href, window.location.origin);
      if (url.origin !== window.location.origin || !frappe.router.is_app_route(url.pathname)) {
        return "";
      }
      return `${url.pathname}${url.search}${url.hash}`;
    }
    function getTargetFromUrl(anchor) {
      const appUrl = getAnchorAppUrl(anchor);
      if (!appUrl)
        return null;
      const path = appUrl.split(/[?#]/)[0].replace(/\/+$/, "");
      const purchaseInvoiceWorkspaceUrls = /* @__PURE__ */ new Set([
        "/app/purchase-invoice",
        "/app/purchase-invoices",
        "/app/purchase-bills"
      ]);
      if (purchaseInvoiceWorkspaceUrls.has(path)) {
        return DIRECT_MAPPING["Purchase Invoices"];
      }
      return null;
    }
    function waitForRoute() {
      return new Promise((resolve) => {
        setTimeout(() => {
          if (frappe.after_ajax) {
            frappe.after_ajax(resolve);
          } else {
            resolve();
          }
        }, 100);
      });
    }
    function routeToUrl(url, replace = false) {
      frappe.route_options = null;
      frappe.route_hash = null;
      const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      if (currentUrl !== url) {
        if (replace) {
          window.history.replaceState(null, null, url);
        } else {
          window.history.pushState(null, null, url);
        }
        frappe.router.route();
      }
      return waitForRoute();
    }
    function getWorkspaceUrl(workspaceName, isPublic = true) {
      const legacyName = workspaceName == null ? void 0 : workspaceName.replace(/ Desk$/, "");
      if (TOP_LEVEL_WORKSPACES.has(legacyName))
        workspaceName = legacyName;
      const slug = frappe.router.slug(workspaceName);
      return `/app/${isPublic ? slug : `private/${slug}`}`;
    }
    function isVisibleElement(element) {
      if (!element)
        return false;
      const style = window.getComputedStyle(element);
      return style.display !== "none" && style.visibility !== "hidden" && element.offsetParent !== null;
    }
    function unwrapElement(value) {
      if (!value)
        return null;
      if (value instanceof Element)
        return value;
      if (value.jquery)
        return value.get(0);
      if (value.wrapper instanceof Element)
        return value.wrapper;
      if (value.page instanceof Element)
        return value.page;
      return null;
    }
    function getVisiblePageContainers() {
      return Array.from(document.querySelectorAll(".page-container")).filter(isVisibleElement);
    }
    function getCurrentPage() {
      var _a2;
      const frappePage = unwrapElement((_a2 = frappe.container) == null ? void 0 : _a2.page);
      if (isVisibleElement(frappePage))
        return frappePage;
      const visiblePages = getVisiblePageContainers();
      return visiblePages[visiblePages.length - 1] || document.querySelector('.page-container[style*="display: block"]');
    }
    function getCurrentSideSection() {
      var _a2;
      const pageSideSection = (_a2 = getCurrentPage()) == null ? void 0 : _a2.querySelector(".layout-side-section");
      if (pageSideSection)
        return pageSideSection;
      const visibleSideSections = Array.from(document.querySelectorAll(".layout-side-section")).filter(isVisibleElement);
      return visibleSideSections[visibleSideSections.length - 1] || pageSideSection;
    }
    function getRetailSidebarContainers() {
      return document.querySelectorAll(".retail-persistent-sidebar .sidebar-item-container");
    }
    function getSelectableSidebarContainers() {
      return document.querySelectorAll(
        ".retail-persistent-sidebar .sidebar-item-container, .desk-sidebar .sidebar-item-container"
      );
    }
    function getItemLabel(container) {
      var _a2, _b2;
      return (_b2 = (_a2 = container == null ? void 0 : container.querySelector(":scope > .desk-sidebar-item > .item-anchor .sidebar-item-label")) == null ? void 0 : _a2.innerText) == null ? void 0 : _b2.trim();
    }
    function getSidebarRoutingLabel(container) {
      const label = getItemLabel(container);
      const workspaceName = container == null ? void 0 : container.getAttribute("item-workspace-name");
      if (workspaceName && (dynamicSidebarItems.has(workspaceName) || CHILD_TO_PARENT[workspaceName] || DIRECT_MAPPING[workspaceName] || WORKSPACE_TO_MODULE[workspaceName])) {
        return workspaceName;
      }
      return label;
    }
    function getParentLabel(label) {
      var _a2;
      return ((_a2 = dynamicSidebarItems.get(label)) == null ? void 0 : _a2.parent_page) || CHILD_TO_PARENT[label] || "";
    }
    function getTopParentLabel(label) {
      let current = label;
      const seen = /* @__PURE__ */ new Set();
      while (getParentLabel(current) && !seen.has(current)) {
        seen.add(current);
        current = getParentLabel(current);
      }
      return current;
    }
    function isDescendantOf(label, ancestor) {
      let current = label;
      const seen = /* @__PURE__ */ new Set();
      while (getParentLabel(current) && !seen.has(current)) {
        seen.add(current);
        current = getParentLabel(current);
        if (current === ancestor)
          return true;
      }
      return false;
    }
    function getSidebarIconLabel(container) {
      const workspaceName = container == null ? void 0 : container.getAttribute("item-workspace-name");
      if (workspaceName === "Manufacturing Reports")
        return "Manufacturing Child Reports";
      if (workspaceName === "Manufacturing Setup")
        return "Manufacturing Child Setup";
      return getItemLabel(container);
    }
    function getVisibleSidebarLabels() {
      const labels = /* @__PURE__ */ new Set();
      Array.from(getSelectableSidebarContainers()).forEach((container) => {
        const label = getItemLabel(container);
        const routingLabel = getSidebarRoutingLabel(container);
        if (label)
          labels.add(label);
        if (routingLabel)
          labels.add(routingLabel);
      });
      return labels;
    }
    function escapeHtml(value) {
      var _a2;
      if ((_a2 = frappe.utils) == null ? void 0 : _a2.escape_html)
        return frappe.utils.escape_html(value);
      return String(value || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
    }
    function getRouteState() {
      var _a2, _b2, _c2, _d, _e, _f;
      const route = frappe.get_route();
      const view = (_a2 = route == null ? void 0 : route[0]) == null ? void 0 : _a2.toLowerCase();
      const filters = getRouteFilters(route);
      const workspaceRoute = view === "workspaces" || view === "workspace" ? route[route[1] === "private" ? 2 : 1] : route == null ? void 0 : route[0];
      const mainWorkspace = Array.from(TOP_LEVEL_WORKSPACES).find(
        (name) => frappe.router.slug(name) === frappe.router.slug(workspaceRoute || "")
      );
      if (mainWorkspace)
        return { main: mainWorkspace, child: "" };
      if (VAN_PAGE_TO_CHILD[route == null ? void 0 : route[0]]) {
        return { main: "Van Sales", child: VAN_PAGE_TO_CHILD[route[0]] };
      }
      const pageTitle = (_c2 = (_b2 = document.querySelector(".page-title .title-text, .title-text")) == null ? void 0 : _b2.innerText) == null ? void 0 : _c2.trim();
      if (pageTitle === "Van Sales Invoice") {
        return { main: "Van Sales", child: "Van Sales Invoice" };
      }
      const reportItems = view === "query-report" ? Array.from(dynamicSidebarItems.values()).filter((item) => {
        var _a3;
        return item.is_report_link && ((_a3 = item.route) == null ? void 0 : _a3[1]) === route[1];
      }) : [];
      let storedChild;
      try {
        storedChild = (_d = JSON.parse(sessionStorage.getItem(SIDEBAR_CONTEXT_KEY) || "null")) == null ? void 0 : _d.child;
      } catch (error) {
      }
      const selectedReport = reportItems.find((item) => item.name === storedChild);
      if (selectedReport)
        return { main: "Reports", child: selectedReport.name };
      const mappedChild = getMappedChildFromRoute(route, filters);
      if (isItemFamilyPageRoute(route)) {
        return { main: "Items", child: "Item Family List" };
      }
      if (mappedChild) {
        return { main: getTopParentLabel(mappedChild) || DOCTYPE_TO_WORKSPACE[route == null ? void 0 : route[1]], child: mappedChild };
      }
      if (reportItems.length)
        return { main: "Reports", child: reportItems[0].name };
      if (view === "workspaces" || view === "workspace") {
        const title = decodeURIComponent(route[route[1] === "private" ? 2 : 1] || "");
        if (CHILD_TO_PARENT[title]) {
          return { main: CHILD_TO_PARENT[title], child: title };
        }
        return { main: title, child: "" };
      }
      const workspaceSlug = frappe.router.slug(
        (route == null ? void 0 : route[0]) === "private" ? (route == null ? void 0 : route[1]) || "" : (route == null ? void 0 : route[0]) || ""
      );
      const workspaceTitle = (_f = (_e = frappe.workspaces) == null ? void 0 : _e[workspaceSlug]) == null ? void 0 : _f.title;
      if (workspaceTitle) {
        if (CHILD_TO_PARENT[workspaceTitle]) {
          return { main: CHILD_TO_PARENT[workspaceTitle], child: workspaceTitle };
        }
        return { main: workspaceTitle, child: "" };
      }
      if (view === "list" || view === "form") {
        const doctype = route[1];
        let child = DOCTYPE_TO_CHILD[doctype];
        if (doctype === "Sales Invoice" && isReturnFilter(filters.is_return)) {
          child = "Sales Returns";
        } else if (doctype === "Purchase Receipt" && isReturnFilter(filters.is_return)) {
          child = "Purchase Returns";
        }
        return { main: DOCTYPE_TO_WORKSPACE[doctype], child };
      }
      return {};
    }
    function ensureRetailCss() {
      const fontHref = "/assets/frappe/css/fonts/fontawesome/font-awesome.min.css";
      if (!document.querySelector(`link[href="${fontHref}"]`)) {
        const fontLink = document.createElement("link");
        fontLink.rel = "stylesheet";
        fontLink.href = fontHref;
        document.head.appendChild(fontLink);
      }
      const href = "/assets/retail/css/retail_icons.css?v=32";
      if (document.querySelector('link[href^="/assets/retail/css/retail_icons.css"]'))
        return;
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = href;
      link.type = "text/css";
      link.onload = () => debugLog("retail_navigation: retail_icons.css loaded");
      link.onerror = () => console.error("retail_navigation: failed to load retail_icons.css");
      document.head.appendChild(link);
    }
    function syncRetailModalState() {
      document.body.classList.toggle("retail-modal-open", Boolean(document.querySelector(".modal.show")));
    }
    function injectRetailInlineCss() {
      if (document.getElementById("retail-icons-inline-css"))
        return;
      $(document).on("shown.bs.modal.retailGridStack hidden.bs.modal.retailGridStack", syncRetailModalState);
      syncRetailModalState();
      const css = `
        @media (min-width: 992px) {
            .sidebar-item-container .sidebar-item-icon > svg,
            .sidebar-item-container .sidebar-item-icon > .icon-sm,
            .sidebar-item-container .sidebar-item-icon > .es-icon { display: none !important; }

            .retail-icon {
                font-family: "FontAwesome" !important;
                font-weight: normal !important;
                width: 24px !important;
                text-align: center !important;
                margin-right: 10px !important;
                font-size: 15px !important;
                display: inline-block !important;
                vertical-align: middle !important;
            }

            .color-items    { color: #06b6d4 !important; }
            .color-sales    { color: #3b82f6 !important; }
            .color-purchase { color: #8b5cf6 !important; }
            .color-stock    { color: #f97316 !important; }
            .color-accounts { color: #10b981 !important; }
            .color-settings { color: #64748b !important; }
            .color-hr { color: #8b5cf6 !important; }
            .color-hr-recruitment { color: #ec4899 !important; }
            .color-hr-lifecycle { color: #06b6d4 !important; }
            .color-hr-performance { color: #f59e0b !important; }
            .color-hr-attendance { color: #3b82f6 !important; }
            .color-hr-expenses { color: #ef4444 !important; }
            .color-hr-leaves { color: #10b981 !important; }
            .color-pos-profiles { color: #8b5cf6 !important; }
            .color-pos-invoices { color: #0ea5e9 !important; }
            .color-pos-counters { color: #f97316 !important; }
            .color-pos-cashier-shifts { color: #14b8a6 !important; }
            .color-pos-counter-sessions { color: #2563eb !important; }
            .color-pos-opening { color: #10b981 !important; }
            .color-pos-closing { color: #ef4444 !important; }
            .color-pos-day-closing { color: #f59e0b !important; }
            .color-pos-sync { color: #64748b !important; }
            .color-pos-reports { color: #ec4899 !important; }

            .sidebar-item-label { display: inline-block !important; vertical-align: middle !important; }

            html[data-retail-brand-theme] .container,
            html[data-retail-brand-theme] .container-sm,
            html[data-retail-brand-theme] .container-md,
            html[data-retail-brand-theme] .container-lg,
            html[data-retail-brand-theme] .container-xl,
            body.retail-wide-desk .main-section,
            body.retail-wide-desk #body,
            body.retail-wide-desk .content,
            body.retail-wide-desk .navbar > .container,
            body.retail-wide-desk .page-head,
            body.retail-wide-desk .page-head .container,
            body.retail-wide-desk .page-container,
            body.retail-wide-desk .page-content,
            body.retail-wide-desk .page-wrapper,
            body.retail-wide-desk .layout-main,
            body.retail-wide-desk .page-body,
            body.retail-wide-desk .container,
            body.retail-wide-desk .layout-main-section-wrapper,
            body.retail-wide-desk .layout-main-section,
            body.retail-wide-desk .std-form-layout,
            body.retail-wide-desk .form-layout,
            body.retail-wide-desk .form-page {
                max-width: none !important;
                width: 100% !important;
            }

            body.retail-wide-desk .layout-main,
            body.retail-wide-desk .layout-main-section-wrapper {
                padding-left: 12px !important;
                padding-right: 12px !important;
            }

            body.retail-modal-open[data-route^="Form/"] .form-grid,
            body.retail-modal-open[data-route^="Form/"] .grid-body,
            body.retail-modal-open[data-route^="Form/"] .rows,
            body.retail-modal-open[data-route^="Form/"] .grid-row,
            body.retail-modal-open[data-route^="Form/"] .data-row,
            body.retail-modal-open[data-route^="Form/"] .grid-static-col,
            body.retail-modal-open[data-route^="Form/"] .field-area {
                z-index: auto !important;
            }

            .retail-open-work {
                position: fixed;
                right: 10px;
                top: 112px;
                width: 48px;
                max-height: calc(100vh - 132px);
                background: rgba(255, 255, 255, 0.95);
                border: 1px solid var(--border-color);
                border-radius: 8px;
                box-shadow: 0 8px 24px rgba(15, 23, 42, 0.12);
                display: flex;
                flex-direction: column;
                height: calc(100vh - 132px);
                overflow: hidden;
                pointer-events: auto;
                transition: width 160ms ease;
                z-index: 2000;
            }

            .retail-open-work:hover,
            .retail-open-work:focus-within {
                width: 248px;
            }

            .retail-open-work__head {
                align-items: center;
                display: grid;
                gap: 8px;
                grid-template-columns: 28px 1fr 28px;
                min-height: 42px;
                padding: 8px 10px;
                border-bottom: 1px solid var(--border-color);
                font-weight: 600;
                white-space: nowrap;
            }

            .retail-open-work__count {
                align-items: center;
                background: var(--blue-50);
                border-radius: 999px;
                color: var(--blue-700);
                display: inline-flex;
                font-size: 12px;
                height: 22px;
                justify-content: center;
                min-width: 22px;
            }

            .retail-open-work__title {
                opacity: 0;
                transition: opacity 120ms ease;
            }

            .retail-open-work:hover .retail-open-work__title,
            .retail-open-work:focus-within .retail-open-work__title {
                opacity: 1;
            }

            .retail-open-work__clear {
                align-items: center;
                background: transparent;
                border: 0;
                border-radius: 6px;
                color: var(--text-muted);
                cursor: pointer;
                display: inline-flex;
                font-size: 16px;
                height: 28px;
                justify-content: center;
                opacity: 0;
                width: 28px;
            }

            .retail-open-work:hover .retail-open-work__clear,
            .retail-open-work:focus-within .retail-open-work__clear {
                opacity: 1;
            }

            .retail-open-work__clear:hover,
            .retail-open-work__close:hover {
                background: var(--control-bg);
                color: var(--text-color);
            }

            .retail-open-work__list {
                display: block;
                flex: 1 1 auto;
                height: 100%;
                max-height: none;
                min-height: 0;
                overscroll-behavior: contain;
                overflow-y: scroll;
                overflow-x: hidden;
                padding: 6px;
                scrollbar-width: thin;
                -webkit-overflow-scrolling: touch;
            }

            .retail-open-work__item {
                align-items: center;
                background: transparent;
                border: 0;
                border-radius: 6px;
                color: var(--text-color);
                cursor: pointer;
                display: grid;
                gap: 8px;
                grid-template-columns: 28px 10px 1fr 24px;
                min-height: 36px;
                padding: 4px;
                text-align: left;
                text-decoration: none;
                width: 100%;
            }

            .retail-open-work__item + .retail-open-work__item {
                margin-top: 4px;
            }

            .retail-open-work__item:hover,
            .retail-open-work__item.is-active {
                background: var(--control-bg);
            }

            .retail-open-work__abbr {
                align-items: center;
                background: var(--gray-100);
                border-radius: 6px;
                color: var(--text-muted);
                display: inline-flex;
                font-size: 11px;
                font-weight: 700;
                height: 28px;
                justify-content: center;
                width: 28px;
            }

            .retail-open-work__item.is-active .retail-open-work__abbr {
                background: var(--blue-100);
                color: var(--blue-700);
            }

            .retail-open-work__status-dot {
                align-self: center;
                border-radius: 50%;
                display: inline-block;
                height: 8px;
                opacity: 0.95;
                width: 8px;
            }

            .retail-open-work__status-dot.is-not-saved {
                background: #ef4444;
            }

            .retail-open-work__status-dot.is-saved {
                background: #f97316;
            }

            .retail-open-work__status-dot.is-final {
                background: #22c55e;
            }

            .retail-open-work__status-dot.is-page {
                background: #94a3b8;
            }

            .retail-open-work__label {
                min-width: 0;
                opacity: 0;
                overflow: hidden;
                text-overflow: ellipsis;
                transition: opacity 120ms ease;
                white-space: nowrap;
            }

            .retail-open-work:hover .retail-open-work__label,
            .retail-open-work:focus-within .retail-open-work__label {
                opacity: 1;
            }

            .retail-open-work__close {
                align-items: center;
                background: transparent;
                border: 0;
                border-radius: 6px;
                color: var(--text-muted);
                cursor: pointer;
                display: inline-flex;
                height: 24px;
                justify-content: center;
                opacity: 0;
                width: 24px;
            }

            .retail-open-work:hover .retail-open-work__close,
            .retail-open-work:focus-within .retail-open-work__close {
                opacity: 1;
            }

            .retail-open-work__status {
                border-top: 1px solid var(--border-color);
                color: var(--text-muted);
                font-size: 11px;
                opacity: 0;
                overflow: hidden;
                padding: 6px 10px;
                text-overflow: ellipsis;
                transition: opacity 120ms ease;
                white-space: nowrap;
            }

            .retail-open-work:hover .retail-open-work__status,
            .retail-open-work:focus-within .retail-open-work__status {
                opacity: 1;
            }
        }

        @media (max-width: 991px) {
            .retail-open-work { display: none !important; }
        }
        `;
      const style = document.createElement("style");
      style.id = "retail-icons-inline-css";
      style.appendChild(document.createTextNode(css));
      document.head.appendChild(style);
    }
    function applyIcons() {
      const containers = document.querySelectorAll(".sidebar-item-container");
      if (!containers.length) {
        debugLog("retail_navigation: no sidebar containers found");
        return;
      }
      debugLog("retail_navigation: sidebar containers found", containers.length);
      containers.forEach((container) => {
        const labelEl = container.querySelector(":scope > .desk-sidebar-item > .item-anchor .sidebar-item-label");
        const iconContainer = container.querySelector(":scope > .desk-sidebar-item > .item-anchor .sidebar-item-icon");
        const labelText = normalizeText(getSidebarIconLabel(container) || (labelEl == null ? void 0 : labelEl.innerText));
        const config = findIconConfig(labelText);
        if (!config)
          return;
        debugLog("retail_navigation: matched item", labelText, config.icon, config.cls);
        if (iconContainer) {
          if (iconContainer.querySelector(".retail-icon"))
            return;
          iconContainer.innerHTML = "";
          iconContainer.appendChild(createIconElement(config));
        } else if (labelEl) {
          if (container.querySelector(".retail-icon"))
            return;
          labelEl.prepend(createIconElement(config));
        }
      });
    }
    function applyDisplayLabels() {
      document.querySelectorAll(".sidebar-item-container").forEach((container) => {
        var _a2;
        const workspaceName = container.getAttribute("item-workspace-name");
        const labelEl = container.querySelector(":scope > .desk-sidebar-item > .item-anchor .sidebar-item-label");
        const rawLabel = (_a2 = labelEl == null ? void 0 : labelEl.innerText) == null ? void 0 : _a2.trim();
        const displayLabel = WORKSPACE_DISPLAY_LABELS[workspaceName] || WORKSPACE_DISPLAY_LABELS[rawLabel];
        if (!displayLabel)
          return;
        if (!labelEl || labelEl.innerText.trim() === displayLabel)
          return;
        labelEl.innerText = __(displayLabel);
        const anchor = container.querySelector(":scope > .desk-sidebar-item > .item-anchor");
        anchor == null ? void 0 : anchor.setAttribute("title", __(displayLabel));
      });
    }
    function hideStandardHomeSidebarItems() {
      document.querySelectorAll(".sidebar-item-container").forEach((container) => {
        const label = getItemLabel(container);
        const workspaceName = container.getAttribute("item-workspace-name") || label;
        if (HIDDEN_SIDEBAR_LABELS.has(label) || HIDDEN_SIDEBAR_LABELS.has(workspaceName)) {
          container.classList.add("hidden");
          container.style.display = "none";
          return;
        }
        if (workspaceName === "Business Home" || label === "Business Home")
          return;
        if (label !== "Home" && workspaceName !== "Home")
          return;
        container.classList.add("hidden");
        container.style.display = "none";
      });
    }
    function hideUnauthorizedSidebarItems() {
      var _a2;
      if (getRoleAllowedSidebarWorkspaces() === null && !Array.isArray((_a2 = frappe.boot) == null ? void 0 : _a2.retail_sidebar_selection))
        return;
      document.querySelectorAll(".sidebar-item-container").forEach((container) => {
        const label = getItemLabel(container);
        const workspaceName = container.getAttribute("item-workspace-name");
        if (HIDDEN_SIDEBAR_LABELS.has(label) || HIDDEN_SIDEBAR_LABELS.has(workspaceName)) {
          container.classList.add("hidden");
          container.style.display = "none";
          return;
        }
        const allowed = sidebarItemIsAllowed({
          name: workspaceName || label,
          title: workspaceName || label
        });
        container.classList.toggle("hidden", !allowed);
        container.style.display = allowed ? "" : "none";
      });
    }
    function setDropIcon(container, open) {
      var _a2, _b2;
      const use = container == null ? void 0 : container.querySelector(":scope > .desk-sidebar-item .drop-icon use");
      if (use)
        use.setAttribute("href", open ? "#es-small-down" : "#es-small-right");
      (_a2 = container == null ? void 0 : container.querySelector(":scope > .desk-sidebar-item .drop-icon")) == null ? void 0 : _a2.setAttribute("aria-expanded", String(!!open));
      (_b2 = container == null ? void 0 : container.querySelector(":scope > .desk-sidebar-item > .item-anchor[data-retail-report-group]")) == null ? void 0 : _b2.setAttribute("aria-expanded", String(!!open));
    }
    function getSmallDropIcon(open) {
      return `<svg class="es-icon retail-small-chevron" aria-hidden="true">
            <use href="${open ? "#es-small-down" : "#es-small-right"}"></use>
        </svg>`;
    }
    function setSidebarExpanded(container, open) {
      const section = container == null ? void 0 : container.querySelector(":scope > .sidebar-child-item");
      if (!section)
        return;
      section.classList.toggle("hidden", !open);
      if (open) {
        section.querySelectorAll(":scope > .sidebar-item-container").forEach((child) => {
          if (!sidebarItemIsAllowed({ name: getWorkspaceName(child), title: getItemLabel(child) }))
            return;
          child.classList.remove("hidden");
          child.style.removeProperty("display");
        });
      }
      setDropIcon(container, open);
    }
    function getVanForcedChildLabel() {
      var _a2, _b2;
      const path = window.location.pathname.replace(/\/+$/, "");
      const title = (_b2 = (_a2 = document.querySelector(".page-title .title-text, .title-text")) == null ? void 0 : _a2.innerText) == null ? void 0 : _b2.trim();
      const route = frappe.get_route();
      const routeMap = {
        "List:Van Fleet": "Van Sales Fleet Link",
        "List:Driver": "Van Sales Driver Link",
        "List:Van Session": "Van Sales Sessions Link",
        "List:Item": "Van Sales Items Link",
        "List:Warehouse": "Van Sales Warehouses Link",
        "query-report:Van Daily Sales Summary": "Van Sales Reports Link",
        "query-report:Van Daily Stock Summary": "Van Sales Reports Link",
        "query-report:Van Detailed Sales Summary": "Van Sales Reports Link",
        "query-report:Van Profit Report": "Van Sales Reports Link",
        "query-report:Van Wastage Report": "Van Sales Reports Link",
        "query-report:Van Outstanding Collection Summary": "Van Sales Reports Link"
      };
      const pageTitleMap = {
        "Van Fleet": "Van Sales Fleet Link",
        "Driver": "Van Sales Driver Link",
        "Van Session": "Van Sales Sessions Link",
        "Van Sessions": "Van Sales Sessions Link",
        "Van Sales Invoice": "Van Sales Invoice",
        "Van Payment": "Van Payments",
        "Van Payments": "Van Payments",
        "Stock Request": "Stock Request",
        "Van Stock Entries": "Van Stock Entries",
        "Van Stock View": "Van Stock View",
        "Van Customers": "Van Customers",
        "Item": "Van Sales Items Link",
        "Item List": "Van Sales Items Link",
        "Warehouse": "Van Sales Warehouses Link",
        "Warehouse List": "Van Sales Warehouses Link",
        "Van Sales Reports": "Van Sales Reports Link"
      };
      const pathMap = {
        "/app/retail-van-sales-invoice": "Van Sales Invoice",
        "/app/van-payments": "Van Payments",
        "/app/van-stock-request": "Stock Request",
        "/app/van-stock-entries": "Van Stock Entries",
        "/app/van-stock-view": "Van Stock View",
        "/app/van-customers": "Van Customers"
      };
      return routeMap[`${route == null ? void 0 : route[0]}:${route == null ? void 0 : route[1]}`] || pathMap[path] || pageTitleMap[title] || "";
    }
    function getContainerDisplayLabel(container) {
      const label = getItemLabel(container);
      const workspaceName = container == null ? void 0 : container.getAttribute("item-workspace-name");
      return WORKSPACE_DISPLAY_LABELS[workspaceName] || WORKSPACE_DISPLAY_LABELS[label] || label;
    }
    function forceVanSidebarSelection() {
      const state = getRouteState();
      if (state.main && state.main !== "Van Sales")
        return;
      const forcedChild = getVanForcedChildLabel();
      if (!forcedChild)
        return;
      getSelectableSidebarContainers().forEach((container) => {
        const displayLabel = getContainerDisplayLabel(container);
        const routingLabel = getSidebarRoutingLabel(container);
        const directItem = container.querySelector(":scope > .desk-sidebar-item");
        const childSection = container.querySelector(":scope > .sidebar-child-item");
        const isVanMain = displayLabel === "Van Sales";
        const isVanChild = CHILD_TO_PARENT[routingLabel] === "Van Sales" || CHILD_TO_PARENT[displayLabel] === "Van Sales";
        const isForcedChild = displayLabel === forcedChild || routingLabel === forcedChild;
        if (isVanMain && childSection && !manuallyClosedSidebarGroups.has("Van Sales")) {
          childSection.classList.remove("hidden");
          setDropIcon(container, true);
        }
        if (!isVanMain && !isVanChild)
          return;
        container.classList.toggle("retail-primary-active", isVanMain);
        container.classList.toggle("retail-secondary-active", isForcedChild);
        directItem == null ? void 0 : directItem.classList.toggle("selected", isVanMain || isForcedChild);
      });
    }
    function syncSidebarState() {
      const state = getRouteState();
      const routeKey = (frappe.get_route() || []).join("/");
      if (routeKey !== lastSidebarStateRouteKey) {
        manuallyClosedSidebarGroups.clear();
        lastSidebarStateRouteKey = routeKey;
      }
      const userOpenGroups = readOpenSidebarGroups();
      getSelectableSidebarContainers().forEach((container) => {
        const label = getItemLabel(container);
        const routingLabel = getSidebarRoutingLabel(container);
        const displayRoutingLabel = WORKSPACE_DISPLAY_LABELS[routingLabel] || routingLabel;
        const directItem = container.querySelector(":scope > .desk-sidebar-item");
        const childSection = container.querySelector(":scope > .sidebar-child-item");
        const isMain = label && state.main === label;
        const isChild = routingLabel && state.child === routingLabel || displayRoutingLabel && state.child === displayRoutingLabel || label && state.child === label;
        const displayMatchKey = Object.keys(WORKSPACE_DISPLAY_LABELS).find(
          (key) => WORKSPACE_DISPLAY_LABELS[key] === state.child
        );
        const stateChild = getParentLabel(state.child) ? state.child : displayMatchKey;
        const isAncestor = !!(routingLabel && stateChild && isDescendantOf(stateChild, routingLabel));
        const wasOpenedByUser = userOpenGroups.has(routingLabel) || userOpenGroups.has(label);
        const wasClosedByUser = manuallyClosedSidebarGroups.has(routingLabel) || manuallyClosedSidebarGroups.has(label);
        const shouldOpen = !wasClosedByUser && (isMain || wasOpenedByUser || isAncestor);
        container.classList.toggle("retail-primary-active", !!isMain);
        container.classList.toggle("retail-secondary-active", !!isChild);
        container.classList.toggle("retail-ancestor-active", isAncestor && !isMain);
        directItem == null ? void 0 : directItem.classList.toggle("selected", !!(isMain || isChild));
        if (childSection) {
          setSidebarExpanded(container, !!shouldOpen);
        }
      });
    }
    function ensureWorkspaceDropIcons() {
      var _a2;
      if (!isWorkspaceRoute(frappe.get_route()))
        return;
      (_a2 = getCurrentPage()) == null ? void 0 : _a2.querySelectorAll(".desk-sidebar:not(.retail-persistent-sidebar) .sidebar-item-container").forEach((container) => {
        const childSection = container.querySelector(":scope > .sidebar-child-item");
        const control = container.querySelector(":scope > .desk-sidebar-item > .sidebar-item-control");
        if (!childSection || !control || !childSection.children.length)
          return;
        let button = control.querySelector(":scope > .retail-drop-icon");
        if (!button) {
          button = document.createElement("button");
          button.className = "btn-reset drop-icon retail-drop-icon";
          button.type = "button";
          button.innerHTML = getSmallDropIcon(!childSection.classList.contains("hidden"));
          control.querySelectorAll(":scope > .drop-icon").forEach((icon) => icon.remove());
          control.appendChild(button);
        }
        button.classList.remove("hidden");
        setDropIcon(container, !childSection.classList.contains("hidden"));
      });
    }
    function syncDesktopSidebarClass() {
      const hasSidebar = isDesktop() && !!document.querySelector(".layout-side-section .retail-persistent-sidebar");
      document.body.classList.toggle("retail-has-persistent-sidebar", hasSidebar);
    }
    function isWideDeskRoute(route = frappe.get_route()) {
      if (!isDesktop() || !Array.isArray(route) || route.length === 0) {
        return false;
      }
      return !["Form", "query-report"].includes(route[0]);
    }
    function applyWideTransactionLayout() {
      const enabled = isWideDeskRoute();
      document.body.classList.toggle("retail-wide-transaction-form", enabled);
      document.body.classList.toggle("retail-wide-desk", enabled);
      const selectors = [
        ".main-section",
        "#body",
        ".content",
        ".navbar > .container",
        ".container-sm",
        ".container-md",
        ".container-lg",
        ".container-xl",
        ".page-head",
        ".page-head .container",
        ".page-container",
        ".page-content",
        ".page-wrapper",
        ".layout-main",
        ".page-body",
        ".container",
        ".layout-main-section-wrapper",
        ".layout-main-section",
        ".std-form-layout",
        ".form-layout",
        ".form-page"
      ];
      selectors.forEach((selector) => {
        document.querySelectorAll(selector).forEach((element) => {
          if (enabled) {
            element.style.setProperty("max-width", "none", "important");
            element.style.setProperty("width", "100%", "important");
          } else {
            element.style.removeProperty("max-width");
            element.style.removeProperty("width");
          }
        });
      });
      document.querySelectorAll(".layout-main-section-wrapper").forEach((element) => {
        if (enabled) {
          element.style.setProperty("padding-left", "12px", "important");
          element.style.setProperty("padding-right", "12px", "important");
        } else {
          element.style.removeProperty("padding-left");
          element.style.removeProperty("padding-right");
        }
      });
    }
    function readOpenWorkTabs() {
      try {
        const tabs = JSON.parse(sessionStorage.getItem(OPEN_WORK_STORAGE_KEY) || "[]");
        const cutoff = Date.now() - OPEN_WORK_TTL_MS;
        const validTabs = Array.isArray(tabs) ? tabs.filter((tab) => (tab == null ? void 0 : tab.key) && Array.isArray(tab.route) && (tab.updated_at || 0) >= cutoff) : [];
        const seen = /* @__PURE__ */ new Set();
        return validTabs.map((tab) => {
          if (!["Retail Expense Entry", "Retail Expense Head"].includes(tab.type))
            return tab;
          const label = tab.route[0] === "List" ? __(tab.type) : tab.label === `New ${tab.type}` ? __("New {0}", [__(tab.type)]) : tab.label;
          return __spreadProps(__spreadValues({}, tab), { label });
        }).filter((tab) => {
          if (seen.has(tab.key))
            return false;
          seen.add(tab.key);
          return true;
        });
      } catch (error) {
        return [];
      }
    }
    function writeOpenWorkTabs(tabs) {
      sessionStorage.setItem(OPEN_WORK_STORAGE_KEY, JSON.stringify(tabs));
    }
    function getCurrentWorkTab() {
      const route = frappe.get_route();
      if (!Array.isArray(route) || !route.length)
        return null;
      const view = route[0];
      if (isItemFamilyPageRoute(route)) {
        return {
          key: route.join("/"),
          route: route.filter((part) => typeof part !== "object"),
          label: "Item Family List",
          type: "Item Family List",
          status: "page",
          updated_at: Date.now()
        };
      }
      if (!["Form", "List", "query-report"].includes(view))
        return null;
      const doctype = route[1] || view;
      const name = route[2] || "";
      const doc = view === "Form" ? cur_frm == null ? void 0 : cur_frm.doc : null;
      const routeParts = route.filter((part) => typeof part !== "object");
      const key = (doc == null ? void 0 : doc.__islocal) ? `Form/${doctype}/__new__` : routeParts.join("/");
      const displayDoctype = ["Retail Expense Entry", "Retail Expense Head"].includes(doctype) ? __(doctype) : doctype;
      const title = (doc == null ? void 0 : doc.__islocal) ? `New ${displayDoctype}` : (doc == null ? void 0 : doc.title) || (doc == null ? void 0 : doc.supplier_name) || (doc == null ? void 0 : doc.customer_name) || (doc == null ? void 0 : doc.item_name) || name || doctype;
      return {
        key,
        route: routeParts,
        label: view === "List" ? displayDoctype : title,
        type: doctype,
        status: getCurrentWorkStatus(view, doc),
        updated_at: Date.now()
      };
    }
    function getCurrentWorkStatus(view, doc) {
      var _a2;
      if (view !== "Form" || !doc)
        return "page";
      if ((_a2 = cur_frm == null ? void 0 : cur_frm.is_dirty) == null ? void 0 : _a2.call(cur_frm))
        return "not_saved";
      if (doc.docstatus === 1)
        return "final";
      if (doc.docstatus === 0)
        return "saved";
      return "page";
    }
    function getWorkStatusClass(status) {
      return {
        not_saved: "is-not-saved",
        saved: "is-saved",
        final: "is-final",
        page: "is-page"
      }[status] || "is-page";
    }
    function getWorkStatusLabel(status) {
      return {
        not_saved: __("Not saved"),
        saved: __("Saved"),
        final: __("Final"),
        page: __("Page")
      }[status] || __("Page");
    }
    function upsertCurrentWorkTab() {
      const tab = getCurrentWorkTab();
      if (!tab)
        return;
      if (openWorkClearedRouteKey === tab.key)
        return;
      openWorkClearedRouteKey = null;
      const tabs = readOpenWorkTabs();
      const existingIndex = tabs.findIndex((existing) => existing.key === tab.key);
      if (existingIndex >= 0) {
        tabs[existingIndex] = __spreadValues(__spreadValues({}, tabs[existingIndex]), tab);
      } else {
        tabs.unshift(tab);
      }
      writeOpenWorkTabs(tabs);
      renderOpenWorkTabs();
    }
    function closeOpenWorkTab(key) {
      var _a2;
      const currentKey = (_a2 = getCurrentWorkTab()) == null ? void 0 : _a2.key;
      if (key === currentKey) {
        openWorkClearedRouteKey = key;
      }
      writeOpenWorkTabs(readOpenWorkTabs().filter((tab) => tab.key !== key));
      renderOpenWorkTabs();
    }
    function closeAllOpenWorkTabs() {
      var _a2;
      openWorkClearedRouteKey = ((_a2 = getCurrentWorkTab()) == null ? void 0 : _a2.key) || null;
      sessionStorage.removeItem(OPEN_WORK_STORAGE_KEY);
      renderOpenWorkTabs();
    }
    function openWorkTab(tab) {
      var _a2;
      if (!((_a2 = tab == null ? void 0 : tab.route) == null ? void 0 : _a2.length))
        return;
      try {
        frappe.route_options = null;
        frappe.route_hash = null;
        frappe.set_route(...tab.route);
      } catch (error) {
        window.location.href = getOpenWorkHref(tab.route);
      }
    }
    function getOpenWorkHref(route) {
      try {
        return frappe.router.make_url(frappe.router.convert_from_standard_route(route));
      } catch (error) {
        return `/app/${route.map((part) => encodeURIComponent(String(part))).join("/")}`;
      }
    }
    function getWorkAbbr(tab) {
      const source = tab.type || tab.label || "";
      return source.split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]).join("").toUpperCase() || "W";
    }
    function escapeAttribute(value) {
      return String(value || "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    }
    function ensureOpenWorkPanel() {
      if (!isDesktop())
        return null;
      let panel = document.querySelector(".retail-open-work");
      if (panel)
        return panel;
      panel = document.createElement("aside");
      panel.className = "retail-open-work";
      panel.setAttribute("aria-label", __("Open Work"));
      document.body.appendChild(panel);
      return panel;
    }
    function handleOpenWorkPointer(event) {
      var _a2, _b2, _c2;
      const clearButton = event.target.closest(".retail-open-work__clear");
      if (clearButton) {
        if (!clearButton.closest(".retail-open-work"))
          return;
        event.preventDefault();
        event.stopPropagation();
        (_a2 = event.stopImmediatePropagation) == null ? void 0 : _a2.call(event);
        closeAllOpenWorkTabs();
        return;
      }
      const closeButton = event.target.closest(".retail-open-work__close");
      if (closeButton) {
        if (!closeButton.closest(".retail-open-work"))
          return;
        event.preventDefault();
        event.stopPropagation();
        (_b2 = event.stopImmediatePropagation) == null ? void 0 : _b2.call(event);
        closeOpenWorkTab(closeButton.dataset.key);
        return;
      }
      const item = event.target.closest(".retail-open-work__item");
      if (!item || !item.closest(".retail-open-work"))
        return;
      event.preventDefault();
      event.stopPropagation();
      (_c2 = event.stopImmediatePropagation) == null ? void 0 : _c2.call(event);
      const tab = readOpenWorkTabs().find((entry) => entry.key === item.dataset.key);
      openWorkTab(tab);
    }
    function bindOpenWorkEvents() {
      if (window.__retailOpenWorkEventsBound)
        return;
      window.__retailOpenWorkEventsBound = true;
      document.addEventListener("pointerdown", handleOpenWorkPointer, true);
    }
    function renderOpenWorkTabs() {
      var _a2, _b2;
      const tabs = readOpenWorkTabs();
      if (!tabs.length) {
        (_a2 = document.querySelector(".retail-open-work")) == null ? void 0 : _a2.remove();
        return;
      }
      const panel = ensureOpenWorkPanel();
      if (!panel)
        return;
      const currentKey = (_b2 = getCurrentWorkTab()) == null ? void 0 : _b2.key;
      const status = panel.dataset.status || __("Recent Tabs");
      panel.innerHTML = `
            <div class="retail-open-work__head">
                <span class="retail-open-work__count">${tabs.length}</span>
                <span class="retail-open-work__title">${__("Open Work")}</span>
                <button class="retail-open-work__clear" type="button" title="${__("Close All")}" aria-label="${__("Close All")}">x</button>
            </div>
            <div class="retail-open-work__list">
                ${tabs.map((tab) => `
                    <a class="retail-open-work__item ${tab.key === currentKey ? "is-active" : ""}"
                        href="${escapeAttribute(getOpenWorkHref(tab.route))}"
                        data-key="${escapeAttribute(tab.key)}" title="${escapeAttribute(tab.label)}">
                        <span class="retail-open-work__abbr">${escapeHtml(getWorkAbbr(tab))}</span>
                        <span class="retail-open-work__status-dot ${getWorkStatusClass(tab.status)}"
                            title="${escapeAttribute(getWorkStatusLabel(tab.status))}"></span>
                        <span class="retail-open-work__label">${escapeHtml(tab.label)}</span>
                        <span class="retail-open-work__close" data-key="${escapeAttribute(tab.key)}" title="${__("Close")}">\xD7</span>
                    </a>
                `).join("")}
            </div>
            <div class="retail-open-work__status">${escapeHtml(status)}</div>
        `;
    }
    function removePersistentSidebar() {
      document.querySelectorAll(".retail-sidebar-overlay").forEach((sidebar) => sidebar.remove());
      document.querySelectorAll(".retail-persistent-sidebar").forEach((sidebar) => sidebar.remove());
      syncDesktopSidebarClass();
    }
    function getRetailSidebarHost(sideSection) {
      let host = sideSection.querySelector(":scope > .retail-sidebar-host");
      if (!host) {
        host = document.createElement("div");
        host.className = "retail-sidebar-host";
        sideSection.prepend(host);
      }
      return host;
    }
    function getWorkspaceName(container) {
      const label = getItemLabel(container);
      return (container == null ? void 0 : container.getAttribute("item-workspace-name")) || (container == null ? void 0 : container.getAttribute("item-name")) || WORKSPACE_ROUTE_NAMES[label] || label;
    }
    function readOpenSidebarGroups() {
      try {
        const groups = JSON.parse(sessionStorage.getItem(OPEN_SIDEBAR_STORAGE_KEY) || "[]");
        return new Set(Array.isArray(groups) ? groups.filter(Boolean) : []);
      } catch (error) {
        return /* @__PURE__ */ new Set();
      }
    }
    function writeOpenSidebarGroups(groups) {
      sessionStorage.setItem(OPEN_SIDEBAR_STORAGE_KEY, JSON.stringify(Array.from(groups)));
    }
    function rememberOpenSidebarGroup(label, open = true) {
      if (!label)
        return;
      const groups = readOpenSidebarGroups();
      if (open) {
        groups.add(label);
        manuallyClosedSidebarGroups.delete(label);
      } else {
        groups.delete(label);
        manuallyClosedSidebarGroups.add(label);
      }
      writeOpenSidebarGroups(groups);
    }
    function getSidebarMountSections() {
      const currentSideSection = getCurrentSideSection();
      if (!currentSideSection)
        return [];
      const overlay = currentSideSection.querySelector(".overlay-sidebar:not(.retail-sidebar-overlay)");
      return [isMobile() && overlay ? overlay : currentSideSection];
    }
    function buildPersistentSidebar(items) {
      registerSidebarItems(items);
      const seen = /* @__PURE__ */ new Set();
      const visibleItems = items.filter((item) => {
        const itemTitle = item.title || item.name;
        const key = `${item.parent_page || ""}:${itemTitle}`;
        if (seen.has(key))
          return false;
        seen.add(key);
        return !item.is_hidden && !["Home"].includes(itemTitle) && !HIDDEN_SIDEBAR_LABELS.has(itemTitle) && !HIDDEN_SIDEBAR_LABELS.has(item.name) && sidebarItemIsAllowed(item);
      });
      const publicItems = visibleItems.filter((item) => item.public);
      const roots = publicItems.filter((item) => !item.parent_page);
      const wrapper = document.createElement("div");
      wrapper.className = "retail-persistent-sidebar standard-sidebar-section nested-container";
      wrapper.dataset.title = "CELESTA";
      roots.forEach((item) => wrapper.appendChild(buildSidebarItem(item, publicItems)));
      return wrapper;
    }
    function mountPersistentSidebar(section, items) {
      if (!section)
        return;
      const host = getRetailSidebarHost(section);
      const sideSection = section.closest(".layout-side-section") || section;
      const sidebars = Array.from(sideSection.querySelectorAll(".retail-persistent-sidebar"));
      let sidebar = sidebars.shift() || persistentSidebar;
      sidebars.forEach((duplicate) => duplicate.remove());
      if (sidebar) {
        if (sidebar.parentElement !== host)
          host.prepend(sidebar);
      } else {
        sidebar = buildPersistentSidebar(items);
        host.prepend(sidebar);
      }
      persistentSidebar = sidebar;
      const route = frappe.get_route();
      if (isDesktop() && (route == null ? void 0 : route[0]) !== "Form" && (route == null ? void 0 : route[1]) === "POS Operator Privilege") {
        sideSection.classList.remove("hide-sidebar");
        sideSection.style.removeProperty("display");
      }
      sideSection.classList.toggle("retail-form-navigation", (route == null ? void 0 : route[0]) === "Form");
      if (isDesktop() && (route == null ? void 0 : route[0]) === "Form") {
        sideSection.classList.remove("hide-sidebar");
      }
      section.classList.add("retail-form-sidebar-mounted");
      section.classList.toggle("retail-mobile-sidebar-mounted", section.classList.contains("overlay-sidebar"));
    }
    function configureReportGroupAnchor(anchor) {
      if (!anchor)
        return;
      anchor.removeAttribute("href");
      anchor.removeAttribute("data-retail-route-target");
      anchor.removeAttribute("data-retail-direct-link");
      anchor.setAttribute("data-retail-report-group", "1");
      anchor.setAttribute("role", "button");
      anchor.setAttribute("tabindex", "0");
    }
    function bindSubmenuRouting() {
      document.addEventListener("click", (event) => {
        var _a2;
        const container = event.target.closest(".sidebar-item-container");
        if (!container)
          return;
        const item = dynamicSidebarItems.get(getWorkspaceName(container));
        if (!(item == null ? void 0 : item.is_report_group) && container.dataset.retailReportGroup !== "1")
          return;
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        const section = container.querySelector(":scope > .sidebar-child-item");
        if (!section)
          return;
        const open = section.classList.contains("hidden");
        Array.from(((_a2 = container.parentElement) == null ? void 0 : _a2.children) || []).forEach((sibling) => {
          if (sibling === container || !sibling.matches(".sidebar-item-container"))
            return;
          setSidebarExpanded(sibling, false);
          rememberOpenSidebarGroup(getSidebarRoutingLabel(sibling) || getItemLabel(sibling), false);
        });
        setSidebarExpanded(container, open);
        rememberOpenSidebarGroup(getSidebarRoutingLabel(container) || getItemLabel(container), open);
      }, true);
      document.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" && event.key !== " ")
          return;
        const anchor = event.target.closest(".item-anchor[data-retail-report-group]");
        if (!anchor)
          return;
        event.preventDefault();
        anchor.click();
      });
      document.addEventListener("click", (event) => {
        var _a2, _b2;
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)
          return;
        const targetElement = event.target.closest("a, button, .shortcut-widget-box, .widget, .sidebar-item-container");
        if (!targetElement)
          return;
        const text = normalizeText(targetElement.innerText || targetElement.textContent || "");
        const title = normalizeText(((_a2 = targetElement.getAttribute) == null ? void 0 : _a2.call(targetElement, "title")) || "");
        const pageTargets = {
          "van stock view": ["van-stock-view", "Van Stock View"],
          "stock request": ["van-stock-request", "Stock Request"],
          "van stock request": ["van-stock-request", "Stock Request"]
        };
        const pageTarget = pageTargets[text] || pageTargets[title];
        if (!pageTarget)
          return;
        if (!routeIsAllowed([pageTarget[0]]))
          return;
        event.preventDefault();
        event.stopPropagation();
        (_b2 = event.stopImmediatePropagation) == null ? void 0 : _b2.call(event);
        rememberSidebarContext(pageTarget[1]);
        routeToTarget([pageTarget[0]]).then(() => {
          syncSidebarState();
          scheduleRetry();
        });
      }, true);
      document.addEventListener("click", (event) => {
        var _a2;
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)
          return;
        const container = event.target.closest(".sidebar-item-container");
        const children = container == null ? void 0 : container.querySelector(":scope > .sidebar-child-item");
        const mainLabel = getItemLabel(container);
        if (TOP_LEVEL_WORKSPACES.has(mainLabel) && !event.target.closest(".drop-icon, .sidebar-item-control")) {
          event.preventDefault();
          event.stopImmediatePropagation();
          const open = !(children == null ? void 0 : children.children.length) || children.classList.contains("hidden");
          getSelectableSidebarContainers().forEach((item) => {
            const section = item.querySelector(":scope > .sidebar-child-item");
            const expanded = open && getItemLabel(item) === mainLabel;
            if (section)
              setSidebarExpanded(item, expanded);
            rememberOpenSidebarGroup(getSidebarRoutingLabel(item) || getItemLabel(item), expanded);
          });
          if (!open)
            return;
          rememberSidebarContext(mainLabel);
          frappe.route_options = null;
          Promise.resolve(frappe.set_route(getWorkspaceUrl(mainLabel, true).replace(/^\/app\//, ""))).then(() => scheduleSidebarEnhancements());
          return;
        }
        if (children == null ? void 0 : children.children.length) {
          event.preventDefault();
          event.stopImmediatePropagation();
          const open = children.classList.contains("hidden");
          const siblings = ((_a2 = container.parentElement) == null ? void 0 : _a2.children) || [];
          Array.from(siblings).forEach((sibling) => {
            const section = sibling.querySelector(":scope > .sidebar-child-item");
            if (section)
              setSidebarExpanded(sibling, false);
            rememberOpenSidebarGroup(getSidebarRoutingLabel(sibling) || getItemLabel(sibling), false);
          });
          setSidebarExpanded(container, open);
          rememberOpenSidebarGroup(getSidebarRoutingLabel(container) || mainLabel, open);
          setDropIcon(container, open);
          return;
        }
        if (event.target.closest(".drop-icon, .sidebar-item-control"))
          return;
        const anchor = event.target.closest(".item-anchor") || (container == null ? void 0 : container.querySelector(":scope > .desk-sidebar-item > .item-anchor"));
        const label = getItemLabel(container);
        const routingLabel = getSidebarRoutingLabel(container);
        const parent = CHILD_TO_PARENT[routingLabel];
        const target = getSidebarTarget({
          name: getWorkspaceName(container),
          title: routingLabel || label
        }) || getAnchorRouteTarget(anchor) || getTargetFromUrl(anchor);
        if (target) {
          event.preventDefault();
          event.stopPropagation();
          event.stopImmediatePropagation();
          rememberSidebarContext(routingLabel || label);
          Promise.resolve(routeToTarget(target)).then(() => {
            syncSidebarState();
            scheduleRetry();
          });
          return;
        }
        if (parent) {
          event.preventDefault();
          event.stopPropagation();
          event.stopImmediatePropagation();
          rememberSidebarContext(routingLabel || label);
          frappe.route_options = null;
          frappe.set_route(getWorkspaceUrl(getWorkspaceName(container), true).replace(/^\/app\//, ""));
          return;
        }
        if (!target && !TOP_LEVEL_WORKSPACES.has(label) && !CHILD_TO_PARENT[routingLabel])
          return;
        event.preventDefault();
        frappe.route_options = null;
        rememberSidebarContext(routingLabel || label);
        frappe.set_route(getWorkspaceUrl(getWorkspaceName(container), true).replace(/^\/app\//, ""));
      }, true);
    }
    function applyDirectLinks() {
      document.querySelectorAll(".sidebar-item-container").forEach((container) => {
        var _a2;
        const label = getItemLabel(container);
        const routingLabel = getSidebarRoutingLabel(container);
        const anchor = container.querySelector(":scope > .desk-sidebar-item > .item-anchor");
        if (((_a2 = dynamicSidebarItems.get(getWorkspaceName(container))) == null ? void 0 : _a2.is_report_group) || container.dataset.retailReportGroup === "1") {
          configureReportGroupAnchor(anchor);
          return;
        }
        const target = getSidebarTarget({
          name: getWorkspaceName(container),
          title: routingLabel || label
        });
        if (target) {
          anchor == null ? void 0 : anchor.setAttribute("href", getTargetUrl(target));
          anchor == null ? void 0 : anchor.setAttribute("data-retail-direct-link", "1");
          setAnchorRouteTarget(anchor, target);
        } else if (CHILD_TO_PARENT[routingLabel]) {
          anchor == null ? void 0 : anchor.setAttribute("href", getWorkspaceUrl(getWorkspaceName(container), true));
          anchor == null ? void 0 : anchor.setAttribute("data-retail-direct-link", "1");
          anchor == null ? void 0 : anchor.removeAttribute("data-retail-route-target");
        } else if (TOP_LEVEL_WORKSPACES.has(label)) {
          anchor == null ? void 0 : anchor.setAttribute("href", getWorkspaceUrl(getWorkspaceName(container), true));
          anchor == null ? void 0 : anchor.setAttribute("data-retail-direct-link", "1");
          anchor == null ? void 0 : anchor.removeAttribute("data-retail-route-target");
        }
      });
    }
    function buildSidebarItem(item, pages) {
      var _a2;
      const title = item.title;
      const displayTitle = WORKSPACE_DISPLAY_LABELS[item.name] || title;
      const children = pages.filter((page) => page.parent_page === title && sidebarItemIsAllowed(page));
      const target = getSidebarTarget(item);
      const href = target ? getTargetUrl(target) : getWorkspaceUrl(item.name || title, item.public);
      const routeTargetAttribute = target ? ` data-retail-route-target="${escapeHtml(JSON.stringify(target))}"` : "";
      const container = document.createElement("div");
      container.className = "sidebar-item-container retail-sidebar-item";
      let parent = item.parent_page;
      let level = 0;
      const seenParents = /* @__PURE__ */ new Set();
      while (parent && !seenParents.has(parent)) {
        seenParents.add(parent);
        level += 1;
        parent = (_a2 = pages.find((page) => page.title === parent || page.name === parent)) == null ? void 0 : _a2.parent_page;
      }
      container.dataset.retailLevel = level;
      if (item.is_report_group)
        container.dataset.retailReportGroup = "1";
      if (item.is_report_link)
        container.dataset.retailReportLink = "1";
      container.setAttribute("item-name", displayTitle);
      container.setAttribute("item-workspace-name", item.name || title);
      container.setAttribute("item-parent", item.parent_page || "");
      container.setAttribute("item-public", item.public || 0);
      container.setAttribute("item-is-hidden", item.is_hidden || 0);
      container.innerHTML = `
            <div class="desk-sidebar-item standard-sidebar-item">
                <a href="${href}" class="item-anchor block-click" title="${escapeHtml(__(displayTitle))}"${routeTargetAttribute}>
                    <span class="sidebar-item-icon"></span>
                    <span class="sidebar-item-label">${escapeHtml(__(displayTitle))}</span>
                </a>
                <div class="sidebar-item-control"></div>
            </div>
            <div class="sidebar-child-item nested-container hidden"></div>
        `;
      if (item.is_report_group) {
        configureReportGroupAnchor(container.querySelector(":scope > .desk-sidebar-item > .item-anchor"));
      }
      const iconConfig = findIconConfig(displayTitle) || findIconConfig(item.name || title);
      const iconContainer = container.querySelector(":scope > .desk-sidebar-item .sidebar-item-icon");
      if (iconConfig && iconContainer) {
        iconContainer.innerHTML = "";
        iconContainer.appendChild(createIconElement(iconConfig));
      }
      if (children.length) {
        const control = container.querySelector(".sidebar-item-control");
        const childSection = container.querySelector(".sidebar-child-item");
        const button = document.createElement("button");
        button.className = "btn-reset drop-icon retail-drop-icon";
        button.type = "button";
        button.setAttribute("aria-expanded", "false");
        button.innerHTML = getSmallDropIcon(false);
        control.appendChild(button);
        children.forEach((child) => childSection.appendChild(buildSidebarItem(child, pages)));
      }
      return container;
    }
    function ensureBusinessHomeSidebarItem(items) {
      var _a2;
      if (!Array.isArray(items))
        return [];
      if (Array.isArray((_a2 = frappe.boot) == null ? void 0 : _a2.retail_sidebar_selection) && !workspaceIsAllowed("Business Home"))
        return items;
      const hasBusinessHome = items.some((item) => (item.title || item.name) === "Business Home");
      if (hasBusinessHome)
        return items;
      return [
        {
          name: "Business Home",
          title: "Business Home",
          public: 1,
          parent_page: "",
          is_hidden: 0
        },
        ...items
      ];
    }
    function ensureVanSalesSidebarChildren(items) {
      if (!Array.isArray(items))
        return [];
      const hasVanSales = items.some((item) => (item.title || item.name) === "Van Sales");
      if (!hasVanSales || !sidebarWorkspaceIsAllowed("Van Sales"))
        return items;
      const nextItems = [...items];
      function insertOrMoveRequiredChild(child) {
        const _a2 = child, { insert_after } = _a2, childItem = __objRest(_a2, ["insert_after"]);
        const existingIndex = nextItems.findIndex((item) => item.name === child.name || item.title === child.title || WORKSPACE_DISPLAY_LABELS[item.name] === child.title);
        const existingItem = existingIndex >= 0 ? nextItems[existingIndex] : {};
        const sidebarChild = __spreadProps(__spreadValues(__spreadValues({}, existingItem), childItem), {
          name: existingItem.name || childItem.name,
          title: childItem.title,
          parent_page: "Van Sales",
          public: 1,
          is_hidden: 0
        });
        if (!sidebarItemIsAllowed(sidebarChild))
          return;
        if (existingIndex >= 0)
          nextItems.splice(existingIndex, 1);
        const insertAfterLabels = insert_after || ["Van Sessions"];
        const insertAfterIndex = nextItems.findIndex((item) => {
          const displayLabel = WORKSPACE_DISPLAY_LABELS[item.name] || item.title;
          return insertAfterLabels.includes(item.name) || insertAfterLabels.includes(item.title) || insertAfterLabels.includes(displayLabel);
        });
        if (insertAfterIndex >= 0) {
          nextItems.splice(insertAfterIndex + 1, 0, sidebarChild);
        } else {
          nextItems.push(sidebarChild);
        }
      }
      REQUIRED_VAN_SALES_CHILDREN.forEach(insertOrMoveRequiredChild);
      return nextItems;
    }
    function getSidebarItems() {
      var _a2, _b2;
      if (sidebarItemsCache)
        return Promise.resolve(sidebarItemsCache);
      if (useBootSidebarItems && ((_a2 = frappe.boot) == null ? void 0 : _a2.retail_workspace_sidebar_groups) && Array.isArray((_b2 = frappe.boot) == null ? void 0 : _b2.allowed_workspaces)) {
        useBootSidebarItems = false;
        sidebarItemsCache = ensureVanSalesSidebarChildren(
          ensureBusinessHomeSidebarItem(frappe.boot.allowed_workspaces)
        );
        registerSidebarItems(sidebarItemsCache);
        return Promise.resolve(sidebarItemsCache);
      }
      useBootSidebarItems = false;
      if (!sidebarItemsPromise) {
        const generation = sidebarItemsGeneration;
        sidebarItemsPromise = frappe.xcall("retail.workspace_permissions.get_workspace_sidebar_items").then((result) => {
          const items = ensureVanSalesSidebarChildren(
            ensureBusinessHomeSidebarItem(Array.isArray(result) ? result : (result == null ? void 0 : result.pages) || [])
          );
          if (generation === sidebarItemsGeneration) {
            sidebarItemsCache = items;
            registerSidebarItems(items);
            sidebarItemsPromise = null;
          }
          return items;
        }).catch((error) => {
          if (generation === sidebarItemsGeneration)
            sidebarItemsPromise = null;
          throw error;
        });
      }
      return sidebarItemsPromise;
    }
    function renderPersistentSidebar() {
      const route = frappe.get_route();
      if (isWorkspaceRoute(frappe.get_route()) && !isItemFamilyPageRoute()) {
        removePersistentSidebar();
        syncDesktopSidebarClass();
        return;
      }
      const sideSections = getSidebarMountSections();
      if (!sideSections.length) {
        syncDesktopSidebarClass();
        if (sidebarRenderRetryCount < 8 && !sidebarRenderRetryTimer) {
          sidebarRenderRetryCount += 1;
          sidebarRenderRetryTimer = setTimeout(() => {
            sidebarRenderRetryTimer = null;
            renderPersistentSidebar();
          }, 250);
        }
        return;
      }
      clearTimeout(sidebarRenderRetryTimer);
      sidebarRenderRetryTimer = null;
      sidebarRenderRetryCount = 0;
      if (sideSections.every((section) => section.querySelector(".retail-persistent-sidebar"))) {
        sideSections.forEach((section) => mountPersistentSidebar(section, []));
        syncDesktopSidebarClass();
        return;
      }
      const generation = sidebarItemsGeneration;
      getSidebarItems().then((items) => {
        if (generation !== sidebarItemsGeneration)
          return;
        if (isWorkspaceRoute(frappe.get_route()) && !isItemFamilyPageRoute()) {
          removePersistentSidebar();
          return;
        }
        getSidebarMountSections().forEach((section) => mountPersistentSidebar(section, items));
        hideUnauthorizedSidebarItems();
        applyIcons();
        syncSidebarState();
        syncDesktopSidebarClass();
      }).catch((error) => {
        console.error("retail_navigation: failed to render persistent sidebar", error);
        syncDesktopSidebarClass();
      });
    }
    let sidebarObserver;
    function refreshSidebarEnhancements() {
      applyAwesomeBarPermission();
      hideStandardHomeSidebarItems();
      applyDisplayLabels();
      applyDirectLinks();
      hideUnauthorizedSidebarItems();
      applyIcons();
      ensureWorkspaceDropIcons();
      syncSidebarState();
      forceVanSidebarSelection();
      renderPersistentSidebar();
      syncDesktopSidebarClass();
      applyWideTransactionLayout();
      upsertCurrentWorkTab();
      sidebarObserver == null ? void 0 : sidebarObserver.takeRecords();
    }
    function scheduleSidebarEnhancements(delay = 80) {
      clearTimeout(observerRefreshTimer);
      observerRefreshTimer = setTimeout(refreshSidebarEnhancements, delay);
    }
    function observeSidebarChanges() {
      const sidebarSelector = ".desk-sidebar, .layout-side-section, .overlay-sidebar, .workspace-sidebar";
      sidebarObserver = new MutationObserver((mutations) => {
        if (mutations.some((m) => {
          if (!(m.target instanceof Element))
            return false;
          if (m.target.closest(".retail-open-work"))
            return false;
          if (m.target.closest(sidebarSelector))
            return m.addedNodes.length || m.removedNodes.length;
          return Array.from(m.addedNodes).some((node) => node instanceof Element && (node.matches(sidebarSelector) || node.querySelector(sidebarSelector)));
        })) {
          debugLog("retail_navigation: sidebar DOM mutated, reapplying icons");
          scheduleSidebarEnhancements();
        }
      });
      sidebarObserver.observe(document.body, {
        childList: true,
        subtree: true
      });
    }
    function scheduleRetry() {
      scheduleSidebarEnhancements(250);
    }
    function scheduleMobileSidebarRender() {
      if (!isMobile())
        return;
      scheduleSidebarEnhancements(80);
    }
    function bindMobileSidebarToggle() {
      if (window.__retailMobileSidebarToggleBound)
        return;
      window.__retailMobileSidebarToggleBound = true;
      $(document.body).on("toggleSidebar.retailMobileSidebar", scheduleMobileSidebarRender);
      document.addEventListener("click", (event) => {
        if (event.target.closest(".sidebar-toggle-btn")) {
          scheduleMobileSidebarRender();
        }
      }, true);
    }
    function redirectItemFamilyListRoute() {
      const route = frappe.get_route();
      if (!Array.isArray(route) || !route.length)
        return false;
      const view = String(route[0] || "").toLowerCase();
      const title = decodeURIComponent(String(route[route[1] === "private" ? 2 : 1] || ""));
      const slug = frappe.router.slug(title || route[0] || "");
      const isOldItemFamilyRoute = view === "query-report" && title === "Item Family List" || (view === "workspaces" || view === "workspace") && title === "Item Family List" || slug === "item-family-list";
      if (!isOldItemFamilyRoute)
        return false;
      frappe.set_route("retail-item-family-l");
      return true;
    }
    function installPOSBreadcrumbs() {
      const breadcrumbs = frappe.breadcrumbs;
      if (!(breadcrumbs == null ? void 0 : breadcrumbs.set_workspace_breadcrumb) || breadcrumbs.__retail_pos_installed)
        return;
      const posDoctypes = /* @__PURE__ */ new Set([
        "POS Branch Counter",
        "POS Cashier Shift",
        "POS Counter Session",
        "POS Closing Entry",
        "POS Branch Day Closing",
        "POS Sync Log"
      ]);
      const vanDoctypes = /* @__PURE__ */ new Set([
        "Van Fleet",
        "Driver",
        "Van Session",
        "Van Sales Sync Log",
        "Van Expense",
        "Van Expense Type",
        "Van API Request"
      ]);
      const original = breadcrumbs.set_workspace_breadcrumb;
      breadcrumbs.set_workspace_breadcrumb = function(entry) {
        if (posDoctypes.has(entry.doctype)) {
          entry = __spreadProps(__spreadValues({}, entry), { workspace: "POS" });
        }
        if (vanDoctypes.has(entry.doctype)) {
          entry = __spreadProps(__spreadValues({}, entry), { workspace: "Van Sales" });
        }
        if (["Retail Expense Entry", "Retail Expense Head"].includes(entry.doctype)) {
          entry = __spreadProps(__spreadValues({}, entry), { workspace: "Accounts" });
        }
        if (entry.doctype === "Apps Log") {
          entry = __spreadProps(__spreadValues({}, entry), { workspace: "Settings" });
        }
        if (entry.doctype === "Product Conversion") {
          entry = __spreadProps(__spreadValues({}, entry), { workspace: "Items" });
        }
        return original.call(this, entry);
      };
      breadcrumbs.__retail_pos_installed = true;
    }
    function applyAwesomeBarPermission() {
      var _a2;
      if (((_a2 = frappe.boot) == null ? void 0 : _a2.retail_awesome_bar_allowed) !== false)
        return;
      if (!document.getElementById("retail-hide-awesome-bar")) {
        const style = document.createElement("style");
        style.id = "retail-hide-awesome-bar";
        style.textContent = ".navbar .search-bar { display: none !important; }";
        document.head.appendChild(style);
      }
      const input = document.getElementById("navbar-search");
      if (input) {
        input.disabled = true;
        input.setAttribute("aria-hidden", "true");
      }
    }
    function init() {
      var _a2, _b2, _c2, _d;
      $(document).on("toolbar_setup.retailAwesomeBar app_ready.retailAwesomeBar", applyAwesomeBarPermission);
      applyAwesomeBarPermission();
      installPOSBreadcrumbs();
      registerSidebarItems(((_a2 = frappe.boot) == null ? void 0 : _a2.allowed_workspaces) || []);
      injectRetailInlineCss();
      bindNavbarHomeToBusinessHome();
      bindViewWebsiteToRetailHome();
      redirectStandardHomeToBusinessHome();
      redirectItemFamilyListRoute();
      enforceAllowedRoute();
      waitForWorkspaceModule();
      waitForSearchFilters();
      applyDisplayLabels();
      applyDirectLinks();
      bindViewWebsiteToRetailHome();
      applyIcons();
      ensureWorkspaceDropIcons();
      syncSidebarState();
      renderPersistentSidebar();
      applyWideTransactionLayout();
      upsertCurrentWorkTab();
      observeSidebarChanges();
      scheduleRetry();
      bindSubmenuRouting();
      bindOpenWorkEvents();
      bindMobileSidebarToggle();
      (_b2 = frappe.realtime) == null ? void 0 : _b2.on("retail_sidebar_permissions_changed", () => window.location.reload());
      function bindPackingPriceUpdates() {
        var _a3;
        if (!((_a3 = frappe.realtime) == null ? void 0 : _a3.socket) || frappe.realtime.__retail_packing_price_bound)
          return;
        frappe.realtime.__retail_packing_price_bound = true;
        frappe.realtime.on("retail_packing_price_settings_changed", (settings) => {
          if (typeof (settings == null ? void 0 : settings.auto_calculate_packing_selling_price) !== "boolean" || typeof (settings == null ? void 0 : settings.auto_calculate_packing_purchase_price) !== "boolean")
            return;
          frappe.boot.retail_packing_price_settings = settings;
        });
      }
      $(document).on("app_ready.retailPackingPriceSettings", bindPackingPriceUpdates);
      bindPackingPriceUpdates();
      if ((_d = (_c2 = window.frappe) == null ? void 0 : _c2.router) == null ? void 0 : _d.on) {
        frappe.router.on("change", () => {
          if (redirectStandardHomeToBusinessHome())
            return;
          if (enforceAllowedRoute())
            return;
          redirectItemFamilyListRoute();
          clearTimeout(routeRefreshTimer);
          routeRefreshTimer = setTimeout(refreshSidebarEnhancements, 120);
          setTimeout(applyWideTransactionLayout, 350);
          setTimeout(applyWideTransactionLayout, 900);
          setTimeout(upsertCurrentWorkTab, 350);
        });
      }
      window.matchMedia(DESKTOP_MEDIA).addEventListener("change", () => {
        refreshSidebarEnhancements();
        renderOpenWorkTabs();
      });
    }
    if ((_c = window.frappe) == null ? void 0 : _c.ready) {
      frappe.ready(init);
    } else if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", init);
    } else {
      init();
    }
  })();

  // ../retail/retail/public/js/sales_order_log_permissions.js
  (() => {
    const original = frappe.perm.get_role_permissions;
    if (original.retailSalesLogPermissions)
      return;
    function getPermissions(meta) {
      var _a, _b, _c, _d, _e;
      const permissions = original.apply(this, arguments);
      if (meta.name === "Sales Order API Log" && !((_a = meta.permissions) == null ? void 0 : _a.length) && ((_d = (_c = (_b = frappe.boot) == null ? void 0 : _b.user) == null ? void 0 : _c.can_read) == null ? void 0 : _d.includes(meta.name))) {
        (_e = permissions[0]).rights_without_if_owner || (_e.rights_without_if_owner = /* @__PURE__ */ new Set());
        permissions[0].rights_without_if_owner.add("read");
      }
      return permissions;
    }
    getPermissions.retailSalesLogPermissions = true;
    frappe.perm.get_role_permissions = getPermissions;
  })();

  // ../retail/retail/public/js/pages/van_stock_view.js
  (function() {
    frappe.provide("retail");
    frappe.pages = frappe.pages || {};
    frappe.standard_pages = frappe.standard_pages || {};
    const van_stock_view_page = {};
    frappe.standard_pages["van-stock-view"] = function() {
      const wrapper = frappe.container.add_page("van-stock-view");
      frappe.pages["van-stock-view"] = wrapper;
      wrapper.on_page_load = van_stock_view_page.on_page_load;
      wrapper.on_page_show = van_stock_view_page.on_page_show;
      wrapper.on_page_load(wrapper);
      $(wrapper).on("show", function() {
        var _a;
        (_a = wrapper.on_page_show) == null ? void 0 : _a.call(wrapper, wrapper);
      });
    };
    van_stock_view_page.on_page_load = function(wrapper) {
      const page = frappe.ui.make_app_page({
        parent: wrapper,
        title: __("Van Stock View"),
        single_column: false
      });
      try {
        wrapper.van_stock_view = new retail.VanStockView(page);
      } catch (error) {
        console.error("Unable to render Van Stock View", error);
        $(page.body).html(`<div class="van-stock-empty">${__("Unable to load Van Stock View. Please refresh and try again.")}</div>`);
      }
    };
    van_stock_view_page.on_page_show = function(wrapper) {
      var _a;
      (_a = wrapper.van_stock_view) == null ? void 0 : _a.refresh(true);
    };
    retail.VanStockView = class VanStockView {
      constructor(page) {
        this.page = page;
        this.body = $('<div class="van-stock-view"></div>').appendTo(page.body);
        this.controls = {};
        this.make();
      }
      make() {
        this.filter_area = $('<div class="van-stock-filters"></div>').appendTo(this.body);
        this.make_control("company", "Link", __("Company"), "Company", frappe.defaults.get_default("company"));
        this.make_control("posting_date", "Date", __("As On Date"), null, frappe.datetime.get_today());
        this.make_control("van", "Link", __("Van"), "Van Fleet");
        this.make_control("warehouse", "Link", __("Warehouse"), "Warehouse");
        this.refresh_button = $('<button class="btn btn-primary btn-sm">' + __("Refresh") + "</button>").appendTo($("<div></div>").appendTo(this.filter_area)).on("click", () => this.refresh(true));
        this.summary_area = $('<div class="van-stock-summary"></div>').appendTo(this.body);
        this.table_area = $("<div></div>").appendTo(this.body);
      }
      make_control(fieldname, fieldtype, label, options, default_value) {
        const field = frappe.ui.form.make_control({
          parent: $("<div></div>").appendTo(this.filter_area),
          df: {
            fieldname,
            fieldtype,
            label,
            options,
            default: default_value,
            change: () => this.refresh()
          },
          render_input: true
        });
        field.set_value(default_value || "");
        this.controls[fieldname] = field;
      }
      get_filters() {
        const filters = {};
        Object.keys(this.controls).forEach((fieldname) => {
          const value = this.controls[fieldname].get_value();
          if (value)
            filters[fieldname] = value;
        });
        return filters;
      }
      refresh(force) {
        clearTimeout(this.refresh_timer);
        this.refresh_timer = setTimeout(() => this.fetch(), force ? 0 : 250);
      }
      fetch() {
        const request = this.stock_request = (this.stock_request || 0) + 1;
        this.refresh_button.prop("disabled", true);
        this.table_area.html(`<div class="van-stock-empty">${__("Loading stock...")}</div>`);
        frappe.call({
          method: "retail.van_stock.get_van_stock_summary",
          args: this.get_filters()
        }).then((response) => {
          if (request !== this.stock_request)
            return;
          const result = response.message || {};
          this.render_summary(result.summary || {});
          this.render_table(result.rows || []);
        }).catch(() => {
          if (request === this.stock_request)
            this.table_area.text(__("Unable to load stock. Please try again."));
        }).always(() => {
          if (request === this.stock_request)
            this.refresh_button.prop("disabled", false);
        });
      }
      render_summary(summary) {
        const cards = [
          [__("Vans"), summary.vans || 0],
          [__("Warehouses"), summary.warehouses || 0],
          [__("Sold Qty (Net)"), flt(summary.sold_qty || 0, 3)],
          [__("Total Qty"), flt(summary.total_qty || 0, 3)]
        ];
        this.summary_area.html(cards.map(([label, value]) => `
				<div class="van-stock-summary-card">
					<div class="van-stock-summary-label">${frappe.utils.escape_html(label)}</div>
					<div class="van-stock-summary-value">${frappe.utils.escape_html(String(value))}</div>
				</div>
			`).join(""));
      }
      render_table(rows) {
        const esc = frappe.utils.escape_html;
        const num = (value) => frappe.format(value || 0, { fieldtype: "Float", precision: 3 });
        const money = (value, currency) => {
          const formatted = frappe.format(value, { fieldtype: "Currency", options: currency }, { only_value: true });
          return `<span dir="ltr">${esc(formatted).replace(/(-?\d[\d.,]*)/g, '<bdi dir="ltr">$1</bdi>')}</span>`;
        };
        this.table_area.html(
          `<div class="van-stock-table-wrap"><table class="van-stock-table"><thead><tr>${["Van", "Warehouse", "Stock Qty", "Sold Qty (Net)", "Stock Value", "Average Valuation Rate", "Ledger"].map((h, i) => `<th class="${i >= 2 && i <= 5 ? "numeric" : ""}">${__(h)}</th>`).join("")}</tr></thead><tbody>` + rows.map((row, i) => `<tr><td>${esc(row.vehicle_name || row.van)}<div class="text-muted">${esc(row.van)}</div></td><td>${esc(row.warehouse)}</td><td class="numeric">${num(row.qty)}</td><td class="numeric">${num(row.sold_qty)}</td><td class="numeric">${money(row.stock_value, row.currency)}</td><td class="numeric">${row.valuation_rate == null ? "\u2014" : money(row.valuation_rate, row.currency)}</td><td><button class="btn btn-xs btn-default" data-ledger="${i}">${__("View Ledger")}</button></td></tr>`).join("") + `</tbody></table></div>`
        );
        if (!rows.length)
          this.table_area.append(`<div class="van-stock-empty">${__("No vans found for the selected filters.")}</div>`);
        this.table_area.find("[data-ledger]").on("click", (event) => this.open_ledger(rows[Number(event.currentTarget.dataset.ledger)]));
      }
      open_ledger(van) {
        const esc = frappe.utils.escape_html;
        const filters = this.get_filters();
        const dialog = new frappe.ui.Dialog({ title: __("Stock Ledger") + " \u2014 " + (van.vehicle_name || van.van), size: "extra-large", fields: [
          { fieldname: "item_code", fieldtype: "Link", options: "Item", label: __("Item"), onchange: () => load(0) },
          { fieldname: "ledger", fieldtype: "HTML" }
        ] });
        dialog.$wrapper.addClass("van-stock-ledger-dialog");
        dialog.focus_on_first_input = () => {
          dialog.$wrapper.find(".modal-title").attr("tabindex", "-1").trigger("focus");
        };
        dialog.fields_dict.item_code.$input.on("click.vanStockLedger", function() {
          $(this).trigger("input");
        });
        let request = 0;
        const load = async (start) => {
          const current = ++request;
          const area = dialog.fields_dict.ledger.$wrapper;
          area.html(__("Loading stock movements..."));
          try {
            const result = (await frappe.call({ method: "retail.van_stock.get_van_stock_ledger", args: {
              van: van.van,
              posting_date: filters.posting_date,
              company: filters.company,
              item_code: dialog.get_value("item_code") || null,
              start
            } })).message;
            if (current !== request)
              return;
            const columns = [
              ["posting_date", "Date"],
              ["posting_time", "Time"],
              ["item_code", "Item Code"],
              ["item_name", "Item Name"],
              ["stock_uom", "UOM"],
              ["voucher_no", "Voucher"],
              ["in_qty", "In Qty"],
              ["in_rate", "In Rate"],
              ["in_value", "In Value"],
              ["out_qty", "Out Qty"],
              ["out_rate", "Out Rate"],
              ["out_value", "Out Value"],
              ["value_adjustment", "Value Adjustment"],
              ["qty_after_transaction", "Balance Qty"],
              ["valuation_rate", "Valuation Rate"],
              ["stock_value", "Balance Value"]
            ];
            area.html(`<p>${esc(result.warehouse)} \xB7 ${esc(result.currency)} \xB7 ${__("Balances are per item. Movements through")} ${esc(filters.posting_date || frappe.datetime.get_today())}</p><div class="van-stock-table-wrap"><table class="van-stock-table"><thead><tr>${columns.map((c, i) => `<th class="${i > 5 ? "numeric" : ""}">${__(c[1])}</th>`).join("")}</tr></thead><tbody>${result.rows.map((row) => `<tr>${columns.map(([key], i) => {
              if (key === "voucher_no")
                return `<td><a href="${esc(frappe.router.make_url(["Form", row.voucher_type, row.voucher_no]))}">${esc(row.voucher_type)}: ${esc(row.voucher_no)}</a></td>`;
              const quantity = Number(row[key]) || 0;
              const qty_class = quantity && key === "in_qty" ? "ledger-in-qty" : quantity && key === "out_qty" ? "ledger-out-qty" : "";
              const value = key === "out_qty" && quantity ? -Math.abs(quantity) : row[key];
              return `<td class="${i > 5 ? "numeric" : ""} ${qty_class}">${i > 5 ? frappe.format(value, { fieldtype: "Float", precision: 3 }) : esc(String(row[key] || ""))}</td>`;
            }).join("")}</tr>`).join("")}</tbody></table></div>` + (!result.rows.length ? `<p>${__("No stock movements found.")}</p>` : "") + `<div class="mt-3"><button class="btn btn-default btn-sm ledger-prev" ${!start ? "disabled" : ""}>${__("Previous")}</button> <button class="btn btn-default btn-sm ledger-next" ${!result.has_more ? "disabled" : ""}>${__("Next")}</button></div>`);
            area.find(".ledger-prev").on("click", () => load(Math.max(0, start - 200)));
            area.find(".ledger-next").on("click", () => load(start + 200));
          } catch (error) {
            if (current === request)
              area.text(__("Unable to load stock movements. Please try again."));
          }
        };
        dialog.show();
        load(0);
      }
    };
  })();

  // ../retail/retail/public/js/van_document_wrapper.js
  frappe.provide("retail");
  retail.van_sales_report_filters = function() {
    return [
      {
        fieldname: "company",
        label: __("Company"),
        fieldtype: "Link",
        options: "Company",
        default: frappe.defaults.get_user_default("Company")
      },
      {
        fieldname: "from_date",
        label: __("From Date"),
        fieldtype: "Date",
        default: frappe.datetime.get_today(),
        reqd: 1
      },
      {
        fieldname: "to_date",
        label: __("To Date"),
        fieldtype: "Date",
        default: frappe.datetime.get_today(),
        reqd: 1
      },
      {
        fieldname: "van_session",
        label: __("Van Session"),
        fieldtype: "Link",
        options: "Van Session"
      },
      {
        fieldname: "van",
        label: __("Van"),
        fieldtype: "Link",
        options: "Van Fleet"
      },
      {
        fieldname: "driver",
        label: __("Driver"),
        fieldtype: "Link",
        options: "Driver"
      }
    ];
  };
  retail.VanDocumentWrapper = class VanDocumentWrapper {
    constructor(options) {
      var _a;
      this.options = options;
      this.page = options.page;
      this.options.set_van_breadcrumbs = () => this.set_van_breadcrumbs();
      this.make_list_view();
      setTimeout(() => this.set_van_breadcrumbs(), 100);
      setTimeout(() => this.set_van_breadcrumbs(), 500);
      (_a = frappe.after_ajax) == null ? void 0 : _a.call(frappe, () => this.set_van_breadcrumbs());
    }
    set_van_breadcrumbs() {
      frappe.breadcrumbs.add({
        type: "Custom",
        route: "/app/van-sales",
        label: __("Van Sales")
      });
    }
    make_list_view() {
      var _a;
      const wrapper_options = this.options;
      class VanListView extends frappe.views.ListView {
        setup_defaults() {
          return Promise.resolve(super.setup_defaults()).then(() => {
            this.page_title = wrapper_options.title || this.page_title;
            this.filters = this.with_wrapper_filters(this.filters || []);
            this.sort_by = wrapper_options.sort_by || this.sort_by;
            this.sort_order = wrapper_options.sort_order || this.sort_order;
          });
        }
        async set_fields() {
          await super.set_fields();
          (wrapper_options.fields || []).filter((fieldname) => frappe.meta.has_field(this.doctype, fieldname) || frappe.model.std_fields_list.includes(fieldname)).forEach((fieldname) => this._add_field(fieldname));
          this.build_fields();
        }
        setup_columns() {
          var _a2;
          super.setup_columns();
          if (!Array.isArray(wrapper_options.columns) || !wrapper_options.columns.length)
            return;
          if (wrapper_options.hide_scope_filter) {
            this.retail_fit_columns = true;
            this.retail_list_activity_width = 90;
            const compact_widths = {
              name: 90,
              title: 180,
              transaction_date: 100,
              status: 110,
              custom_van_request_type: 95,
              custom_van_session: 95,
              custom_van: 110,
              custom_van_warehouse: 175,
              custom_driver_name: 130
            };
            this.columns.forEach((column) => {
              var _a3;
              const field = ((_a3 = column.df) == null ? void 0 : _a3.fieldname) || column.fieldname;
              column.retail_compact_width = compact_widths[field] || 100;
              column.retail_min_width = field === "title" || field === "custom_van_warehouse" ? 110 : 70;
            });
          }
          const existing = new Set((this.columns || []).map((column) => {
            var _a3;
            return ((_a3 = column.df) == null ? void 0 : _a3.fieldname) || column.fieldname;
          }));
          const metaFields = new Map((((_a2 = this.meta) == null ? void 0 : _a2.fields) || []).map((df) => [df.fieldname, df]));
          wrapper_options.columns.forEach((column) => {
            if (!column.fieldname || existing.has(column.fieldname))
              return;
            const metaField = metaFields.get(column.fieldname) || {};
            if (!metaField.fieldname && !frappe.model.std_fields_list.includes(column.fieldname))
              return;
            const df = {
              fieldname: column.fieldname,
              label: column.label || metaField.label || column.fieldname,
              fieldtype: column.type || metaField.fieldtype || "Data",
              options: column.options || metaField.options
            };
            this.columns.push(__spreadProps(__spreadValues({
              type: "Field"
            }, wrapper_options.hide_scope_filter ? {
              retail_compact_width: column.fieldname === "custom_van_warehouse" ? 175 : column.fieldname === "custom_driver_name" ? 130 : 100,
              retail_min_width: column.fieldname === "custom_van_warehouse" ? 110 : 70
            } : {}), {
              df
            }));
          });
        }
        with_wrapper_filters(filters) {
          const van_filter = [
            this.doctype,
            wrapper_options.flag_field,
            "=",
            wrapper_options.flag_value === void 0 ? 1 : wrapper_options.flag_value
          ];
          const blocked_fields = /* @__PURE__ */ new Set([wrapper_options.flag_field, ...wrapper_options.clear_fields || []]);
          return [
            ...wrapper_options.hide_scope_filter ? [] : [van_filter],
            ...filters.filter((filter) => Array.isArray(filter) && !blocked_fields.has(filter[1]))
          ];
        }
        async setup_filter_area() {
          var _a2;
          await super.setup_filter_area();
          if (!wrapper_options.hide_scope_filter || !((_a2 = this.filter_area) == null ? void 0 : _a2.filter_list))
            return;
          const group = this.filter_area.filter_list;
          group.update_filter_button = function() {
            var _a3, _b, _c;
            this.filter_button.removeClass("btn-primary-light").addClass("btn-default");
            this.filter_button.find(".filter-icon").removeClass("active");
            this.filter_button.find(".button-label").text(__("Filter"));
            this.filter_button.attr("title", __("Filter"));
            const has_user_filters = this.filters.some(
              (filter) => filter.fieldname !== wrapper_options.flag_field
            ) || Boolean((_b = (_a3 = this.base_list) == null ? void 0 : _a3.filter_area) == null ? void 0 : _b.get_standard_filters().length);
            (_c = this.filter_x_button) == null ? void 0 : _c.toggle(has_user_filters);
          };
          group.update_filter_button();
        }
        get_filters_for_args() {
          const filters = super.get_filters_for_args();
          if (!wrapper_options.hide_scope_filter)
            return filters;
          return [
            [
              this.doctype,
              wrapper_options.flag_field,
              "=",
              wrapper_options.flag_value === void 0 ? 1 : wrapper_options.flag_value
            ],
            ...filters.filter((filter) => filter[1] !== wrapper_options.flag_field)
          ];
        }
        set_title() {
          var _a2;
          this.page.set_title(wrapper_options.title || this.page_title, null, true, "", (_a2 = this.meta) == null ? void 0 : _a2.description);
        }
        set_breadcrumbs() {
          var _a2;
          (_a2 = wrapper_options.set_van_breadcrumbs) == null ? void 0 : _a2.call(wrapper_options);
        }
        set_primary_action() {
          if (!this.can_create || frappe.boot.read_only) {
            this.page.clear_primary_action();
            return;
          }
          this.page.set_primary_action(
            `${__("Add")} ${wrapper_options.title || __(this.doctype)}`,
            () => this.make_new_doc(),
            "add"
          );
        }
        make_new_doc() {
          frappe.route_options = __spreadValues({}, wrapper_options.new_doc_values || {});
          frappe.new_doc(this.doctype);
        }
      }
      this.list_view = new VanListView({
        doctype: this.options.doctype,
        parent: this.page.parent,
        page_title: this.options.title
      });
      (_a = this.list_view.init_promise) == null ? void 0 : _a.catch((error) => {
        console.error(`Unable to render ${this.options.title || this.options.doctype}`, error);
        $(this.page.main || this.page.body).html(
          `<div class="text-muted p-4">${__("Unable to load this Van Sales page. Please refresh and try again.")}</div>`
        );
      });
    }
    refresh() {
      var _a;
      this.set_van_breadcrumbs();
      (_a = this.list_view) == null ? void 0 : _a.refresh();
    }
  };
  (function() {
    frappe.pages = frappe.pages || {};
    frappe.standard_pages = frappe.standard_pages || {};
    const page_specs = {
      "van-stock-request": {
        hide_scope_filter: true,
        title: __("Stock Request"),
        doctype: "Material Request",
        flag_field: "custom_is_van_stock_request",
        list_title: __("Stock Request"),
        new_doc_values: {
          custom_is_van_stock_request: 1,
          material_request_type: "Material Transfer",
          custom_van_request_type: "Loading"
        },
        columns: [
          { fieldname: "name", label: __("Request"), link: true },
          { fieldname: "transaction_date", label: __("Date"), type: "Date" },
          { fieldname: "custom_van_request_type", label: __("Type") },
          { fieldname: "custom_van_session", label: __("Session") },
          { fieldname: "custom_van", label: __("Van") },
          { fieldname: "custom_van_warehouse", label: __("Warehouse") },
          { fieldname: "custom_driver_name", label: __("Driver") },
          { fieldname: "status", label: __("Status") }
        ],
        fields: [
          "name",
          "transaction_date",
          "custom_van_request_type",
          "custom_van_session",
          "custom_van",
          "custom_van_warehouse",
          "custom_driver_name",
          "status"
        ]
      },
      "van-stock-entries": {
        title: __("Van Stock Entries"),
        doctype: "Stock Entry",
        flag_field: "custom_is_van_stock_entry",
        list_title: __("Van Stock Entry"),
        new_doc_values: {
          custom_is_van_stock_entry: 1
        },
        columns: [
          { fieldname: "name", label: __("Stock Entry"), link: true },
          { fieldname: "posting_date", label: __("Date"), type: "Date" },
          { fieldname: "stock_entry_type", label: __("Stock Entry Type") },
          { fieldname: "custom_van_stock_entry_type", label: __("Van Type") },
          { fieldname: "custom_van_session", label: __("Session") },
          { fieldname: "docstatus", label: __("Status"), type: "DocStatus" }
        ],
        fields: ["name", "posting_date", "stock_entry_type", "custom_van_stock_entry_type", "custom_van_session", "docstatus"]
      },
      "retail-van-sales-invoice": {
        title: __("Van Sales Invoice"),
        doctype: "Sales Invoice",
        flag_field: "custom_is_van_sale",
        clear_fields: ["is_return"],
        list_title: __("Van Sales Invoice"),
        new_doc_values: {
          custom_is_van_sale: 1,
          update_stock: 1
        },
        columns: [
          { fieldname: "name", label: __("Invoice"), link: true },
          { fieldname: "posting_date", label: __("Date"), type: "Date" },
          { fieldname: "customer_name", label: __("Customer") },
          { fieldname: "custom_van_session", label: __("Session") },
          { fieldname: "grand_total", label: __("Grand Total"), type: "Currency" },
          { fieldname: "outstanding_amount", label: __("Outstanding"), type: "Currency" },
          { fieldname: "status", label: __("Status") }
        ],
        fields: ["name", "posting_date", "customer_name", "custom_van_session", "grand_total", "outstanding_amount", "status"]
      },
      "van-payments": {
        title: __("Van Payments"),
        doctype: "Payment Entry",
        flag_field: "custom_is_van_payment",
        list_title: __("Van Payment"),
        new_doc_values: {
          custom_is_van_payment: 1,
          payment_type: "Receive"
        },
        columns: [
          { fieldname: "name", label: __("Payment"), link: true },
          { fieldname: "posting_date", label: __("Date"), type: "Date" },
          { fieldname: "payment_type", label: __("Type") },
          { fieldname: "party", label: __("Party") },
          { fieldname: "mode_of_payment", label: __("Mode") },
          { fieldname: "paid_amount", label: __("Paid Amount"), type: "Currency" },
          { fieldname: "custom_van_session", label: __("Session") }
        ],
        fields: ["name", "posting_date", "payment_type", "party", "mode_of_payment", "paid_amount", "custom_van_session"]
      }
    };
    Object.keys(page_specs).forEach((route) => {
      const spec = page_specs[route];
      frappe.standard_pages[route] = function() {
        const wrapper = frappe.container.add_page(route);
        frappe.pages[route] = wrapper;
        wrapper.on_page_load = function(page_wrapper) {
          const page = frappe.ui.make_app_page({
            parent: page_wrapper,
            title: spec.title,
            single_column: false
          });
          try {
            page_wrapper.van_sales_wrapper = new retail.VanDocumentWrapper({
              page,
              doctype: spec.doctype,
              flag_field: spec.flag_field,
              flag_value: spec.flag_value,
              hide_scope_filter: spec.hide_scope_filter,
              clear_fields: spec.clear_fields,
              title: spec.list_title,
              new_doc_values: spec.new_doc_values,
              columns: spec.columns,
              fields: spec.fields,
              sort_by: spec.sort_by,
              sort_order: spec.sort_order
            });
          } catch (error) {
            console.error(`Unable to render ${route}`, error);
            $(page.body).html(`<div class="text-muted p-4">${__("Unable to load this Van Sales page. Please refresh and try again.")}</div>`);
          }
        };
        wrapper.on_page_show = function(page_wrapper) {
          var _a;
          (_a = page_wrapper.van_sales_wrapper) == null ? void 0 : _a.refresh();
        };
        wrapper.on_page_load(wrapper);
        $(wrapper).on("show", function() {
          var _a;
          (_a = wrapper.on_page_show) == null ? void 0 : _a.call(wrapper, wrapper);
        });
      };
    });
  })();

  // ../retail/retail/public/js/local_draft_recovery.js
  (function() {
    if (window.__retail_local_draft_recovery_booted)
      return;
    window.__retail_local_draft_recovery_booted = true;
    const DB_NAME = "retail_local_draft_recovery";
    const DB_VERSION = 1;
    const STORE_NAME = "drafts";
    const SESSION_ID_KEY = "retail_local_draft_recovery_session_id";
    const EMERGENCY_DRAFT_PREFIX = "retail_local_draft_recovery_emergency::";
    const CRITICAL_EXPIRY_MS = 48 * 60 * 60 * 1e3;
    const SMALL_FORM_EXPIRY_MS = 12 * 60 * 60 * 1e3;
    const CRITICAL_SAVE_DELAY_MS = 3e4;
    const SMALL_FORM_SAVE_DELAY_MS = 5e3;
    const MAX_DRAFT_BYTES = 8 * 1024 * 1024;
    const MAX_SMALL_FORM_ROWS = 250;
    const MAX_FULL_DOC_ROWS = 500;
    const LOCAL_DRAFT_PROMPT_IGNORE_FIELDS = /* @__PURE__ */ new Set([
      "doctype",
      "name",
      "owner",
      "creation",
      "modified",
      "modified_by",
      "docstatus",
      "idx",
      "__islocal",
      "naming_series",
      "company",
      "currency",
      "conversion_rate",
      "price_list_currency",
      "plc_conversion_rate",
      "posting_date",
      "posting_time",
      "set_posting_time",
      "transaction_date",
      "schedule_date",
      "delivery_date",
      "due_date",
      "payment_due_date",
      "status"
    ]);
    const CRITICAL_DOCTYPES = [
      "Sales Invoice",
      "Purchase Invoice",
      "Purchase Receipt",
      "Delivery Note",
      "Stock Entry",
      "Stock Reconciliation",
      "Sales Order",
      "Purchase Order"
    ];
    const SMALL_FORM_DOCTYPES = [
      "Item",
      "Customer",
      "Supplier",
      "Item Price",
      "Item Group",
      "Brand",
      "UOM",
      "Warehouse",
      "Price List",
      "Address",
      "Contact",
      "Customer Group",
      "Supplier Group",
      "Territory",
      "Sales Person",
      "Sales Partner",
      "Mode of Payment",
      "Payment Terms Template",
      "Terms and Conditions",
      "Tax Category",
      "Item Tax Template",
      "Sales Taxes and Charges Template",
      "Purchase Taxes and Charges Template"
    ];
    const TRACKED_DOCTYPES = Array.from(/* @__PURE__ */ new Set([...CRITICAL_DOCTYPES, ...SMALL_FORM_DOCTYPES]));
    let navigation_guard_installed = false;
    let navigation_bypass = false;
    let navigation_dialog_open = false;
    let dirty_form_state = null;
    function boot() {
      var _a, _b;
      if (!((_b = (_a = window.frappe) == null ? void 0 : _a.ui) == null ? void 0 : _b.form)) {
        setTimeout(boot, 150);
        return;
      }
      registerHandlers();
      setupNavigationGuard();
      cleanupOldDrafts();
      exposeDebugTools();
    }
    function registerHandlers() {
      TRACKED_DOCTYPES.forEach((doctype) => {
        frappe.ui.form.on(doctype, {
          refresh(frm) {
            if (!shouldTrack(frm))
              return;
            cleanupOldDrafts();
            offerRecovery(frm);
            updateCleanBaseline(frm);
            bindFormDirtyTracker(frm);
            if (isCriticalDoctype(frm.doctype) && canUseFullDocDraft(frm)) {
              setupAutoSaveLoop(frm);
            }
            scheduleCleanDirtyStateChecks(frm);
            scheduleDraftSave(frm);
          },
          after_save(frm) {
            deleteDraft(frm);
            updateCleanBaseline(frm);
            clearDirtyFormState(frm);
            scheduleCleanDirtyStateChecks(frm);
          },
          on_submit(frm) {
            deleteDraft(frm);
            updateCleanBaseline(frm);
            clearDirtyFormState(frm);
          },
          before_discard(frm) {
            deleteDraft(frm);
            updateCleanBaseline(frm);
            clearDirtyFormState(frm);
          }
        });
      });
      $(document).on("form-dirty", () => {
        const frm = window.cur_frm;
        if (shouldTrack(frm)) {
          handleTrackedFormDirty(frm);
        }
      });
      document.addEventListener("visibilitychange", () => {
        var _a;
        if (document.visibilityState !== "hidden")
          return;
        const frm = window.cur_frm;
        if (shouldTrack(frm) && ((_a = frm.is_dirty) == null ? void 0 : _a.call(frm)) && canUseFullDocDraft(frm)) {
          saveEmergencyDraft(frm);
          saveDraft(frm);
        }
      });
      window.addEventListener("pagehide", () => {
        var _a;
        const frm = window.cur_frm;
        if (shouldTrack(frm) && ((_a = frm.is_dirty) == null ? void 0 : _a.call(frm)) && canUseFullDocDraft(frm)) {
          saveEmergencyDraft(frm);
        }
      });
    }
    function setupNavigationGuard() {
      var _a, _b;
      if (navigation_guard_installed || !((_a = frappe.router) == null ? void 0 : _a.set_route) || !((_b = frappe.router) == null ? void 0 : _b.route))
        return;
      navigation_guard_installed = true;
      const original_set_route = frappe.router.set_route.bind(frappe.router);
      const original_route = frappe.router.route.bind(frappe.router);
      const original_history_back = window.history.back.bind(window.history);
      const original_history_go = window.history.go.bind(window.history);
      frappe.router.set_route = function() {
        if (navigation_bypass)
          return original_set_route.apply(frappe.router, arguments);
        const frm = getDirtyNavigationForm();
        if (!hasUnsavedNavigationChanges(frm)) {
          return original_set_route.apply(frappe.router, arguments);
        }
        const args = Array.from(arguments);
        showUnsavedNavigationDialog(frm, () => {
          navigation_bypass = true;
          original_set_route.apply(frappe.router, args).finally(() => {
            navigation_bypass = false;
          });
        });
        return Promise.resolve(false);
      };
      frappe.router.route = async function() {
        if (navigation_bypass)
          return original_route();
        const frm = getDirtyNavigationForm();
        const next_sub_path = frappe.router.get_sub_path();
        const current_sub_path = frappe.router.current_sub_path;
        if (!current_sub_path || next_sub_path === current_sub_path || !hasUnsavedNavigationChanges(frm)) {
          return original_route();
        }
        showUnsavedNavigationDialog(
          frm,
          () => {
            navigation_bypass = true;
            original_route().finally(() => {
              navigation_bypass = false;
            });
          },
          () => restoreFormRoute(frm)
        );
        return false;
      };
      window.addEventListener(
        "beforeunload",
        (event) => {
          const frm = getDirtyNavigationForm();
          if (!hasUnsavedNavigationChanges(frm))
            return;
          saveEmergencyDraft(frm);
          if (canUseFullDocDraft(frm))
            saveDraft(frm);
          event.preventDefault();
          event.returnValue = "";
          return "";
        },
        { capture: true }
      );
      window.history.back = function() {
        if (navigation_bypass)
          return original_history_back();
        const frm = getDirtyNavigationForm();
        if (!hasUnsavedNavigationChanges(frm))
          return original_history_back();
        showUnsavedNavigationDialog(
          frm,
          () => {
            navigation_bypass = true;
            original_history_back();
            setTimeout(() => {
              navigation_bypass = false;
            }, 500);
          },
          () => restoreFormRoute(frm)
        );
      };
      window.history.go = function(delta) {
        if (navigation_bypass || delta >= 0)
          return original_history_go(delta);
        const frm = getDirtyNavigationForm();
        if (!hasUnsavedNavigationChanges(frm))
          return original_history_go(delta);
        showUnsavedNavigationDialog(
          frm,
          () => {
            navigation_bypass = true;
            original_history_go(delta);
            setTimeout(() => {
              navigation_bypass = false;
            }, 500);
          },
          () => restoreFormRoute(frm)
        );
      };
    }
    function hasUnsavedNavigationChanges(frm) {
      var _a;
      return !!(shouldTrack(frm) && ((_a = frm.is_dirty) == null ? void 0 : _a.call(frm)) && !frm.__retail_local_draft_discarded);
    }
    function getDirtyNavigationForm() {
      var _a;
      const current_sub_path = (_a = frappe.router) == null ? void 0 : _a.current_sub_path;
      const frm = window.cur_frm;
      if (hasUnsavedNavigationChanges(frm) && isCurrentFormRoute(frm, current_sub_path)) {
        return frm;
      }
      if ((dirty_form_state == null ? void 0 : dirty_form_state.frm) && dirty_form_state.sub_path === current_sub_path && hasUnsavedNavigationChanges(dirty_form_state.frm)) {
        return dirty_form_state.frm;
      }
      return null;
    }
    function isCurrentFormRoute(frm, current_sub_path = ((_a) => (_a = frappe.router) == null ? void 0 : _a.current_sub_path)()) {
      const form_sub_path = getFormSubPath(frm);
      return !!form_sub_path && current_sub_path === form_sub_path;
    }
    function getFormSubPath(frm) {
      var _a, _b;
      const docname = ((_a = frm == null ? void 0 : frm.doc) == null ? void 0 : _a.name) || (frm == null ? void 0 : frm.docname);
      if (!(frm == null ? void 0 : frm.doctype) || !docname || !((_b = frappe.router) == null ? void 0 : _b.make_url))
        return null;
      return frappe.router.get_sub_path(frappe.router.make_url(["Form", frm.doctype, docname]));
    }
    function bindFormDirtyTracker(frm) {
      if (!(frm == null ? void 0 : frm.$wrapper) || frm.__retail_local_draft_dirty_tracker_bound)
        return;
      frm.__retail_local_draft_dirty_tracker_bound = true;
      frm.$wrapper.on("dirty.retailLocalDraftRecovery", () => handleTrackedFormDirty(frm));
    }
    function handleTrackedFormDirty(frm) {
      if (!shouldTrack(frm))
        return;
      dirty_form_state = {
        frm,
        sub_path: getFormSubPath(frm),
        updated_at: Date.now()
      };
      if (frm.doctype === "Purchase Invoice") {
        if (frm.__retail_emergency_draft_timer == null) {
          frm.__retail_emergency_draft_timer = setTimeout(() => {
            delete frm.__retail_emergency_draft_timer;
            saveEmergencyDraft(frm);
          }, 0);
        }
      } else
        saveEmergencyDraft(frm);
      scheduleDraftSave(frm);
    }
    function clearDirtyFormState(frm) {
      if ((dirty_form_state == null ? void 0 : dirty_form_state.frm) === frm) {
        dirty_form_state = null;
      }
    }
    function showUnsavedNavigationDialog(frm, onDiscard, onContinue) {
      if (navigation_dialog_open)
        return;
      navigation_dialog_open = true;
      let dialog_action_taken = false;
      const dialog = new frappe.ui.Dialog({
        title: __("Unsaved Changes"),
        fields: [
          {
            fieldtype: "HTML",
            fieldname: "message",
            options: `<div class="frappe-confirm-message">${__(
              "This form has unsaved changes. Discard them and leave this form?"
            )}</div>`
          }
        ],
        primary_action_label: __("Discard Changes"),
        primary_action: async () => {
          dialog_action_taken = true;
          await discardUnsavedForNavigation(frm);
          dialog.hide();
          onDiscard == null ? void 0 : onDiscard();
        },
        secondary_action_label: __("Continue Editing"),
        secondary_action: () => {
          dialog_action_taken = true;
          dialog.hide();
          onContinue == null ? void 0 : onContinue();
        }
      });
      dialog.$wrapper.find(".btn-primary").removeClass("btn-primary").addClass("btn-danger");
      dialog.onhide = () => {
        navigation_dialog_open = false;
        if (!dialog_action_taken) {
          onContinue == null ? void 0 : onContinue();
        }
      };
      dialog.show();
    }
    async function discardUnsavedForNavigation(frm) {
      clearTimeout(frm == null ? void 0 : frm.__retail_local_draft_timer);
      frm.__retail_local_draft_discarded = true;
      await deleteDraft(frm);
      clearDirtyFormState(frm);
      if (frm == null ? void 0 : frm.doc)
        frm.doc.__unsaved = 0;
      if (frm == null ? void 0 : frm.beforeUnloadListener) {
        removeEventListener("beforeunload", frm.beforeUnloadListener, { capture: true });
      }
    }
    function restoreFormRoute(frm) {
      const form_sub_path = getFormSubPath(frm);
      if (!form_sub_path)
        return;
      navigation_bypass = true;
      frappe.router.set_route(form_sub_path).finally(() => {
        navigation_bypass = false;
      });
    }
    function shouldTrack(frm) {
      return !!((frm == null ? void 0 : frm.doctype) && TRACKED_DOCTYPES.includes(frm.doctype) && frm.doc && !frm.doc.__unsaved_recovered_prompt);
    }
    function getExpiryMs(doctype) {
      return CRITICAL_DOCTYPES.includes(doctype) ? CRITICAL_EXPIRY_MS : SMALL_FORM_EXPIRY_MS;
    }
    function getSaveDelayMs(doctype) {
      return isCriticalDoctype(doctype) ? CRITICAL_SAVE_DELAY_MS : SMALL_FORM_SAVE_DELAY_MS;
    }
    function isCriticalDoctype(doctype) {
      return CRITICAL_DOCTYPES.includes(doctype);
    }
    function scheduleDraftSave(frm) {
      var _a;
      if (frm == null ? void 0 : frm.__retail_local_draft_discarded)
        return;
      if (!((_a = frm == null ? void 0 : frm.is_dirty) == null ? void 0 : _a.call(frm)))
        return;
      if (!hasChangedFromCleanBaseline(frm))
        return;
      clearTimeout(frm.__retail_local_draft_timer);
      frm.__retail_local_draft_timer = setTimeout(() => requestIdleSave(frm), getSaveDelayMs(frm.doctype));
    }
    function setupAutoSaveLoop(frm) {
      clearInterval(frm.__retail_local_draft_interval);
      frm.__retail_local_draft_interval = setInterval(() => {
        var _a;
        if (window.cur_frm !== frm) {
          clearInterval(frm.__retail_local_draft_interval);
          return;
        }
        if (shouldTrack(frm) && ((_a = frm.is_dirty) == null ? void 0 : _a.call(frm)) && hasChangedFromCleanBaseline(frm) && canUseFullDocDraft(frm)) {
          requestIdleSave(frm);
        }
      }, CRITICAL_SAVE_DELAY_MS);
    }
    function requestIdleSave(frm) {
      if (frm.__retail_local_draft_saving)
        return;
      const run = () => saveDraft(frm);
      if (window.requestIdleCallback) {
        requestIdleCallback(run, { timeout: 1e4 });
      } else {
        setTimeout(run, 500);
      }
    }
    async function offerRecovery(frm) {
      var _a;
      try {
        const key = getDraftKey(frm);
        if (!key || frm.__retail_recovery_checked)
          return;
        frm.__retail_recovery_checked = true;
        const indexed_draft = await getDraft(key);
        const emergency_draft = getEmergencyDraft(key);
        const draft = indexed_draft || emergency_draft;
        if (!draft || !draft.doc || draft.saved_docname !== getDocName(frm))
          return;
        if (draft.user && draft.user !== frappe.session.user) {
          await deleteDraftByKey(key);
          return;
        }
        if (isExpiredDraft(draft)) {
          deleteEmergencyDraftByKey(key);
          await deleteDraftByKey(key);
          return;
        }
        if (isDraftOlderThanCurrentDoc(frm, draft)) {
          await deleteDraftByKey(key);
          return;
        }
        if (((_a = frm.is_dirty) == null ? void 0 : _a.call(frm)) && !isLocalDoc(frm))
          return;
        if (isLocalDoc(frm) && !hasRecoverableLocalDraftContent(frm, draft.doc)) {
          await deleteDraftByKey(key);
          return;
        }
        if (!hasRecoverableDraftDifference(frm, draft.doc)) {
          await deleteDraftByKey(key);
          deleteEmergencyDraftByKey(key);
          return;
        }
        if (draft.prompted_at)
          return;
        await markDraftPrompted(key, draft, {
          has_indexed_draft: !!indexed_draft,
          has_emergency_draft: !!emergency_draft
        });
        frm.__retail_local_draft_prompted = true;
        frappe.confirm(
          __("Recover unsaved local draft from {0}?", [frappe.datetime.str_to_user(draft.updated_at_iso)]),
          () => restoreDraft(frm, draft),
          () => discardDraft(frm, key)
        );
      } catch (e) {
      }
    }
    async function saveDraft(frm) {
      var _a;
      try {
        if (frm == null ? void 0 : frm.__retail_local_draft_discarded)
          return;
        if (!(frm == null ? void 0 : frm.doc) || !((_a = frm.is_dirty) == null ? void 0 : _a.call(frm)))
          return;
        if (!hasChangedFromCleanBaseline(frm))
          return;
        if (!canUseFullDocDraft(frm)) {
          scheduleDraftSave(frm);
          return;
        }
        const key = getDraftKey(frm);
        if (!key)
          return;
        frm.__retail_local_draft_saving = true;
        let serialized;
        try {
          serialized = serializeDoc(frm);
        } finally {
          frm.__retail_local_draft_saving = false;
        }
        if (!serialized)
          return;
        if (isLocalDoc(frm) && !hasRecoverableLocalDraftContent(frm, serialized.doc)) {
          await deleteDraftByKey(key);
          return;
        }
        const now = Date.now();
        const expiry_ms = getExpiryMs(frm.doctype);
        const prompted_at = frm.__retail_local_draft_prompted ? now : null;
        await putDraft({
          key,
          user: frappe.session.user,
          doctype: frm.doctype,
          docname: getDocName(frm),
          saved_docname: getDocName(frm),
          updated_at: now,
          expires_at: now + expiry_ms,
          expiry_hours: Math.round(expiry_ms / (60 * 60 * 1e3)),
          updated_at_iso: new Date(now).toISOString(),
          browser_session_id: getBrowserSessionId(),
          doc: serialized.doc,
          bytes: serialized.bytes,
          prompted_at,
          prompted_at_iso: prompted_at ? new Date(prompted_at).toISOString() : null
        });
        deleteEmergencyDraftByKey(key);
      } catch (e) {
      }
    }
    function saveEmergencyDraft(frm) {
      var _a;
      if (frm == null ? void 0 : frm.__retail_local_draft_discarded)
        return;
      if (!(frm == null ? void 0 : frm.doc) || !((_a = frm.is_dirty) == null ? void 0 : _a.call(frm)) || !hasChangedFromCleanBaseline(frm))
        return;
      const key = getDraftKey(frm);
      if (!key)
        return;
      const serialized = serializeDoc(frm);
      if (!serialized)
        return;
      if (isLocalDoc(frm) && !hasRecoverableLocalDraftContent(frm, serialized.doc)) {
        deleteEmergencyDraftByKey(key);
        return;
      }
      const now = Date.now();
      const expiry_ms = getExpiryMs(frm.doctype);
      const prompted_at = frm.__retail_local_draft_prompted ? now : null;
      try {
        localStorage.setItem(
          getEmergencyDraftKey(key),
          JSON.stringify({
            key,
            user: frappe.session.user,
            doctype: frm.doctype,
            docname: getDocName(frm),
            saved_docname: getDocName(frm),
            updated_at: now,
            expires_at: now + expiry_ms,
            expiry_hours: Math.round(expiry_ms / (60 * 60 * 1e3)),
            updated_at_iso: new Date(now).toISOString(),
            browser_session_id: getBrowserSessionId(),
            doc: serialized.doc,
            bytes: serialized.bytes,
            emergency: true,
            prompted_at,
            prompted_at_iso: prompted_at ? new Date(prompted_at).toISOString() : null
          })
        );
      } catch (error) {
        console.warn("retail_local_draft_recovery: emergency draft save failed", error);
      }
    }
    function getEmergencyDraft(key) {
      try {
        const value = localStorage.getItem(getEmergencyDraftKey(key));
        return value ? JSON.parse(value) : null;
      } catch (e) {
        return null;
      }
    }
    async function markDraftPrompted(key, draft, options = {}) {
      const now = Date.now();
      const prompted_draft = __spreadProps(__spreadValues({}, draft), {
        prompted_at: now,
        prompted_at_iso: new Date(now).toISOString()
      });
      if (options.has_indexed_draft) {
        await putDraft(prompted_draft);
      }
      if (options.has_emergency_draft) {
        try {
          localStorage.setItem(getEmergencyDraftKey(key), JSON.stringify(prompted_draft));
        } catch (e) {
        }
      }
    }
    function isExpiredDraft(draft) {
      const now = Date.now();
      if (draft.expires_at)
        return now > draft.expires_at;
      return now - draft.updated_at > getExpiryMs(draft.doctype);
    }
    function isDraftOlderThanCurrentDoc(frm, draft) {
      var _a;
      if (isLocalDoc(frm) || !((_a = frm.doc) == null ? void 0 : _a.modified) || !draft.updated_at)
        return false;
      const modified = frappe.datetime.str_to_obj(frm.doc.modified);
      if (!modified)
        return false;
      return draft.updated_at <= modified.getTime();
    }
    function hasRecoverableLocalDraftContent(frm, draftDoc) {
      var _a;
      const metaFields = ((_a = frm.meta) == null ? void 0 : _a.fields) || [];
      const tableFields = new Set(metaFields.filter((df) => df.fieldtype === "Table").map((df) => df.fieldname));
      const fieldnames = new Set(metaFields.map((df) => df.fieldname));
      for (const [fieldname, value] of Object.entries(draftDoc || {})) {
        if (tableFields.has(fieldname)) {
          if (hasRecoverableTableRows(value))
            return true;
          continue;
        }
        if (!fieldnames.has(fieldname) || LOCAL_DRAFT_PROMPT_IGNORE_FIELDS.has(fieldname))
          continue;
        if (hasMeaningfulValue(value))
          return true;
      }
      return false;
    }
    function hasRecoverableTableRows(rows) {
      if (!Array.isArray(rows))
        return false;
      return rows.some((row) => {
        return Object.entries(row || {}).some(([fieldname, value]) => {
          if (LOCAL_DRAFT_PROMPT_IGNORE_FIELDS.has(fieldname) || ["parent", "parenttype", "parentfield"].includes(fieldname)) {
            return false;
          }
          return hasMeaningfulValue(value);
        });
      });
    }
    function hasMeaningfulValue(value) {
      if (value == null || value === "" || value === 0 || value === false)
        return false;
      if (Array.isArray(value))
        return value.length > 0;
      if (typeof value === "object")
        return Object.keys(value).length > 0;
      return true;
    }
    function restoreDraft(frm, draft) {
      frm.__retail_local_draft_discarded = false;
      frm.__retail_local_draft_prompted = true;
      frm.doc.__unsaved_recovered_prompt = true;
      restoreFormDraft(frm, draft.doc);
      frm.refresh();
      frm.dirty();
      frappe.show_alert({ message: __("Local draft recovered"), indicator: "green" });
      setTimeout(() => {
        delete frm.doc.__unsaved_recovered_prompt;
        scheduleDraftSave(frm);
      }, 1e3);
    }
    async function discardDraft(frm, key) {
      try {
        clearTimeout(frm == null ? void 0 : frm.__retail_local_draft_timer);
        frm.__retail_local_draft_discarded = true;
        await deleteDraftByKey(key);
        deleteEmergencyDraftByKey(key);
        frappe.show_alert({ message: __("Local draft discarded"), indicator: "orange" });
      } catch (e) {
      }
    }
    function restoreFormDraft(frm, draftDoc) {
      var _a;
      const metaFields = ((_a = frm.meta) == null ? void 0 : _a.fields) || [];
      const tableFields = new Set(metaFields.filter((df) => df.fieldtype === "Table").map((df) => df.fieldname));
      const fieldnames = new Set(metaFields.map((df) => df.fieldname));
      const skippedFields = /* @__PURE__ */ new Set(["doctype", "name", "owner", "creation", "modified", "modified_by", "docstatus", "idx"]);
      let restoredFields = 0;
      let restoredRows = 0;
      for (const [fieldname, value] of Object.entries(draftDoc || {})) {
        if (skippedFields.has(fieldname) || tableFields.has(fieldname) || !fieldnames.has(fieldname))
          continue;
        frm.doc[fieldname] = cloneValue(value);
        restoredFields += 1;
      }
      tableFields.forEach((fieldname) => {
        if (!Array.isArray(draftDoc == null ? void 0 : draftDoc[fieldname]))
          return;
        frm.clear_table(fieldname);
        draftDoc[fieldname].forEach((sourceRow) => {
          const row = frm.add_child(fieldname);
          Object.entries(sourceRow || {}).forEach(([key, value]) => {
            if (skippedFields.has(key) || ["parent", "parenttype", "parentfield"].includes(key))
              return;
            row[key] = cloneValue(value);
          });
          restoredRows += 1;
        });
        frm.refresh_field(fieldname);
      });
      frm.refresh_fields();
      console.info("retail_local_draft_recovery: restored local draft", {
        doctype: frm.doctype,
        fields: restoredFields,
        rows: restoredRows
      });
    }
    function cloneValue(value) {
      if (value == null || typeof value !== "object")
        return value;
      return JSON.parse(JSON.stringify(value));
    }
    function serializeDoc(frm) {
      const row_count = getChildRowCount(frm.doc);
      if (!isCriticalDoctype(frm.doctype) && row_count > MAX_SMALL_FORM_ROWS) {
        console.warn("retail_local_draft_recovery: skipped large small-form draft", frm.doctype);
        return null;
      }
      if (row_count > MAX_FULL_DOC_ROWS) {
        console.warn("retail_local_draft_recovery: skipped large full-document draft", frm.doctype, row_count);
        return null;
      }
      const json = JSON.stringify(frm.doc, (key, value) => {
        if (key.startsWith("__"))
          return void 0;
        if (typeof value === "function")
          return void 0;
        return value;
      });
      const bytes = new Blob([json]).size;
      if (bytes > MAX_DRAFT_BYTES) {
        console.warn("retail_local_draft_recovery: skipped oversized draft", frm.doctype, bytes);
        return null;
      }
      return { doc: JSON.parse(json), bytes };
    }
    function updateCleanBaseline(frm) {
      var _a;
      if ((_a = frm.is_dirty) == null ? void 0 : _a.call(frm))
        return;
      frm.__retail_local_draft_baseline = getRecoveryFingerprint(frm, frm.doc);
    }
    function scheduleCleanDirtyStateChecks(frm) {
      if (!shouldTrack(frm) || isLocalDoc(frm))
        return;
      frm.__retail_local_draft_user_changed = false;
      bindUserChangeTracker(frm);
      [100, 500, 1200, 2500].forEach((delay) => {
        setTimeout(() => clearCleanDirtyState(frm), delay);
      });
    }
    function bindUserChangeTracker(frm) {
      if (!(frm == null ? void 0 : frm.$wrapper) || frm.__retail_local_draft_user_tracker_bound)
        return;
      frm.__retail_local_draft_user_tracker_bound = true;
      const markUserChanged = (event) => {
        var _a;
        if (!((_a = event.originalEvent) == null ? void 0 : _a.isTrusted))
          return;
        frm.__retail_local_draft_user_changed = true;
        frm.__retail_local_draft_last_user_event_at = Date.now();
      };
      const markUserEdited = (event) => {
        var _a, _b;
        markUserChanged(event);
        if (!((_a = event.originalEvent) == null ? void 0 : _a.isTrusted) || !shouldTrack(frm))
          return;
        if (!((_b = frm.is_dirty) == null ? void 0 : _b.call(frm))) {
          frm.dirty();
        }
        handleTrackedFormDirty(frm);
      };
      frm.$wrapper.on(
        "input.retailLocalDraftRecovery change.retailLocalDraftRecovery paste.retailLocalDraftRecovery cut.retailLocalDraftRecovery",
        ":input, .control-input, .form-control, .awesomplete, [data-fieldname]",
        markUserEdited
      );
      frm.$wrapper.on(
        "pointerdown.retailLocalDraftRecovery click.retailLocalDraftRecovery",
        ":input, .control-input, .grid-row, .form-control, .awesomplete, [data-fieldname]",
        markUserChanged
      );
    }
    function clearCleanDirtyState(frm) {
      var _a, _b, _c;
      if (!shouldTrack(frm) || !((_a = frm.is_dirty) == null ? void 0 : _a.call(frm)) || isLocalDoc(frm))
        return;
      if (frm.__retail_local_draft_user_changed)
        return;
      const current_fingerprint = getRecoveryFingerprint(frm, frm.doc);
      if (!frm.__retail_local_draft_baseline) {
        frm.__retail_local_draft_baseline = current_fingerprint;
      }
      if (frm.__retail_local_draft_baseline !== current_fingerprint)
        return;
      clearTimeout(frm.__retail_local_draft_timer);
      frm.doc.__unsaved = 0;
      if (frm.beforeUnloadListener) {
        removeEventListener("beforeunload", frm.beforeUnloadListener, { capture: true });
      }
      (_c = (_b = frm.toolbar) == null ? void 0 : _b.refresh) == null ? void 0 : _c.call(_b);
    }
    function hasChangedFromCleanBaseline(frm) {
      var _a;
      if (!(frm == null ? void 0 : frm.doc))
        return false;
      if (!frm.__retail_local_draft_baseline) {
        updateCleanBaseline(frm);
        return ((_a = frm.is_dirty) == null ? void 0 : _a.call(frm)) && isLocalDoc(frm) && hasRecoverableLocalDraftContent(frm, frm.doc);
      }
      return frm.__retail_local_draft_baseline !== getRecoveryFingerprint(frm, frm.doc);
    }
    function hasRecoverableDraftDifference(frm, draftDoc) {
      return getRecoveryFingerprint(frm, frm.doc) !== getRecoveryFingerprint(frm, draftDoc);
    }
    function getRecoveryFingerprint(frm, doc) {
      return JSON.stringify(getRecoveryComparableDoc(frm, doc));
    }
    function getRecoveryComparableDoc(frm, doc) {
      var _a;
      const metaFields = ((_a = frm.meta) == null ? void 0 : _a.fields) || [];
      const tableFields = new Set(metaFields.filter((df) => df.fieldtype === "Table").map((df) => df.fieldname));
      const fieldnames = new Set(metaFields.map((df) => df.fieldname));
      const comparable = {};
      metaFields.forEach((df) => {
        const fieldname = df.fieldname;
        if (!fieldname || !fieldnames.has(fieldname) || LOCAL_DRAFT_PROMPT_IGNORE_FIELDS.has(fieldname))
          return;
        if (tableFields.has(fieldname)) {
          const rows = Array.isArray(doc == null ? void 0 : doc[fieldname]) ? doc[fieldname] : [];
          const comparableRows = rows.map((row) => getComparableChildRow(row)).filter((row) => Object.keys(row).length);
          if (comparableRows.length)
            comparable[fieldname] = comparableRows;
          return;
        }
        const value = normalizeComparableValue(doc == null ? void 0 : doc[fieldname]);
        if (hasMeaningfulValue(value))
          comparable[fieldname] = value;
      });
      return comparable;
    }
    function getComparableChildRow(row) {
      const comparable = {};
      Object.entries(row || {}).forEach(([fieldname, value]) => {
        if (LOCAL_DRAFT_PROMPT_IGNORE_FIELDS.has(fieldname) || ["name", "parent", "parenttype", "parentfield", "idx"].includes(fieldname)) {
          return;
        }
        value = normalizeComparableValue(value);
        if (hasMeaningfulValue(value))
          comparable[fieldname] = value;
      });
      return comparable;
    }
    function normalizeComparableValue(value) {
      if (value == null)
        return "";
      if (Array.isArray(value))
        return value.map(normalizeComparableValue);
      if (typeof value === "object") {
        const normalized = {};
        Object.keys(value).sort().forEach((key) => {
          normalized[key] = normalizeComparableValue(value[key]);
        });
        return normalized;
      }
      return value;
    }
    function getChildRowCount(doc) {
      return Object.values(doc || {}).reduce((total, value) => {
        return total + (Array.isArray(value) ? value.length : 0);
      }, 0);
    }
    function canUseFullDocDraft(frm) {
      return getChildRowCount(frm == null ? void 0 : frm.doc) <= MAX_FULL_DOC_ROWS;
    }
    function getDraftKey(frm) {
      if (!(frm == null ? void 0 : frm.doctype) || !(frm == null ? void 0 : frm.doc))
        return null;
      const company = frm.doc.company || frappe.defaults.get_default("company") || "";
      return [frappe.session.user, company, frm.doctype, getDocName(frm)].join("::");
    }
    function getDocName(frm) {
      if (!(frm == null ? void 0 : frm.doc))
        return "";
      if (isLocalDoc(frm))
        return "__new__";
      if (!frm.doc.__islocal && frm.doc.name)
        return frm.doc.name;
      return frm.doc.name || "new";
    }
    function isLocalDoc(frm) {
      var _a, _b;
      return !!((_a = frm == null ? void 0 : frm.doc) == null ? void 0 : _a.__islocal) || String(((_b = frm == null ? void 0 : frm.doc) == null ? void 0 : _b.name) || "").startsWith("new-");
    }
    function getBrowserSessionId() {
      let session_id = sessionStorage.getItem(SESSION_ID_KEY);
      if (!session_id) {
        session_id = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
        sessionStorage.setItem(SESSION_ID_KEY, session_id);
      }
      return session_id;
    }
    async function deleteDraft(frm) {
      try {
        clearTimeout(frm == null ? void 0 : frm.__retail_local_draft_timer);
        const key = getDraftKey(frm);
        if (key) {
          await deleteDraftByKey(key);
          deleteEmergencyDraftByKey(key);
        }
      } catch (e) {
      }
    }
    function getEmergencyDraftKey(key) {
      return `${EMERGENCY_DRAFT_PREFIX}${key}`;
    }
    function deleteEmergencyDraftByKey(key) {
      try {
        localStorage.removeItem(getEmergencyDraftKey(key));
      } catch (e) {
      }
    }
    function openDb() {
      if (window.__retail_local_draft_db)
        return window.__retail_local_draft_db;
      window.__retail_local_draft_db = new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, DB_VERSION);
        request.onupgradeneeded = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            const store = db.createObjectStore(STORE_NAME, { keyPath: "key" });
            store.createIndex("updated_at", "updated_at", { unique: false });
          }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      return window.__retail_local_draft_db;
    }
    async function putDraft(draft) {
      const db = await openDb();
      return txRequest(db, "readwrite", (store) => store.put(draft));
    }
    async function getDraft(key) {
      const db = await openDb();
      return txRequest(db, "readonly", (store) => store.get(key));
    }
    async function deleteDraftByKey(key) {
      const db = await openDb();
      return txRequest(db, "readwrite", (store) => store.delete(key));
    }
    async function cleanupOldDrafts() {
      try {
        const db = await openDb();
        return new Promise((resolve, reject) => {
          const tx = db.transaction(STORE_NAME, "readwrite");
          const request = tx.objectStore(STORE_NAME).openCursor();
          request.onsuccess = () => {
            const cursor = request.result;
            if (!cursor)
              return;
            if (isExpiredDraft(cursor.value)) {
              cursor.delete();
            }
            cursor.continue();
          };
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error);
        });
      } catch (e) {
      }
    }
    function exposeDebugTools() {
      window.retailLocalDraftRecovery = {
        async current() {
          var _a;
          const frm = window.cur_frm;
          if (!frm)
            return null;
          const key = getDraftKey(frm);
          return {
            key,
            tracked: shouldTrack(frm),
            dirty: !!((_a = frm.is_dirty) == null ? void 0 : _a.call(frm)),
            delay_ms: getSaveDelayMs(frm.doctype),
            draft: key ? await getDraft(key) : null
          };
        },
        async saveNow() {
          const frm = window.cur_frm;
          if (!shouldTrack(frm))
            return false;
          await saveDraft(frm);
          return true;
        }
      };
    }
    function txRequest(db, mode, callback) {
      return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, mode);
        const store = tx.objectStore(STORE_NAME);
        const request = callback(store);
        let result;
        request.onsuccess = () => {
          result = request.result;
        };
        tx.oncomplete = () => resolve(result);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
    }
    boot();
  })();

  // ../retail/retail/public/js/forms/transaction_items.js
  (function() {
    if (window.__retail_transaction_items_booted)
      return;
    window.__retail_transaction_items_booted = true;
    function boot() {
      var _a, _b, _c;
      if (typeof ((_c = (_b = (_a = window.frappe) == null ? void 0 : _a.ui) == null ? void 0 : _b.form) == null ? void 0 : _c.on) !== "function") {
        setTimeout(boot, 100);
        return;
      }
      registerTransactionItems();
    }
    function registerTransactionItems() {
      if (window.__retail_transaction_items_registered)
        return;
      window.__retail_transaction_items_registered = true;
      const vatItemDoctypes = [
        "Purchase Order Item",
        "Purchase Receipt Item",
        "Purchase Invoice Item",
        "Supplier Quotation Item",
        "Material Request Item",
        "Subcontracting Order Item",
        "Subcontracting Receipt Item",
        "Sales Order Item",
        "Delivery Note Item",
        "Sales Invoice Item",
        "POS Invoice Item",
        "Quotation Item",
        "Opportunity Item",
        "Blanket Order Item"
      ];
      const totalsFormDoctypes = {};
      const liveVatFormDoctypes = {
        "Purchase Order": "Purchase Tax",
        "Purchase Receipt": "Purchase Tax",
        "Purchase Invoice": "Purchase Tax",
        "Sales Invoice": "Sales Tax",
        "Sales Order": "Sales Tax",
        "Delivery Note": "Sales Tax",
        "POS Invoice": "Sales Tax",
        "Quotation": "Sales Tax"
      };
      const totalsItemDoctypes = [
        "Purchase Order Item",
        "Purchase Receipt Item",
        "Purchase Invoice Item",
        "Sales Order Item"
      ];
      vatItemDoctypes.forEach((doctype) => {
        frappe.ui.form.on(doctype, {
          item_code(frm, cdt, cdn) {
            var _a;
            const row = (_a = locals[cdt]) == null ? void 0 : _a[cdn];
            forgetVatRate(frm, row);
            if (row)
              row.__retail_vat_force_sync = true;
            const pending = syncVatRates(frm, cdt, cdn, "rate");
            if (row)
              delete row.__retail_vat_force_sync;
            scheduleVatSync(frm, cdt, cdn, "rate");
            scheduleVatTaxRowsSync(frm);
            renderTransactionTotals(frm);
            return pending;
          },
          rate(frm, cdt, cdn) {
            syncVatRates(frm, cdt, cdn, "rate");
            queueVatTaxRowsSync(frm);
            renderTransactionTotals(frm);
          },
          price_list_rate(frm, cdt, cdn) {
            syncVatRates(frm, cdt, cdn, "rate");
            queueVatTaxRowsSync(frm);
            renderTransactionTotals(frm);
          },
          net_amount(frm) {
            refreshRowVatAmounts(frm);
          },
          net_rate(frm, cdt, cdn) {
            syncVatRates(frm, cdt, cdn, "rate");
            queueVatTaxRowsSync(frm);
            renderTransactionTotals(frm);
          },
          item_tax_template(frm, cdt, cdn) {
            return refreshVatFromTemplate(frm, cdt, cdn);
          },
          tax_rate(frm, cdt, cdn) {
            return refreshVatFromTemplate(frm, cdt, cdn);
          },
          qty(frm, cdt, cdn) {
            syncVatRates(frm, cdt, cdn, "qty");
            queueVatTaxRowsSync(frm);
            renderTransactionTotals(frm);
          },
          uom(frm, cdt, cdn) {
            syncVatRates(frm, cdt, cdn, "rate");
          },
          conversion_factor(frm, cdt, cdn) {
            syncVatRates(frm, cdt, cdn, "rate");
          },
          custom_rate_including_vat(frm, cdt, cdn) {
            syncVatRates(frm, cdt, cdn, "inclusive");
            queueVatTaxRowsSync(frm);
            renderTransactionTotals(frm);
          },
          amount(frm, cdt, cdn) {
            syncVatRates(frm, cdt, cdn, "exclusive_amount");
            queueVatTaxRowsSync(frm);
            renderTransactionTotals(frm);
          },
          custom_amount_including_vat(frm, cdt, cdn) {
            syncVatRates(frm, cdt, cdn, "inclusive_amount");
            queueVatTaxRowsSync(frm);
            renderTransactionTotals(frm);
          },
          items_remove(frm) {
            queueVatTaxRowsSync(frm);
          }
        });
      });
      vatItemDoctypes.forEach((child) => {
        frappe.ui.form.on(child.replace(/ Item$/, ""), {
          refresh: refreshRowVatAmounts,
          total_taxes_and_charges: refreshRowVatAmounts
        });
      });
      function isCompletedPos(frm) {
        var _a;
        return ((_a = frm == null ? void 0 : frm.doc) == null ? void 0 : _a.doctype) === "POS Invoice" && !!frm.doc.custom_pos_completed_payload;
      }
      function refreshRowVatAmounts(frm) {
        if (isCompletedPos(frm))
          return;
        clearTimeout(frm.__retail_vat_display_timer);
        frm.__retail_vat_display_timer = setTimeout(() => {
          if (frm.__retail_vat_display_running) {
            refreshRowVatAmounts(frm);
            return;
          }
          frm.__retail_vat_display_running = true;
          refreshVatAmounts(frm).finally(() => {
            frm.__retail_vat_display_running = false;
          });
        }, 80);
      }
      async function refreshVatAmounts(frm) {
        var _a, _b, _c, _d;
        const grid = (_a = frm.fields_dict.items) == null ? void 0 : _a.grid;
        if (((_c = (_b = grid == null ? void 0 : grid.docfields) == null ? void 0 : _b.find((df) => df.fieldname === "custom_vat_amount")) == null ? void 0 : _c.read_only) !== 1) {
          (_d = grid == null ? void 0 : grid.update_docfield_property) == null ? void 0 : _d.call(grid, "custom_vat_amount", "read_only", 1);
        }
        await Promise.all((frm.doc.items || []).map(async (row) => {
          var _a2, _b2, _c2;
          const field = frappe.meta.get_docfield(row.doctype, "custom_vat_amount", row.name);
          if (!field)
            return;
          field.read_only = 1;
          const code = row.item_code;
          const rate = code ? await getVatRate(frm, row, row.doctype) : 0;
          if (row.item_code !== code || !(frm.doc.items || []).includes(row))
            return;
          const amount = flt(row.qty) * flt(row.rate);
          const value = flt(amount * rate / 100, cint(field.precision) || 2);
          if (row.custom_vat_amount === value)
            return;
          row.custom_vat_amount = value;
          (_c2 = (_b2 = (_a2 = grid == null ? void 0 : grid.grid_rows_by_docname) == null ? void 0 : _a2[row.name]) == null ? void 0 : _b2.refresh_field) == null ? void 0 : _c2.call(_b2, "custom_vat_amount");
        }));
      }
      Object.keys(liveVatFormDoctypes).forEach((doctype) => {
        frappe.ui.form.on(doctype, {
          refresh(frm) {
            var _a;
            placeVatFieldBeforeGrandTotal(frm);
            if (frm.doc.doctype === "Sales Invoice" && isEditableDraft(frm) && ((_a = frm.doc.items) == null ? void 0 : _a.length)) {
              return syncVatTaxRows(frm);
            }
          },
          company(frm) {
            delete frm.__retail_vat_rate_memo;
            delete frm.__retail_vat_template_rates;
            queueVatTaxRowsSync(frm);
          },
          cost_center(frm) {
            queueVatTaxRowsSync(frm);
          },
          taxes_and_charges(frm) {
            queueVatTaxRowsSync(frm);
          },
          apply_discount_on(frm) {
            runErpnextTotals(frm);
            placeVatFieldBeforeGrandTotal(frm);
          },
          additional_discount_percentage(frm) {
            runErpnextTotals(frm);
            placeVatFieldBeforeGrandTotal(frm);
          },
          discount_amount(frm) {
            runErpnextTotals(frm);
            placeVatFieldBeforeGrandTotal(frm);
          },
          total_taxes_and_charges(frm) {
            placeVatFieldBeforeGrandTotal(frm);
          },
          grand_total(frm) {
            placeVatFieldBeforeGrandTotal(frm);
          }
        });
      });
      Object.keys(totalsFormDoctypes).forEach((doctype) => {
        frappe.ui.form.on(doctype, {
          refresh(frm) {
            renderTransactionTotals(frm);
          },
          net_total(frm) {
            renderTransactionTotals(frm);
          },
          total_taxes_and_charges(frm) {
            renderTransactionTotals(frm);
          },
          grand_total(frm) {
            renderTransactionTotals(frm);
          },
          rounded_total(frm) {
            renderTransactionTotals(frm);
          },
          taxes_and_charges(frm) {
            renderTransactionTotals(frm);
          }
        });
      });
      totalsItemDoctypes.forEach((doctype) => {
        frappe.ui.form.on(doctype, {
          net_amount(frm) {
            renderTransactionTotals(frm);
          },
          item_tax_template(frm) {
            renderTransactionTotals(frm);
          },
          items_remove(frm) {
            renderTransactionTotals(frm);
          }
        });
      });
      frappe.ui.form.on("Sales Taxes and Charges", taxHandlers());
      frappe.ui.form.on("Purchase Taxes and Charges", taxHandlers());
      function scheduleVatTaxRowsSync(frm) {
        if (["Purchase Order", "Purchase Receipt", "Purchase Invoice", "Sales Invoice"].includes(frm.doc.doctype)) {
          queueVatTaxRowsSync(frm);
          return;
        }
        [250, 700].forEach((delay) => {
          setTimeout(() => queueVatTaxRowsSync(frm), delay);
        });
      }
      function vatInputKey(row) {
        return [
          row.item_code,
          row.uom,
          row.qty,
          row.rate,
          row.amount,
          row.price_list_rate,
          row.net_rate,
          row.conversion_factor,
          row.item_tax_template,
          row.tax_rate
        ].join("");
      }
      function vatRateMemo(frm) {
        return frm.__retail_vat_rate_memo || (frm.__retail_vat_rate_memo = /* @__PURE__ */ new Map());
      }
      function vatTemplateRates(frm) {
        return frm.__retail_vat_template_rates || (frm.__retail_vat_template_rates = /* @__PURE__ */ new Map());
      }
      function vatTemplateKey(frm, row) {
        const doc = frm.doc || {};
        return [
          row.item_tax_template || "",
          doc.doctype || "",
          doc.company || "",
          doc.custom_trading_vat_disabled || 0,
          doc.is_pos || 0
        ].join("");
      }
      function vatRateMemoKey(frm, row) {
        const doc = frm.doc || {};
        return [
          row.item_code,
          row.doctype,
          doc.doctype,
          doc.transaction_type || "",
          row.item_tax_template || "",
          doc.company || "",
          doc.is_pos || 0,
          doc.custom_trading_vat_disabled || 0,
          doc.return_against || ""
        ].join("");
      }
      function forgetVatRate(frm, row) {
        if (!(frm == null ? void 0 : frm.__retail_vat_rate_memo) || !(row == null ? void 0 : row.item_code))
          return;
        frm.__retail_vat_rate_memo.delete(vatRateMemoKey(frm, row));
      }
      function refreshVatFromTemplate(frm, cdt, cdn) {
        var _a;
        const row = (_a = locals[cdt]) == null ? void 0 : _a[cdn];
        forgetVatRate(frm, row);
        if (row)
          row.__retail_vat_force_sync = true;
        const pending = syncVatRates(frm, cdt, cdn, "rate");
        if (row)
          delete row.__retail_vat_force_sync;
        queueVatTaxRowsSync(frm);
        renderTransactionTotals(frm);
        return pending;
      }
      function scheduleVatSync(frm, cdt, cdn, source) {
        [150, 500].forEach((delay) => {
          setTimeout(() => {
            var _a;
            const row = (_a = locals[cdt]) == null ? void 0 : _a[cdn];
            if (!row || row.__retail_vat_synced_key === vatInputKey(row))
              return;
            syncVatRates(frm, cdt, cdn, source);
          }, delay);
        });
      }
      async function syncVatRates(frm, cdt, cdn, source) {
        var _a, _b, _c;
        if (isCompletedPos(frm))
          return;
        if (frm == null ? void 0 : frm.__retail_running_erpnext_totals)
          return;
        if (!isEditableDraft(frm))
          return;
        const row = (_a = locals[cdt]) == null ? void 0 : _a[cdn];
        if (!row || !row.item_code)
          return;
        const automatic = source === "rate" || source === "qty";
        if (row.__retail_vat_syncing) {
          if (automatic && vatInputKey(row) !== row.__retail_vat_sync_key)
            row.__retail_vat_refresh_pending = true;
          return;
        }
        if (automatic && !row.__retail_vat_force_sync && row.__retail_vat_synced_key === vatInputKey(row))
          return;
        if (!frappe.meta.get_docfield(cdt, "custom_rate_including_vat", cdn))
          return;
        row.__retail_vat_syncing = true;
        row.__retail_vat_sync_key = vatInputKey(row);
        const generation = frm.__retail_price_generation || 0;
        try {
          const vatRate = await getVatRate(frm, row, cdt);
          if ((frm.__retail_price_generation || 0) !== generation)
            return;
          const factor = 1 + flt(vatRate) / 100;
          const precision2 = cint((_b = frappe.meta.get_docfield(cdt, "rate", cdn)) == null ? void 0 : _b.precision) || 2;
          const amountPrecision = cint((_c = frappe.meta.get_docfield(cdt, "amount", cdn)) == null ? void 0 : _c.precision) || precision2;
          const amountField = frappe.meta.get_docfield(cdt, "amount", cdn);
          const qty = flt(row.qty);
          const values = {};
          let inclusiveRate = flt(row.custom_rate_including_vat);
          let exclusiveRate = getExclusiveRateForVat(row, qty);
          if (source === "inclusive") {
            exclusiveRate = factor ? inclusiveRate / factor : inclusiveRate;
            values.rate = flt(exclusiveRate, precision2);
            if (amountField) {
              values.amount = flt(qty * exclusiveRate, amountPrecision);
            }
          } else if (source === "inclusive_amount") {
            const inclusiveAmount = flt(row.custom_amount_including_vat);
            inclusiveRate = qty ? inclusiveAmount / qty : 0;
            exclusiveRate = factor ? inclusiveRate / factor : inclusiveRate;
            values.custom_rate_including_vat = flt(inclusiveRate, precision2);
            values.rate = flt(exclusiveRate, precision2);
            if (amountField) {
              values.amount = flt(qty * exclusiveRate, amountPrecision);
            }
          } else if (source === "exclusive_amount") {
            const exclusiveAmount = flt(row.amount);
            exclusiveRate = qty ? exclusiveAmount / qty : 0;
            inclusiveRate = flt(exclusiveRate * factor, precision2);
            values.rate = flt(exclusiveRate, precision2);
            values.custom_rate_including_vat = inclusiveRate;
            if (row.custom_amount_including_vat !== void 0) {
              values.custom_amount_including_vat = flt(qty * inclusiveRate, amountPrecision);
            }
          } else {
            inclusiveRate = flt(exclusiveRate * factor, precision2);
            values.custom_rate_including_vat = inclusiveRate;
            if (amountField)
              assignRowAmount(frm, cdt, cdn, row, flt(qty * exclusiveRate, amountPrecision));
          }
          if (source !== "inclusive_amount" && row.custom_amount_including_vat !== void 0) {
            values.custom_amount_including_vat = flt(qty * inclusiveRate, amountPrecision);
          }
          if (frappe.meta.get_docfield(cdt, "custom_vat_amount", cdn)) {
            values.custom_vat_amount = flt(qty * exclusiveRate * flt(vatRate) / 100, amountPrecision);
          }
          if (!Object.keys(values).length)
            return;
          await setRowValues(frm, cdt, cdn, values);
          if ((frm.__retail_price_generation || 0) !== generation)
            return;
          if (row)
            row.__retail_vat_synced_key = vatInputKey(row);
          queueVatTaxRowsSync(frm);
          renderTransactionTotals(frm);
        } finally {
          if (row) {
            row.__retail_vat_syncing = false;
            const pending = row.__retail_vat_refresh_pending && (frm.__retail_price_generation || 0) === generation;
            delete row.__retail_vat_refresh_pending;
            if (pending) {
              row.__retail_vat_force_sync = true;
              try {
                await syncVatRates(frm, cdt, cdn, "rate");
              } finally {
                delete row.__retail_vat_force_sync;
              }
            }
          }
        }
      }
      window.retail = window.retail || {};
      window.retail.transaction_items = window.retail.transaction_items || {};
      window.retail.transaction_items.refreshVatDisplays = async (frm) => {
        var _a, _b, _c, _d, _e, _f, _g;
        const rows = (frm.doc.items || []).filter((row) => row.item_code && !row.__retail_vat_syncing);
        const rates = await Promise.all(rows.map((row) => getVatRate(frm, row, row.doctype)));
        for (const [index, row] of rows.entries()) {
          if (!(frm.doc.items || []).includes(row))
            continue;
          const vat = flt(rates[index]);
          const rate = flt(row.rate);
          const precision2 = cint((_a = frappe.meta.get_docfield(row.doctype, "rate", row.name)) == null ? void 0 : _a.precision) || 2;
          const amountPrecision = cint((_b = frappe.meta.get_docfield(row.doctype, "amount", row.name)) == null ? void 0 : _b.precision) || precision2;
          const inclusive = flt(rate * (1 + vat / 100), precision2);
          const values = {
            custom_rate_including_vat: inclusive,
            custom_amount_including_vat: flt(flt(row.qty) * inclusive, amountPrecision),
            custom_vat_amount: flt(flt(row.qty) * rate * vat / 100, amountPrecision)
          };
          for (const [field, value] of Object.entries(values)) {
            if (!frappe.meta.has_field(row.doctype, field))
              continue;
            row[field] = value;
            (_g = (_f = (_e = (_d = (_c = frm.fields_dict.items) == null ? void 0 : _c.grid) == null ? void 0 : _d.grid_rows_by_docname) == null ? void 0 : _e[row.name]) == null ? void 0 : _f.refresh_field) == null ? void 0 : _g.call(_f, field);
          }
        }
      };
      window.retail.transaction_items.releaseSaveWait = (frm) => {
        if (!frm)
          return;
        frm.__retail_price_generation = (frm.__retail_price_generation || 0) + 1;
        frm.__retail_vat_tax_rows_generation = (frm.__retail_vat_tax_rows_generation || 0) + 1;
        clearTimeout(frm.__retail_vat_tax_rows_timer);
        clearTimeout(frm.__retail_whole_bill_timer);
        clearTimeout(frm.__retail_promo_display_timer);
        clearTimeout(frm.__retail_vat_display_timer);
      };
      const purchaseForms = ["Purchase Receipt", "Purchase Invoice"];
      const purchaseReadKey = (request) => JSON.stringify([
        request.method,
        Object.keys(request.args || {}).sort().filter((key) => request.args[key] != null).map((key) => [key, request.args[key]])
      ]);
      window.retail.transaction_items.withTrackingUpdates = async (frm, update) => {
        const nested = frm.__retail_light_depth || 0;
        frm.__retail_light_depth = nested + 1;
        if (!nested)
          holdItemGrid(frm);
        try {
          return await update();
        } finally {
          releaseItemGrid(frm);
        }
      };
      const heavyItemForms = ["Purchase Order", "Sales Invoice", "Purchase Receipt", "Purchase Invoice"];
      const calculatedItemFields = [
        "qty",
        "stock_qty",
        "rate",
        "amount",
        "price_list_rate",
        "net_rate",
        "net_amount",
        "discount_percentage",
        "discount_amount",
        "margin_type",
        "margin_rate_or_amount",
        "item_tax_rate",
        "custom_rate_including_vat",
        "custom_amount_including_vat",
        "custom_vat_amount",
        "custom_total_stock_qty"
      ];
      function installLightTotals(frm) {
        var _a;
        if (!heavyItemForms.includes((_a = frm == null ? void 0 : frm.doc) == null ? void 0 : _a.doctype))
          return;
        const cscript = frm.cscript;
        if (!cscript || cscript.__retail_light_totals || typeof cscript.calculate_taxes_and_totals !== "function")
          return;
        cscript.__retail_light_totals = true;
        const original = cscript.calculate_taxes_and_totals;
        cscript.calculate_taxes_and_totals = function(...args) {
          const nested = frm.__retail_light_depth || 0;
          frm.__retail_light_depth = nested + 1;
          if (!nested)
            holdItemGrid(frm);
          let result;
          try {
            result = original.apply(this, args);
          } catch (error) {
            releaseItemGrid(frm);
            throw error;
          }
          if (result == null ? void 0 : result.finally)
            return result.finally(() => releaseItemGrid(frm));
          releaseItemGrid(frm);
          return result;
        };
      }
      function holdItemGrid(frm) {
        var _a;
        if (["Sales Invoice", "Purchase Invoice", "Purchase Receipt"].includes(frm.doc.doctype) && frm.layout) {
          if (typeof frm.refresh_fields === "function") {
            frm.__retail_saved_refresh_fields = frm.refresh_fields;
            frm.__retail_full_refresh_pending = false;
            frm.refresh_fields = function() {
              frm.__retail_full_refresh_pending = true;
            };
          }
          frm.__retail_layout_refresh = [];
          for (const method of ["refresh_dependency", "refresh_sections"]) {
            const original = frm.layout[method];
            if (typeof original !== "function")
              continue;
            const entry = { method, original, requested: false };
            frm.__retail_layout_refresh.push(entry);
            frm.layout[method] = function() {
              entry.requested = true;
            };
          }
        }
        frm.__retail_item_names = (frm.doc.items || []).map((row) => row.name).join("");
        frm.__retail_item_refresh_pending = false;
        snapshotItemFigures(frm);
        const field = (_a = frm.fields_dict) == null ? void 0 : _a.items;
        if (field == null ? void 0 : field.refresh) {
          frm.__retail_saved_item_refresh = field.refresh;
          field.refresh = function() {
            frm.__retail_item_refresh_pending = true;
          };
        }
        const grid = field == null ? void 0 : field.grid;
        frm.__retail_saved_row_dependency = [];
        for (const gridRow of (grid == null ? void 0 : grid.grid_rows) || []) {
          if (typeof (gridRow == null ? void 0 : gridRow.refresh_dependency) !== "function" || gridRow.refresh_dependency.__retail_held)
            continue;
          const original = gridRow.refresh_dependency;
          const held = function() {
          };
          held.__retail_held = true;
          gridRow.refresh_dependency = held;
          frm.__retail_saved_row_dependency.push([gridRow, original]);
        }
        frm.__retail_saved_refresh_field = frm.refresh_field;
        frm.refresh_field = function(fieldname, ...args) {
          var _a2, _b;
          if (fieldname === "items") {
            frm.__retail_item_refresh_pending = true;
            return;
          }
          if (Array.isArray(fieldname)) {
            if (fieldname.includes("items"))
              frm.__retail_item_refresh_pending = true;
            const rest = fieldname.filter((name) => name !== "items");
            if (!rest.length)
              return;
            return (_a2 = frm.__retail_saved_refresh_field) == null ? void 0 : _a2.call(frm, rest, ...args);
          }
          return (_b = frm.__retail_saved_refresh_field) == null ? void 0 : _b.call(frm, fieldname, ...args);
        };
      }
      function releaseItemGrid(frm) {
        var _a, _b, _c, _d, _e;
        frm.__retail_light_depth = Math.max(0, (frm.__retail_light_depth || 1) - 1);
        if (frm.__retail_light_depth > 0)
          return;
        const field = (_a = frm.fields_dict) == null ? void 0 : _a.items;
        if (field && frm.__retail_saved_item_refresh)
          field.refresh = frm.__retail_saved_item_refresh;
        for (const [gridRow, original] of frm.__retail_saved_row_dependency || []) {
          if ((_b = gridRow.refresh_dependency) == null ? void 0 : _b.__retail_held)
            gridRow.refresh_dependency = original;
        }
        if (frm.__retail_saved_refresh_field)
          frm.refresh_field = frm.__retail_saved_refresh_field;
        delete frm.__retail_saved_item_refresh;
        delete frm.__retail_saved_row_dependency;
        delete frm.__retail_saved_refresh_field;
        const refreshPending = frm.__retail_item_refresh_pending;
        delete frm.__retail_item_refresh_pending;
        const names = (frm.doc.items || []).map((row) => row.name).join("");
        const grid = (_d = (_c = frm.fields_dict) == null ? void 0 : _c.items) == null ? void 0 : _d.grid;
        const missing = !grid || (frm.doc.items || []).some((row) => {
          var _a2;
          return (row == null ? void 0 : row.name) && !((_a2 = grid.grid_rows_by_docname) == null ? void 0 : _a2[row.name]);
        });
        const fullRefresh = frm.__retail_full_refresh_pending;
        if (frm.__retail_saved_refresh_fields)
          frm.refresh_fields = frm.__retail_saved_refresh_fields;
        delete frm.__retail_saved_refresh_fields;
        delete frm.__retail_full_refresh_pending;
        try {
          if (fullRefresh) {
            frm.refresh_fields();
          } else if (refreshPending || names !== frm.__retail_item_names || missing) {
            (_e = frm.refresh_field) == null ? void 0 : _e.call(frm, "items");
          } else {
            paintItemFigures(frm);
          }
        } finally {
          const layoutRefresh = frm.__retail_layout_refresh || [];
          delete frm.__retail_layout_refresh;
          for (const entry of layoutRefresh)
            frm.layout[entry.method] = entry.original;
          for (const entry of layoutRefresh) {
            if (entry.requested)
              entry.original.call(frm.layout);
          }
        }
      }
      function snapshotItemFigures(frm) {
        var _a, _b;
        const grid = (_b = (_a = frm.fields_dict) == null ? void 0 : _a.items) == null ? void 0 : _b.grid;
        if (!(grid == null ? void 0 : grid.grid_rows_by_docname))
          return;
        for (const row of frm.doc.items || []) {
          const gridRow = grid.grid_rows_by_docname[row.name];
          if (!gridRow)
            continue;
          const seen = gridRow.__retail_figures || (gridRow.__retail_figures = {});
          for (const field of calculatedItemFields) {
            if (Object.prototype.hasOwnProperty.call(row, field))
              seen[field] = row[field];
          }
        }
      }
      function paintItemFigures(frm) {
        var _a, _b;
        const grid = (_b = (_a = frm.fields_dict) == null ? void 0 : _a.items) == null ? void 0 : _b.grid;
        if (!(grid == null ? void 0 : grid.grid_rows_by_docname))
          return;
        for (const row of frm.doc.items || []) {
          const gridRow = grid.grid_rows_by_docname[row.name];
          if (!(gridRow == null ? void 0 : gridRow.refresh_field))
            continue;
          const seen = gridRow.__retail_figures || (gridRow.__retail_figures = {});
          for (const field of calculatedItemFields) {
            if (!Object.prototype.hasOwnProperty.call(row, field) || seen[field] === row[field])
              continue;
            seen[field] = row[field];
            gridRow.refresh_field(field);
          }
        }
      }
      const qtyKeepRateForms = [
        "Purchase Order",
        "Purchase Receipt",
        "Purchase Invoice",
        "Sales Invoice",
        "Sales Order",
        "Delivery Note",
        "Quotation"
      ];
      function installQtyKeepRate(frm) {
        var _a;
        if (!qtyKeepRateForms.includes((_a = frm == null ? void 0 : frm.doc) == null ? void 0 : _a.doctype))
          return;
        const cscript = frm.cscript;
        if (!cscript || cscript.__retail_qty_keep_rate || typeof cscript.qty !== "function")
          return;
        cscript.__retail_qty_keep_rate = true;
        cscript.qty = function(doc, cdt, cdn) {
          var _a2, _b, _c;
          frm.__retail_price_generation = (frm.__retail_price_generation || 0) + 1;
          const row = (_a2 = locals[cdt]) == null ? void 0 : _a2[cdn];
          if (!(row == null ? void 0 : row.item_code))
            return;
          if (((doc == null ? void 0 : doc.doctype) === "Purchase Receipt" || (doc == null ? void 0 : doc.doctype) === "Purchase Invoice" && doc.update_stock) && typeof this.calculate_received_qty === "function") {
            this.calculate_received_qty(doc, cdt, cdn);
          }
          (_b = this.conversion_factor) == null ? void 0 : _b.call(this, doc, cdt, cdn, true);
          return (_c = this.calculate_taxes_and_totals) == null ? void 0 : _c.call(this);
        };
        if (typeof frm.call === "function" && !frm.__retail_price_generation_guard) {
          frm.__retail_price_generation_guard = true;
          const call = frm.call;
          frm.call = function(opts, ...args) {
            const method = typeof opts === "object" ? String((opts == null ? void 0 : opts.method) || "") : "";
            if ((opts == null ? void 0 : opts.callback) && (method.includes("apply_pricing_rule") || method.includes("apply_price_list"))) {
              const token = frm.__retail_price_generation || 0;
              const original = opts.callback;
              opts.callback = function(...cbArgs) {
                if ((frm.__retail_price_generation || 0) !== token)
                  return;
                return original.apply(this, cbArgs);
              };
            }
            return call.call(this, opts, ...args);
          };
        }
      }
      function installColumnDisplayBatch(frm, grid) {
        const controller = frm.cscript;
        if (!(controller == null ? void 0 : controller.toggle_item_grid_columns) || controller.__retail_column_display_batch)
          return;
        controller.__retail_column_display_batch = true;
        const toggle = controller.toggle_item_grid_columns;
        controller.toggle_item_grid_columns = function(...args) {
          const refresh = grid.refresh;
          let requested = false;
          grid.refresh = function() {
            requested = true;
          };
          try {
            return toggle.apply(this, args);
          } finally {
            grid.refresh = refresh;
            if (requested)
              refresh.call(grid);
          }
        };
      }
      function installPurchaseGridRefresh(frm) {
        var _a, _b, _c, _d, _e, _f;
        installQtyKeepRate(frm);
        if (!["Purchase Order", "Purchase Receipt", "Purchase Invoice", "Sales Invoice"].includes((_a = frm == null ? void 0 : frm.doc) == null ? void 0 : _a.doctype))
          return;
        const grid = (_c = (_b = frm.fields_dict) == null ? void 0 : _b.items) == null ? void 0 : _c.grid;
        if (grid)
          installColumnDisplayBatch(frm, grid);
        if (!(grid == null ? void 0 : grid.refresh) || grid.__retail_incremental_refresh)
          return;
        grid.__retail_incremental_refresh = true;
        const refresh = grid.refresh;
        let painted = null;
        let deferredDialog;
        const fields = () => [.../* @__PURE__ */ new Set(["idx", "__checked", ...(grid.docfields || []).map((df) => df.fieldname).filter(Boolean)])];
        const safeJson = (value) => {
          try {
            return JSON.stringify(value);
          } catch (e) {
            return null;
          }
        };
        const values = (row, keys) => Object.fromEntries(keys.map((key) => [key, safeJson(row == null ? void 0 : row[key])]));
        const layout = () => {
          var _a2, _b2, _c2, _d2, _e2;
          return safeJson([
            frm.doc.name,
            frm.doc.docstatus,
            (_a2 = grid.grid_pagination) == null ? void 0 : _a2.page_index,
            (_b2 = grid.grid_pagination) == null ? void 0 : _b2.page_length,
            (_c2 = grid.df) == null ? void 0 : _c2.read_only,
            (_d2 = grid.df) == null ? void 0 : _d2.hidden,
            (_e2 = grid.df) == null ? void 0 : _e2.reqd,
            (grid.docfields || []).map((df) => [
              df.fieldname,
              df.fieldtype,
              df.label,
              df.options,
              Number(df.hidden || 0),
              Number(df.read_only || 0),
              Number(df.reqd || 0),
              df.depends_on,
              df.read_only_depends_on,
              df.mandatory_depends_on,
              df.columns,
              df.width_px
            ]),
            (grid.visible_columns || []).flatMap((entry) => {
              var _a3;
              return ((_a3 = entry == null ? void 0 : entry[0]) == null ? void 0 : _a3.fieldname) ? [[entry[0].fieldname, entry[1], entry[0].width_px]] : [];
            })
          ]);
        };
        const structure = () => safeJson([layout(), (frm.doc.items || []).map((row) => [row == null ? void 0 : row.name, row == null ? void 0 : row.idx, Boolean(row == null ? void 0 : row.__checked)])]);
        function snapshot() {
          const keys = fields();
          painted = { layout: layout(), structure: structure(), rows: new Map((grid.grid_rows || []).filter((row) => {
            var _a2;
            return (_a2 = row.doc) == null ? void 0 : _a2.name;
          }).map((row) => [row.doc.name, values(row.doc, keys)])) };
        }
        grid.refresh = function(...args) {
          var _a2, _b2;
          try {
            return refreshGrid.apply(this, args);
          } catch (error) {
            (_b2 = (_a2 = globalThis.console) == null ? void 0 : _a2.error) == null ? void 0 : _b2.call(_a2, error);
          }
        };
        function refreshGrid(...args) {
          var _a2, _b2, _c2, _d2, _e2, _f2, _g, _h, _i, _j, _k, _l, _m, _n, _o, _p, _q, _r, _s;
          const dialog = (_a2 = frm.__quick_receipt) == null ? void 0 : _a2.dialog;
          if (Number(frm.doc.docstatus || 0) === 0 && ((_c2 = (_b2 = dialog == null ? void 0 : dialog.$wrapper) == null ? void 0 : _b2.is) == null ? void 0 : _c2.call(_b2, ":visible"))) {
            if (deferredDialog !== dialog) {
              deferredDialog = dialog;
              dialog.$wrapper.one("hidden.bs.modal.retailItemGrid", () => {
                deferredDialog = null;
                frm.refresh_field("items");
              });
            }
            return;
          }
          const rows = frm.doc.items || [];
          const length = Number((_d2 = grid.grid_pagination) == null ? void 0 : _d2.page_length) || rows.length;
          const start = (Number(((_e2 = grid.grid_pagination) == null ? void 0 : _e2.page_index) || 1) - 1) * length;
          const missing = rows.slice(start, start + length).some((row) => {
            var _a3;
            return !((_a3 = grid.grid_rows_by_docname) == null ? void 0 : _a3[row.name]);
          });
          const byName = new Map(rows.map((row) => [row.name, row]));
          const replaced = (grid.grid_rows || []).some((row) => {
            var _a3;
            return ((_a3 = row.doc) == null ? void 0 : _a3.name) && byName.has(row.doc.name) && byName.get(row.doc.name) !== row.doc;
          });
          if (!painted || args.length || Number(frm.doc.docstatus || 0) !== 0 || missing || replaced || Object.keys(grid.filter || {}).length || painted.structure !== structure()) {
            const held = [];
            if (painted && !args.length && !replaced && Number(frm.doc.docstatus || 0) === 0 && !Object.keys(grid.filter || {}).length && painted.layout === layout()) {
              const keys2 = fields();
              for (const row of (grid.grid_rows || []).filter((row2) => row2 == null ? void 0 : row2.doc)) {
                if (!((_f2 = row.doc) == null ? void 0 : _f2.name) || !byName.has(row.doc.name) || typeof row.refresh !== "function")
                  continue;
                if (JSON.stringify(painted.rows.get(row.doc.name)) !== JSON.stringify(values(row.doc, keys2)))
                  continue;
                held.push([row, row.refresh]);
                row.refresh = function() {
                };
              }
            }
            try {
              const result = refresh.apply(this, args);
              snapshot();
              return result;
            } finally {
              for (const [row, original] of held)
                row.refresh = original;
            }
          }
          const keys = fields();
          let changed = false;
          for (const gridRow of (grid.grid_rows || []).filter((row) => row == null ? void 0 : row.doc)) {
            const row = gridRow.doc;
            if (!(row == null ? void 0 : row.name))
              continue;
            const previous = painted.rows.get(row.name) || {};
            const current = values(row, keys);
            const dirty = keys.filter((key) => previous[key] !== current[key]);
            if (!dirty.length)
              continue;
            if (row.item_code && row.item_name)
              (_i = (_h = (_g = window.frappe) == null ? void 0 : _g.utils) == null ? void 0 : _h.add_link_title) == null ? void 0 : _i.call(_h, "Item", row.item_code, row.item_name);
            for (const key of dirty) {
              if (!gridRow.columns || gridRow.columns[key] || ((_k = (_j = gridRow.grid_form) == null ? void 0 : _j.fields_dict) == null ? void 0 : _k[key])) {
                try {
                  gridRow.refresh_field(key);
                } catch (error) {
                  (_m = (_l = globalThis.console) == null ? void 0 : _l.error) == null ? void 0 : _m.call(_l, error);
                }
              }
            }
            if (dirty.includes("item_code") && !dirty.includes("item_name")) {
              try {
                gridRow.refresh_field("item_name");
              } catch (error) {
                (_o = (_n = globalThis.console) == null ? void 0 : _n.error) == null ? void 0 : _o.call(_n, error);
              }
            }
            (_p = gridRow.refresh_dependency) == null ? void 0 : _p.call(gridRow);
            painted.rows.set(row.name, values(row, keys));
            changed = true;
          }
          if (changed)
            (_s = (_r = (_q = window.retail) == null ? void 0 : _q.scrollable_grid) == null ? void 0 : _r.scheduleLayout) == null ? void 0 : _s.call(_r, grid);
        }
        if ((_e = (_d = window.frappe) == null ? void 0 : _d.utils) == null ? void 0 : _e.debounce)
          grid.debounced_refresh = window.frappe.utils.debounce(grid.refresh.bind(grid), 100);
        if ((_f = grid.grid_rows) == null ? void 0 : _f.length)
          snapshot();
      }
      function installPurchaseActionReads(frm) {
        installPurchaseGridRefresh(frm);
        installLightTotals(frm);
        const manager = frm.script_manager;
        if (!manager || manager.__retail_purchase_actions)
          return;
        manager.__retail_purchase_actions = true;
        const trigger = manager.trigger;
        manager.trigger = function(event, cdt, cdn, ...args) {
          var _a, _b, _c, _d;
          if (Number(frm.doc.docstatus || 0) !== 0 || ((_b = (_a = frm.__quick_receipt) == null ? void 0 : _a.dialog) == null ? void 0 : _b.$wrapper.is(":visible")) || cdt !== frm.doc.doctype + " Item" || !((_d = (_c = locals[cdt]) == null ? void 0 : _c[cdn]) == null ? void 0 : _d.item_code) || ![
            "item_code",
            "uom",
            "qty",
            "rate",
            "price_list_rate",
            "conversion_factor",
            "item_tax_template",
            "tax_rate",
            "net_rate",
            "amount",
            "custom_rate_including_vat",
            "custom_amount_including_vat"
          ].includes(event)) {
            return trigger.call(this, event, cdt, cdn, ...args);
          }
          const action = frm.__retail_purchase_action || (frm.__retail_purchase_action = { reads: /* @__PURE__ */ new Map(), bundles: /* @__PURE__ */ new Map(), items: /* @__PURE__ */ new Map(), active: 0 });
          action.active++;
          if (event === "item_code") {
            const row = locals[cdt][cdn];
            const args2 = {
              item_code: row.item_code,
              parent_doctype: frm.doc.doctype,
              uom: row.uom,
              transaction_type: frm.doc.transaction_type,
              item_tax_template: row.item_tax_template
            };
            if (frm.doc.doctype === "Sales Invoice")
              Object.assign(args2, {
                company: frm.doc.company,
                is_pos: frm.doc.is_pos || 0,
                is_consolidated: frm.doc.is_consolidated || 0,
                return_against: frm.doc.return_against,
                docstatus: frm.doc.docstatus || 0,
                custom_trading_vat_disabled: frm.doc.custom_trading_vat_disabled || 0
              });
            const key = purchaseReadKey({ args: args2 });
            if (!action.bundles.has(key)) {
              action.bundles.set(key, Promise.resolve().then(() => frappe.call({
                method: "retail.domains.purchase.quick_entry.item_data",
                args: args2
              })).then((result2) => {
                var _a2, _b2;
                const item = (_a2 = result2.message) == null ? void 0 : _a2.item;
                if ((item == null ? void 0 : item.name) === row.item_code)
                  action.items.set(item.name, item);
                return ((_b2 = result2.message) == null ? void 0 : _b2.lookups) || [];
              }, () => []));
            }
          }
          let result;
          try {
            result = trigger.call(this, event, cdt, cdn, ...args);
          } catch (error) {
            finish();
            throw error;
          }
          return Promise.resolve(result).finally(finish);
          function finish() {
            if (--action.active === 0 && frm.__retail_purchase_action === action) {
              delete frm.__retail_purchase_action;
            }
          }
        };
      }
      [...purchaseForms, "Sales Invoice"].forEach((doctype) => frappe.ui.form.on(doctype, { refresh: installPurchaseActionReads }));
      frappe.ui.form.on("Purchase Order", { refresh: installPurchaseGridRefresh });
      for (const doctype of ["Sales Order", "Delivery Note", "Quotation"]) {
        frappe.ui.form.on(doctype, { refresh: installQtyKeepRate });
      }
      window.retail.transaction_items.preparedPurchaseItem = async (frm, itemCode) => {
        const action = frm.__retail_purchase_action;
        if (!action)
          return null;
        await Promise.all(action.bundles.values());
        return action.items.get(itemCode) || null;
      };
      window.retail.transaction_items.purchaseRead = function(frm, request) {
        var _a, _b, _c;
        const prepared = (_a = frm.__retail_active_pi_panel) == null ? void 0 : _a.lookup(request);
        if (prepared)
          return prepared;
        if (!["Purchase Order", "Purchase Receipt", "Purchase Invoice", "Sales Invoice"].includes((_b = frm == null ? void 0 : frm.doc) == null ? void 0 : _b.doctype))
          return frappe.call(request);
        const action = frm.__retail_purchase_action;
        const pending = (action == null ? void 0 : action.reads) || (frm.__retail_purchase_reads || (frm.__retail_purchase_reads = /* @__PURE__ */ new Map()));
        const key = purchaseReadKey(request);
        if (!pending.has(key)) {
          const read = Promise.all([...((_c = action == null ? void 0 : action.bundles) == null ? void 0 : _c.values()) || []]).then((bundles) => {
            const prepared2 = bundles.flat().find((result) => purchaseReadKey(result) === key);
            return prepared2 ? { message: prepared2.message } : frappe.call(request);
          }).then((value) => {
            if (!action)
              pending.delete(key);
            return value;
          }, (error) => {
            pending.delete(key);
            throw error;
          });
          pending.set(key, read);
        }
        return pending.get(key);
      };
      window.retail.transaction_items.preparePanelVat = (frm, setup) => setup && !setup.vat_disabled && Array.isArray(setup.tax_rows) && setup.item_tax_rates ? { key: vatTaxStructureKey(frm), setup } : null;
      window.retail.transaction_items.flushVatTaxRows = async (frm, prepared) => {
        while (frm.__retail_syncing_vat_tax_rows || frm.__retail_running_erpnext_totals) {
          await new Promise((resolve) => setTimeout(resolve, 16));
        }
        clearTimeout(frm.__retail_vat_tax_rows_timer);
        frm.__retail_vat_tax_rows_generation = (frm.__retail_vat_tax_rows_generation || 0) + 1;
        if (frm.__retail_active_pi_panel && ["Purchase Invoice", "Purchase Receipt", "Purchase Order"].includes(frm.doc.doctype) && !frm.doc.custom_trading_vat_disabled && vatTaxStructureKey(frm) === frm.__retail_vat_tax_key) {
          await runErpnextTotals(frm);
          return;
        }
        await syncVatTaxRows(frm, true, prepared);
      };
      function queueVatTaxRowsSync(frm) {
        if (frm == null ? void 0 : frm.__retail_running_erpnext_totals)
          return;
        if (!canSyncVatTaxRows(frm))
          return;
        clearTimeout(frm.__retail_vat_tax_rows_timer);
        const generation = frm.__retail_vat_tax_rows_generation = (frm.__retail_vat_tax_rows_generation || 0) + 1;
        frm.__retail_vat_tax_rows_timer = setTimeout(async () => {
          var _a, _b;
          if (["Purchase Order", "Purchase Receipt", "Purchase Invoice", "Sales Invoice"].includes(frm.doc.doctype)) {
            await frappe.after_ajax();
            if (generation !== frm.__retail_vat_tax_rows_generation)
              return;
            if (frm.__retail_active_pi_panel || ((_a = frm.__retail_purchase_action) == null ? void 0 : _a.active) || ((_b = frm.__quick_receipt) == null ? void 0 : _b.pending)) {
              queueVatTaxRowsSync(frm);
              return;
            }
          }
          await syncVatTaxRows(frm);
        }, 200);
      }
      function canSyncVatTaxRows(frm) {
        var _a;
        return Boolean(
          (frm == null ? void 0 : frm.doc) && liveVatFormDoctypes[frm.doc.doctype] && isEditableDraft(frm) && ((_a = frm.fields_dict) == null ? void 0 : _a.taxes) && Array.isArray(frm.doc.items)
        );
      }
      function isEditableDraft(frm) {
        var _a;
        return cint((_a = frm == null ? void 0 : frm.doc) == null ? void 0 : _a.docstatus) === 0;
      }
      function vatTaxStructureKey(frm) {
        const doc = frm.doc || {};
        const items = (doc.items || []).map((row) => [row.name || "", row.item_code || "", row.item_tax_template || ""].join("")).join("");
        return [
          doc.doctype,
          doc.company || "",
          doc.cost_center || "",
          doc.transaction_type || "",
          doc.custom_trading_vat_disabled ? 1 : 0,
          items
        ].join("");
      }
      async function syncVatTaxRows(frm, force, prepared) {
        var _a, _b;
        if (isCompletedPos(frm))
          return;
        if (!canSyncVatTaxRows(frm) || frm.__retail_syncing_vat_tax_rows)
          return;
        const key = vatTaxStructureKey(frm);
        if (!force && key === frm.__retail_vat_tax_key)
          return;
        frm.__retail_syncing_vat_tax_rows = true;
        try {
          const response = (prepared == null ? void 0 : prepared.key) === key ? { message: prepared.setup } : await frappe.call({
            method: "retail.domains.transactions.vat.get_transaction_vat_tax_rows",
            args: {
              doc: frm.doc
            }
          });
          const setup = normalizeVatTaxSetup(response.message);
          if ((_a = response.message) == null ? void 0 : _a.vat_disabled) {
            const converting = !cint(frm.doc.custom_trading_vat_disabled);
            const accounts = response.message.vat_accounts || [];
            frm.doc.taxes = (frm.doc.taxes || []).filter((row) => !accounts.includes(row.account_head));
            frm.doc.taxes_and_charges = "";
            for (const row of frm.doc.items || []) {
              const values = (_b = response.message.item_values) == null ? void 0 : _b[row.name];
              if (converting && values && flt(row.rate) === flt(values.source_rate)) {
                row.rate = values.rate;
                row.price_list_rate = values.price_list_rate;
                row.discount_amount = values.discount_amount;
              }
              row.item_tax_template = "";
              row.item_tax_rate = "{}";
              row.custom_vat_amount = 0;
              row.custom_rate_including_vat = flt(row.rate);
              row.custom_amount_including_vat = flt(row.qty) * flt(row.rate);
            }
            frm.doc.custom_trading_vat_disabled = 1;
          } else if (frm.doc.doctype === "Sales Invoice") {
            frm.doc.custom_trading_vat_disabled = 0;
          }
          applyItemTaxRates(frm, setup.item_tax_rates);
          replaceManagedVatTaxRows(frm, setup.tax_rows);
          await runErpnextTotals(frm);
          placeVatFieldBeforeGrandTotal(frm);
          if (vatTaxStructureKey(frm) === key)
            frm.__retail_vat_tax_key = key;
        } finally {
          frm.__retail_syncing_vat_tax_rows = false;
        }
      }
      function normalizeVatTaxSetup(message) {
        if (Array.isArray(message)) {
          return { tax_rows: message, item_tax_rates: {} };
        }
        return {
          tax_rows: (message == null ? void 0 : message.tax_rows) || [],
          item_tax_rates: (message == null ? void 0 : message.item_tax_rates) || {}
        };
      }
      function applyItemTaxRates(frm, itemTaxRates) {
        Object.entries(itemTaxRates || {}).forEach(([rowName, itemTaxRate]) => {
          var _a, _b, _c, _d, _e;
          const row = (frm.doc.items || []).find((item) => item.name === rowName);
          if (!row || row.item_tax_rate === void 0)
            return;
          row.item_tax_rate = itemTaxRate || "{}";
          (_e = (_d = (_c = (_b = (_a = frm.fields_dict.items) == null ? void 0 : _a.grid) == null ? void 0 : _b.grid_rows_by_docname) == null ? void 0 : _c[row.name]) == null ? void 0 : _d.refresh_field) == null ? void 0 : _e.call(_d, "item_tax_rate");
        });
      }
      function replaceManagedVatTaxRows(frm, taxRows) {
        const taxLabel = liveVatFormDoctypes[frm.doc.doctype];
        const taxTable = frm.doc.taxes || [];
        const managedRows = taxTable.filter((row) => isManagedVatTaxRow(row, taxLabel));
        if (managedRows.length === taxRows.length && taxRows.every((values, index) => Object.entries(values).every(([field, value]) => {
          if (!frappe.meta.get_docfield(managedRows[index].doctype, field, frm.doc.name))
            return true;
          const current = managedRows[index][field];
          return typeof value === "number" ? Number(current || 0) === value : (current != null ? current : "") === (value != null ? value : "");
        })))
          return;
        managedRows.forEach((row) => frappe.model.clear_doc(row.doctype, row.name));
        frm.doc.taxes = taxTable.filter((row) => !isManagedVatTaxRow(row, taxLabel));
        taxRows.forEach((values) => {
          const row = frm.add_child("taxes");
          Object.assign(row, values);
        });
        refreshTaxTable(frm);
      }
      async function runErpnextTotals(frm) {
        var _a, _b, _c;
        if (isCompletedPos(frm))
          return;
        if (!(frm == null ? void 0 : frm.doc) || frm.__retail_running_erpnext_totals)
          return;
        frm.__retail_running_erpnext_totals = true;
        try {
          if ((_a = frm.cscript) == null ? void 0 : _a.calculate_taxes_and_totals) {
            await frm.cscript.calculate_taxes_and_totals();
          } else {
            frm.refresh_fields();
          }
          placeVatFieldBeforeGrandTotal(frm);
        } finally {
          frm.__retail_running_erpnext_totals = false;
        }
        await ((_c = (_b = window.retail.transaction_items).refreshVatDisplays) == null ? void 0 : _c.call(_b, frm));
      }
      function placeVatFieldBeforeGrandTotal(frm) {
        var _a, _b, _c, _d;
        if (!liveVatFormDoctypes[(_a = frm == null ? void 0 : frm.doc) == null ? void 0 : _a.doctype])
          return;
        const vatField = (_b = frm.fields_dict) == null ? void 0 : _b.total_taxes_and_charges;
        const grandField = (_c = frm.fields_dict) == null ? void 0 : _c.grand_total;
        if (!vatField || !grandField)
          return;
        frm.set_df_property("total_taxes_and_charges", "hidden", 0);
        frm.set_df_property("total_taxes_and_charges", "label", __("VAT"));
        vatField.df.hidden = 0;
        vatField.df.label = __("VAT");
        (_d = vatField.refresh) == null ? void 0 : _d.call(vatField);
        const vatWrapper = $(vatField.wrapper);
        const grandWrapper = $(grandField.wrapper);
        if (!vatWrapper.length || !grandWrapper.length)
          return;
        vatWrapper.removeClass("hide-control").show();
        vatWrapper.insertBefore(grandWrapper);
      }
      function refreshTaxTable(frm) {
        frm.refresh_field("taxes");
      }
      function isManagedVatTaxRow(row, taxLabel) {
        const description = String((row == null ? void 0 : row.description) || "").trim();
        return description.startsWith(`${taxLabel} [`);
      }
      function assignRowAmount(frm, cdt, cdn, row, amount) {
        var _a, _b, _c, _d, _e, _f;
        if (!row || row.amount === amount)
          return;
        row.amount = amount;
        (_f = (_e = (_d = (_c = (_b = (_a = frm.fields_dict) == null ? void 0 : _a.items) == null ? void 0 : _b.grid) == null ? void 0 : _c.grid_rows_by_docname) == null ? void 0 : _d[cdn]) == null ? void 0 : _e.refresh_field) == null ? void 0 : _f.call(_e, "amount");
      }
      async function setRowValues(frm, cdt, cdn, values) {
        var _a, _b, _c, _d;
        const row = (_a = locals[cdt]) == null ? void 0 : _a[cdn];
        const changed = [];
        for (const [fieldname, value] of Object.entries(values)) {
          if (row && row[fieldname] === value)
            continue;
          changed.push(fieldname);
          await frappe.model.set_value(cdt, cdn, fieldname, value);
        }
        const gridRow = (_d = (_c = (_b = frm.fields_dict.items) == null ? void 0 : _b.grid) == null ? void 0 : _c.grid_rows_by_docname) == null ? void 0 : _d[cdn];
        changed.forEach((fieldname) => {
          var _a2;
          return (_a2 = gridRow == null ? void 0 : gridRow.refresh_field) == null ? void 0 : _a2.call(gridRow, fieldname);
        });
      }
      function getExclusiveRateForVat(row, qty) {
        if (hasEnteredValue(row.rate))
          return flt(row.rate);
        if (qty && hasEnteredValue(row.amount) && flt(row.amount))
          return flt(row.amount) / qty;
        if (hasEnteredValue(row.net_rate) && flt(row.net_rate))
          return flt(row.net_rate);
        if (hasEnteredValue(row.price_list_rate) && flt(row.price_list_rate))
          return flt(row.price_list_rate);
        return flt(row.rate);
      }
      function rememberVatRate(frm, row, rate) {
        const known = vatRateMemo(frm);
        known.set(vatRateMemoKey(frm, row), rate);
        if (row == null ? void 0 : row.item_tax_template)
          vatTemplateRates(frm).set(vatTemplateKey(frm, row), rate);
        return rate;
      }
      function vatRateRequest(frm, row, childDoctype) {
        const parentDoc = (frm == null ? void 0 : frm.doc) || {};
        return {
          method: "retail.domains.transactions.vat.get_transaction_item_vat_rate",
          args: {
            item_code: row.item_code,
            child_doctype: childDoctype,
            parent_doctype: parentDoc.doctype,
            transaction_type: parentDoc.transaction_type,
            item_tax_template: row.item_tax_template,
            company: parentDoc.company,
            is_pos: parentDoc.is_pos || 0,
            is_consolidated: parentDoc.is_consolidated || 0,
            return_against: parentDoc.return_against,
            docstatus: parentDoc.docstatus || 0,
            custom_trading_vat_disabled: parentDoc.custom_trading_vat_disabled || 0
          }
        };
      }
      async function fetchOneVatRate(frm, row, childDoctype) {
        var _a;
        const request = vatRateRequest(frm, row, childDoctype);
        const response = await (((_a = frm.__quick_receipt) == null ? void 0 : _a.lookup(request)) || window.retail.transaction_items.purchaseRead(frm, request));
        return rememberVatRate(frm, row, flt(response.message));
      }
      async function flushVatRateBatch(frm) {
        const batch = frm.__retail_vat_rate_batch || [];
        frm.__retail_vat_rate_batch = [];
        if (!batch.length)
          return;
        if (batch.length === 1) {
          const item = batch[0];
          try {
            item.resolve(await fetchOneVatRate(frm, item.row, item.childDoctype));
          } catch (error) {
            item.reject(error);
          }
          return;
        }
        const parentDoc = frm.doc || {};
        try {
          const response = await frappe.call({
            method: "retail.domains.transactions.vat.get_transaction_item_vat_rates",
            type: "POST",
            args: {
              parent_doctype: parentDoc.doctype,
              company: parentDoc.company,
              transaction_type: parentDoc.transaction_type,
              is_pos: parentDoc.is_pos || 0,
              is_consolidated: parentDoc.is_consolidated || 0,
              return_against: parentDoc.return_against,
              docstatus: parentDoc.docstatus || 0,
              custom_trading_vat_disabled: parentDoc.custom_trading_vat_disabled || 0,
              rows: batch.map((item) => ({
                item_code: item.row.item_code,
                child_doctype: item.childDoctype,
                item_tax_template: item.row.item_tax_template || ""
              }))
            }
          });
          const rates = response.message || [];
          batch.forEach((item, index) => item.resolve(rememberVatRate(frm, item.row, flt(rates[index]))));
        } catch (error) {
          batch.forEach((item) => item.reject(error));
        }
      }
      function getVatRate(frm, row, childDoctype) {
        const parentDoc = (frm == null ? void 0 : frm.doc) || {};
        const rowRate = flt(row.tax_rate);
        if (rowRate && parentDoc.doctype !== "Sales Invoice")
          return Promise.resolve(rowRate);
        const known = vatRateMemo(frm);
        const key = vatRateMemoKey(frm, row);
        if (known.has(key))
          return Promise.resolve(known.get(key));
        if (row.item_tax_template) {
          const templateKey = vatTemplateKey(frm, row);
          const templates = vatTemplateRates(frm);
          if (templates.has(templateKey))
            return Promise.resolve(rememberVatRate(frm, row, templates.get(templateKey)));
        }
        const waiting = frm.__retail_vat_rate_wait || (frm.__retail_vat_rate_wait = /* @__PURE__ */ new Map());
        if (waiting.has(key))
          return waiting.get(key);
        let tracked;
        const promise = new Promise((resolve, reject) => {
          const batch = frm.__retail_vat_rate_batch || (frm.__retail_vat_rate_batch = []);
          batch.push({ row, childDoctype, key, resolve, reject });
        });
        tracked = promise.finally(() => {
          var _a;
          if (((_a = frm.__retail_vat_rate_wait) == null ? void 0 : _a.get(key)) === tracked)
            frm.__retail_vat_rate_wait.delete(key);
        });
        waiting.set(key, tracked);
        if (!frm.__retail_vat_rate_flush) {
          frm.__retail_vat_rate_flush = Promise.resolve().then(() => {
            frm.__retail_vat_rate_flush = null;
            return flushVatRateBatch(frm);
          });
        }
        return tracked;
      }
      function taxHandlers() {
        return {
          tax_amount_after_discount_amount(frm) {
            renderTransactionTotals(frm);
          },
          tax_amount(frm) {
            renderTransactionTotals(frm);
          },
          rate(frm) {
            renderTransactionTotals(frm);
          },
          description(frm) {
            renderTransactionTotals(frm);
          }
        };
      }
      function renderTransactionTotals(frm) {
        if (!totalsFormDoctypes[frm.doctype])
          return;
        const field = frm.fields_dict.custom_retail_totals_summary;
        if (!field)
          return;
        applyTotalsLayout(field);
        const currency = frm.doc.currency;
        const subtotal = getSubtotal(frm);
        const tax = getTaxAmount(frm);
        const inclusiveTotal = getInclusiveTotal(frm);
        const total = hasEnteredValue(inclusiveTotal) ? inclusiveTotal : hasEnteredValue(frm.doc.grand_total) ? flt(frm.doc.grand_total) : subtotal + tax;
        field.$wrapper.html(`
			<style>
				.retail-transaction-totals {
					border-top: 1px solid var(--border-color);
					margin-top: 8px;
					max-width: 100%;
				}
				.retail-transaction-totals-section > .section-body {
					align-items: flex-start;
					display: flex;
				}
				.retail-transaction-totals-section > .section-body > .retail-transaction-spacer-column {
					display: none !important;
				}
				.retail-transaction-totals-section > .section-body > .retail-transaction-quantity-column {
					flex: 0 0 32% !important;
					max-width: 32% !important;
				}
				.retail-transaction-totals-section > .section-body > .retail-transaction-totals-column {
					flex: 0 0 50% !important;
					margin-left: auto;
					max-width: 50% !important;
				}
				@media (max-width: 767.98px) {
					.retail-transaction-totals-section > .section-body {
						display: block;
					}
					.retail-transaction-totals-section > .section-body > .retail-transaction-quantity-column,
					.retail-transaction-totals-section > .section-body > .retail-transaction-totals-column {
						flex: 0 0 100% !important;
						max-width: 100% !important;
					}
				}
				.retail-transaction-total-row {
					align-items: center;
					border-bottom: 1px solid var(--border-color);
					display: grid;
					grid-template-columns: minmax(0, 1fr) auto;
					gap: 16px;
					min-height: 42px;
					padding: 8px 4px;
				}
				.retail-transaction-total-row.total {
					background: var(--subtle-fg);
					font-weight: 700;
					padding-left: 8px;
					padding-right: 8px;
				}
				.retail-transaction-total-label {
					color: var(--text-muted);
					overflow-wrap: anywhere;
				}
				.retail-transaction-total-row.total .retail-transaction-total-label,
				.retail-transaction-total-row.total .retail-transaction-total-value {
					color: var(--primary);
				}
				.retail-transaction-total-value {
					font-variant-numeric: tabular-nums;
					text-align: right;
				}
			</style>
			<div class="retail-transaction-totals">
				${getTotalRow(__("Sub Total"), subtotal, currency)}
				${getTotalRow(getTaxLabel(frm), tax, currency)}
				${getTotalRow(__("Total ({0})", [currency || ""]), total, currency, true)}
			</div>
		`);
      }
      function applyTotalsLayout(field) {
        const section = field.$wrapper.closest(".form-section");
        if (!(section == null ? void 0 : section.length))
          return;
        const columns = section.children(".section-body").children(".form-column");
        const totalsColumn = field.$wrapper.closest(".form-column");
        const quantityColumn = columns.filter((_, column) => $(column).find('[data-fieldname="total_qty"]').length).first();
        section.addClass("retail-transaction-totals-section");
        columns.removeClass(
          "retail-transaction-quantity-column retail-transaction-totals-column retail-transaction-spacer-column"
        );
        quantityColumn.addClass("retail-transaction-quantity-column");
        totalsColumn.addClass("retail-transaction-totals-column");
        columns.not(quantityColumn).not(totalsColumn).addClass("retail-transaction-spacer-column");
      }
      function getTotalRow(label, value, currency, isTotal) {
        return `
			<div class="retail-transaction-total-row ${isTotal ? "total" : ""}">
				<div class="retail-transaction-total-label">${escapeHtml(label)}</div>
				<div class="retail-transaction-total-value">${format_currency(value, currency)}</div>
			</div>
		`;
      }
      function getSubtotal(frm) {
        const items = frm.doc.items || [];
        const itemSubtotal = items.reduce((total, row) => total + getExclusiveAmount(row), 0);
        if (items.length)
          return flt(itemSubtotal);
        return flt(itemSubtotal || frm.doc.net_total || frm.doc.total || frm.doc.base_net_total || frm.doc.base_total);
      }
      function getTaxAmount(frm) {
        const items = frm.doc.items || [];
        const hasInclusiveAmount = items.some((row) => hasEnteredValue(getInclusiveAmount(row)));
        const itemTax = items.reduce((total, row) => {
          const inclusiveAmount = getInclusiveAmount(row);
          if (!hasEnteredValue(inclusiveAmount))
            return total;
          return total + (inclusiveAmount - getExclusiveAmount(row));
        }, 0);
        if (hasInclusiveAmount)
          return flt(itemTax);
        const rowTax = (frm.doc.taxes || []).reduce((total, row) => {
          var _a;
          const amount = (_a = row.tax_amount_after_discount_amount) != null ? _a : row.tax_amount;
          return total + flt(amount);
        }, 0);
        if (rowTax)
          return rowTax;
        return flt(frm.doc.total_taxes_and_charges);
      }
      function getInclusiveTotal(frm) {
        const items = frm.doc.items || [];
        if (!items.some((row) => hasEnteredValue(getInclusiveAmount(row))))
          return null;
        return flt(items.reduce((total, row) => total + flt(getInclusiveAmount(row)), 0));
      }
      function getInclusiveAmount(row) {
        const exclusiveAmount = getExclusiveAmount(row);
        const inclusiveRate = flt(row.custom_rate_including_vat);
        if (hasEnteredValue(row.custom_rate_including_vat) && (inclusiveRate || !exclusiveAmount)) {
          return flt(row.qty) * inclusiveRate;
        }
        const inclusiveAmount = flt(row.custom_amount_including_vat);
        if (hasEnteredValue(row.custom_amount_including_vat) && (inclusiveAmount || !exclusiveAmount)) {
          return inclusiveAmount;
        }
        return null;
      }
      function getExclusiveAmount(row) {
        if (hasEnteredValue(row.rate))
          return flt(row.qty) * flt(row.rate);
        return flt(row.amount);
      }
      function getTaxLabel(frm) {
        const template = frm.doc.taxes_and_charges;
        if (template)
          return __("{0} [{1}]", [totalsFormDoctypes[frm.doctype], template]);
        const taxRows = frm.doc.taxes || [];
        const rates = [...new Set(taxRows.map((row) => flt(row.rate)).filter((rate) => rate))];
        if (rates.length === 1)
          return __("{0} [{1}%]", [totalsFormDoctypes[frm.doctype], rates[0]]);
        const description = taxRows.map((row) => row.description).filter(Boolean)[0];
        if (!description)
          return __(totalsFormDoctypes[frm.doctype]);
        if (description.startsWith(`${totalsFormDoctypes[frm.doctype]} [`))
          return __(description);
        return __("{0} [{1}]", [totalsFormDoctypes[frm.doctype], description]);
      }
      function hasEnteredValue(value) {
        return value !== void 0 && value !== null && value !== "";
      }
      function escapeHtml(value) {
        var _a;
        if ((_a = frappe.utils) == null ? void 0 : _a.escape_html)
          return frappe.utils.escape_html(String(value || ""));
        return String(value || "").replace(/[&<>"']/g, (char) => ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;"
        })[char]);
      }
    }
    boot();
  })();

  // ../retail/retail/public/js/forms/batch_quick_entry.js
  (() => {
    frappe.ui.form.BatchQuickEntryForm = class extends frappe.ui.form.QuickEntryForm {
      set_meta_and_mandatory_fields() {
        super.set_meta_and_mandatory_fields();
        for (const fieldname of ["stock_uom"]) {
          const df = this.meta.fields.find((field) => field.fieldname === fieldname);
          if ((df == null ? void 0 : df.allow_in_quick_entry) && !this.mandatory.some((field) => field.fieldname === fieldname)) {
            this.mandatory.push(__spreadProps(__spreadValues({}, df), { read_only: 1 }));
          }
        }
      }
      render_dialog() {
        super.render_dialog();
        const item = this.dialog.fields_dict.item;
        if (!item)
          return;
        const onchange = item.df.onchange;
        item.df.onchange = (...args) => {
          onchange == null ? void 0 : onchange.apply(item, args);
          return this.update_item_defaults();
        };
        this.update_item_defaults();
      }
      async update_item_defaults() {
        const item = this.dialog.get_value("item");
        const generation = this.__item_generation = (this.__item_generation || 0) + 1;
        for (const field of ["stock_uom"]) {
          if (this.dialog.fields_dict[field])
            await this.dialog.set_value(field, null);
        }
        if (!item)
          return;
        const result = await frappe.call({
          method: "retail.batch_quick_entry.get_item_defaults",
          args: { item }
        });
        if (generation !== this.__item_generation || this.dialog.get_value("item") !== item)
          return;
        for (const [field, value] of Object.entries(result.message || {})) {
          if (this.dialog.fields_dict[field])
            await this.dialog.set_value(field, value);
        }
      }
    };
  })();

  // ../retail/retail/public/js/forms/retail_quick_entry.js
  (() => {
    frappe.ui.form.RetailQuickEntryForm = class extends frappe.ui.form.QuickEntryForm {
      render_dialog() {
        super.render_dialog();
        this.empty_values = this.entry_values();
        this.calling_link = frappe._from_link;
        for (const field of Object.values(this.dialog.fields_dict)) {
          if (field.df.fieldtype === "Link")
            field.new_doc = () => this.create_linked_value(field);
        }
        this.dialog.get_primary_btn = () => this.dialog.standard_actions.find(".btn-modal-primary");
        $("<button>", {
          type: "button",
          class: "btn btn-primary btn-sm retail-save-new",
          text: __("Save+New")
        }).on("click", () => this.save_and_new()).insertBefore(this.dialog.get_primary_btn());
        this.dialog.$wrapper[0].addEventListener(
          "keydown",
          (event) => this.handle_key(event),
          true
        );
      }
      create_linked_value(field) {
        const calling_link = frappe._from_link;
        frappe._from_link = null;
        frappe.route_options = { name_field: field.get_label_value() };
        return frappe.ui.form.make_quick_entry(
          field.get_options(),
          async (saved) => {
            var _a;
            await field.set_value(saved.name);
            if ((_a = frappe.quick_entry) == null ? void 0 : _a.saving_and_new)
              return;
            frappe.quick_entry = this;
            frappe._from_link = calling_link;
          },
          (dialog) => {
            dialog.$wrapper.one("hidden.bs.modal", () => {
              var _a;
              frappe.quick_entry = this;
              frappe._from_link = calling_link;
              (_a = field.$input) == null ? void 0 : _a.focus();
            });
            dialog.onhide = () => {
              frappe.quick_entry = this;
              setTimeout(() => {
                frappe._from_link = calling_link;
              }, 0);
            };
          },
          null,
          true
        );
      }
      keyboard_fields() {
        return Object.values(this.dialog.fields_dict).filter((field) => {
          var _a;
          const input = (_a = field.$input) == null ? void 0 : _a[0];
          return input && $(input).is(":visible") && !input.disabled && !input.readOnly && !field.df.read_only;
        });
      }
      focus_first_field() {
        var _a, _b;
        (_b = (_a = this.keyboard_fields()[0]) == null ? void 0 : _a.$input) == null ? void 0 : _b.focus();
      }
      entry_values() {
        const values = __spreadValues({}, this.dialog.get_values(true));
        delete values.custom_barcode;
        return JSON.stringify(values);
      }
      async commit_field(field) {
        if (field == null ? void 0 : field.get_input_value)
          await field.set_value(field.get_input_value());
      }
      async move_field(field, key, backwards = false) {
        var _a, _b, _c, _d;
        await this.commit_field(field);
        if (window.cur_dialog && window.cur_dialog !== this.dialog)
          return;
        const fields = this.keyboard_fields();
        const index = fields.indexOf(field);
        if (index < 0)
          return;
        let target;
        if (key !== "Enter") {
          const horizontal = ["ArrowLeft", "ArrowRight"].includes(key);
          const sign = ["ArrowLeft", "ArrowUp"].includes(key) ? -1 : 1;
          const center = (f) => {
            var _a2, _b2;
            const r = f.$input[0].getBoundingClientRect();
            const column = ((_b2 = (_a2 = f.$wrapper) == null ? void 0 : _a2[0]) == null ? void 0 : _b2.getBoundingClientRect()) || r;
            return { x: column.left + column.width / 2, y: r.top + r.height / 2 };
          };
          const from = center(field);
          const axis = horizontal ? "x" : "y", cross = horizontal ? "y" : "x";
          target = (_a = fields.filter((f) => f !== field).map((f) => {
            const to = center(f), distance = (to[axis] - from[axis]) * sign;
            return {
              field: f,
              distance,
              score: distance + Math.abs(to[cross] - from[cross]) * 4
            };
          }).filter((f) => f.distance > 8).sort((a, b) => a.score - b.score)[0]) == null ? void 0 : _a.field;
          if (!target && horizontal)
            target = fields[index + sign];
        } else
          target = fields[index + (backwards ? -1 : 1)];
        (_b = field.awesomplete) == null ? void 0 : _b.close();
        if (target) {
          target.$input[0].focus();
          (_d = (_c = target.$input[0]).select) == null ? void 0 : _d.call(_c);
        } else if (key === "Enter" && !backwards)
          this.dialog.get_primary_btn().focus();
      }
      handle_key(event) {
        var _a, _b, _c;
        if (event.isComposing)
          return;
        const field = this.keyboard_fields().find((f) => f.$input[0] === event.target);
        if ((event.ctrlKey || event.metaKey) && ["s", "enter"].includes(event.key.toLowerCase())) {
          event.preventDefault();
          event.stopImmediatePropagation();
          if (this.dialog.working || this.keyboard_busy)
            return;
          this.keyboard_busy = true;
          this.commit_field(field).then(() => event.shiftKey && event.key.toLowerCase() === "s" ? this.save_and_new() : this.save_and_close()).finally(() => {
            this.keyboard_busy = false;
          });
          return;
        }
        if (this.dialog.working)
          return;
        if (event.key === "Tab" && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey && ((_a = field == null ? void 0 : field.df) == null ? void 0 : _a.fieldtype) === "Link" && !field.df.only_select && frappe.model.can_create(field.get_options())) {
          event.preventDefault();
          event.stopImmediatePropagation();
          (_b = field.awesomplete) == null ? void 0 : _b.close();
          if (!this.creating_link) {
            this.creating_link = true;
            Promise.resolve(field.new_doc()).finally(() => {
              this.creating_link = false;
            });
          }
          return;
        }
        if (!field || event.ctrlKey || event.metaKey || event.altKey || !["Enter", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key))
          return;
        if (event.shiftKey && field.$input[0].tagName === "TEXTAREA")
          return;
        if (((_c = field.awesomplete) == null ? void 0 : _c.opened) && ["ArrowUp", "ArrowDown", "Enter"].includes(event.key)) {
          if (event.key === "Enter")
            setTimeout(() => this.move_field(field, "Enter", event.shiftKey), 0);
          return;
        }
        event.preventDefault();
        event.stopImmediatePropagation();
        this.move_field(field, event.key, event.shiftKey);
      }
      async save_and_close() {
        const name_field = {
          Item: "item_name",
          "Item Group": "item_group_name",
          Brand: "brand"
        }[this.doctype];
        if (!this.dialog.working && name_field && !this.dialog.get_value(name_field) && this.entry_values() === this.empty_values) {
          this.dialog.hide();
          frappe.model.clear_doc(this.doctype, this.dialog.doc.name);
          return;
        }
        return this.save_and_new(true);
      }
      async save_and_new(close_after_save = false) {
        var _a, _b, _c, _d;
        const dialog = this.dialog;
        if (dialog.working || !dialog.get_values())
          return;
        let ready_for_next = false;
        dialog.working = true;
        this.saving_and_new = !close_after_save;
        dialog.set_message(__("Saving..."));
        try {
          this.update_doc();
          const { message: saved } = await frappe.call({
            method: "frappe.client.save",
            args: { doc: dialog.doc },
            freeze: true
          });
          if (!(saved == null ? void 0 : saved.name))
            return;
          frappe.model.clear_doc(this.doctype, dialog.doc.name);
          frappe.model.sync(saved);
          if (this.calling_link) {
            frappe._from_link = this.calling_link;
            frappe.ui.form.update_calling_link(saved);
          } else if (this.after_insert)
            await this.after_insert(saved);
          if (((_a = window.cur_list) == null ? void 0 : _a.doctype) === this.doctype)
            await cur_list.refresh();
          if (close_after_save) {
            this.doc = dialog.doc = saved;
            dialog.hide();
            frappe.show_alert({
              message: __("{0} saved", [saved.name]),
              indicator: "green"
            });
            return;
          }
          this.resetting = true;
          this.doc = frappe.model.get_new_doc(this.doctype, null, null, true);
          dialog.doc = this.doc;
          this.barcode_generation = (this.barcode_generation || 0) + 1;
          for (const field of Object.values(dialog.fields_dict)) {
            if (frappe.model.no_value_type.includes(field.df.fieldtype))
              continue;
            field.docname = this.doc.name;
            await dialog.set_value(
              field.df.fieldname,
              (_b = this.doc[field.df.fieldname]) != null ? _b : null
            );
          }
          this.resetting = false;
          dialog.refresh_dependency();
          await ((_c = this.apply_company_vat_defaults) == null ? void 0 : _c.call(this));
          await ((_d = this.generate_barcode) == null ? void 0 : _d.call(this));
          this.empty_values = this.entry_values();
          ready_for_next = true;
          frappe.show_alert({ message: __("{0} saved", [saved.name]), indicator: "green" });
        } finally {
          this.resetting = false;
          this.saving_and_new = false;
          dialog.working = false;
          dialog.clear_message();
          if (ready_for_next)
            this.focus_first_field();
        }
      }
    };
    for (const name of ["ItemGroup", "Brand"]) {
      frappe.ui.form[name + "QuickEntryForm"] = class extends frappe.ui.form.RetailQuickEntryForm {
      };
    }
  })();

  // ../retail/retail/public/js/forms/item_quick_entry.js
  (() => {
    frappe.ui.form.ItemQuickEntryForm = class extends frappe.ui.form.RetailQuickEntryForm {
      set_meta_and_mandatory_fields() {
        super.set_meta_and_mandatory_fields();
        const fields = this.mandatory.map((df) => __spreadValues({}, df));
        const midpoint = Math.ceil(fields.length / 2);
        this.mandatory = [
          { fieldtype: "Section Break", fieldname: "retail_item_details" },
          ...fields.slice(0, midpoint),
          { fieldtype: "Column Break", fieldname: "retail_item_column" },
          ...fields.slice(midpoint)
        ];
      }
      render_dialog() {
        super.render_dialog();
        this.dialog.$wrapper.find(".modal-dialog").css({
          width: "960px",
          "max-width": "calc(100vw - 32px)"
        });
        this.align_rate_checkboxes();
        const scale = this.dialog.fields_dict.custom_scale_item;
        if (scale) {
          const onchange = scale.df.onchange;
          scale.df.onchange = (...args) => {
            if (this.resetting)
              return;
            onchange == null ? void 0 : onchange.apply(scale, args);
            return this.generate_barcode(true);
          };
        }
        this.vat_defaults_ready = this.apply_company_vat_defaults();
        this.barcode_settings_ready = this.setup_barcode_settings();
      }
      align_rate_checkboxes() {
        for (const [rateName, checkName] of [
          ["custom_purchase_rate_entry", "custom_purchase_rate_includes_vat"],
          ["custom_sales_rate_entry", "custom_sales_rate_includes_vat"]
        ]) {
          const rate = this.dialog.fields_dict[rateName];
          const check = this.dialog.fields_dict[checkName];
          if (!rate || !check)
            continue;
          const heading = rate.$wrapper.find(".clearfix").first();
          if (!heading.length)
            continue;
          heading.css({ display: "flex", "align-items": "center", "justify-content": "space-between", gap: "8px", "flex-wrap": "wrap" });
          check.$wrapper.appendTo(heading).css({ "margin-bottom": 0 });
          check.$wrapper.find(".checkbox, label").css({ "margin-top": 0, "margin-bottom": 0 });
        }
      }
      async insert() {
        await this.vat_defaults_ready;
        return super.insert();
      }
      async save_and_new(close_after_save = false) {
        await this.vat_defaults_ready;
        return super.save_and_new(close_after_save);
      }
      async apply_company_vat_defaults() {
        const dialog = this.dialog;
        if (!dialog.doc.__islocal || dialog.doc.__retail_vat_defaults_applied)
          return;
        dialog.doc.__retail_vat_defaults_applied = true;
        const before = Object.fromEntries(["custom_tax", "custom_purchase_tax_template", "custom_purchase_rate_includes_vat", "custom_sales_rate_includes_vat"].map((field) => [field, dialog.fields_dict[field] ? dialog.get_value(field) : dialog.doc[field]]));
        const { message } = await frappe.call({ method: "retail.domains.item.vat_pricing.get_company_item_vat_defaults" });
        for (const [field, value] of Object.entries(message || {})) {
          const current = dialog.fields_dict[field] ? dialog.get_value(field) : dialog.doc[field];
          if ((field.endsWith("_includes_vat") || !before[field]) && current === before[field]) {
            if (dialog.fields_dict[field])
              await dialog.set_value(field, value);
            else
              dialog.doc[field] = value;
          }
        }
      }
      async setup_barcode_settings() {
        const { message } = await frappe.call({ method: "retail.retail_app.doctype.retail_settings.retail_settings.get_barcode_settings" });
        this.barcode_settings = message;
        const field = this.dialog.fields_dict.custom_barcode;
        field == null ? void 0 : field.$wrapper.find(".retail-generate-barcode").remove();
        if (!message.auto_generate_barcode && field) {
          $("<button type='button' class='btn btn-xs retail-generate-barcode'></button>").text(__("Generate Barcode")).appendTo(field.$wrapper.find(".control-label").first().parent()).on("click", async function() {
            $(this).prop("disabled", true);
            try {
              await field._retail_generate();
            } finally {
              $(this).prop("disabled", false);
            }
          });
          field._retail_generate = () => this.generate_barcode(false, true);
        }
        return this.generate_barcode(false, false, true);
      }
      async generate_barcode(force = false, manual = false, ready = false) {
        var _a;
        if (!ready)
          await this.barcode_settings_ready;
        const dialog = this.dialog;
        if (!dialog.fields_dict.custom_barcode)
          return;
        this.set_scale_barcode_input_limit();
        const generation = this.barcode_generation = (this.barcode_generation || 0) + 1;
        const previous = dialog.get_value("custom_barcode");
        if (!force && previous)
          return;
        const scale = Number(dialog.get_value("custom_scale_item")) === 1;
        if (dialog.fields_dict.custom_scale_barcode_type) {
          await dialog.set_value(
            "custom_scale_barcode_type",
            scale ? dialog.get_value("custom_scale_barcode_type") || "Weight+TotPrice" : ""
          );
        }
        if (!manual && !((_a = this.barcode_settings) == null ? void 0 : _a.auto_generate_barcode)) {
          if (force && previous && [dialog.doc.__retail_scale_barcode_preview, dialog.doc.__retail_normal_barcode_preview].includes(previous)) {
            await dialog.set_value("custom_barcode", "");
            dialog.doc.__retail_scale_barcode_preview = null;
            dialog.doc.__retail_normal_barcode_preview = null;
          }
          return;
        }
        const { message } = await frappe.call({
          method: "retail.api.scale_item_api.preview_scale_barcode",
          args: { scale_item: scale ? 1 : 0 }
        });
        if (generation !== this.barcode_generation || Number(dialog.get_value("custom_scale_item")) === 1 !== scale || dialog.get_value("custom_barcode") !== previous)
          return;
        dialog.doc.__retail_scale_barcode_preview = scale ? message : null;
        dialog.doc.__retail_normal_barcode_preview = scale ? null : message;
        await dialog.set_value("custom_barcode", message);
      }
      set_scale_barcode_input_limit() {
        var _a;
        const input = (_a = this.dialog.fields_dict.custom_barcode) == null ? void 0 : _a.$input;
        if (!input)
          return;
        input.off("input.retailScaleBarcode");
        if (Number(this.dialog.get_value("custom_scale_item")) === 1) {
          input.attr({ maxlength: 7, inputmode: "numeric" });
          input.on("input.retailScaleBarcode", function() {
            const value = this.value.replace(/[^0-9]/g, "").slice(0, 7);
            if (this.value !== value)
              this.value = value;
          });
        } else {
          input.removeAttr("maxlength inputmode");
        }
      }
    };
  })();

  // ../retail/retail/public/js/form_shortcuts.js
  (() => {
    retail.keyboard.bind_dialog = (dialog) => {
      if (dialog.__retail_navigation)
        return;
      dialog.__retail_navigation = true;
      const shared = frappe.ui.form.RetailQuickEntryForm.prototype;
      const navigation = {
        dialog,
        commit_field: shared.commit_field,
        keyboard_fields() {
          var _a, _b;
          const controls = Object.values(dialog.fields_dict);
          for (const field of Object.values(dialog.fields_dict)) {
            for (const row of ((_a = field.grid) == null ? void 0 : _a.grid_rows) || []) {
              controls.push(...Object.values(row.on_grid_fields_dict || {}));
              controls.push(...Object.values(((_b = row.grid_form) == null ? void 0 : _b.fields_dict) || {}));
            }
          }
          return shared.keyboard_fields.call({ dialog: { fields_dict: controls } });
        }
      };
      dialog.$wrapper[0].addEventListener("keydown", (event) => {
        var _a;
        if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey || dialog.working || window.cur_dialog !== dialog || event.target.matches("textarea,button,a,[contenteditable=true]") || !["Enter", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key))
          return;
        const field = navigation.keyboard_fields().find((f) => f.$input[0] === event.target);
        if (!field || event.shiftKey && event.key !== "Enter")
          return;
        if (((_a = field.awesomplete) == null ? void 0 : _a.opened) && ["ArrowUp", "ArrowDown", "Enter"].includes(event.key))
          return;
        if ($(".datepicker.active:visible").length)
          return;
        event.preventDefault();
        event.stopImmediatePropagation();
        if (event.repeat)
          return;
        shared.move_field.call(navigation, field, event.key, event.shiftKey).catch(console.error);
      }, true);
    };
    const Base = frappe.ui.form.QuickEntryForm.prototype;
    const render = Base.render_dialog;
    Base.render_dialog = function(...args) {
      const result = render.apply(this, args);
      if (this instanceof frappe.ui.form.RetailQuickEntryForm)
        return result;
      const shared = frappe.ui.form.RetailQuickEntryForm.prototype;
      for (const name of ["keyboard_fields", "commit_field", "move_field"])
        if (!this[name])
          this[name] = shared[name];
      this.dialog.$wrapper[0].addEventListener("keydown", (event) => {
        var _a;
        if (event.isComposing || window.cur_dialog !== this.dialog)
          return;
        const field = this.keyboard_fields().find((f) => f.$input[0] === event.target);
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
          event.preventDefault();
          event.stopImmediatePropagation();
          if (this.dialog.working || this.__shortcut_busy)
            return;
          this.__shortcut_busy = true;
          Promise.resolve(this.commit_field(field)).then(() => {
            if (!this.dialog.get_values())
              return;
            if (this.dialog.get_primary_btn().text().trim() !== __("Save"))
              return;
            if (!event.shiftKey) {
              this.dialog.get_primary_btn().trigger("click");
              return;
            }
            const open = this.open_form_if_not_list;
            this.open_form_if_not_list = () => {
            };
            this.dialog.working = true;
            return Promise.resolve(this.insert()).then((doc) => {
              if ((doc == null ? void 0 : doc.name) && !doc.__islocal)
                return frappe.ui.form.make_quick_entry(this.doctype, this.after_insert, this.init_callback, null, this.force);
            }).finally(() => {
              this.open_form_if_not_list = open;
            });
          }).finally(() => {
            this.__shortcut_busy = false;
          });
          return;
        }
        if (!field || event.ctrlKey || event.metaKey || event.altKey || !["Enter", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key) || event.target.matches("textarea,select") || ((_a = field.awesomplete) == null ? void 0 : _a.opened))
          return;
        event.preventDefault();
        event.stopImmediatePropagation();
        this.move_field(field, event.key, event.shiftKey);
      }, true);
      return result;
    };
    document.addEventListener("keydown", (event) => {
      var _a;
      if (event.isComposing || event.repeat)
        return;
      const saveNew = (event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === "s";
      const addRow = event.altKey && !event.ctrlKey && !event.metaKey && event.key === "Enter";
      if (!saveNew && !addRow)
        return;
      const dialog = window.cur_dialog;
      const frm = window.cur_frm;
      if (saveNew && dialog)
        return;
      if (!dialog && (!frm || frappe.get_route()[0] !== "Form"))
        return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (addRow) {
        const fields = (dialog == null ? void 0 : dialog.fields_dict) || frm.fields_dict;
        const grids = Object.values(fields).map((f) => f.grid).filter((g) => g && !g.df.read_only && !g.df.cannot_add_rows && $(g.wrapper).is(":visible"));
        const grid = grids.find((g) => g.wrapper[0].contains(event.target)) || grids.find((g) => g.df.fieldname === "items") || grids[0];
        if (grid == null ? void 0 : grid.is_editable())
          grid.add_new_row(null, null, true, null, true);
        return;
      }
      if (frm.doc.docstatus !== 0 || frm.__shortcut_saving || !((_a = frm.perm) == null ? void 0 : _a.some((p) => p.write || frm.is_new() && p.create)))
        return;
      frm.__shortcut_saving = true;
      Promise.resolve().then(() => {
        var _a2;
        (_a2 = document.activeElement) == null ? void 0 : _a2.blur();
        return frm.save();
      }).then(() => {
        if (!frm.is_dirty() && !frm.is_new())
          return frappe.new_doc(frm.doctype);
      }).finally(() => {
        frm.__shortcut_saving = false;
      });
    }, true);
  })();

  // ../retail/retail/public/js/scale_sales.js
  (() => {
    frappe.provide("retail.scale_sales");
    const sales = /* @__PURE__ */ new Set(["Sales Invoice", "Sales Order", "Delivery Note", "Quotation", "POS Invoice"]);
    function preparePrecision(frm) {
      const child = frm.fields_dict.items.grid.doctype;
      for (const field of ["qty", "rate", "price_list_rate"]) {
        const df = frappe.meta.get_docfield(child, field, frm.doc.name);
        if (df)
          df.precision = 9;
      }
    }
    async function finishItemLookups() {
      do {
        await frappe.after_ajax();
        await new Promise((resolve) => setTimeout(resolve, 0));
      } while (frappe.request.ajax_count);
    }
    retail.scale_sales.apply = async function(frm, row, label) {
      if (frm.doc.docstatus !== 0)
        frappe.throw(__("Scale labels can only be applied to draft sales."));
      await finishItemLookups();
      preparePrecision(frm);
      let qty = label.scale_qty;
      let vatFactor = 1;
      if (label.scale_rate != null || label.scale_amount != null) {
        const { message: vatRate } = await frappe.call({
          method: "retail.domains.transactions.vat.get_transaction_item_vat_rate",
          args: {
            item_code: row.item_code,
            child_doctype: row.doctype,
            parent_doctype: frm.doc.doctype,
            transaction_type: frm.doc.transaction_type,
            item_tax_template: row.item_tax_template,
            company: frm.doc.company,
            is_pos: frm.doc.is_pos || 0,
            is_consolidated: frm.doc.is_consolidated || 0,
            return_against: frm.doc.return_against,
            docstatus: frm.doc.docstatus,
            custom_trading_vat_disabled: frm.doc.custom_trading_vat_disabled || 0
          }
        });
        vatFactor += flt(vatRate) / 100;
      }
      let rate = label.scale_rate == null ? flt(row.rate) : label.scale_rate / vatFactor;
      const amount = label.scale_amount == null ? null : label.scale_amount / vatFactor;
      if (qty == null) {
        qty = rate ? amount / rate : 1;
        if (!rate)
          rate = amount;
      } else if (amount != null) {
        rate = amount / qty;
      } else if (!rate && label.scale_rate == null) {
        rate = await new Promise((resolve, reject) => {
          const dialog = frappe.prompt({
            fieldname: "rate",
            label: __("Selling Rate"),
            fieldtype: "Currency",
            reqd: 1
          }, (values) => {
            if (flt(values.rate) <= 0) {
              reject(new Error(__("Enter a positive selling rate.")));
              return;
            }
            resolve(flt(values.rate));
          }, __("Enter New Price"));
          dialog.$wrapper.on("hidden.bs.modal", () => reject(new Error(__("Scale sale cancelled."))));
        });
      }
      await frappe.model.set_value(row.doctype, row.name, "qty", frm.doc.is_return ? -qty : qty);
      await finishItemLookups();
      await frappe.model.set_value(row.doctype, row.name, {
        price_list_rate: rate,
        discount_percentage: 0,
        discount_amount: 0,
        margin_type: "",
        margin_rate_or_amount: 0,
        rate_with_margin: 0,
        rate,
        amount: (frm.doc.is_return ? -qty : qty) * rate
      });
      row.barcode = label.barcode;
      await frm.cscript.calculate_taxes_and_totals();
      frm.refresh_field("items");
    };
    function install() {
      var _a, _b, _c;
      const prototype = (_c = (_b = (_a = window.erpnext) == null ? void 0 : _a.utils) == null ? void 0 : _b.BarcodeScanner) == null ? void 0 : _c.prototype;
      if (!prototype || prototype.__retail_scale_sales)
        return;
      prototype.__retail_scale_sales = true;
      const scan = prototype.scan_api_call;
      prototype.scan_api_call = function(input, callback) {
        if (!sales.has(this.frm.doc.doctype) || ![
          "erpnext.stock.utils.scan_barcode",
          "retail.domains.item.packing_scan.scan_barcode"
        ].includes(this.scan_api)) {
          return scan.call(this, input, callback);
        }
        return frappe.call({
          method: "retail.domains.item.packing_scan.scan_barcode",
          args: { search_value: input, ctx: {
            set_warehouse: this.frm.doc.set_warehouse,
            company: this.frm.doc.company
          } }
        }).then(callback);
      };
      const update = prototype.update_table;
      prototype.update_table = async function(data) {
        if (!sales.has(this.frm.doc.doctype) || !data.scale_barcode_type)
          return update.call(this, data);
        if (this.frm.doc.docstatus !== 0 || this.dont_allow_new_row) {
          frappe.throw(__("Add scale labels to an editable sales document."));
        }
        const grid = this.frm.fields_dict[this.items_table_name].grid;
        const row = (this.frm.doc[this.items_table_name] || []).find((item) => !item.item_code) || frappe.model.add_child(this.frm.doc, grid.doctype, this.items_table_name);
        await this.frm.script_manager.trigger(`${this.items_table_name}_add`, row.doctype, row.name);
        await this.set_warehouse(row);
        await frappe.model.set_value(row.doctype, row.name, "item_code", data.item_code);
        await frappe.model.set_value(row.doctype, row.name, "uom", data.uom);
        await retail.scale_sales.apply(this.frm, row, data);
        this.clean_up();
        return row;
      };
    }
    install();
    $(document).on("startup", install);
    for (const doctype of sales)
      frappe.ui.form.on(doctype, { setup: install, async refresh(frm) {
        install();
        if (frm.doc.docstatus !== 0 || frm.__retail_scale_precision)
          return;
        const barcodes = (frm.doc.items || []).map((row) => row.barcode || "").filter((barcode) => /^\d{13}$|^\d{18}$/.test(barcode));
        if (!barcodes.length)
          return;
        const { message } = await frappe.call({
          method: "retail.domains.item.scale_sales.scale_prefixes_in_use",
          args: { barcodes },
          no_spinner: true
        });
        if (!message || frm.doc.docstatus !== 0)
          return;
        frm.__retail_scale_precision = true;
        preparePrecision(frm);
      } });
  })();

  // ../retail/retail/public/js/zebra_label_loader.js
  (function() {
    frappe.provide("retail.zebra");
    let loading;
    async function openBulkPrintDialog(opts) {
      loading || (loading = frappe.require("retail_labels.bundle.js"));
      await loading;
      if (retail.zebra.open_bulk_print_dialog === openBulkPrintDialog) {
        loading = null;
        throw new Error("Unable to load label printing. Please try again.");
      }
      return retail.zebra.open_bulk_print_dialog(opts);
    }
    retail.zebra.open_bulk_print_dialog = openBulkPrintDialog;
  })();

  // ../retail/retail/public/js/brand_theme_switcher.js
  (function() {
    const STORAGE_KEY = "retail.brand_theme";
    const ATTRIBUTE = "data-retail-brand-theme";
    const DEFAULT_THEME = "executive-navy";
    const THEMES = [
      {
        name: "classic",
        label: "Classic ERPNext",
        description: "Original ERPNext look. Safest fallback.",
        preview: {
          primary: "#64748b",
          accent: "#94a3b8",
          bg: "#f8fafc",
          surface: "#ffffff",
          muted: "#cbd5e1"
        }
      },
      {
        name: "executive-navy",
        label: "Executive Navy",
        description: "Premium corporate navy with muted gold.",
        preview: {
          primary: "#0b1f3a",
          accent: "#c9a227",
          bg: "#f5f7fa",
          surface: "#ffffff",
          muted: "#94a3b8"
        }
      },
      {
        name: "modern-blue",
        label: "Modern Blue",
        description: "Clean, bright, and technology-focused.",
        preview: {
          primary: "#1d4ed8",
          accent: "#0ea5e9",
          bg: "#f8fafc",
          surface: "#ffffff",
          muted: "#bfdbfe"
        }
      },
      {
        name: "graphite-pro",
        label: "Graphite Pro",
        description: "Minimal, operational, and neutral.",
        preview: {
          primary: "#2f3437",
          accent: "#3b82f6",
          bg: "#f6f7f8",
          surface: "#ffffff",
          muted: "#d1d5db"
        }
      },
      {
        name: "emerald-business",
        label: "Emerald Business",
        description: "Calm, fresh, and reliable.",
        preview: {
          primary: "#047857",
          accent: "#14b8a6",
          bg: "#f7faf8",
          surface: "#ffffff",
          muted: "#a7f3d0"
        }
      },
      {
        name: "burgundy-formal",
        label: "Burgundy Formal",
        description: "Established, warm, and formal.",
        preview: {
          primary: "#7f1d1d",
          accent: "#c8a45d",
          bg: "#fbfaf7",
          surface: "#ffffff",
          muted: "#eadfd3"
        }
      }
    ];
    function getSavedTheme() {
      return localStorage.getItem(STORAGE_KEY) || DEFAULT_THEME;
    }
    function setDocumentTheme(themeName) {
      if (themeName === "classic") {
        document.documentElement.removeAttribute(ATTRIBUTE);
        return;
      }
      document.documentElement.setAttribute(ATTRIBUTE, themeName);
    }
    function saveTheme(themeName) {
      localStorage.setItem(STORAGE_KEY, themeName);
      setDocumentTheme(themeName);
    }
    function getTheme(themeName) {
      return THEMES.find((theme) => theme.name === themeName) || THEMES[0];
    }
    function buildPreview(theme, selectedTheme) {
      const isSelected = theme.name === selectedTheme;
      const preview = theme.preview;
      const card = $(`
            <button type="button" class="retail-brand-theme-card ${isSelected ? "selected" : ""}">
                <div class="retail-brand-preview">
                    <div class="retail-brand-preview-header">
                        <span class="retail-brand-preview-dot"></span>
                        <span class="retail-brand-preview-line"></span>
                    </div>
                    <div class="retail-brand-preview-body">
                        <div class="retail-brand-preview-nav"></div>
                        <div class="retail-brand-preview-panel"></div>
                    </div>
                    <span class="retail-brand-check">${frappe.utils.icon("tick", "xs")}</span>
                </div>
                <div class="retail-brand-theme-title"></div>
                <p class="retail-brand-theme-description"></p>
            </button>
        `);
      card.css({
        "--retail-preview-primary": preview.primary,
        "--retail-preview-accent": preview.accent,
        "--retail-preview-bg": preview.bg,
        "--retail-preview-surface": preview.surface,
        "--retail-preview-muted": preview.muted
      });
      card.find(".retail-brand-theme-title").text(theme.label);
      card.find(".retail-brand-theme-description").text(theme.description);
      card.attr("aria-pressed", isSelected ? "true" : "false");
      card.attr("title", theme.description);
      return card;
    }
    function showBrandThemeDialog() {
      const selectedTheme = getSavedTheme();
      const dialog = new frappe.ui.Dialog({
        title: __("Switch Brand Theme"),
        size: "large"
      });
      dialog.$wrapper.addClass("retail-brand-theme-dialog");
      const grid = $('<div class="retail-brand-theme-grid"></div>').appendTo(dialog.$body);
      THEMES.forEach((theme) => {
        const card = buildPreview(theme, selectedTheme);
        card.on("click", () => {
          grid.find(".retail-brand-theme-card").removeClass("selected").attr("aria-pressed", "false");
          card.addClass("selected").attr("aria-pressed", "true");
          saveTheme(theme.name);
          frappe.show_alert(__("Brand theme changed to {0}", [theme.label]), 3);
          dialog.hide();
        });
        grid.append(card);
      });
      dialog.show();
    }
    function addMenuItem() {
      const menu = $("#toolbar-user");
      if (!menu.length || menu.find('[data-retail-action="switch-brand-theme"]').length) {
        return Boolean(menu.length);
      }
      const item = $(`
            <button class="btn-reset dropdown-item" data-retail-action="switch-brand-theme">
                ${__("Switch Brand Theme")}
            </button>
        `);
      item.on("click", (event) => {
        event.preventDefault();
        showBrandThemeDialog();
      });
      const firstDivider = menu.find(".dropdown-divider").first();
      if (firstDivider.length) {
        item.insertBefore(firstDivider);
      } else {
        menu.append(item);
      }
      return true;
    }
    function addMenuItemWhenReady(attemptsLeft) {
      if (addMenuItem() || attemptsLeft <= 0) {
        return;
      }
      setTimeout(() => addMenuItemWhenReady(attemptsLeft - 1), 500);
    }
    setDocumentTheme(getSavedTheme());
    $(document).on("app_ready", () => {
      addMenuItemWhenReady(10);
      setDocumentTheme(getSavedTheme());
    });
    $(document).ready(() => {
      addMenuItemWhenReady(10);
    });
    window.retailBrandTheme = {
      themes: THEMES,
      get current() {
        return getTheme(getSavedTheme());
      },
      switchTo: saveTheme,
      show: showBrandThemeDialog
    };
  })();

  // ../retail/retail/public/js/reports/gross_profit_item_filter.js
  (function() {
    const REPORT_NAME = "Gross Profit";
    function add_item_filter(settings) {
      if (!settings || !Array.isArray(settings.filters))
        return;
      if (settings.filters.some((filter) => filter.fieldname === "item_code"))
        return;
      const salesInvoiceIndex = settings.filters.findIndex(
        (filter) => filter.fieldname === "sales_invoice"
      );
      const insertAt = salesInvoiceIndex >= 0 ? salesInvoiceIndex + 1 : settings.filters.length;
      settings.filters.splice(insertAt, 0, {
        fieldname: "item_code",
        label: __("Item Code"),
        fieldtype: "Link",
        options: "Item",
        get_query: function() {
          return {
            filters: {
              is_sales_item: 1,
              disabled: 0
            }
          };
        }
      });
    }
    function patch_query_report() {
      var _a, _b;
      const QueryReport = (_a = frappe == null ? void 0 : frappe.views) == null ? void 0 : _a.QueryReport;
      if (!((_b = QueryReport == null ? void 0 : QueryReport.prototype) == null ? void 0 : _b.get_report_settings))
        return false;
      if (QueryReport.prototype.__retail_gross_profit_item_filter)
        return true;
      const original = QueryReport.prototype.get_report_settings;
      QueryReport.prototype.get_report_settings = function() {
        return Promise.resolve(original.apply(this, arguments)).then((result) => {
          var _a2;
          if (this.report_name === REPORT_NAME) {
            add_item_filter(this.report_settings);
            add_item_filter((_a2 = frappe.query_reports) == null ? void 0 : _a2[REPORT_NAME]);
          }
          return result;
        });
      };
      QueryReport.prototype.__retail_gross_profit_item_filter = true;
      return true;
    }
    if (!patch_query_report()) {
      const timer = setInterval(() => {
        if (patch_query_report())
          clearInterval(timer);
      }, 100);
      setTimeout(() => clearInterval(timer), 1e4);
    }
  })();

  // ../retail/retail/public/js/reports/pos_report_filters.js
  window.get_pos_report_filters = function get_pos_report_filters(options = {}) {
    const filters = [
      {
        fieldname: "from_date",
        label: __("From Date"),
        fieldtype: "Date",
        default: frappe.datetime.get_today(),
        reqd: 1
      },
      {
        fieldname: "to_date",
        label: __("To Date"),
        fieldtype: "Date",
        default: frappe.datetime.get_today(),
        reqd: 1
      },
      {
        fieldname: "company",
        label: __("Company"),
        fieldtype: "Link",
        options: "Company",
        default: frappe.defaults.get_user_default("Company")
      },
      { fieldname: "branch", label: __("Branch"), fieldtype: "Link", options: "Branch" },
      {
        fieldname: "counter",
        label: __("Counter"),
        fieldtype: "Link",
        options: "POS Branch Counter",
        get_query: function() {
          const branch = frappe.query_report.get_filter_value("branch");
          return branch ? { filters: { branch } } : {};
        }
      },
      { fieldname: "pos_profile", label: __("POS Profile"), fieldtype: "Link", options: "POS Profile" }
    ];
    if (options.include_cashier) {
      filters.push(
        {
          fieldname: "cashier_employee",
          label: __("Cashier Employee"),
          fieldtype: "Link",
          options: "Employee"
        },
        { fieldname: "cashier", label: __("Cashier User"), fieldtype: "Link", options: "User" }
      );
    }
    if (options.include_customer) {
      filters.push({ fieldname: "customer", label: __("Customer"), fieldtype: "Link", options: "Customer" });
    }
    if (options.include_item_filters) {
      filters.push(
        { fieldname: "item_code", label: __("Item"), fieldtype: "Link", options: "Item" },
        { fieldname: "item_group", label: __("Item Group"), fieldtype: "Link", options: "Item Group" },
        { fieldname: "warehouse", label: __("Warehouse"), fieldtype: "Link", options: "Warehouse" }
      );
    } else if (options.include_item_group) {
      filters.push({ fieldname: "item_group", label: __("Item Group"), fieldtype: "Link", options: "Item Group" });
    }
    if (options.include_shift) {
      filters.push({ fieldname: "shift", label: __("Shift"), fieldtype: "Link", options: "POS Cashier Shift" });
    }
    if (options.include_payment_mode) {
      filters.push({
        fieldname: "payment_mode",
        label: __("Mode of Payment"),
        fieldtype: "Link",
        options: "Mode of Payment"
      });
    }
    if (options.include_status) {
      filters.push({
        fieldname: "status",
        label: __("Status"),
        fieldtype: "Select",
        options: "\nPaid\nConsolidated\nReturn\nCancelled"
      });
    }
    if (options.include_movement_type) {
      filters.push({
        fieldname: "movement_type",
        label: __("Movement Type"),
        fieldtype: "Select",
        options: "\nCash In\nCash Out"
      });
    }
    return filters;
  };

  // ../retail/retail/public/js/reports/profitability.js
  window.retail_profitability_formatter = function(value, row, column, data, default_formatter) {
    const amounts = ["gross_sales", "discount", "sales_returns", "net_sales", "vat", "cost_amount", "gross_profit", "profit_percent"];
    if (data && amounts.includes(column.fieldname) && data[column.fieldname] == null) {
      return column.fieldname === "profit_percent" ? __("N/A") : "\u2014";
    }
    const formatted = default_formatter(value, row, column, data);
    return data && data.is_total_row ? `<strong>${formatted}</strong>` : formatted;
  };

  // ../retail/retail/public/js/reports/outstanding_footer.js
  (() => {
    const labels = {
      "Accounts Payable": "Total Payable: {0}",
      "Accounts Receivable": "Total Receivable: {0}",
      "POS Invoice Profit": "Total Gross Profit: {0}"
    };
    const selector = ".retail-outstanding-footer";
    const clear = () => $(selector).remove();
    frappe.router.on("change", clear);
    const prototype = frappe.views.QueryReport.prototype;
    if (prototype.__retail_outstanding_footer)
      return;
    prototype.__retail_outstanding_footer = true;
    const refresh = prototype.refresh;
    prototype.refresh = function() {
      clear();
      const report_name = this.report_name;
      const result = refresh.apply(this, arguments);
      if (!labels[report_name])
        return result;
      return result.then((value) => {
        var _a, _b;
        const route = frappe.get_route();
        if (route[0] !== "query-report" || route[1] !== report_name)
          return value;
        if (this.report_name !== report_name)
          return value;
        let rows = this.data || [];
        if (((_a = this.raw_data) == null ? void 0 : _a.add_total_row) && rows.length)
          rows = rows.slice(0, -1);
        rows = rows.filter((row) => !row.is_total_row && !(row.bold && !row.voucher_no));
        const total = rows.reduce((sum, row) => {
          var _a2;
          return sum + flt(
            report_name === "POS Invoice Profit" ? row.gross_profit : (_a2 = row.outstanding_amount) != null ? _a2 : row.outstanding
          );
        }, 0);
        const currency = ((_b = rows.find((row) => row.currency)) == null ? void 0 : _b.currency) || erpnext.get_currency(this.get_filter_value("company"));
        clear();
        $("<div>", { class: "retail-outstanding-footer", "aria-hidden": "true" }).css("height", "68px").appendTo(this.page.main);
        $("<div>", { class: "retail-outstanding-footer", role: "status" }).text(__(labels[report_name], [format_currency(total, currency)])).css({
          position: "fixed",
          bottom: 0,
          left: 0,
          right: 0,
          zIndex: 100,
          padding: "16px 24px",
          textAlign: "right",
          fontSize: "20px",
          lineHeight: "28px",
          fontWeight: 800,
          background: "var(--card-bg)",
          borderTop: "1px solid var(--border-color)"
        }).appendTo(document.body);
        return value;
      });
    };
  })();

  // ../retail/retail/public/js/reports/pos_printing.js
  window.retail_setup_pos_printing = function(report) {
    if (report._retail_pos_printing)
      return;
    const supported = /* @__PURE__ */ new Set(["POS Sales Summary", "POS Transaction Log", "POS Item-wise Sales", "POS Category Item Group Sales", "Item Group Sales Analysis", "POS Hourly Sales", "POS Return Report", "Cashier Wise Sales", "Counter Wise Sales", "Shift Closing Variance", "POS Payment Mode Summary", "POS Discount Report", "POS Price Override Report", "External POS Rate Audit", "POS Daily Closing Summary", "POS Cash Movement Report", "POS Invoice Profit", "POS Settlement Audit", "Counter Performance"]);
    const original_format = report.get_custom_format;
    const original_template = report.get_print_template;
    report.get_custom_format = async function(settings) {
      if (!supported.has(this.report_name))
        return original_format.call(this, settings);
      const layout = await frappe.xcall("retail.report_print_formats.get_report_format", {
        report_name: this.report_name,
        format_name: settings.print_format || `${this.report_name} - A4`,
        item_rows: this.data.filter((row) => row.item_code).map((row) => ({ item_code: row.item_code, uom: row.uom }))
      });
      this._retail_print_barcodes = layout.barcodes || {};
      const bytes = new TextEncoder().encode(layout.css || "");
      const css = btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""));
      return `<style>{%= new TextDecoder().decode(Uint8Array.from(atob("${css}"), byte => byte.charCodeAt(0))) %}</style>${layout.html}`;
    };
    report.get_print_template = function(settings, custom_format) {
      return supported.has(this.report_name) && custom_format ? custom_format : original_template.call(this, settings, custom_format);
    };
    report._retail_pos_printing = true;
  };

  // ../retail/retail/public/js/forms/restaurant_table.js
  (() => {
    const defaultBranch = () => {
      var _a;
      return (_a = frappe.boot) == null ? void 0 : _a.retail_restaurant_default_branch;
    };
    frappe.ui.form.on("Restaurant Table", {
      onload(frm) {
        if (frm.is_new() && !frm.doc.branch && defaultBranch()) {
          frm.set_value("branch", defaultBranch());
        }
      }
    });
    frappe.ui.form.RestaurantTableQuickEntryForm = class extends frappe.ui.form.QuickEntryForm {
      render_dialog() {
        super.render_dialog();
        if (this.doc.__islocal && !this.dialog.get_value("branch") && defaultBranch()) {
          this.dialog.set_value("branch", defaultBranch());
        }
      }
    };
  })();

  // ../retail/retail/public/js/forms/whole_bill_promotions.js
  (() => {
    function protectQuantityEditor(frm) {
      var _a;
      if (!((_a = frm.wrapper) == null ? void 0 : _a.addEventListener) || frm.__retail_qty_editor)
        return;
      frm.__retail_qty_editor = true;
      frm.wrapper.addEventListener("focus", (event) => {
        var _a2, _b, _c, _d, _e, _f, _g;
        const input = event.target;
        if (!input.matches('input[data-fieldname="qty"]'))
          return;
        const name = (_a2 = input.closest(".grid-row")) == null ? void 0 : _a2.getAttribute("data-name");
        const row = (_d = (_c = (_b = frm.fields_dict.items) == null ? void 0 : _b.grid) == null ? void 0 : _c.grid_rows_by_docname) == null ? void 0 : _d[name];
        const field = [(_e = row == null ? void 0 : row.on_grid_fields_dict) == null ? void 0 : _e.qty, (_g = (_f = row == null ? void 0 : row.grid_form) == null ? void 0 : _f.fields_dict) == null ? void 0 : _g.qty].find((control) => {
          var _a3;
          return ((_a3 = control == null ? void 0 : control.$input) == null ? void 0 : _a3[0]) === input;
        });
        if (!field || field.__retail_qty_editor)
          return;
        field.__retail_qty_editor = true;
        let draft;
        input.addEventListener("input", () => {
          draft = input.value;
        });
        input.addEventListener("change", () => {
          draft = void 0;
        }, true);
        input.addEventListener("blur", () => {
          draft = void 0;
        }, true);
        const refresh = field.refresh;
        field.refresh = function(...args) {
          const editing = draft !== void 0 && document.activeElement === input;
          const selection = [input.selectionStart, input.selectionEnd];
          const result = refresh.apply(this, args);
          if (editing && input.isConnected && document.activeElement === input) {
            input.value = draft;
            if (selection[0] !== null)
              input.setSelectionRange(...selection);
          }
          return result;
        };
      }, true);
    }
    const enabled = (frm) => frappe.boot.retail_has_whole_bill_promotions && frm.doc.docstatus === 0 && !frm.doc.is_return && !frm.doc.is_consolidated && !frm.doc.is_pos;
    function displays(frm) {
      clearTimeout(frm.__retail_promo_display_timer);
      frm.__retail_promo_display_timer = setTimeout(async () => {
        var _a, _b;
        await frappe.after_ajax();
        await ((_b = (_a = window.retail.transaction_items).refreshVatDisplays) == null ? void 0 : _b.call(_a, frm));
      }, 100);
    }
    function packingBusy(frm) {
      return (frm.__retail_selecting_count || 0) > 0 || (frm.doc.items || []).some((row) => row.__retail_selecting_packing);
    }
    function rowSignature(frm) {
      return new Map((frm.doc.items || []).filter((row) => row == null ? void 0 : row.name).map((row) => [row.name, {
        qty: row.qty,
        rate: row.rate,
        discount_percentage: row.discount_percentage,
        discount_amount: row.discount_amount,
        pricing_rules: row.pricing_rules || "",
        margin_type: row.margin_type || "",
        margin_rate_or_amount: row.margin_rate_or_amount
      }]));
    }
    const num = (value) => {
      const parsed = typeof flt === "function" ? flt(value) : Number(value || 0);
      return Number.isFinite(parsed) ? parsed : 0;
    };
    function discountUnchanged(next, prev) {
      if (!prev)
        return false;
      return num(next.discount_percentage) === num(prev.discount_percentage) && num(next.discount_amount) === num(prev.discount_amount) && (next.margin_type || "") === (prev.margin_type || "") && num(next.margin_rate_or_amount) === num(prev.margin_rate_or_amount);
    }
    function restorePricedRows(frm, before) {
      var _a, _b, _c, _d, _e, _f, _g;
      const grid = (_b = (_a = frm.fields_dict) == null ? void 0 : _a.items) == null ? void 0 : _b.grid;
      let changed = false;
      for (const [name, prev] of before) {
        const row = (frm.doc.items || []).find((item) => item.name === name);
        if (!row)
          continue;
        const fields = [];
        if (num(row.qty) !== num(prev.qty)) {
          row.qty = prev.qty;
          fields.push("qty");
        }
        if (discountUnchanged(row, prev) && num(row.rate) !== num(prev.rate)) {
          row.rate = prev.rate;
          fields.push("rate");
        }
        for (const field of fields)
          (_e = (_d = (_c = grid == null ? void 0 : grid.grid_rows_by_docname) == null ? void 0 : _c[name]) == null ? void 0 : _d.refresh_field) == null ? void 0 : _e.call(_d, field);
        changed = changed || fields.length > 0;
      }
      if (changed)
        (_g = (_f = frm.cscript) == null ? void 0 : _f.calculate_taxes_and_totals) == null ? void 0 : _g.call(_f);
    }
    function schedule(frm) {
      if (!enabled(frm))
        return;
      clearTimeout(frm.__retail_whole_bill_timer);
      const generation = frm.__retail_price_generation = (frm.__retail_price_generation || 0) + 1;
      frm.__retail_whole_bill_timer = setTimeout(async () => {
        var _a, _b;
        await frappe.after_ajax();
        if (generation !== frm.__retail_price_generation)
          return;
        if (((_a = frappe.request) == null ? void 0 : _a.ajax_count) || ((_b = frm.__retail_purchase_action) == null ? void 0 : _b.active) || packingBusy(frm)) {
          schedule(frm);
          return;
        }
        const before = rowSignature(frm);
        frm.__retail_price_snapshot = before;
        frm.__retail_expect_pricing_token = generation;
        try {
          await frm.cscript.apply_pricing_rule(void 0, true);
        } finally {
          if (frm.__retail_price_snapshot === before)
            delete frm.__retail_price_snapshot;
        }
        if (generation !== frm.__retail_price_generation)
          return;
        restorePricedRows(frm, before);
      }, 150);
    }
    for (const parent of ["Sales Invoice", "Delivery Note"]) {
      frappe.ui.form.on(parent, { refresh(frm) {
        protectQuantityEditor(frm);
        if (frm.cscript.__retail_whole_bill)
          return;
        const apply = frm.cscript.apply_pricing_rule;
        if (!apply)
          return;
        frm.cscript.__retail_whole_bill = true;
        if (typeof frm.cscript._set_values_for_item_list === "function" && !frm.cscript.__retail_price_guard) {
          frm.cscript.__retail_price_guard = true;
          const setValues = frm.cscript._set_values_for_item_list;
          frm.cscript._set_values_for_item_list = function(children) {
            const before = frm.__retail_price_snapshot;
            if (!before)
              return setValues.call(this, children);
            const copy = (children || []).map((child) => {
              const next = __spreadValues({}, child);
              const prev = before.get(child.name);
              delete next.price_list_rate;
              delete next.qty;
              if (!prev)
                return next;
              if (discountUnchanged(next, prev))
                delete next.rate;
              return next;
            });
            return setValues.call(this, copy);
          };
        }
        if (typeof frm.call === "function" && !frm.__retail_pricing_guard) {
          frm.__retail_pricing_guard = true;
          const call = frm.call;
          frm.call = function(opts, ...args) {
            const method = typeof opts === "object" ? String((opts == null ? void 0 : opts.method) || "") : "";
            if ((opts == null ? void 0 : opts.callback) && method.includes("apply_pricing_rule") && frm.__retail_expect_pricing_token) {
              const token = frm.__retail_expect_pricing_token;
              delete frm.__retail_expect_pricing_token;
              const original = opts.callback;
              opts.callback = function(...cbArgs) {
                if ((frm.__retail_price_generation || 0) !== token)
                  return;
                return original.apply(this, cbArgs);
              };
            }
            return call.call(this, opts, ...args);
          };
        }
        frm.cscript.apply_pricing_rule = function(item, calculate, ...rest) {
          if (enabled(frm) && item)
            schedule(frm);
          const result = apply.call(this, item, calculate, ...rest);
          if (enabled(frm) && !item)
            Promise.resolve(result).then(() => displays(frm));
          return result;
        };
      } });
      frappe.ui.form.on(parent + " Item", {
        item_code: schedule,
        uom: schedule,
        price_list_rate: schedule,
        items_remove: schedule
      });
    }
  })();

  // ../retail/retail/public/js/forms/address_line_growth.js
  (() => {
    class AddressLine extends frappe.ui.form.ControlSmallText {
      make_input() {
        super.make_input();
        const input = this.$input[0];
        const resize = () => {
          input.style.height = "auto";
          input.style.height = `${Math.max(38, input.scrollHeight + 2)}px`;
        };
        this.$input.css({ "min-height": "38px", height: "38px", overflow: "hidden", resize: "none" }).on("input.retail_address_growth", resize);
        new ResizeObserver(resize).observe(input);
        requestAnimationFrame(resize);
      }
      set_formatted_input(value) {
        var _a;
        super.set_formatted_input(value);
        (_a = this.$input) == null ? void 0 : _a.trigger("input.retail_address_growth");
      }
    }
    const make_control = frappe.ui.form.make_control;
    frappe.ui.form.make_control = function(options) {
      var _a;
      if (((_a = options.df) == null ? void 0 : _a.fieldname) !== "address_line1")
        return make_control.call(this, options);
      return new AddressLine(__spreadProps(__spreadValues({}, options), { df: __spreadProps(__spreadValues({}, options.df), { fieldtype: "Small Text" }) }));
    };
  })();

  // ../retail/retail/public/js/forms/expense_dialog.js
  frappe.provide("retail.expenses");
  (() => {
    let active;
    let leavingName;
    const doctype = "Retail Expense Entry";
    const escape = (value) => frappe.utils.escape_html(String(value || ""));
    const headFields = ["company", "cost_center", "posting_date", "supplier", "bill_no", "remarks", "bill_date", "due_date"];
    const totalFields = ["net_total", "tax_total", "grand_total", "total_paid", "outstanding"];
    frappe.dom.set_style(`
        .retail-expense-modal .modal-dialog { width:calc(100vw - 40px)!important; max-width:1480px!important; height:calc(100dvh - 40px); margin:20px auto!important; }
        .retail-expense-modal .modal-content { height:100%; display:flex; overflow:visible; border-radius:12px; }
        .retail-expense-modal .modal-header { flex:none; min-height:56px; padding:10px 16px!important; gap:12px; }
        .retail-expense-modal .modal-title { font-size:17px; white-space:nowrap; }
        body.retail-expense-editing .retail-open-work { display:none!important; }
        .retail-expense-modal .modal-header .modal-actions { position:static!important; display:flex; flex:none; margin-left:6px; }
        .retail-expense-actions { display:flex; gap:6px; margin-left:auto; align-items:center; }
        .retail-expense-modal .modal-body { flex:1; min-height:0; padding:12px 16px!important; overflow:hidden!important; }
        .retail-expense-modal .modal-body > div:first-child,
        .retail-expense-modal .form-layout,
        .retail-expense-modal .form-layout > .form-section,
        .retail-expense-modal .form-layout > .form-section > .section-body,
        .retail-expense-modal .form-layout > .form-section > .section-body > .form-column,
        .retail-expense-modal [data-fieldname="expense_shell"] { height:100%; min-height:0; margin:0!important; padding:0!important; }
        .retail-expense-modal .modal-footer { display:none!important; }
        .retail-expense-shell { height:100%; min-height:0; display:flex; flex-direction:column; gap:10px; }
        .retail-expense-details { flex:none; display:flex; flex-direction:column; gap:6px; }
        .retail-expense-primary { display:grid; grid-template-columns:180px minmax(180px,1fr) 130px minmax(230px,1.6fr); gap:12px; }
        .retail-expense-secondary { display:grid; grid-template-columns:180px minmax(220px,1fr) 130px 130px; gap:12px; }
        .retail-expense-details [data-fieldname="remarks"] { grid-column:span 1; }
        .retail-expense-modal .frappe-control { margin:0!important; padding:0; max-width:none!important; }
        .retail-expense-modal .form-group { margin-bottom:0!important; }
        .retail-expense-modal .control-label { font-size:12px; margin-bottom:3px; }
        .retail-expense-modal .help-box, .retail-expense-modal .grid-description,
        .retail-expense-modal .tooltip-content, .retail-expense-modal .grid-empty-illustration { display:none!important; }
        .retail-expense-modal input.form-control, .retail-expense-modal select.form-control { height:30px; min-height:30px; padding:4px 8px; font-size:13px; }
        .retail-expense-modal textarea.form-control { height:30px!important; min-height:30px!important; resize:none; padding:4px 8px; font-size:13px; }
        .retail-expense-main { flex:1; min-height:140px; display:flex; flex-direction:column; }
        .retail-expense-main > .frappe-control, .retail-expense-main .grid-field { display:flex; flex-direction:column; flex:1; min-height:0; }
        .retail-expense-main .form-grid-container { flex:1; min-height:0; }
        .retail-expense-main .form-grid { display:flex; flex-direction:column; height:100%; }
        .retail-expense-main .grid-body { flex:1; min-height:0; overflow:auto; overscroll-behavior:contain; }
        .retail-expense-modal .grid-body { scrollbar-gutter:stable; }
        .retail-expense-modal .grid-heading-row { box-sizing:border-box; padding-inline-end:var(--expense-scrollbar-width, 0px)!important; }

        .retail-expense-main .grid-heading-row { flex:none; position:relative; z-index:2; }
        .retail-expense-main .grid-footer { flex:none; padding:6px 0 0; }
        .retail-expense-modal .grid-field > .control-label { display:none; }
        .retail-expense-modal .grid-empty { padding:12px; }
        .retail-expense-modal .grid-row .grid-static-col { min-height:34px; font-size:12px; padding:6px; }
        .retail-expense-modal .grid-row .data-row { display:flex; flex-wrap:nowrap; }
        .retail-expense-modal input[type="checkbox"].disabled-selected {
            opacity:1!important; background-color:var(--primary-color,var(--primary))!important; border-color:transparent!important;
            background-image:url("data:image/svg+xml,%3Csvg viewBox='0 0 8 7' fill='none' xmlns='http://www.w3.org/2000/svg'%3E%3Cpath d='M1 4L2.66667 5.8L7 1.2' stroke='white' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E")!important;
            background-size:65%!important;
        }

        .retail-expense-modal .grid-row .row-check, .retail-expense-modal .grid-row .row-index { flex:0 0 30px!important; width:30px!important; max-width:30px!important; }
        .retail-expense-modal .data-row > .col:last-child:not([data-fieldname]) { flex:0 0 30px!important; width:30px!important; max-width:30px!important; }
        .retail-expense-payment-box .grid-static-col[data-fieldname="mode_of_payment"] { flex:0 0 135px!important; width:135px!important; max-width:135px!important; }
        .retail-expense-payment-box .grid-static-col[data-fieldname="paid_from"] { flex:1 1 170px!important; min-width:170px; width:auto!important; max-width:none!important; }
        .retail-expense-payment-box .grid-static-col[data-fieldname="amount"] { flex:0 0 100px!important; width:100px!important; max-width:100px!important; }
        .retail-expense-payment-box .grid-static-col[data-fieldname="reference_no"] { flex:0 0 130px!important; width:130px!important; max-width:130px!important; }
        .retail-expense-payment-box .grid-static-col[data-fieldname="reference_date"] { flex:0 0 105px!important; width:105px!important; max-width:105px!important; }
        .retail-expense-main .grid-static-col[data-fieldname="expense_head"] { flex:1 1 200px!important; min-width:170px; max-width:none!important; width:auto!important; }
        .retail-expense-main .grid-static-col[data-fieldname="amount"],
        .retail-expense-main .grid-static-col[data-fieldname="tax_amount"],
        .retail-expense-main .grid-static-col[data-fieldname="total"] { flex:0 0 108px!important; width:108px!important; max-width:108px!important; }
        .retail-expense-main .grid-static-col[data-fieldname="tax_inclusive"] { flex:0 0 100px!important; width:100px!important; max-width:100px!important; }
        .retail-expense-main .grid-static-col[data-fieldname="tax_template"] { flex:0 0 190px!important; width:190px!important; max-width:190px!important; }
        .retail-expense-main .grid-static-col[data-fieldname="tax_rate"] { flex:0 0 65px!important; width:65px!important; max-width:65px!important; }
        .retail-expense-bottom { flex:none; display:grid; grid-template-columns:minmax(0,1fr) 255px; gap:16px; border-top:1px solid var(--border-color); padding-top:10px; }
        .retail-expense-payment-box { min-width:0; }
        .retail-expense-bottom-heading { display:flex; align-items:center; justify-content:space-between; gap:12px; min-height:30px; margin-bottom:5px; }
        .retail-expense-bottom-heading h6 { margin:0; font-size:13px; }
        .retail-expense-receipt { display:flex; align-items:center; gap:8px; max-width:65%; }
        .retail-expense-receipt .control-label { display:none; }
        .retail-expense-receipt .attached-file { max-width:260px; }
        .retail-expense-payment-box .form-grid-container { overflow:auto; }
        .retail-expense-payment-box .form-grid { min-width:740px; }
        .retail-expense-payment-box .grid-body { max-height:106px; overflow:auto; }
        .retail-expense-payment-box .grid-footer { padding-top:5px; }
        .retail-expense-totals { display:grid; gap:3px; align-content:start; padding:7px 12px; background:var(--subtle-fg); border-radius:8px; }
        .retail-expense-totals .form-group { display:grid; grid-template-columns:1fr 115px; align-items:center; gap:8px; }
        .retail-expense-totals .control-label { margin:0; }
        .retail-expense-totals .control-input-wrapper { min-width:0; }
        .retail-expense-totals .control-value { min-height:25px; text-align:right; padding:3px 0; background:transparent; font-size:13px; }
        .retail-expense-totals [data-fieldname="grand_total"] { border-top:1px solid var(--border-color); border-bottom:1px solid var(--border-color); padding:4px 0; font-weight:700; }
        .retail-expense-modal .awesomplete [role="listbox"] { z-index:1080; }
        .retail-expense-suggestions { position:fixed!important; z-index:1080; }
        .retail-expense-suggestions > ul { position:static!important; width:100%!important; margin:0!important; overflow:auto; box-shadow:var(--shadow-lg); }

        @media(max-width:900px), (max-height:650px) {
            .retail-expense-modal .modal-dialog { width:calc(100vw - 16px)!important; height:calc(100dvh - 16px); margin:8px auto!important; }
            .retail-expense-modal .modal-body { overflow:auto!important; }
            .retail-expense-shell { height:auto; min-height:100%; }
            .retail-expense-primary, .retail-expense-secondary { grid-template-columns:repeat(2,minmax(0,1fr)); }
            .retail-expense-main { flex:none; height:270px; }
            .retail-expense-main .form-grid { min-width:900px; }
            .retail-expense-main .form-grid-container { overflow:auto; }
            .retail-expense-bottom { grid-template-columns:minmax(0,1fr); }
            .retail-expense-totals { grid-template-columns:repeat(2,minmax(0,1fr)); }
            .retail-expense-modal .modal-header { flex-wrap:wrap; }
            .retail-expense-actions { flex-wrap:wrap; }
        }
    `);
    class ExpenseDialog {
      constructor(frm) {
        this.frm = frm;
        document.body.classList.add("retail-expense-editing");
        active = this;
        this.moved = [];
        this.dialog = new frappe.ui.Dialog({ title: __("Expenses"), size: "extra-large", animate: false, fields: [] });
        const d = this.dialog;
        d.$wrapper.addClass("retail-expense-modal");
        d.$wrapper.modal({ backdrop: "static", keyboard: false, show: false });
        d.$body.html(`
                <div class="retail-expense-shell">
                    <div class="retail-expense-details"><div class="retail-expense-primary"></div><div class="retail-expense-secondary"></div></div>
                    <div class="retail-expense-main"></div>
                    <div class="retail-expense-bottom">
                        <div class="retail-expense-payment-box">
                            <div class="retail-expense-bottom-heading"><h6>${__("Payments")}</h6><div class="retail-expense-receipt"></div></div>
                            <div class="retail-expense-payments"></div>
                        </div>
                        <div class="retail-expense-totals"></div>
                    </div>
                </div>`);
        this.shell = d.$wrapper.find(".retail-expense-shell");
        headFields.forEach((name, index) => this.move(name, index < 4 ? ".retail-expense-primary" : ".retail-expense-secondary"));
        this.move("items", ".retail-expense-main");
        this.move("receipt", ".retail-expense-receipt");
        this.move("payments", ".retail-expense-payments");
        totalFields.forEach((name) => this.move(name, ".retail-expense-totals"));
        this.setLabel("posting_date", "Date");
        this.setLabel("cost_center", "Branch / Cost Center");
        this.setLabel("bill_no", "Bill Number");
        this.setLabel("total_paid", "Paid");
        this.setLabel("outstanding", "Outstanding");
        this.actions = $('<div class="retail-expense-actions"></div>').insertBefore(d.header.find(".modal-actions"));
        this.button("Save & New", () => this.save("new"));
        this.button("Save & Close", () => this.save("close"));
        if (frappe.model.can_submit(doctype))
          this.button("Post", () => this.post(), "btn-primary");
        if (frappe.model.can_create("Retail Expense Head")) {
          this.button("New Expense Head", () => frappe.new_doc("Retail Expense Head", { company: frm.doc.company }));
        }
        d.get_close_btn().removeAttr("data-dismiss").off("click").on("click", () => this.close());
        d.onhide = () => {
          this.disposing = true;
          this.restore();
        };
        this.bindGridAlignment();
        this.bindSuggestions();
        this.update();
        d.show();
      }
      bindGridAlignment() {
        this.gridObservers = ["items", "payments"].map((name) => {
          const grid = this.frm.fields_dict[name].grid;
          const body = grid.wrapper.find(".grid-body")[0];
          const frame = grid.wrapper.find(".form-grid")[0];
          const align = () => {
            const style = getComputedStyle(body);
            const borders = parseFloat(style.borderLeftWidth || 0) + parseFloat(style.borderRightWidth || 0);
            const gutter = Math.max(0, body.offsetWidth - body.clientWidth - borders);
            const value = `${gutter}px`;
            if (frame.style.getPropertyValue("--expense-scrollbar-width") !== value) {
              frame.style.setProperty("--expense-scrollbar-width", value);
            }
          };
          const observer = new ResizeObserver(align);
          observer.observe(body);
          requestAnimationFrame(align);
          return observer;
        });
      }
      bindSuggestions() {
        const reposition = () => {
          var _a;
          const popup = this.suggestions;
          if (!popup)
            return;
          if (!popup.input.isConnected || popup.list.hidden) {
            this.closeSuggestions();
            return;
          }
          const rect = popup.input.getBoundingClientRect();
          const clip = (_a = popup.input.closest(".grid-body")) == null ? void 0 : _a.getBoundingClientRect();
          if (clip && (rect.bottom < clip.top || rect.top > clip.bottom)) {
            this.closeSuggestions();
            return;
          }
          const width = Math.min(Math.max(rect.width, 300), innerWidth - 24);
          const below = innerHeight - rect.bottom - 16;
          const above = below < 200 && rect.top > below;
          Object.assign(popup.host.style, {
            width: `${width}px`,
            left: `${Math.max(12, Math.min(rect.left, innerWidth - width - 12))}px`,
            top: above ? "auto" : `${rect.bottom}px`,
            bottom: above ? `${innerHeight - rect.top}px` : "auto"
          });
          popup.list.style.maxHeight = `${Math.max(60, Math.min(300, above ? rect.top - 16 : below))}px`;
        };
        this.repositionSuggestions = reposition;
        this.dialog.$wrapper.on("awesomplete-open.expenseSuggest", "input", (event) => {
          this.closeSuggestions();
          const input = event.target;
          const parent = input.closest(".awesomplete");
          const list = parent == null ? void 0 : parent.querySelector("ul");
          if (!list)
            return;
          const host = document.createElement("div");
          host.className = "awesomplete retail-expense-suggestions";
          this.dialog.$wrapper[0].appendChild(host);
          host.appendChild(list);
          this.suggestions = { input, parent, list, host };
          reposition();
          window.addEventListener("scroll", reposition, true);
          window.addEventListener("resize", reposition);
        }).on("awesomplete-close.expenseSuggest", "input", () => this.closeSuggestions());
      }
      closeSuggestions() {
        const popup = this.suggestions;
        if (!popup)
          return;
        this.suggestions = null;
        popup.parent.appendChild(popup.list);
        popup.host.remove();
        window.removeEventListener("scroll", this.repositionSuggestions, true);
        window.removeEventListener("resize", this.repositionSuggestions);
      }
      move(name, target) {
        const field = this.frm.fields_dict[name];
        if (!(field == null ? void 0 : field.$wrapper))
          return;
        const node = field.$wrapper[0];
        const marker = document.createComment(`expense:${name}`);
        node.parentNode.insertBefore(marker, node);
        this.moved.push({ field, marker, label: field.df.label });
        field.$wrapper.appendTo(this.shell.find(target));
      }
      setLabel(name, label) {
        const field = this.frm.fields_dict[name];
        field.df.label = label;
        field.set_label();
      }
      button(label, action, style = "btn-default") {
        $(`<button type="button" class="btn btn-sm ${style}">${escape(__(label))}</button>`).attr("data-expense-action", label).appendTo(this.actions).on("click", action);
      }
      update() {
        this.dialog.set_title(this.frm.is_new() ? __("New Expense") : __("Expenses") + " \xB7 " + escape(this.frm.doc.name));
        this.setLabel("total_paid", "Paid");
        this.setLabel("outstanding", "Outstanding");
      }
      async persist(action = "Save") {
        if (!frappe.ui.form.check_mandatory(this.frm))
          return false;
        if (action === "Save" && !this.frm.is_new() && !this.frm.is_dirty())
          return true;
        await this.frm.save(action, null, null, () => {
        });
        return action === "Submit" ? this.frm.doc.docstatus === 1 : !this.frm.is_new() && !this.frm.is_dirty();
      }
      async save(next) {
        var _a;
        if (this.busy)
          return;
        this.busy = true;
        this.actions.find("button").prop("disabled", true);
        try {
          (_a = document.activeElement) == null ? void 0 : _a.blur();
          await frappe.after_ajax();
          if (!await this.persist())
            return;
          const company = this.frm.doc.company, cost_center = this.frm.doc.cost_center;
          leavingName = this.frm.doc.name;
          this.dispose();
          if (next === "new")
            frappe.new_doc(doctype, { company, cost_center });
          else
            frappe.set_route("List", doctype);
        } finally {
          this.busy = false;
          this.actions.find("button").prop("disabled", false);
        }
      }
      post() {
        if (this.busy)
          return;
        frappe.confirm(__("Post this expense?"), async () => {
          var _a;
          if (this.busy)
            return;
          this.busy = true;
          this.actions.find("button").prop("disabled", true);
          try {
            (_a = document.activeElement) == null ? void 0 : _a.blur();
            await frappe.after_ajax();
            if (!await this.persist())
              return;
            if (!await this.persist("Submit"))
              return;
            leavingName = this.frm.doc.name;
            this.dispose();
            frappe.set_route("List", doctype);
          } finally {
            this.busy = false;
            this.actions.find("button").prop("disabled", false);
          }
        });
      }
      close() {
        if (this.busy)
          return;
        const leave = () => {
          leavingName = this.frm.doc.name;
          this.dispose();
          frappe.set_route("List", doctype);
        };
        if (this.frm.is_dirty())
          frappe.confirm(__("Close this expense? Unsaved changes will remain in this tab."), leave);
        else
          leave();
      }
      restore() {
        var _a;
        (_a = this.gridObservers) == null ? void 0 : _a.forEach((observer) => observer.disconnect());
        this.closeSuggestions();
        this.dialog.$wrapper.off(".expenseSuggest");
        this.moved.forEach(({ field, marker, label }) => {
          var _a2;
          if (marker.parentNode)
            marker.parentNode.replaceChild(field.$wrapper[0], marker);
          field.df.label = label;
          (_a2 = field.set_label) == null ? void 0 : _a2.call(field);
        });
        this.moved = [];
        if (active === this) {
          active = null;
          document.body.classList.remove("retail-expense-editing");
        }
        this.dialog.$wrapper.one("hidden.bs.modal", () => this.dialog.$wrapper.remove());
      }
      dispose() {
        if (this.disposing)
          return;
        this.disposing = true;
        this.dialog.hide();
      }
    }
    async function loadHeadTitles(frm) {
      const names = [...new Set((frm.doc.items || []).map((row) => row.expense_head).filter(Boolean))].filter((name) => !frappe.utils.get_link_title("Retail Expense Head", name));
      if (!names.length)
        return;
      const rows = await frappe.db.get_list("Retail Expense Head", {
        filters: { name: ["in", names] },
        fields: ["name", "expense_head"],
        limit: names.length
      });
      rows.forEach((row) => frappe.utils.add_link_title("Retail Expense Head", row.name, row.expense_head));
      frm.fields_dict.items.grid.grid_rows.forEach((row) => row.refresh_field("expense_head"));
    }
    retail.expenses.present = (frm) => {
      const route = frappe.get_route();
      if (route[0] !== "Form" || route[1] !== doctype || route[2] === leavingName)
        return;
      if (frm.doc.docstatus !== 0) {
        if ((active == null ? void 0 : active.frm) === frm && !active.busy)
          active.dispose();
        return;
      }
      loadHeadTitles(frm);
      if ((active == null ? void 0 : active.frm) === frm && !active.disposing) {
        active.update();
        return;
      }
      active == null ? void 0 : active.dispose();
      new ExpenseDialog(frm);
    };
    frappe.router.on("change", () => {
      const route = frappe.get_route();
      if (route[2] !== leavingName)
        leavingName = null;
      if (active && (route[0] !== "Form" || route[1] !== doctype))
        active.dispose();
    });
  })();

  // ../retail/retail/public/retail_desk.bundle.js
  window.retail = window.retail || {};
  window.retail.purchase_grid_defaults = Object.fromEntries(
    ["Purchase Order", "Purchase Invoice", "Purchase Receipt"].map((doctype) => [doctype, user_grid_view_settings_default[doctype]])
  );
})();
//# sourceMappingURL=retail_desk.bundle.ECKWJNQM.js.map
