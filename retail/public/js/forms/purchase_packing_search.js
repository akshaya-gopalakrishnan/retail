/* Shared packing search, using the Link control's keyboard navigation. */
(() => {
	window.retail = window.retail || {};
	if (window.retail.purchase_packing_search) return;
	const esc = value => frappe.utils.escape_html(String(value ?? ""));
	const columns = values => `<span class="retail-packing-cells">${values.map(value => `<span>${esc(value)}</span>`).join("")}</span>`;
	function standardOptions(control, args) {
		const options = [];
		const formatted = control.df.filter_description || (args.filters && control.get_filter_description(structuredClone(args.filters)));
		const description = formatted && window.strip_html(formatted);
		if (description) options.push({value: "filters__link_option", label: description,
			html: `<span class="text-muted">${esc(description)}</span>`, action() {}});
		if (!control.df.only_select) {
			if (frappe.model.can_create("Item")) options.push({value: "create_new__link_option",
				label: __("Create a new {0}", [__("Item")]), action: control.new_doc});
			options.push(...(frappe.ui.form.ControlLink.link_options?.(control) || []));
			if (locals.DocType) options.push({value: "advanced_search__link_option",
				label: __("Advanced Search"), action: control.open_advanced_search});
		}
		return options;
	}

	function bind(control, select, selling = false) {
		if (!control?.awesomplete) return;
		// A transaction-specific binder may run after the generic Item binder.
		// Keep one set of listeners, but always use the current selection action.
		if (control.__retail_packing_search) {
			control.__retail_select_packing = select;
			return;
		}
		control.__retail_packing_search = true;
		control.__retail_select_packing = select;
		const awesome = control.awesomplete;
		const stockEnabled = () => control.frm?.doc?.doctype === "Sales Invoice";
		const warehouse = () => control.doc?.warehouse || control.frm?.doc?.set_warehouse || control.frm?.doc?.custom_van_warehouse || "";
		let stockVersion = 0;
		let stockRequest;
		function cancelStock() {
			++stockVersion; clearInterval(stockWatch);
			stockRequest?.abort?.(); stockRequest = null;
		}
		let stockCache = {}, stockContext = "";
		let stockWatch;
		async function loadStock(rows, version) {
			if (!stockEnabled()) return;
			const wh = warehouse(), token = ++stockVersion;
			const context = `${control.$input.val()}\n${wh}`;
			if (context !== stockContext) { stockCache = {}; stockContext = context; }
			clearInterval(stockWatch);
			stockWatch = setInterval(() => {
				if (version !== request || !awesome.opened || !control.$input.is(":focus")) { clearInterval(stockWatch); return; }
				if (wh !== warehouse()) {
					$(awesome.ul).find("[data-retail-stock-index]").text("…");
					void loadStock(rows, version);
				}
			}, 100);
			const cells = () => $(awesome.ul).find("[data-retail-stock-index]");
			const valid = () => version === request && token === stockVersion && wh === warehouse() && control.$input.is(":focus");
			if (!wh) { cells().text(__("Select warehouse")); return; }
			try {
				const codes = [...new Set(rows.map(row => row.item_code))].filter(code => !Object.hasOwn(stockCache, code));
				const message = {...stockCache};
				for (let offset = 0; offset < codes.length; offset += 50) {
					const pending = frappe.call({method: "retail.domains.purchase.packing_search.stock_quantities",
						args: {item_codes: codes.slice(offset, offset + 50), warehouse: wh}, no_spinner: true});
					stockRequest = pending;
					let response;
					try { response = await pending; }
					finally { if (stockRequest === pending) stockRequest = null; }
					if (!valid()) return;
					Object.assign(message, response.message || {});
				}
				if (!valid()) return;
				stockCache = message;
				cells().each(function () {
					const row = rows[Number(this.dataset.retailStockIndex)], qty = message[row.item_code];
					const factor = Number(row.conversion_factor);
					this.textContent = !Object.hasOwn(message, row.item_code) ? __("Unavailable") : qty == null ? "—" : factor > 0
						? format_number(Number(qty) / factor, null, frappe.boot.sysdefaults.float_precision || 3) : __("Unavailable");
					this.title = qty == null ? __("No stock balance")
						: `${__("Warehouse stock in this row's UOM; snapshot, before reservations")}: ${wh}`;
				});
			} catch (error) { if (valid()) cells().text(__("Unavailable")); }
		}
		$(awesome.ul).addClass("retail-packing-results");
		awesome.item = function (item, _value, index) {
			const result = this.get_item(item.value);
			const choice = result.packing;
			if (!choice) return $("<li role='option'>").html(result.html || esc(result.label || result.value)).get(0);
			const option = $("<li role='option'>").html(columns([
				choice.item_name, choice.packing_name || choice.item_name,
				choice.barcode, choice.packing_uom, choice.conversion_factor,
			])).attr("title", choice.item_code);
			if (stockEnabled()) {
				option.find(".retail-packing-cells").addClass("retail-packing-stock")
					.append($("<span>").attr("data-retail-stock-index", index).text("…"));
			}
			if (index === 0) $("<div class='retail-packing-heading'>").html(columns([
				__("Item Name"), __("Packing Name"), __("Barcode"), __("UOM"), __("UOM Factor"),
			])).on("mousedown click", event => { event.preventDefault(); event.stopPropagation(); }).prependTo(option);
			if (stockEnabled() && index === 0) option.find(".retail-packing-heading .retail-packing-cells")
				.addClass("retail-packing-stock").append($("<span>").text(__("Stock Qty")));
			return option.get(0);
		};
		let request = 0;
		let timer;
		const pageSize = 20;
		async function loadPage(txt, args, version, existing = []) {
			try {
				if (!existing.length) { stockCache = {}; stockContext = ""; }
				const {message} = await frappe.call({
					method: "retail.domains.purchase.packing_search.search", args: {
						txt, start: existing.length, page_length: pageSize + 1,
						filters: args.filters, query: args.query,
						reference_doctype: control.get_reference_doctype(), transaction_type: selling === null ? "all" : selling ? "selling" : "buying",
					}, no_spinner: true,
				});
				if (version !== request || !control.$input.is(":focus")) return;
				const rows = message || [];
				const allRows = existing.concat(rows.slice(0, pageSize));
				// Match native Link search: the permission-checked result already
				// contains the Item title, so selection need not fetch it again.
				for (const packing of allRows) frappe.utils.add_link_title?.("Item", packing.item_code, packing.item_name);
				const choices = allRows.map(packing => ({
					value: JSON.stringify([packing.item_code, packing.packing_id]),
					label: packing.item_name, packing,
				}));
				if (rows.length > pageSize) choices.push({
					value: "load_more__retail_packing", label: __("Load more results"),
					action() {
						const next = ++request;
						control.$input.trigger("focus");
						loadPage(txt, args, next, allRows);
					},
				});
				choices.push(...standardOptions(control, args));
				awesome.maxItems = choices.length;
				awesome.list = choices;
				// Render first; quantities never block selection or rebuild the options.
				void loadStock(allRows, version);
			} catch (error) {
				if (version === request) awesome.close();
				console.error(error);
			}
		}
		const onPackingKeydown = event => {
			if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.isComposing) return;
			if (!["Enter", "Tab"].includes(event.key)) return;
			if (!awesome.opened) {
				const row = control.doc;
				const incomplete = ["Purchase Invoice Item", "Purchase Receipt Item", "Purchase Order Item"].includes(row?.doctype)
					&& row.item_code && (!row.item_name || !row.uom);
				const retry = control.__retail_failed_packing_choice || (incomplete ? {
					item_code: row.item_code, uom: row.uom,
					barcode: row.custom_item_barcode || row.barcode,
				} : null);
				if (event.key !== "Enter" || !retry) return;
				event.preventDefault();
				event.stopImmediatePropagation();
				selectPacking(retry);
				return true;
			}
			if (!awesome.selected && event.key === "Enter") {
				const first = awesome._list.findIndex(result => result.packing);
				if (first >= 0) awesome.goto(first);
			}
			if (!awesome.selected) return;
			event.preventDefault();
			event.stopImmediatePropagation();
			awesome.select(undefined, undefined, event);
			return true;
		};
		control.$input[0].__retail_packing_keydown = onPackingKeydown;
		control.$input[0].addEventListener("keydown", onPackingKeydown, true);
		control.$input.off("input").on("input.retailPacking", () => {
			delete control.__retail_packing_selected_item;
			clearTimeout(timer);
			cancelStock();
			const version = ++request;
			const txt = control.$input.val();
			// Never leave choices for the previous search selectable during a request.
			awesome.close();
			awesome.list = [];
			timer = setTimeout(() => {
				const args = {};
				control.set_custom_query(args);
				loadPage(txt, args, version);
			}, control.df.fieldname === "panel_item" ? 100 : 200);
		});
		control.$input.off("awesomplete-select").on("awesomplete-select.retailPacking", event => {
			const result = awesome.get_item(event.originalEvent.text.value);
			const choice = result?.packing;
			event.preventDefault();
			if (control.__retail_packing_busy) return;
			++request;
			clearTimeout(timer);
			awesome.close();
			if (!choice) {
				result?.action?.call(control);
				return;
			}
			selectPacking(choice);
		});
		function selectPacking(choice) {
			if (control.__retail_packing_busy) return;
			// Stock badges belong to the closed dropdown, not the selected line.
			// Cancel that obsolete request before native after_ajax waits begin.
			cancelStock();
			control.__retail_packing_busy = true;
			control.__retail_packing_selected_item = choice.item_code;
			control.set_input(choice.item_code);
			control.__retail_packing_selection = Promise.resolve()
				.then(() => control.__retail_select_packing(choice))
				.then(() => { delete control.__retail_failed_packing_choice; })
				.catch(error => {
					control.__retail_failed_packing_choice = choice;
					control.set_input(control.get_model_value?.() || "");
					console.error(error);
					frappe.msgprint({title: __("Could not load Item"), indicator: "red",
						message: __("The Item details could not be loaded. Check the error above, then press Enter in the Item field to retry.")});
				})
				.finally(() => { control.__retail_packing_busy = false; });
		}
	}
	// Share packing results with Advanced Search and Add Multiple.
	const selector = frappe.ui.form.LinkSelector?.prototype;
	if (selector && !selector.__retail_packing_search) {
		selector.__retail_packing_search = true;
		const nativeSearch = selector.search;
		selector.search = async function () {
			if (this.doctype !== "Item") return nativeSearch.call(this);
			clearTimeout(this.__retail_search_timer);
			if (!this.__retail_live_search) {
				this.__retail_live_search = true;
				const field = this.dialog.fields_dict.txt;
				field.df.label = __("Search Item");
				field.refresh();
				field.$input.attr("placeholder", __("Type item name, packing name or barcode"));
				field.$input.on("input.retailPackingSelector", () => {
					clearTimeout(this.__retail_search_timer);
					// Invalidate an older response as soon as the text changes.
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
			this.target.set_custom_query?.(args);
			if (this.target.is_grid) {
				const query = this.target.fieldinfo?.[this.fieldname]?.get_query;
				Object.assign(args, typeof query === "function" ? query(this.target.frm.doc) : query);
			}
			const parent = this.target.frm?.doc?.doctype || this.target.get_reference_doctype?.() || "";
			const version = this.__retail_request = (this.__retail_request || 0) + 1;
			const start = this.start;
			const {message = []} = await frappe.call({
				method: "retail.domains.purchase.packing_search.search",
				args: {txt: this.dialog.get_value("txt"), start, page_length: this.page_length,
					filters: args.filters, query: args.query, reference_doctype: parent,
					transaction_type: /^(Sales|Delivery|Quotation|POS)/.test(parent) ? "selling"
						: /^(Purchase|Supplier)/.test(parent) ? "buying" : "all"},
				btn: this.dialog.get_primary_btn(),
			});
			if (version !== this.__retail_request) return;
			this.dialog.$wrapper.find(".modal-dialog").css("max-width", "900px");
			const wrapper = this.dialog.fields_dict.results.$wrapper;
			if (!start) {
				wrapper.empty();
				$("<div class='retail-packing-heading'>").html(columns([
					__("Item Name"), __("Packing Name"), __("Barcode"), __("UOM"), __("UOM Factor"),
				])).appendTo(wrapper);
			}
			for (const choice of message) {
				$("<button type='button' class='btn btn-default'>")
					.css({display: "block", width: "100%", textAlign: "left", marginBottom: "4px"})
					.attr("title", choice.item_code)
					.html(columns([choice.item_name, choice.packing_name || choice.item_name,
						choice.barcode, choice.packing_uom, choice.conversion_factor]))
					.appendTo(wrapper).on("click", async () => {
						if (this.target.is_grid) {
							const frm = this.target.frm;
							if (frm?.doc.doctype === "Sales Invoice") {
								const existing = (frm.doc[this.target.df.fieldname] || []).find(row =>
									row[this.fieldname] === choice.item_code && row.uom === choice.uom
									&& (row.custom_packing_detail || "") === (choice.packing_id || "")
									&& window.retail.sales_invoice_duplicates?.same(row, {...row}));
								if (existing && window.retail.sales_invoice_duplicates.offer(frm, existing)) return;
							}
							const add = async qty => {
								const grid = this.target;
								const row = (grid.frm.doc[grid.df.fieldname] || []).find(row =>
									row[this.fieldname] === choice.item_code && row.uom === choice.uom
									&& (row.custom_packing_detail || "") === (choice.packing_id || "")) || grid.add_new_row();
								const seed = !row[this.fieldname] && grid.frm.doc.doctype === "Sales Invoice"
									&& !grid.frm.doc.is_internal_customer && !grid.frm.doc.is_return;
								if (seed) {
									// Let native item loading price the selected UOM immediately.
									// Keep the quantity event below for quantity-based pricing rules.
									Object.assign(row, {uom: choice.uom, barcode: choice.barcode || "",
										custom_item_barcode: choice.barcode || "", custom_packing_detail: choice.packing_id || ""});
									row.__retail_selecting_packing = true;
									row.__retail_packing_choice = choice;
								}
								try {
									if (!row[this.fieldname]) {
										row.uom = choice.uom;
										await frappe.model.set_value(row.doctype, row.name, this.fieldname, choice.item_code);
									}
									// This barcode came from packing search, not a new scan.
									// Re-triggering barcode would start another async item load.
									if (seed) row.barcode = choice.barcode || "";
									await this.apply_packing_choice(row, choice);
								} finally {
									if (seed) { delete row.__retail_selecting_packing; delete row.__retail_packing_choice; }
								}
								if (this.qty_fieldname) await frappe.model.set_value(row.doctype, row.name, this.qty_fieldname, qty);
								window.retail.remember_transaction_barcode?.(row);
								grid.refresh();
							};
							if (this.qty_fieldname && frm?.doc.doctype === "Sales Invoice") {
								if (this.__retail_qty_dialog || this.__retail_adding) return;
								const dialog = new frappe.ui.Dialog({
									title: __("Set Quantity"),
									fields: [{fieldname: "qty", fieldtype: "Float", label: __("Qty"), default: 1, reqd: 1}],
									primary_action_label: __("Set Quantity"),
									primary_action: values => {
										if (this.__retail_adding) return;
										this.__retail_adding = true;
										dialog.disable_primary_action();
										// Finish closing before item handlers can rebuild the grid.
										dialog.$wrapper.one("hidden.bs.modal.retailPackingAdd", () => {
											Promise.resolve().then(() => add(values.qty)).catch(error => {
												console.error(error);
												frappe.msgprint(__("Could not finish adding the item. Check the Items table before trying again."));
											}).finally(() => { this.__retail_adding = false; });
										});
										dialog.hide();
									},
								});
								this.__retail_qty_dialog = dialog;
								dialog.on_hide = () => { delete this.__retail_qty_dialog; };
								dialog.show();
							} else if (this.qty_fieldname) frappe.prompt({fieldname: "qty", fieldtype: "Float", label: __("Qty"), default: 1, reqd: 1},
								data => add(data.qty), __("Set Quantity"), __("Set Quantity"));
							else await add(1);
						} else {
							if (this.target.__retail_select_packing) await this.target.__retail_select_packing(choice);
							else {
								await this.target.set_value(choice.item_code);
								if (this.target.doc) await this.apply_packing_choice(this.target.doc, choice);
							}
							this.dialog.hide();
						}
					});
			}
			if (!message.length && !start) {
				$("<p class='text-muted'>").text(__("No Results")).appendTo(wrapper);
				if (frappe.model.can_create("Item")) $("<button type='button' class='btn btn-default btn-sm'>")
					.text(__("Create a new {0}", [__("Item")])).appendTo(wrapper).on("click", () => frappe.new_doc("Item"));
			}
			this.dialog.fields_dict.more.$wrapper.toggle(message.length >= this.page_length);
		};
		selector.apply_packing_choice = async function (row, choice) {
			for (const [field, value] of Object.entries({uom: choice.uom, barcode: choice.barcode || "",
				custom_item_barcode: choice.barcode || "", custom_packing_detail: choice.packing_id || ""})) {
				if (frappe.meta.has_field(row.doctype, field)) await frappe.model.set_value(row.doctype, row.name, field, value);
			}
		};
	}

	function installScanner(frm) {
		const scanner = frm.cscript?.barcode_scanner;
		if (!scanner || scanner.__retail_packing_input) return;
		scanner.__retail_packing_input = true;
		const pending = new Map();
		const update = scanner.update_table;
		const setBarcode = scanner.set_barcode;
		const enabled = () => frm.doc.docstatus === 0 && !frm.doc.is_return && !frm.doc.is_internal_supplier;
		scanner.update_table = async function (data, ...args) {
			if (!enabled() || !data?.barcode || !data.item_code || !data.uom) return update.call(this, data, ...args);
			const key = data.barcode;
			let entry = pending.get(key);
			if (!entry) { entry = {...data, count: 0}; pending.set(key, entry); }
			entry.count++;
			try {
				return await update.call(this, data, ...args);
			} finally {
				if (--entry.count === 0) pending.delete(key);
			}
		};
		scanner.set_barcode = async function (row, barcode, ...args) {
			const data = pending.get(barcode);
			if (!enabled() || !data) return setBarcode.call(this, row, barcode, ...args);
			const previousUom = row.uom;
			if (!row.item_code) row.uom = data.uom;
			try {
				return await setBarcode.call(this, row, barcode, ...args);
			} catch (error) {
				if (!row.item_code) row.uom = previousUom;
				throw error;
			}
		};
	}
	window.retail.purchase_packing_search = {bind, installScanner};

	// Item Name is a Data field in native child-row forms. Use an Item Link
	// control for that search surface, writing item_code through native handlers
	// while leaving the saved item_name and schema as ordinary text.
	const makeControl = frappe.ui.form.make_control;
	if (makeControl) frappe.ui.form.make_control = function (options) {
		const grid = options.grid || options.layout?.grid;
		const code = grid?.fields_map?.item_code;
		if (options.df.fieldname !== "item_name" || options.df.fieldtype !== "Data"
			|| options.df.read_only || code?.options !== "Item" || code.fieldtype !== "Link") {
			return makeControl.call(this, options);
		}
		const field = makeControl.call(this, {...options,
			df: {...code, label: options.df.label, formatter: undefined},
			value: options.doc?.item_code,
		});
		field.get_query = (...args) => {
			const query = grid.get_field("item_code").get_query;
			return typeof query === "function" ? query(...args) : query;
		};
		field.is_title_link = () => true;
		return field;
	};

	// Cover dynamically created Item Links in forms, grids, filters and dialogs.
	// Transaction-specific binders run before focus and retain their behavior.
	const link = frappe.ui.form.ControlLink?.prototype;
	if (link) {
		const setup = link.setup_awesomeplete;
		link.setup_awesomeplete = function (...args) {
			const result = setup.apply(this, args);
			// Dynamic Link targets depend on their surrounding form/list, which
			// is not ready during construction. Only static Item Links opt in.
			if (this.df.fieldtype !== "Link" || this.df.options !== "Item") return result;
			// Native focus triggers input before the lazy packing binder runs.
			// Remove its debounced search now: removing it on focus cannot cancel
			// the already queued callback, which would overwrite packing results.
			this.$input.off("input");
			this.$input.on("focus.retailSitePacking", () => {
				if (this.get_options() !== "Item" || this.__retail_packing_search) return;
				const control = this;
				const row = control.doc || (control.doctype && control.docname
					? locals[control.doctype]?.[control.docname] : null);
				const parent = control.frm?.doc?.doctype || control.get_reference_doctype() || "";
				const mode = /^(Sales|Delivery|Quotation|POS)/.test(parent) ? true
					: /^(Purchase|Supplier)/.test(parent) ? false : null;
				bind(control, async choice => {
					const has = field => row && frappe.meta.has_field(row.doctype, field);
					const previous = row && {uom: row.uom};
					const seed = has("uom") && !row[control.df.fieldname];
					if (seed) row.uom = choice.uom;
					try {
						await control.set_value(choice.item_code);
					} catch (error) {
						if (seed && !row[control.df.fieldname]) Object.assign(row, previous);
						throw error;
					}
					for (const [field, value] of Object.entries({uom: choice.uom,
						barcode: choice.barcode || "", custom_item_barcode: choice.barcode || "",
						custom_packing_detail: choice.packing_id || ""})) {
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
	const detailSkip = new Set(["name", "idx", "doctype", "parent", "parentfield", "parenttype", "owner", "creation", "modified", "docstatus"]);

	function lineEligible(frm) {
		return purchaseParents.includes(frm?.doc?.doctype) && Number(frm.doc.docstatus || 0) === 0
			&& !frm.doc.is_return && !frm.doc.is_internal_supplier;
	}

	function lineCandidates(frm, scan) {
		const uom = scan?.uom;
		if (!scan?.item_code || !uom) return [];
		return (frm.doc.items || []).filter(row => row.item_code === scan.item_code && row.uom === uom
			&& !row.custom_foc_parent && !row.serial_and_batch_bundle && !flt(row.rejected_qty)
			&& (frm.doc.doctype === "Quotation" || (row.warehouse || "") === (frm.doc.set_warehouse || ""))
			&& (!scan.batch_no || !row.batch_no || row.batch_no === scan.batch_no));
	}

	function lineMatch(frm, scan) {
		const rows = lineCandidates(frm, scan);
		return rows.length === 1 ? rows[0] : null;
	}

	function blankRow(frm) {
		// A new Purchase Receipt or Invoice already has one empty item row.
		// Filling that row keeps the item on row 1.
		return (frm.doc.items || []).find(row => !row.item_code && !row.custom_foc_parent) || null;
	}

	function money(value) {
		return flt(value, 2);
	}

	function applyVatDisplay(row, vatRate) {
		if (!frappe.meta.has_field(row.doctype, "custom_rate_including_vat")) return;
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
		if (["Sales Invoice Item", "Sales Order Item", "Quotation Item"].includes(row.doctype)) return;
		if (!frappe.meta.has_field(row.doctype, "custom_cur_sell_rate")) return;
		const current = flt(scan.selling_rate);
		row.custom_cur_sell_rate = current;
		if (row.custom_upd_sell_price && !flt(row.custom_new_sell_rate)) row.custom_new_sell_rate = current;
		const exclusive = flt(row.custom_new_sell_rate || row.custom_cur_sell_rate);
		if (frappe.meta.has_field(row.doctype, "custom_new_sell_incl")) {
			row.custom_new_sell_incl = money(exclusive * (1 + flt(scan.selling_vat_rate) / 100));
		}
		if (!frappe.meta.has_field(row.doctype, "custom_sell_margin")) return;
		const purchase = flt(row.rate || row.net_rate);
		const selling = flt(row.custom_new_sell_rate || row.custom_cur_sell_rate);
		const margin = selling ? selling - purchase : 0;
		row.custom_sell_margin = money(margin);
		row.custom_sell_margin_pct = selling ? flt(margin / selling * 100, 3) : 0;
	}

	function applyVatTax(frm, setup) {
		if (!setup) return;
		const managed = row => String(row?.description || "").trim().startsWith("Purchase Tax [");
		(frm.doc.taxes || []).filter(managed).forEach(row => frappe.model.clear_doc(row.doctype, row.name));
		frm.doc.taxes = (frm.doc.taxes || []).filter(row => !managed(row));
		(setup.tax_rows || []).forEach(values => Object.assign(frm.add_child("taxes"), values));
		Object.entries(setup.item_tax_rates || {}).forEach(([name, itemTaxRate]) => {
			const item = (frm.doc.items || []).find(row => row.name === name);
			if (item && item.item_tax_rate !== undefined) item.item_tax_rate = itemTaxRate || "{}";
		});
		frm.refresh_field("taxes");
	}

	function rememberItem(frm, item) {
		if (!item?.name) return;
		const state = frm.__retail_purchase_tracking ||= {items: new Map(), generation: 0};
		state.items.set(item.name, item);
	}

	function rememberBarcode(frm, barcode, row) {
		if (!barcode || !row?.name) return;
		(frm.__retail_barcode_rows ||= new Map()).set(barcode, row.name);
	}

	function cachedRow(frm, barcode) {
		const name = frm.__retail_barcode_rows?.get(barcode);
		return (frm.doc.items || []).find(row => row.name === name && row.item_code) || null;
	}

	function finishLine(frm) {
		let calculated = false;
		try {
			if (typeof frm.cscript?.calculate_taxes_and_totals === "function") {
				const pending = frm.cscript.calculate_taxes_and_totals();
				calculated = true;
				// The native totals method already refreshes the item grid.
				pending?.catch?.(() => frm.refresh_field("items"));
			}
		} catch (error) {
			console.error(error);
		}
		frm.dirty?.();
		if (!calculated) frm.refresh_field("items");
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
		// One scan is one unit. A quantity equal to the barcode is the wedge
		// typing into the row, not a quantity to add.
		const barcode = String(scan.barcode || scan.search_value || "").trim();
		const requested = flt(scan.qty);
		const magnitude = Math.abs(requested);
		const increment = (frm.doc.is_return ? -1 : 1) *
			(magnitude > 0 && String(Math.round(magnitude)) !== barcode ? magnitude : 1);
		row.qty = previous + increment;
		if (row.received_qty != null && flt(row.received_qty) === previous) row.received_qty = row.qty;
		stockFields(row);
		row.amount = money(flt(row.qty) * flt(row.rate));
		if (row.custom_rate_including_vat != null && frappe.meta.has_field(row.doctype, "custom_amount_including_vat")) {
			row.custom_amount_including_vat = money(flt(row.qty) * flt(row.custom_rate_including_vat));
		}
		if (previous && row.custom_vat_amount != null) {
			row.custom_vat_amount = money(flt(row.custom_vat_amount) / previous * flt(row.qty));
		}
		if (scan.serial_no) {
			row.serial_no = [...new Set(`${row.serial_no || ""}\n${scan.serial_no}`.split(/\s*\n\s*/).filter(Boolean))].join("\n");
		}
		if (scan.batch_no && !row.batch_no) row.batch_no = scan.batch_no;
		if (barcode) {
			row.barcode = barcode;
			row.custom_item_barcode = barcode;
			rememberBarcode(frm, barcode, row);
		}
		finishLine(frm);
		return row;
	}

	const preparedLineReady = new WeakMap();
	function applyLine(frm, row, scan, preview = false) {
		const details = scan.details || {};
		const schedule = frm.doc.doctype === "Purchase Order" ? row.schedule_date : null;
		for (const [key, value] of Object.entries(details)) {
			if (!detailSkip.has(key) && value != null) row[key] = value;
		}
		if (schedule) row.schedule_date = schedule;
		row.item_code = scan.item_code;
		row.uom = details.uom || scan.uom || row.uom;
		row.qty = flt(scan.qty || row.qty) || 1;
		// get_item_details leaves rate at 0 and puts the Item Master / price-list
		// price in price_list_rate. The rate columns read rate, so copy it across
		// before the VAT display is calculated.
		if (!flt(row.rate) && flt(row.price_list_rate)) {
			const list = flt(row.price_list_rate);
			const margin = row.margin_type === "Percentage"
				? list * flt(row.margin_rate_or_amount) / 100
				: flt(row.margin_rate_or_amount);
			const withMargin = list + margin;
			const discounted = flt(row.discount_amount) > 0
				? withMargin - flt(row.discount_amount)
				: withMargin * (1 - flt(row.discount_percentage) / 100);
			const digits = typeof precision === "function" ? precision("rate", row) : 2;
			row.rate_with_margin = flt(withMargin, digits);
			row.rate = flt(discounted, digits);
		}
		if (frm.doc.doctype === "Sales Invoice" && frm.doc.custom_van_warehouse) row.warehouse = frm.doc.custom_van_warehouse;
		else if (frm.doc.set_warehouse) row.warehouse = frm.doc.set_warehouse;
		const barcode = scan.barcode || scan.search_value || details.barcode || "";
		if (barcode) {
			row.barcode = barcode;
			row.custom_item_barcode = barcode;
			if (!preview) rememberBarcode(frm, barcode, row);
		}
		if (scan.batch_no) row.batch_no = scan.batch_no;
		if (scan.serial_no) row.serial_no = scan.serial_no;
		const item = scan.item || {};
		if (item.has_serial_no || item.has_batch_no) row.use_serial_batch_fields = 1;
		if (!preview) rememberItem(frm, item);
		stockFields(row);
		if (row.rate != null) row.amount = money(flt(row.qty) * flt(row.rate));
		applyVatDisplay(row, scan.purchase_vat_rate);
		applySelling(row, scan);
		if (preview) {
			if (row.item_name) frappe.utils.add_link_title?.("Item", row.item_code, row.item_name);
			return row;
		}
		const gridRow = frm.fields_dict?.items?.grid?.grid_rows_by_docname?.[row.name];
		for (const field of ["custom_cur_sell_rate", "custom_new_sell_rate", "custom_new_sell_incl", "custom_sell_margin", "custom_sell_margin_pct"]) {
			gridRow?.refresh_field?.(field);
		}
		try {
			if (!["Sales Invoice", "Sales Order", "Quotation"].includes(frm.doc.doctype)) applyVatTax(frm, scan.vat_tax);
		} catch (error) {
			console.error(error);
		}
		if (row.item_name) frappe.utils.add_link_title?.("Item", row.item_code, row.item_name);
		if (Array.isArray(row.free_item_data) && row.free_item_data.length) frm.cscript?.apply_product_discount?.(row);
		finishLine(frm);
		// Column visibility and the advisory rate check read the row after it is filled.
		// They must not run the native item_code pricing chain.
		preparedLineReady.set(row, Promise.resolve(frm.script_manager?.trigger?.("items_add", row.doctype, row.name)));
		return row;
	}

	function discardRow(frm, row) {
		if (!row || row.item_code) return;
		frappe.model.clear_doc(row.doctype, row.name);
		frm.doc.items = (frm.doc.items || []).filter(item => item.name !== row.name);
	}

	async function fill(frm, scan, target) {
		if (scan?.item_code && !scan.uom && !target?.item_code) {
			const same = (frm.doc.items || []).filter(row => row.item_code === scan.item_code
				&& !row.custom_foc_parent && !row.serial_and_batch_bundle && !flt(row.rejected_qty));
			if (same.length === 1) scan = Object.assign({}, scan, {uom: same[0].uom});
		}
		const barcode = scan?.barcode || scan?.search_value;
		if (!target?.item_code) {
			const known = scan?.item_code && scan?.uom ? lineMatch(frm, scan) : null;
			if (known) return {row: bump(frm, known, scan), bumped: true, item: scan.item};
			if (!scan?.item_code && barcode) {
				const cached = cachedRow(frm, barcode);
				if (cached) return {row: bump(frm, cached, scan), bumped: true};
			}
		}
		let row = target && (frm.doc.items || []).includes(target) ? target : null;
		let created = false;
		if (!row?.item_code) row = row || blankRow(frm);
		if (!row) {
			row = frm.add_child("items");
			created = true;
		}
		try {
			const {message} = await frappe.call({
				method: "retail.domains.purchase.line_fill.fill_line",
				args: {
					doc: frm.doc,
					item_code: scan.item_code,
					barcode: scan.barcode,
					uom: scan.uom,
					search_value: scan.search_value,
					child_name: row.name,
					qty: flt(row.qty) || flt(scan.qty) || 1,
				},
			});
			if (message?.warehouse && !message.item_code) {
				if (created) discardRow(frm, row);
				return {warehouse: message.warehouse};
			}
			if (message?.scale_barcode_type) {
				frappe.throw(__("Use the full {0} for this scale barcode.", [frm.doc.doctype]));
			}
			if (!message?.item_code) {
				if (created) discardRow(frm, row);
				return null;
			}
			const resolved = Object.assign({}, scan, message);
			if (resolved.serial_no && (frm.doc.items || []).some(other => other !== row
				&& String(other.serial_no || "").split(/\s*\n\s*/).includes(resolved.serial_no))) {
				frappe.throw(__("This serial number is already in the receipt."));
			}
			const elsewhere = !row.item_code && lineMatch(frm, {
				item_code: resolved.item_code,
				uom: resolved.uom || message.details?.uom,
				batch_no: resolved.batch_no,
			});
			if (elsewhere && elsewhere !== row) {
				if (created) discardRow(frm, row);
				return {row: bump(frm, elsewhere, resolved), bumped: true, item: message.item};
			}
			return {row: applyLine(frm, row, resolved), bumped: false, item: message.item};
		} catch (error) {
			if (created) discardRow(frm, row);
			throw error;
		}
	}

	function installFastScan() {
		const proto = window.erpnext?.utils?.BarcodeScanner?.prototype;
		if (!proto || proto.__retail_fast_scan) return;
		proto.__retail_fast_scan = true;
		const original = proto.process_scan;
		proto.process_scan = function () {
			const frm = this.frm;
			const dialogOpen = frm.__quick_receipt?.dialog?.$wrapper?.is?.(":visible");
			if (!lineEligible(frm) || dialogOpen) return original.call(this);
			// set_value("") retriggers this handler. Ignore that re-entry so the
			// native scanner does not price the same barcode a second time.
			if (this.__retail_scan_lock) return Promise.resolve();
			const input = String(this.scan_barcode_field?.value || "").trim();
			if (!input) return original.call(this);
			this.__retail_scan_lock = true;
			frm.__retail_scan_token = (frm.__retail_scan_token || 0) + 1;
			const token = frm.__retail_scan_token;
			frm.__retail_purchase_scan_active = true;
			this.scan_barcode_field.set_value("");
			const scanner = this;
			const restoreScan = () => frm.fields_dict?.scan_barcode?.set_focus?.();
			return fill(frm, {search_value: input, barcode: input}).then(result => {
				if (result?.warehouse) {
					scanner.handle_warehouse_scan({warehouse: result.warehouse});
					scanner.play_success_sound();
					return;
				}
				if (!result?.row) {
					scanner.show_alert(__("Cannot find Item with this Barcode"), "red");
					scanner.play_fail_sound();
					return;
				}
				scanner.show_scan_message(result.row.idx, Boolean(result.bumped), 1);
				scanner.play_success_sound();
			}).catch(error => {
				scanner.play_fail_sound();
				throw error;
			}).finally(() => {
				scanner.__retail_scan_lock = false;
				restoreScan();
				// items_add focuses the new row after 160ms. Put the cursor back
				// on the barcode once that timer has run, unless a newer scan started.
				setTimeout(() => {
					if (frm.__retail_scan_token !== token) return;
					restoreScan();
					frm.__retail_purchase_scan_active = false;
				}, 500);
			});
		};
	}

	window.retail.purchaseLine = {fill, bump, cachedRow, lineMatch,
		// A panel preview is detached: no child insertion, grid refresh or tax writes.
		previewRow(frm, scan) {
			const empty = blankRow(frm);
			const row = {...empty, name: "", doctype: frm.doc.doctype + " Item", qty: 1};
			return applyLine(frm, row, {...scan, qty: 1}, true);
		},
		previewAmounts(row, scan) {
			stockFields(row);
			row.amount = money(flt(row.qty) * flt(row.rate));
			applyVatDisplay(row, scan.purchase_vat_rate);
			applySelling(row, scan);
		},
		applyPrepared: applyLine,
		ready: row => preparedLineReady.get(row) || Promise.resolve(),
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

	for (const doctype of ["Purchase Receipt", "Purchase Invoice", "Purchase Order", "Sales Order", "Sales Invoice"]) frappe.ui.form.on(doctype, {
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
			if (frm.__retail_packing_focus) return;
			frm.__retail_packing_focus = true;
			frm.wrapper.addEventListener("focus", event => {
				const input = event.target;
				if (!input.matches('[data-fieldname="item_code"] input, [data-fieldname="item_name"] input')) return;
				if (frm.doc.docstatus !== 0 || frm.doc.is_return || !frm.perm?.[0]?.write) return;
				const grid = frm.fields_dict.items?.grid;
				const rowName = $(input).closest(".grid-row").attr("data-name");
				const gridRow = grid?.grid_rows_by_docname?.[rowName];
				const control = [gridRow?.on_grid_fields_dict?.item_code, gridRow?.on_grid_fields_dict?.item_name,
					gridRow?.grid_form?.fields_dict?.item_code, gridRow?.grid_form?.fields_dict?.item_name]
					.find(field => field?.$input?.[0] === input && field.df.options === "Item");
				window.retail.purchase_packing_search.bind(control, async choice => {
					const row = gridRow.doc;
					frm.__retail_selecting_count = (frm.__retail_selecting_count || 0) + 1;
					try {
					if (doctype === "Sales Invoice" && !row.item_code && window.retail.sales_invoice_duplicates?.preflight(frm, row, choice)) return;
					row.__retail_selecting_packing = true;
					if (doctype === "Sales Invoice") {
						row.__retail_packing_choice = choice;
						row.custom_item_barcode = choice.barcode || "";
						gridRow.refresh_field?.("custom_item_barcode");
					}
					try {
					if (lineEligible(frm)) {
						const result = await window.retail.purchaseLine.fill(frm, {
							item_code: choice.item_code,
							uom: choice.uom,
							barcode: choice.barcode,
						}, row);
						if (!result?.row) frappe.throw(__("Could not load the selected Item."));
						result.row.custom_packing_detail = choice.packing_id || "";
						result.row.custom_item_barcode = choice.barcode || "";
						frm.refresh_field("items");
						return;
					}
					// Internal transfers keep the native item and UOM handlers.
					const seed = !row.item_code && choice.barcode && !frm.doc.is_internal_supplier && !frm.doc.is_internal_customer;
					const previous = {uom: row.uom, barcode: row.barcode};
					if (seed) Object.assign(row, {uom: choice.uom, barcode: choice.barcode});
					try {
						await control.set_value(choice.item_code);
					} catch (error) {
						if (seed && !row.item_code) Object.assign(row, previous);
						throw error;
					}
					while (row.__retail_vat_syncing || row.__retail_sell_price_syncing) await new Promise(resolve => setTimeout(resolve, 16));
					await frappe.model.set_value(row.doctype, row.name, "uom", choice.uom);
					row.barcode = choice.barcode || "";
					row.custom_item_barcode = choice.barcode || "";
					row.custom_packing_detail = choice.packing_id || "";
					if (doctype === "Sales Order") {
						row.custom_packing_detail = choice.packing_id || "";
						row.item_name = choice.packing_name || choice.item_name;
					}
					window.retail.remember_transaction_barcode?.(row);
					frm.dirty();
					frm.refresh_field("items");
					} finally { delete row.__retail_selecting_packing; delete row.__retail_packing_choice; }
					} finally { frm.__retail_selecting_count = Math.max(0, (frm.__retail_selecting_count || 1) - 1); }
				}, ["Sales Order", "Sales Invoice"].includes(doctype));
			}, true);
		},
	});
})();

// Retail purchase return columns: live-worker quantity fallback.
(() => {
    for (const doctype of ["Purchase Order", "Purchase Invoice"]) {
        frappe.ui.form.on(doctype, {
            async refresh(frm) {
                const field = "custom_returned_stock_qty";
                if (frm.doc.docstatus !== 1 || frm.doc.is_return ||
                    frm.doc.__onload?.retail_return_columns_loaded ||
                    !frm.fields_dict.items?.grid.fields_map[field]) return;
                const name = frm.doc.name;
                const token = {};
                frm.__retail_return_quantity_request = token;
                const response = await frappe.call({
                    method: "retail.purchase_return_columns.get_returned_stock_quantities",
                    args: {doctype, name},
                });
                if (frm.doc.name !== name || frm.__retail_return_quantity_request !== token) return;
                for (const row of frm.doc.items || []) row[field] = response.message?.[row.name] ?? 0;
                for (const row of frm.fields_dict.items.grid.grid_rows || []) row.refresh_field(field);
            },
        });
    }
})();
