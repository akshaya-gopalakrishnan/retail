/* Shared purchase and sales entry panel. Native handlers own document calculations and writes. */
(() => {
	if (!window.frappe?.ui?.form || window.retail?.PurchaseInvoiceItemPanel) return;
	window.retail ||= {};
	const panelDoctypes = ["Purchase Invoice", "Purchase Receipt", "Purchase Order", "Sales Invoice", "Sales Order", "Quotation"];
	const isSales = frm => ["Sales Invoice", "Sales Order", "Quotation"].includes(frm.doc.doctype);
	const salesParty = frm => frm.doc.doctype === "Quotation" ? frm.doc.party_name : frm.doc.customer;
	const allowed = frm => panelDoctypes.includes(frm.doc.doctype) && Number(frm.doc.docstatus) === 0
		&& (!frm.doc.is_return || ["Sales Invoice", "Purchase Invoice"].includes(frm.doc.doctype)) && !frm.doc.is_internal_supplier && (!isSales(frm) || (!frm.doc.is_internal_customer && !frm.doc.is_pos)) && frm.perm?.[0]?.write;
	const editableFields = ["uom", "qty", "custom_foc_qty", "rate", "custom_rate_including_vat",
		"discount_percentage", "discount_amount", "custom_amount_including_vat", "amount",
		"custom_upd_sell_price", "custom_new_sell_rate", "custom_new_sell_incl", "batch_no", "serial_no", "schedule_date", "delivery_date"];
	const readMethods = new Set([
		"retail.domains.purchase.selling_price.get_standard_selling_rate",
		"retail.domains.purchase.selling_price.get_item_selling_vat_rate",
		"retail.domains.transactions.vat.get_transaction_item_vat_rate",
	]);
	function compactItemSettings(frm) {
		// Purchase Order already places barcode and target warehouse in separate columns.
		if (frm.doc.doctype === "Purchase Order" || isSales(frm)) return;
		const anchor = frm.doc.doctype === "Purchase Invoice" ? "set_warehouse" : "scan_barcode";
		const section = frm.fields_dict[anchor]?.$wrapper.closest(".form-section");
		if (!section?.length) return;
		const columns = section.find(".section-body > .form-column");
		if (columns.length !== 2) return;
		const fields = columns.eq(0).children("form").first();
		const checks = columns.eq(1).children("form").first();
		if (!fields.length || !checks.length) return;
		for (const control of Object.values(frm.fields_dict)) {
			if (!control.$wrapper?.hasClass("frappe-control") ||
				control.$wrapper.closest(".form-section")[0] !== section[0] ||
				["Section Break", "Column Break", "Tab Break"].includes(control.df.fieldtype)) continue;
			control.$wrapper.appendTo(control.df.fieldtype === "Check" ? checks : fields);
		}
		section.addClass("retail-pi-item-settings");
	}

	class ItemPanel {
		quantitySign() { return this.frm.doc.is_return ? -1 : 1; }
		returnValueAllowed(name) {
			return this.frm.doc.is_return && ["qty", "custom_foc_qty", "amount", "custom_amount_including_vat"].includes(name);
		}
		constructor(frm, parent, changed = () => {}) {
			this.frm = frm;
			// Item Link validation needs this metadata on the first selection.
			// Load it alongside form setup rather than after the user presses Enter.
			frappe.model.with_doctype("Item").catch(error => console.error(error));
			this.documentName = frm.doc.name;
			this.generation = 0;
			frappe.router.on("change", () => {
				const route = frappe.get_route();
				if (route[0] !== "Form" || route[1] !== frm.doc.doctype || route[2] !== this.documentName)
					this.clear();
			});
			const controller = frm.cscript;
			if (controller?.update_qty && !controller.__retail_panel_serial_qty) {
				const original = controller.update_qty;
				controller.update_qty = function (cdt, cdn) {
					const row = locals[cdt]?.[cdn];
					if (row?.__retail_panel_serial_total && flt(row.custom_foc_qty)) {
						const count = String(row.serial_no || "").split(/\r?\n/).filter(value => value.trim()).length;
						const total = (flt(row.qty) + flt(row.custom_foc_qty)) * flt(row.conversion_factor || 1);
						if (count === total) return;
					}
					return original.call(this, cdt, cdn);
				};
				controller.__retail_panel_serial_qty = true;
			}
			this.changed = changed;
			this.controls = {};
			this.serialItems = new Map();
			this.queue = Promise.resolve();
			this.dirtyFields = new Set();
			this.wrapper = $('<div class="retail-pi-item-panel"></div>').appendTo(parent);
			const heading = $('<div class="pi-entry-heading"></div>').appendTo(this.wrapper);
			$('<svg class="pi-entry-cart" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M2 3h3l3 13h11l3-10H6M9 21h.01M18 21h.01" stroke-linecap="round" stroke-linejoin="round"/></svg>').appendTo(heading);
			const titleGroup = $('<div class="pi-entry-title-group"></div>').appendTo(heading);
			const titleLine = $('<div class="pi-entry-title-line"></div>').appendTo(titleGroup);
			$('<span class="pi-entry-title"></span>').text(__("Quick Item Entry")).appendTo(titleLine);
			$('<span class="pi-entry-step"></span>').text(__("STEP 1: ITEM ENTRY")).appendTo(titleLine);
			$('<div class="pi-entry-subtitle"></div>').text(__("Enter: next field. Enter on the last field: add item.")).appendTo(titleGroup);
			const selectorBox = $('<div class="pi-entry-selector"></div>').appendTo(heading);
			$('<span aria-hidden="true">✎</span>').appendTo(selectorBox);
			this.selector = $('<select aria-label="Edit existing item"></select>').appendTo(selectorBox)
				.on("change", () => this.select(this.selector.val()));
			this.selector.hide();
			this.selectorButton = $('<button type="button" class="pi-entry-picker-button" aria-haspopup="dialog" aria-expanded="false"></button>').appendTo(selectorBox);
			this.picker = $('<div class="pi-entry-picker" role="dialog" hidden></div>').attr("aria-label", __(isSales(frm) ? "Find existing sales item" : "Find existing purchase item")).appendTo(selectorBox);
			this.pickerSearch = $('<input type="search" class="form-control" autocomplete="off">')
				.attr({placeholder: __("Search item / barcode…"), "aria-label": __("Search added items")}).appendTo(this.picker);
			this.pickerList = $('<div class="pi-entry-picker-list"></div>').appendTo(this.picker);
			this.selectorButton.on("click", () => {
				if (!this.picker.prop("hidden")) { this.closePicker(); return; }
				this.picker.prop("hidden", false); this.selectorButton.attr("aria-expanded", "true");
				this.pickerSearch.val(""); this.filterPicker(); this.pickerSearch[0].focus({preventScroll: true});
			});
			this.pickerSearch.on("input", () => this.filterPicker());
			this.pickerKeys = event => {
				if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); this.closePicker(); this.selectorButton[0].focus({preventScroll: true}); }
				if (["ArrowDown", "ArrowUp"].includes(event.key)) {
					event.preventDefault(); event.stopPropagation();
					const buttons = this.pickerList.find("button").toArray();
					const index = buttons.indexOf(document.activeElement), next = index + (event.key === "ArrowDown" ? 1 : -1);
					if (next < 0) this.pickerSearch[0].focus({preventScroll: true});
					else buttons[Math.min(next, buttons.length - 1)]?.focus({preventScroll: true});
				}
				if (event.key === "Enter" && event.target === this.pickerSearch[0]) {
					event.preventDefault(); event.stopPropagation(); this.pickerList.find("button").first().trigger("click");
				}
			};
			this.picker.on("keydown", this.pickerKeys);
			$(document).on("pointerdown", event => { if (!selectorBox[0].contains(event.target)) this.closePicker(); });
			this.editor = $('<div class="pi-entry-row"></div>').appendTo(this.wrapper);
			const searchCell = $('<div class="pi-entry-cell pi-entry-item"></div>').appendTo(this.editor);
			this.search = this.control(searchCell, {fieldname: "panel_item", fieldtype: "Link", options: "Item", label: __("Item / Barcode"),
				placeholder: __("Search item / packing"), get_query: () => ({filters: {disabled: 0, [isSales(frm) ? "is_sales_item" : "is_purchase_item"]: 1, has_variants: 0}}),
				onchange: () => {
					if (this.syncing || this.search.__retail_packing_busy) return;
					const code = this.search.get_value();
					// Native Link validation can finish after the packing promise.
					// That selection already owns loading this item, including errors.
					if (code === this.search.__retail_packing_selected_item) return;
					if (code && code !== this.row()?.item_code) this.run(() => this.add({item_code: code}));
				}});
			this.decorateInput(this.search, "search");
			this.search.frm = frm;
			// A standalone panel Link has no grid document or model field. Use
			// Quick Entry's save callback instead of native grid Link creation.
			this.search.new_doc = () => this.createItem();
			window.retail.purchase_packing_search?.bind(this.search, choice => this.run(() => this.add(choice)), isSales(frm));
			const barcodeLine = $('<div class="pi-entry-barcode-line"></div>').appendTo(searchCell);
			this.barcode = $('<span class="pi-entry-barcode"></span>').appendTo(barcodeLine);
			$('<div class="pi-entry-preview-label"></div>').text(__("Calculated Pricing Preview")).appendTo(this.wrapper);
			this.info = $('<div class="pi-entry-info"></div>').appendTo(this.wrapper);
			const labels = {qty: "Qty", uom: "UOM", custom_foc_qty: "FOC Qty", rate: "Purchase Excl. VAT",
				custom_rate_including_vat: "Purchase Incl. VAT",
				amount: "Amount Excl. VAT", custom_amount_including_vat: "Amount Incl. VAT", custom_vat_amount: "VAT Amount",
				custom_cur_sell_rate: "Current SP", custom_new_sell_rate: "New SP Excl. VAT", custom_new_sell_incl: "New SP Incl. VAT",
				custom_upd_sell_price: "Update SP", batch_no: "Batch No", serial_no: "Serial Numbers"};
			if (isSales(frm)) {
				labels.rate = "Sales Excl. VAT";
				labels.custom_rate_including_vat = "Sales Incl. VAT";
				labels.discount_percentage = "Discount %";
				labels.discount_amount = "Discount Amount";
				for (const name of ["custom_cur_sell_rate", "custom_new_sell_rate", "custom_new_sell_incl", "custom_upd_sell_price"]) delete labels[name];
			}
			const main = ["qty", "uom", "custom_foc_qty", "batch_no", "serial_no", "rate", "custom_rate_including_vat"];
			if (frm.doc.doctype === "Purchase Order") {
				labels.schedule_date = "Required By";
				main.splice(5, 0, "schedule_date");
				this.wrapper[0].style.setProperty("--required-by-column", "minmax(130px,1fr)");
			}
			if (frm.doc.doctype === "Sales Order") {
				labels.delivery_date = "Delivery Date";
				main.splice(5, 0, "delivery_date");
				this.wrapper[0].style.setProperty("--required-by-column", "minmax(130px,1fr)");
			}
			this.wrapper[0].style.setProperty("--foc-column", frappe.meta.get_docfield(frm.doc.doctype + " Item", "custom_foc_qty", frm.doc.name) ? "minmax(60px,.67fr)" : " ");
			for (const name of [...main, ...Object.keys(labels).filter(name => !main.includes(name))]) {
				const meta = frappe.meta.get_docfield(frm.doc.doctype + " Item", name, frm.doc.name);
				if (!meta) continue;
				const cell = $('<div class="pi-entry-cell"></div>').appendTo(name === "uom" ? barcodeLine : name === "custom_upd_sell_price" ? heading : main.includes(name) ? this.editor : this.info);
				if (name === "uom") {
					cell.addClass("pi-entry-uom");
					$('<span class="pi-entry-uom-label"></span>').text(__("Unit:")).appendTo(cell);
				}
				if (name === "custom_upd_sell_price") cell.addClass("pi-entry-toggle");
				if (name === "custom_rate_including_vat") cell.addClass("pi-entry-highlight");
				const df = {...meta, label: __(labels[name]), placeholder: main.includes(name) ? __(labels[name]) : "", hidden: 0,
					reqd: 0, description: "", mandatory_depends_on: null, read_only_depends_on: null, depends_on: null,
					read_only: Boolean(meta.read_only) || ["uom", "custom_cur_sell_rate", "custom_vat_amount"].includes(name)};
				if (name === "serial_no") { df.fieldtype = "Small Text"; df.placeholder = __("One serial number per line (Shift+Enter for a new line)"); }
				if (name === "batch_no") df.get_query = () => ({filters: {item: this.row()?.item_code, disabled: 0}});
				const control = this.controls[name] = this.control(cell, df);
				if (name === "qty" && ["Purchase Invoice", "Sales Invoice"].includes(frm.doc.doctype)) {
					// Qty commits on Enter/blur, never on the native 500 ms input debounce.
					control.$input.off("input");
					control.$input.on("input.piQtyTyping", () => { this.qtyTyping = true; });
					control.$input.on("blur.piQtyCommit", () => {
						this.flushQtyText?.(); this.qtyTyping = false;
						Promise.resolve(control.parse_validate_and_set_in_model(control.get_input_value()))
							.catch(error => { this.error = error; console.error(error); });
					});
				}
				if (["batch_no", "serial_no"].includes(name)) this.decorateInput(control, name);
				if (name === "serial_no") control.$input.on("input.piSerial", () => this.resizeSerialInput(true));
				control.df.onchange = () => {
					if (this.syncing || !this.row() || control.df.read_only || control.get_value() == this.row()[name]) return;
					this.dirtyFields.add(name); this.frm.dirty();
					if (this.draft || this.salesEdit) this.updatePreview(name, control.get_value());
				};
			}
			const actions = $('<div class="pi-entry-actions"></div>').appendTo(this.editor);
			this.applyButton = $('<button type="button" class="btn"></button>').text("+")
				.attr({"aria-label": __("Add / Update Item"), title: __("Add / Update Item (Alt+Enter)")})
				.appendTo(actions).on("click", () => this.run(() => this.apply()));
			$('<small></small>').text(__("Alt + Enter")).appendTo(actions);
			this.status = $('<div role="status" aria-live="polite" class="pi-entry-status small"></div>').appendTo(this.wrapper);
			this.resetButton = $('<button type="button" class="btn btn-link btn-xs pi-entry-clear"></button>').text("× " + __("Clear"))
				.appendTo(heading).on("click", () => this.clear());
			this.wrapper[0].addEventListener("keydown", event => {
				if (this.navigate(event)) return;
				if (!event.altKey || event.key !== "Enter" || event.repeat || this.busy) return;
				event.preventDefault(); event.stopImmediatePropagation(); this.run(() => this.apply());
			}, true);
			this.sync(true);
		}

		createItem() {
			const generation = this.generation;
			frappe.route_options = {name_field: this.search.get_label_value()};
			frappe._from_link = null;
			frappe.ui.form.make_quick_entry("Item", saved => {
				const item = saved.doc || saved;
				if (generation !== this.generation || !item.name) return;
				frappe.utils.add_link_title?.("Item", item.name, item.item_name);
				return this.run(() => this.add({item_code: item.name}));
			});
			return false;
		}

		closePicker() {
			this.picker.prop("hidden", true); this.selectorButton.attr("aria-expanded", "false");
		}
		filterPicker() {
			const search = String(this.pickerSearch.val() || "").trim().toLocaleLowerCase();
			this.pickerList.empty();
			const rows = this.rows().filter(row => [row.idx, row.item_code, row.item_name, row.barcode, row.custom_item_barcode, row.uom]
				.some(value => String(value || "").toLocaleLowerCase().includes(search)));
			for (const row of rows) $('<button type="button" class="pi-entry-picker-option"></button>')
				.text(`${row.idx}. ${row.item_name || row.item_code} (${row.uom || ""})`)
				.appendTo(this.pickerList).on("click", async () => {
					await this.select(row.name); this.closePicker();
					if (this.name === row.name) this.controls.qty?.set_focus();
				});
			if (!rows.length) $('<div class="pi-entry-picker-empty"></div>').text(__("No matching items")).appendTo(this.pickerList);
		}

		navigate(event) {
			if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey || this.busy) return false;
			const controls = [this.search, ...Object.values(this.controls)];
			const current = controls.find(control => control.$input?.[0] === event.target);
			if (!current || current.df.read_only) return false;
			// Keep open Item/Batch suggestions usable with their native arrow keys.
			if (current.awesomplete?.opened || event.target.getAttribute("aria-expanded") === "true") return false;
			const consume = () => { event.preventDefault(); event.stopImmediatePropagation(); };
			if (event.key === "Tab" && !event.shiftKey && current === this.controls.qty) {
				consume(); this.focusScan(); return true;
			}
			if (!["Enter", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return false;
			const inputs = controls.filter(control => !control.df.read_only).map(control => control.$input?.[0])
				.filter(input => input && !input.disabled && !input.readOnly && input.getClientRects().length);
			inputs.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top
				|| a.getBoundingClientRect().left - b.getBoundingClientRect().left);
			const index = inputs.indexOf(event.target);
			if (index < 0) return false;
			if (event.key === "Enter") {
				// Shift+Enter keeps multiline serial entry available.
				if (event.shiftKey || (current === this.search && !this.row())) return false;
				consume();
				if (event.repeat) return true;
				this.run(async () => {
					await this.flushFocused();
					const next = inputs.slice(index + 1).find(input => !input.disabled && !input.readOnly && input.getClientRects().length);
					if (next) { next.focus({preventScroll: true}); if (next.type !== "checkbox") next.select?.(); }
					else await this.apply();
				});
				return true;
			}
			let next;
			if (["ArrowLeft", "ArrowRight"].includes(event.key)) {
				next = inputs[index + (event.key === "ArrowRight" ? 1 : -1)];
			} else {
				const rect = event.target.getBoundingClientRect(), down = event.key === "ArrowDown";
				const candidates = inputs.filter(input => {
					const top = input.getBoundingClientRect().top;
					return down ? top > rect.top + 8 : top < rect.top - 8;
				});
				const score = input => {
					const other = input.getBoundingClientRect();
					return Math.abs(other.top - rect.top) * 4 + Math.abs(other.left + other.width / 2 - rect.left - rect.width / 2);
				};
				candidates.sort((a, b) => score(a) - score(b)); next = candidates[0];
			}
			consume();
			if (next) { next.focus({preventScroll: true}); if (next.type !== "checkbox") next.select?.(); }
			return true;
		}

		decorateInput(control, kind) {
			const paths = {search: '<circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/>',
				batch_no: '<path d="M3 3h8l10 10-8 8L3 11Z"/><circle cx="7.5" cy="7.5" r="1"/>',
				serial_no: '<path d="M3 8V3h5m8 0h5v5M3 16v5h5m8 0h5v-5M7 7v10m3-10v10m4-10v10m3-10v10"/>'};
			control.$wrapper.addClass("pi-entry-with-icon");
			control.$input?.parent().css("position", "relative").append(`<svg class="pi-entry-field-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">${paths[kind]}</svg>`);
		}

		control(parent, df) {
			const control = frappe.ui.form.make_control({parent, df, render_input: true});
			control.set_focus = () => control.$input?.[0]?.focus({preventScroll: true});
			return control;
		}
		row() { return this.draft?.row || this.salesEdit?.row || (this.frm.doc.items || []).find(row => row.name === this.name && row.item_code); }
		rows() { return (this.frm.doc.items || []).filter(row => row.item_code && !row.custom_foc_parent); }
		lookup(request) {
			if (!this.reads || !readMethods.has(request.method)) return null;
			const args = request.args || {};
			const prepared = this.preparedPurchase;
			if (prepared && args.item_code === prepared.message.item_code) {
				const message = prepared.message;
				if (request.method.endsWith(".get_item_selling_vat_rate") && Object.hasOwn(message, "selling_vat_rate")) return Promise.resolve({message: message.selling_vat_rate});
				if (request.method.endsWith(".get_standard_selling_rate") && args.uom === message.uom && Object.hasOwn(message, "selling_rate"))
					return Promise.resolve({message: message.selling_rate});
				if (request.method.endsWith(".get_transaction_item_vat_rate") && Object.hasOwn(message, "purchase_vat_rate") &&
					args.child_doctype === this.frm.doc.doctype + " Item" && args.parent_doctype === this.frm.doc.doctype &&
					(args.item_tax_template || "") === (message.details?.item_tax_template || "") &&
					!this.frm.doc.custom_trading_vat_disabled)
					return Promise.resolve({message: message.purchase_vat_rate});
			}
			const key = JSON.stringify([request.method, Object.keys(args).sort().filter(k => args[k] != null).map(k => [k, args[k]])]);
			if (!this.reads.has(key)) this.reads.set(key, Promise.resolve(frappe.call(request)).catch(error => {this.reads.delete(key); throw error;}));
			return this.reads.get(key);
		}
		run(action) {
			const generation = this.generation;
			this.queue = this.queue.then(async () => {
				if (!allowed(this.frm) || generation !== this.generation) return;
				this.busy = true; this.buttons(true); this.status.text(__("Loading…"));
				try { await action(); this.status.empty(); }
				catch (error) {
					const detail = error?.message || error?.statusText;
					this.status.text(detail ? __("Could not finish item entry: {0}", [detail]) :
						__("Could not finish item entry. A required request failed; check the item row before retrying."));
					throw error;
				}
				finally { this.busy = false; this.buttons(false); }
			});
			// Keep the next action usable after an error, while exposing failure to Save.
			this.queue = this.queue.catch(error => { this.error = error; console.error(error); });
			return this.queue;
		}
		buttons(disabled) { this.wrapper.find("button").prop("disabled", disabled); }
		async select(name) {
			if (name === this.name) return;
			if (this.busy || this.draft || this.dirtyFields.size) {
				this.selector.val(this.name || "");
				this.status.text(__("Apply the current changes before selecting another item.")); return;
			}
			this.draft = null; this.salesEdit = null; this.name = name;
			const row = this.row();
			if (row && !this.serialItems.has(row.item_code)) {
				const {message} = await frappe.db.get_value("Item", row.item_code, ["has_serial_no", "has_batch_no"]);
				this.serialItems.set(row.item_code, message || {});
			}
			if (row && isSales(this.frm)) {
				const {message} = await frappe.call({method: "retail.domains.transactions.vat.get_transaction_item_vat_rate", args: {
					item_code: row.item_code, child_doctype: row.doctype, parent_doctype: this.frm.doc.doctype,
					item_tax_template: row.item_tax_template, company: this.frm.doc.company,
					custom_trading_vat_disabled: this.frm.doc.custom_trading_vat_disabled || 0,
				}});
				if (this.name !== name) return;
				this.salesEdit = this.salesRowPreview(row, {purchase_vat_rate: message, item: this.serialItems.get(row.item_code)});
			}
			this.sync(true);
		}
		bindScanner() {
			const field = this.frm.fields_dict.scan_barcode;
			this.scanField = field;
			if (field && !field.__retail_pi_no_scroll_focus) {
				const focus = field.set_focus;
				field.set_focus = () => allowed(this.frm) ? field.$input?.[0]?.focus({preventScroll: true}) : focus.call(field);
				field.__retail_pi_no_scroll_focus = true;
			}
			const owns = () => allowed(this.frm) && window.cur_frm === this.frm && !this.frm.__quick_receipt?.dialog?.$wrapper.is(":visible");
			const consume = () => {
				const barcode = String(field?.$input?.val() || field?.value || "").trim();
				if (!barcode) return Promise.resolve();
				field.set_input(""); field.value = ""; field.last_value = ""; this.frm.doc.scan_barcode = "";
				return this.run(() => this.add({search_value: barcode, barcode}, true));
			};
			const scanner = this.frm.cscript?.barcode_scanner;
			if (scanner && !scanner.__retail_pi_panel) {
				const process = scanner.process_scan;
				scanner.process_scan = function (...args) { return owns() ? consume() : process.apply(this, args); };
				scanner.__retail_pi_panel = true;
			}
			if (frappe._retail_pi_panel_keys) window.removeEventListener("keydown", frappe._retail_pi_panel_keys, true);
			frappe._retail_pi_panel_keys = event => {
				if (window.cur_frm !== this.frm || !allowed(this.frm) || event.isComposing) return;
				const quick = this.frm.__quick_receipt;
				const active = quick?.dialog?.$wrapper.is(":visible") ? quick.itemPanel : this;
				if (!active || (frappe.ui.open_dialogs?.length && active === this)) return;
				if (active.picker[0].contains(event.target) &&
					(["Escape", "ArrowDown", "ArrowUp"].includes(event.key) || (event.key === "Enter" && event.target === active.pickerSearch[0]))) {
					active.pickerKeys(event); return;
				}
				if (active.captureQtyScan(event)) return;
				if (active.navigate(event)) return;
				if (event.altKey && event.key === "Enter") {
					event.preventDefault(); event.stopImmediatePropagation();
					if (!event.repeat && !active.busy) active.run(() => active.apply()); return;
				}
				if (active !== this && event.target === active.scanField?.$input?.[0] && !event.altKey && !event.metaKey &&
					(["Enter", "Tab"].includes(event.key) || (event.ctrlKey && ["j", "m"].includes(event.key.toLowerCase())))) {
					event.preventDefault(); event.stopImmediatePropagation(); if (!event.repeat) quick.scan(); return;
				}
				if (!owns() || event.target !== field?.$input?.[0] || event.altKey || event.metaKey) return;
				if (!["Enter", "Tab"].includes(event.key) && !(event.ctrlKey && ["j", "m"].includes(event.key.toLowerCase()))) return;
				event.preventDefault(); event.stopImmediatePropagation(); if (!event.repeat) consume();
			};
			window.addEventListener("keydown", frappe._retail_pi_panel_keys, true);
		}
		focusQty() {
			this.controls.qty?.set_focus();
			this.controls.qty?.$input?.[0]?.select();
		}
		captureQtyScan(event) {
			const input = this.controls.qty?.$input?.[0];
			if (event.target !== input || event.isComposing || event.altKey || event.metaKey) return false;
			const suffix = ["Enter", "Tab"].includes(event.key) ||
				(event.ctrlKey && ["j", "m"].includes(event.key.toLowerCase()));
			if (["Purchase Invoice", "Sales Invoice"].includes(this.frm.doc.doctype)) {
				// Let the browser insert every character immediately. Observe scanner
				// bursts without buffering or rewriting normal quantity input.
				const now = Date.now();
				if (now - (this.qtyScanLastKey || 0) > 80) this.qtyScanText = "";
				const buffered = this.qtyScanText || "";
				const quantityText = /[.,]/.test(buffered) || (/^\d+$/.test(buffered) && buffered.length < 6);
				if (suffix && buffered.length >= 3 && !quantityText) {
					event.preventDefault(); event.stopImmediatePropagation();
					this.qtyScanText = "";
					if (this.qtyScanOrigin) {
						input.value = this.qtyScanOrigin.value;
						input.setSelectionRange(this.qtyScanOrigin.start, this.qtyScanOrigin.end);
					}
					if (!event.repeat) this.run(() => this.add({search_value: buffered, barcode: buffered}, true));
					return true;
				}
				if (event.ctrlKey || event.key.length !== 1) { this.qtyScanText = ""; return false; }
				if (!buffered) this.qtyScanOrigin = {value: input.value, start: input.selectionStart, end: input.selectionEnd};
				this.qtyScanText = buffered + event.key;
				this.qtyScanLastKey = now;
				return false;
			}
			const flush = () => {
				clearTimeout(this.qtyScanTimer);
				const text = this.qtyScanText || "";
				this.qtyScanText = "";
				if (text) {
					input.setRangeText(text, input.selectionStart, input.selectionEnd, "end");
					input.dispatchEvent(new Event("input", {bubbles: true}));
					if (this.frm.doc.doctype !== "Purchase Invoice")
						input.dispatchEvent(new Event("change", {bubbles: true}));
				}
			};
			if (this.frm.doc.doctype === "Purchase Invoice") this.flushQtyText = flush;
			const buffered = this.qtyScanText || "";
			const quantityText = this.frm.doc.doctype === "Purchase Invoice" &&
				(/[.,]/.test(buffered) || (/^\d+$/.test(buffered) && buffered.length < 6));
			if (suffix && buffered.length >= 3 && !quantityText) {
				event.preventDefault(); event.stopImmediatePropagation();
				clearTimeout(this.qtyScanTimer);
				const barcode = this.qtyScanText; this.qtyScanText = "";
				if (!event.repeat) this.run(() => this.add({search_value: barcode, barcode}, true));
				return true;
			}
			if (event.ctrlKey || event.key.length !== 1) { flush(); return false; }
			// Hold rapid scanner bursts until their terminator, preserving Qty.
			event.preventDefault(); event.stopImmediatePropagation();
			this.qtyScanText = (this.qtyScanText || "") + event.key;
			clearTimeout(this.qtyScanTimer);
			this.qtyScanTimer = setTimeout(flush, 80);
			return true;
		}

		vatRowsSignature() {
			return JSON.stringify((this.frm.doc.items || []).map(row => [row.name, row.item_code, row.item_tax_template]));
		}
		context() {
			const doc = this.frm.doc;
			return JSON.stringify([doc.company, doc.supplier, doc.customer, doc.quotation_to, doc.party_name, doc.delivery_date, doc.valid_till, doc.currency, doc.conversion_rate, doc.buying_price_list, doc.selling_price_list,
				doc.is_return, doc.return_against, doc.is_pos, doc.pos_profile, doc.custom_van_warehouse, doc.custom_trading_vat_disabled,
				doc.price_list_currency, doc.plc_conversion_rate, doc.set_warehouse, doc.posting_date, doc.update_stock,
				doc.transaction_type, doc.tax_category, doc.cost_center, doc.ignore_pricing_rule, doc.transaction_date, doc.schedule_date,
				(doc.taxes || []).map(t => [t.account_head, t.rate, t.charge_type, t.category, t.included_in_print_rate])]);
		}
		clear() {
			this.qtyTyping = false;
			clearTimeout(this.qtyScanTimer); this.qtyScanText = "";
			this.generation++;
			this.draft = null; this.salesEdit = null; delete this.salesPricing; this.name = null; this.dirtyFields.clear(); this.error = null;
			this.closePicker();
			const field = this.scanField;
			if (field) { field.set_input(""); field.value = ""; field.last_value = ""; }
			this.sync(true); this.status.empty();
		}
		focusScan() {
			(this.scanField || this.frm.fields_dict.scan_barcode)?.$input?.[0]?.focus({preventScroll: true});
		}
		async add(scan, keepScan = false) {
			const generation = this.generation;
			if (!(isSales(this.frm) ? salesParty(this.frm) : this.frm.doc.supplier) || ((this.frm.doc.doctype === "Purchase Receipt" || this.frm.doc.update_stock) && !(this.frm.doc.set_warehouse || (isSales(this.frm) && this.frm.doc.custom_van_warehouse))))
				frappe.throw(__(isSales(this.frm) ? "Select the customer or quotation party, and Warehouse when updating stock, first." : "Select Supplier and Warehouse (when updating stock) first."));
			if (!this.draft && this.dirtyFields.size) await this.applyEdits();
			this.salesEdit = null;
			const context = this.context();
			const current = this.draft;
			const barcode = scan.search_value || scan.barcode;
			if (keepScan && current && current.context === context && !current.message.serial_no &&
				((barcode && current.row.barcode === barcode) || (scan.item_code === current.row.item_code && scan.uom === current.row.uom))) {
				this.qtyTyping = false;
				this.updatePreview("qty", flt(current.row.qty) + this.quantitySign()); this.focusQty(); return;
			}
			const empty = (this.frm.doc.items || []).find(row => !row.item_code);
			const {message} = await frappe.call({method: isSales(this.frm) ? "retail.domains.sales.invoice_item_panel.fill_line" : "retail.domains.purchase.line_fill.fill_line", args: {
				doc: this.frm.doc, item_code: scan.item_code, uom: scan.uom, barcode: scan.barcode,
				search_value: scan.search_value, child_name: empty?.name || "pi-panel-preview", qty: this.quantitySign(),
				...(this.frm.doc.doctype === "Sales Invoice" ? {bundle_vat: 1} : {}),
			}});
			// Leaving the document or clearing the panel cancels pending lookups.
			if (generation !== this.generation) return;
			if (context !== this.context()) frappe.throw(__("Document settings changed. Scan or select the item again."));
			if (message?.warehouse && !message.item_code) { await this.frm.set_value("set_warehouse", message.warehouse); return; }
			if (message?.scale_barcode_type) frappe.throw(__("Use the standard item entry for this scale barcode."));
			if (!message?.item_code) frappe.throw(__("Cannot find Item with this barcode or item code."));
			const row = window.retail.purchaseLine.previewRow(this.frm, message);
			if (this.frm.doc.is_return) {
				row.qty = -1;
				window.retail.purchaseLine.previewAmounts(row, message);
			}
			if (this.frm.doc.doctype === "Purchase Order") row.schedule_date = this.frm.doc.schedule_date || "";
			if (this.frm.doc.doctype === "Sales Order") row.delivery_date = this.frm.doc.delivery_date || "";
			row.custom_packing_detail = scan.packing_id || "";
			this.serialItems.set(row.item_code, message.item || {});
			this.qtyTyping = false;
			this.draft = {row, message, context, vatRows: this.vatRowsSignature(), childName: empty?.name || "pi-panel-preview"};
			this.rememberSalesPreview();
			this.name = null; this.dirtyFields.clear(); this.error = null;
			this.frm.dirty(); this.sync(true);
			this.focusQty();
		}
		updatePreview(field, value) {
			const preview = this.draft || this.salesEdit;
			const row = preview.row, message = preview.message;
			if (isSales(this.frm) && preview.salesBase == null)
				preview.salesBase = this.salesDiscountBase(row);
			if (field === "qty" && this.frm.doc.is_return) value = -Math.abs(flt(value));
			row[field] = value;
			const qty = flt(row.qty), vat = 1 + flt(message.purchase_vat_rate) / 100;
			if (field === "custom_rate_including_vat") row.rate = vat ? flt(value) / vat : flt(value);
			if (field === "amount" && qty) row.rate = flt(value) / qty;
			if (field === "custom_amount_including_vat" && qty) row.rate = vat ? flt(value) / qty / vat : flt(value) / qty;
			if (field === "custom_new_sell_incl") row.custom_new_sell_rate = flt(value) / (1 + flt(message.selling_vat_rate) / 100);
			if (["custom_new_sell_rate", "custom_new_sell_incl"].includes(field)) row.custom_upd_sell_price = 1;
			if (isSales(this.frm) && ["rate", "custom_rate_including_vat", "amount", "custom_amount_including_vat"].includes(field)) {
				preview.salesBase = flt(row.rate);
				preview.salesPriceInput = ["custom_rate_including_vat", "custom_amount_including_vat"].includes(field)
					? {field: "custom_rate_including_vat", value: preview.salesBase * vat}
					: {field: "rate", value: preview.salesBase};
				delete preview.salesDiscountInput;
				row.discount_percentage = row.discount_amount = 0;
				this.dirtyFields.delete("discount_percentage"); this.dirtyFields.delete("discount_amount");
			}
			if (isSales(this.frm) && ["discount_percentage", "discount_amount"].includes(field)) {
				const base = preview.salesBase;
				if (flt(value) < 0 || (field === "discount_percentage" ? flt(value) > 100 : flt(value) > base))
					frappe.throw(__("Discount must be between zero and the entered selling price (maximum 100%)."));
				preview.salesDiscountInput = {field, value};
				row.rate = field === "discount_percentage" ? base * (1 - flt(value) / 100) : base - flt(value);
				row.discount_amount = base - row.rate;
				row.discount_percentage = base ? row.discount_amount / base * 100 : 0;
			}
			window.retail.purchaseLine.previewAmounts(row, message);
			this.sync(true);
			if (field === "qty") this.prefetchSalesDraft();
		}
		async refreshDraftContext() {
			const draft = this.draft;
			await new Promise(resolve => frappe.after_ajax(resolve));
			const context = this.context();
			if (!draft || draft.context === context) return;
			if (!(isSales(this.frm) ? salesParty(this.frm) : this.frm.doc.supplier) || ((this.frm.doc.doctype === "Purchase Receipt" || this.frm.doc.update_stock) && !(this.frm.doc.set_warehouse || (isSales(this.frm) && this.frm.doc.custom_van_warehouse))))
				frappe.throw(__(isSales(this.frm) ? "Select the customer or quotation party, and Warehouse when updating stock, first." : "Select Supplier and Warehouse (when updating stock) first."));
			// Resolve against the current purchase document instead of rejecting a staged entry.
			// Only explicit panel edits override fresh defaults; the current quantity
			// also includes repeated scans, which do not mark the Qty control dirty.
			const edits = [...this.dirtyFields].map(name => [name, draft.row[name]]);
			const {message} = await frappe.call({method: isSales(this.frm) ? "retail.domains.sales.invoice_item_panel.fill_line" : "retail.domains.purchase.line_fill.fill_line", args: {
				doc: this.frm.doc, item_code: draft.row.item_code, uom: draft.row.uom,
				barcode: draft.row.barcode, child_name: draft.childName, qty: this.quantitySign(),
				...(this.frm.doc.doctype === "Sales Invoice" ? {bundle_vat: 1} : {}),
			}});
			if (context !== this.context()) frappe.throw(__("Document settings are still updating. Try adding the item again."));
			if (message?.item_code !== draft.row.item_code) frappe.throw(__("Cannot resolve the selected item for this document."));
			const row = window.retail.purchaseLine.previewRow(this.frm, message);
			if (this.frm.doc.is_return) {
				row.qty = -1;
				window.retail.purchaseLine.previewAmounts(row, message);
			}
			if (this.frm.doc.doctype === "Purchase Order") row.schedule_date = this.frm.doc.schedule_date || "";
			if (this.frm.doc.doctype === "Sales Order") row.delivery_date = this.frm.doc.delivery_date || "";
			row.custom_packing_detail = draft.row.custom_packing_detail;
			this.draft = {...draft, row, message, context, vatRows: this.vatRowsSignature()};
			this.rememberSalesPreview();
			this.updatePreview("qty", draft.row.qty);
			for (const [name, value] of edits) {
				if (isSales(this.frm) && ["rate", "custom_rate_including_vat", "amount", "custom_amount_including_vat", "discount_percentage", "discount_amount"].includes(name)) continue;
				this.updatePreview(name, value);
			}
			if (isSales(this.frm)) {
				for (const input of [draft.salesPriceInput, draft.salesDiscountInput].filter(Boolean)) this.updatePreview(input.field, input.value);
			}
			this.sync(true);
		}

		async apply() {
			if (this.frm.doc.doctype !== "Purchase Invoice") return this.applyChanges();
			// Finish earlier native field work before taking the rollback boundary.
			await this.flushFocused();
			if (!this.draft && !this.dirtyFields.size) return this.applyChanges();
			return this.withApplyRollback(() => this.applyChanges());
		}
		async withApplyRollback(action) {
			if (this.frm.doc.doctype !== "Purchase Invoice" || this.purchaseApplyActive) return action();
			await new Promise(resolve => frappe.after_ajax(resolve));
			const doc = this.frm.doc, generation = this.generation;
			const snapshot = JSON.parse(JSON.stringify(doc, (key, value) =>
				key.startsWith("__retail_") || typeof value === "function" ? undefined : value));
			const draft = this.draft && {...this.draft, row: {...this.draft.row}};
			const name = this.name, dirtyFields = new Set(this.dirtyFields);
			const inputs = Object.fromEntries(Object.entries(this.controls).map(([key, control]) => [key, control.get_value()]));
			const vatKey = this.frm.__retail_vat_tax_key;
			// Keep other user edits outside this short native calculation boundary.
			frappe.dom.freeze(__("Applying item changes…"));
			this.purchaseApplyActive = true;
			try {
				return await action();
			} catch (error) {
				// The failing request may follow an inserted/merged row or a quantity
				// handler. Drain its callbacks, then restore the complete unsaved state,
				// including taxes, totals, tracking and FOC children, without recalculating.
				await new Promise(resolve => frappe.after_ajax(resolve));
				if (this.frm.doc === doc && generation === this.generation) {
					clearTimeout(this.frm.__retail_vat_tax_rows_timer);
					this.frm.__retail_vat_tax_rows_generation = (this.frm.__retail_vat_tax_rows_generation || 0) + 1;
					frappe.model.sync(snapshot);
					// Native model sync treats explicit nulls as missing keys. Keep
					// deliberate blank values identical to the pre-Apply document.
					const restoreNulls = (source, target) => {
						for (const [field, value] of Object.entries(source)) {
							if (value === null) target[field] = null;
							else if (typeof value === "object" && target[field]) restoreNulls(value, target[field]);
						}
					};
					restoreNulls(snapshot, doc);
					this.frm.__retail_vat_tax_key = vatKey;
					this.draft = draft; this.name = name; this.dirtyFields = dirtyFields;
					this.frm.refresh_fields();
					this.sync(true);
					// Existing-row edits live in controls until Apply succeeds.
					if (!draft) for (const field of dirtyFields) this.controls[field]?.set_input(inputs[field]);
					this.error = error;
				}
				throw error;
			} finally {
				this.purchaseApplyActive = false;
				frappe.dom.unfreeze();
			}
		}
		async applyChanges() {
			if (!allowed(this.frm)) {
				if (this.draft || this.dirtyFields.size) frappe.throw(__("Clear pending panel changes before changing the document type."));
				return;
			}
			await this.flushFocused();
			if (!this.draft) { await this.applyEdits(); this.clear(); this.changed(); this.focusScan(); return; }
			await this.refreshDraftContext();
			if (isSales(this.frm)) { await this.applySalesDraft(); return; }
			const draft = this.draft, qty = flt(draft.row.qty);
			if (this.frm.doc.doctype === "Purchase Order") {
				draft.row.schedule_date ||= this.frm.doc.schedule_date || "";
				this.dirtyFields.add("schedule_date");
			}
			for (const [name, control] of Object.entries(this.controls)) {
				if (!control.df.read_only && ["Float", "Currency", "Percent"].includes(control.df.fieldtype) && flt(draft.row[name]) < 0 && !this.returnValueAllowed(name))
					frappe.throw(__("Quantities and rates cannot be negative."));
			}
			if (qty * this.quantitySign() <= 0) frappe.throw(__(this.frm.doc.is_return ? "Return Qty must be less than zero." : "Qty must be greater than zero."));
			this.validateSerials(draft.row, draft.message.item);
			const preparedEdits = [...this.dirtyFields].map(name => [name, draft.row[name]]);
			if (!this.dirtyFields.has("qty")) preparedEdits.push(["qty", qty]);
			const reuseVat = draft.vatRows === this.vatRowsSignature() && draft.message.vat_tax && !draft.message.vat_tax.vat_disabled;
			this.preparedPurchase = {message: draft.message};
			this.reads = new Map(); this.frm.__retail_active_pi_panel = this;
			try {
				const commit = async () => {
					const focusToken = this.frm.__retail_pi_panel_focus_token = (this.frm.__retail_pi_panel_focus_token || 0) + 1;
					this.frm.__retail_purchase_scan_active = true;
					setTimeout(() => { if (this.frm.__retail_pi_panel_focus_token === focusToken) this.frm.__retail_purchase_scan_active = false; }, 600);
					let row = draft.row.serial_no ? null : window.retail.purchaseLine.lineMatch(this.frm, draft.row);
					if (row && this.frm.doc.doctype === "Purchase Order" && row.schedule_date !== draft.row.schedule_date) row = null;
					if (row) {
						window.retail.purchaseLine.bump(this.frm, row, {...draft.message, qty});
						this.dirtyFields.delete("qty");
						const qtyEdit = preparedEdits.findIndex(([name]) => name === "qty");
						if (qtyEdit >= 0) preparedEdits.splice(qtyEdit, 1);
					} else {
						row = (this.frm.doc.items || []).find(item => !item.item_code) || this.frm.add_child("items");
						const message = {...draft.message, qty: this.quantitySign()};
						if (message.vat_tax?.item_tax_rates) message.vat_tax = {...message.vat_tax,
							item_tax_rates: {...message.vat_tax.item_tax_rates, [row.name]: message.vat_tax.item_tax_rates[draft.childName]}};
						window.retail.purchaseLine.applyPrepared(this.frm, row, message);
						await window.retail.purchaseLine.ready(row);
						row.custom_packing_detail = draft.row.custom_packing_detail;
						this.dirtyFields.add("qty");
					}
					if (reuseVat && (row.item_tax_template || "") === (draft.row.item_tax_template || "")) {
						const setup = draft.message.vat_tax;
						const rates = {...setup.item_tax_rates};
						if (Object.hasOwn(rates, draft.childName)) {
							rates[row.name] = rates[draft.childName];
							if (row.name !== draft.childName) delete rates[draft.childName];
						}
						this.preparedPurchase.vat = window.retail.transaction_items?.preparePanelVat?.(this.frm, {...setup, item_tax_rates: rates});
					}
					this.draft = null; this.name = row.name;
					if (this.dirtyFields.has("qty")) this.controls.qty.set_input(qty);
					if (this.dirtyFields.size) await this.applyEdits(false, preparedEdits);
					else await window.retail.transaction_items?.flushVatTaxRows?.(this.frm, this.preparedPurchase.vat);
					this.clear(); this.changed(); this.focusScan();
				};
				const batch = window.retail.transaction_items?.withTrackingUpdates;
				if (batch) await batch(this.frm, commit);
				else await commit();
			} finally {
				this.preparedPurchase = null; this.reads = null; delete this.frm.__retail_active_pi_panel;
			}
		}
		async applySalesDraft() {
			const generation = this.generation;
			const draft = this.draft, qty = flt(draft.row.qty);
			if (qty * this.quantitySign() <= 0) frappe.throw(__(this.frm.doc.is_return ? "Return Qty must be less than zero." : "Qty must be greater than zero."));
			if (this.frm.doc.update_stock) this.validateSerials(draft.row, draft.message.item);
			if (this.frm.doc.doctype === "Sales Order") {
				draft.row.delivery_date ||= this.frm.doc.delivery_date || "";
				this.dirtyFields.add("delivery_date");
			}
			const edits = [...this.dirtyFields].map(name => [name, draft.row[name]]);
			for (const [name, value] of edits) {
				if (["Float", "Currency", "Percent"].includes(this.controls[name].df.fieldtype) && flt(value) < 0 && !this.returnValueAllowed(name))
					frappe.throw(__("Quantities and rates cannot be negative."));
			}
			let row = null;
			if (!draft.row.serial_no && !draft.row.batch_no)
				row = window.retail.purchaseLine.lineMatch(this.frm, draft.row);
			if (row && (row.sales_order || row.delivery_note || row.sales_invoice || row.batch_no || row.serial_no)) row = null;
			if (row && this.frm.doc.doctype === "Sales Order" && row.delivery_date !== draft.row.delivery_date) row = null;
			const existingPricing = row && !draft.salesPriceInput && !draft.salesDiscountInput
				? Object.fromEntries(["rate", "price_list_rate", "base_price_list_rate", "margin_type", "margin_rate_or_amount",
					"rate_with_margin", "base_rate_with_margin", "discount_percentage", "discount_amount"].map(name => [name, row[name]])) : null;
			const totalQty = flt(row?.qty) + qty;
			const target = row || (this.frm.doc.items || []).find(item => !item.item_code);
			const context = this.context();
			// Resolve native customer pricing for the final quantity, including
			// quantity rules, before installing the prepared row and explicit edits.
			const message = this.frm.doc.doctype === "Sales Invoice"
				? await this.resolveSalesPreparation(draft)
				: (await frappe.call({method: "retail.domains.sales.invoice_item_panel.fill_line", args: {
					doc: this.frm.doc, item_code: draft.row.item_code, uom: draft.row.uom,
					barcode: draft.row.barcode, qty: totalQty, child_name: target?.name || draft.childName, bundle_vat: 1,
				}})).message;
			if (generation !== this.generation) return;
			if (context !== this.context()) frappe.throw(__("Document settings changed. Try adding the item again."));
			if (message?.item_code !== draft.row.item_code) frappe.throw(__("Cannot resolve the selected item."));
			row ||= target || this.frm.add_child("items");
			// Reuse only the fresh final-quantity response during this commit.
			// Special invoice VAT contexts retain their normal read path.
			this.preparedPurchase = !this.frm.doc.is_consolidated && !this.frm.doc.return_against ? {message} : null;
			this.reads = new Map(); this.frm.__retail_active_pi_panel = this;
			try {
				const commit = async () => {
					window.retail.purchaseLine.applyPrepared(this.frm, row, {
						...message, qty: totalQty, details: {...message.details, ...existingPricing},
					});
					row.custom_packing_detail = draft.row.custom_packing_detail;
					for (const field of ["batch_no", "serial_no"]) {
						if (draft.row[field] && !edits.some(([name]) => name === field)) edits.push([field, draft.row[field]]);
					}
					await window.retail.purchaseLine.ready(row);
					await this.ready(row);
					if (this.preparedPurchase && context === this.context()) {
						this.preparedPurchase.vat = this.prepareSalesVat(message, row, target?.name || draft.childName);
					}
					// Quantity was applied above; a repeated scan must add to an existing row.
					const prepared = edits.filter(([name]) => name !== "qty");
					// A matching row can have a different quantity or margin. Apply the
					// staged unit rate last so native totals and discounts match the entry.
					if (edits.some(([name]) => ["rate", "custom_rate_including_vat", "amount",
						"custom_amount_including_vat", "discount_percentage", "discount_amount"].includes(name))) {
						const rateIndex = prepared.findIndex(([name]) => name === "rate");
						if (rateIndex >= 0) prepared.splice(rateIndex, 1);
						prepared.push(["rate", draft.row.rate]);
					}
					this.salesPricing = draft;
					this.draft = null; this.name = row.name;
					this.dirtyFields = new Set(prepared.map(([name]) => name));
					await this.ready(row);
					await this.applyEdits(false, prepared);
					// applyEdits already awaits VAT/totals and refreshes the grid when
					// fields were edited. Plain additions still need that finalization.
					if (!prepared.length) {
						await window.retail.transaction_items?.flushVatTaxRows?.(this.frm, this.preparedPurchase?.vat);
						this.frm.refresh_field("items");
					}
					this.clear(); this.changed(); this.focusScan();
				};
				const batch = window.retail.transaction_items?.withTrackingUpdates;
				if (this.frm.doc.doctype === "Sales Invoice" && batch) await batch(this.frm, commit);
				else await commit();
			} finally {
				this.preparedPurchase = null; this.reads = null; delete this.frm.__retail_active_pi_panel;
			}
		}


		salesPreparationTarget(draft) {
			let row = !draft.row.serial_no && !draft.row.batch_no
				? window.retail.purchaseLine.lineMatch(this.frm, draft.row) : null;
			if (row && (row.sales_order || row.delivery_note || row.sales_invoice || row.batch_no || row.serial_no)) row = null;
			const target = row || (this.frm.doc.items || []).find(item => !item.item_code);
			return {qty: flt(row?.qty) + flt(draft.row.qty), childName: target?.name || draft.childName};
		}
		salesPreparationKey(draft, target = this.salesPreparationTarget(draft)) {
			// This is a staged form entry, never an across-item/master price cache.
			// Any document/business-field change invalidates its prepared result.
			return JSON.stringify([this.frm.doc, draft.row.item_code, draft.row.uom,
				draft.row.barcode, target.qty, target.childName], (key, value) =>
				key.startsWith("__") || typeof value === "function" ? undefined : value);
		}
		rememberSalesPreview() {
			if (this.frm.doc.doctype !== "Sales Invoice" || !this.draft ||
				this.frm.doc.is_consolidated || this.frm.doc.return_against) return;
			const draft = this.draft, target = this.salesPreparationTarget(draft);
			if (target.qty === this.quantitySign()) draft.salesPreparation = {key: this.salesPreparationKey(draft, target), message: draft.message};
			else this.prefetchSalesDraft();
		}
		prefetchSalesDraft() {
			if (this.frm.doc.doctype !== "Sales Invoice" || !this.draft) return;
			const draft = this.draft, key = this.salesPreparationKey(draft), generation = this.generation;
			this.resolveSalesPreparation(draft).catch(() => {
				if (generation !== this.generation || this.draft !== draft ||
					key !== this.salesPreparationKey(draft)) return;
				this.status.text(__("Could not refresh item pricing. Use Add Item to retry."));
			});
		}
		async resolveSalesPreparation(draft) {
			const target = this.salesPreparationTarget(draft), key = this.salesPreparationKey(draft, target);
			const known = draft.salesPreparation;
			if (known?.key === key) return known.message || known.pending;
			const preparation = {key}, generation = this.generation;
			draft.salesPreparation = preparation;
			preparation.pending = (async () => {
				try {
					const {message} = await frappe.call({method: "retail.domains.sales.invoice_item_panel.fill_line", args: {
						doc: this.frm.doc, item_code: draft.row.item_code, uom: draft.row.uom,
						barcode: draft.row.barcode, qty: target.qty, child_name: target.childName, bundle_vat: 1,
					}});
					if (generation !== this.generation || this.draft !== draft || key !== this.salesPreparationKey(draft))
						throw new Error(__("Item or document settings changed. Try adding the item again."));
					if (message?.item_code !== draft.row.item_code) frappe.throw(__("Cannot resolve the selected item."));
					preparation.message = message;
					return message;
				} catch (error) {
					if (draft.salesPreparation === preparation) delete draft.salesPreparation;
					throw error;
				}
			})();
			return preparation.pending;
		}


		prepareSalesVat(message, row, childName) {
			const setup = message.vat_tax;
			if (!setup || setup.vat_disabled || !Array.isArray(message.vat_items) || !setup.item_tax_rates) return null;
			const identity = rows => JSON.stringify(rows.map(([name, item, template]) => [name, item, template || ""]));
			const expected = message.vat_items.map(([name, item, template]) => [name === childName ? row.name : name, item, template]);
			const actual = (this.frm.doc.items || []).map(item => [item.name, item.item_code, item.item_tax_template]);
			// FOC creation, another item edit or a native tax-template change
			// invalidates the bundle; normal authoritative VAT lookup is retained.
			if (identity(expected) !== identity(actual)) return null;
			const rates = {...setup.item_tax_rates};
			if (Object.hasOwn(rates, childName) && childName !== row.name) {
				rates[row.name] = rates[childName]; delete rates[childName];
			}
			return window.retail.transaction_items?.preparePanelVat?.(this.frm, {...setup, item_tax_rates: rates});
		}

		bindSalesGridDiscounts() {
			const frm = this.frm, controller = frm.cscript;
			if (!isSales(frm) || !controller?.apply_discount_on_item || controller.__retail_entered_discount) return;
			controller.__retail_entered_discount = true;
			const native = controller.apply_discount_on_item;
			controller.apply_discount_on_item = (doc, cdt, cdn, field) => {
				const row = locals[cdt]?.[cdn];
				if (!allowed(frm) || !row || controller.in_apply_price_list || frm.__retail_active_pi_panel)
					return native.call(controller, doc, cdt, cdn, field);
				const base = row.__retail_discount_base ?? this.salesDiscountBase(row), entered = flt(row[field]);
				if (entered < 0 || (field === "discount_percentage" ? entered > 100 : entered > base))
					frappe.throw(__("Discount must be between zero and the entered selling price (maximum 100%)."));
				row.__retail_discount_base = base;
				const previous = frm.__retail_grid_discount_queue || Promise.resolve();
				const pending = previous.catch(() => {}).then(async () => {
					const rate = field === "discount_percentage" ? base * (1 - entered / 100) : base - entered;
					await this.applySalesPricing(row, {row: {rate}, salesBase: base, salesDiscountInput: {field, value: entered}});
					frm.dirty(); frm.refresh_field("items"); this.sync();
				});
				frm.__retail_grid_discount_queue = pending;
				this.gridDiscountPending ||= new WeakMap();
				this.gridDiscountPending.set(row, pending);
				pending.finally(() => {
					if (this.gridDiscountPending.get(row) === pending) {
						delete row.__retail_discount_base; this.gridDiscountPending.delete(row);
					}
				}).catch(console.error);
				return pending;
			};
		}

		salesRowPreview(actual, message) {
			const row = {...actual};
			// A manually lowered grid rate already has an implicit catalogue
			// discount. The panel offers a discount on that entered rate instead.
			if (row.margin_type !== "Amount") row.discount_percentage = row.discount_amount = 0;
			return {row, message};
		}

		salesDiscountBase(row) {
			return row.margin_type === "Amount" && row.rate_with_margin != null
				? flt(row.rate_with_margin) : flt(row.rate);
		}
		async applySalesPricing(row, preview) {
			if (!preview?.salesPriceInput && !preview?.salesDiscountInput) return;
			const base = flt(preview.salesBase), rate = flt(preview.row.rate);
			if (rate < 0 || base < 0) frappe.throw(__("Selling price cannot be negative."));
			await frappe.model.set_value(row.doctype, row.name, "rate", rate);
			await this.ready(row);
			// Keep the catalogue price. Native per-row margin fields carry the
			// entered pre-discount price, so saved discounts retain their meaning.
			const values = {
				margin_type: "Amount", margin_rate_or_amount: base - flt(row.price_list_rate),
				rate_with_margin: base, base_rate_with_margin: base * flt(this.frm.doc.conversion_rate || 1),
				discount_amount: preview.salesDiscountInput?.field === "discount_percentage"
					? base * flt(preview.salesDiscountInput.value) / 100 : base - rate,
				discount_percentage: preview.salesDiscountInput?.field === "discount_percentage"
					? flt(preview.salesDiscountInput.value) : base ? (base - rate) / base * 100 : 0,
			};
			const changed = Object.entries(values).some(([field, value]) => row[field] !== value);
			Object.assign(row, values);
			// The native rate event already calculated unchanged margin values.
			// Recalculate only when the explicit entered-price/discount state differs.
			if (changed) await this.frm.cscript.calculate_taxes_and_totals();
			await this.ready(row);
		}

		async flushFocused() {
			this.flushQtyText?.(); this.qtyTyping = false;
			if (!this.row()) return;
			// Identify edits before any callback recalculates the preview. Comparing
			// later would mistake the old displayed amounts for new user edits and
			// replay them over the just-entered quantity or rate.
			const row = this.row();
			const pending = Object.values(this.controls).filter(control => !control.df.read_only && control.$input?.[0])
				.map(control => [control, control.get_input_value()])
				.filter(([control, value]) => {
					const parsed = control.get_parsed_value(value);
					const committed = row[control.df.fieldname];
					const numeric = ["Float", "Currency", "Percent", "Int"].includes(control.df.fieldtype);
					return numeric ? flt(parsed) !== flt(committed) : String(parsed ?? "") !== String(committed ?? "");
				});
			for (const [control, value] of pending) {
				while (control.inside_change_event) await new Promise(resolve => setTimeout(resolve, 16));
				await control.parse_validate_and_set_in_model(value);
			}
		}

		async ready(row) {
			await new Promise(resolve => frappe.after_ajax(resolve));
			while (row.__retail_vat_syncing || row.__retail_sell_price_syncing) await new Promise(resolve => setTimeout(resolve, 16));
		}
		panelSerials(row) {
			if (!row) return "";
			const value = String(row.serial_no || "");
			if (!row.custom_foc_key || !flt(row.custom_foc_qty)) return value;
			const paidCount = Math.abs(flt(row.qty) * flt(row.conversion_factor || 1));
			if (value.split(/\r?\n/).filter(line => line.trim()).length !== paidCount) return value;
			const free = (this.frm.doc.items || []).find(item => item.custom_foc_parent === row.custom_foc_key);
			return [value, free?.serial_no].filter(Boolean).join("\n");
		}

		serialMaster(row = this.row()) {
			return this.draft?.message.item || this.serialItems.get(row?.item_code)
				|| this.frm.__retail_purchase_tracking?.items.get(row?.item_code)
				|| this.frm.__quick_receipt?.items.get(row?.item_code) || {};
		}
		resizeSerialInput(limit = false) {
			const input = this.controls.serial_no?.$input?.[0], row = this.row();
			if (!input) return;
			if (limit && row && Number(this.serialMaster(row).has_serial_no)) {
				const maximum = Math.max(0, Math.floor(Math.abs((flt(row.qty) + flt(row.custom_foc_qty)) * flt(row.conversion_factor || 1))));
				let count = 0;
				input.value = input.value.split(/\r?\n/).filter(line => {
					if (!line.trim()) return count < maximum;
					return ++count <= maximum;
				}).join("\n");
			}
			input.style.height = "36px";
			if (input.value.includes("\n")) input.style.height = `${Math.max(36, input.scrollHeight + 2)}px`;
		}
		validateSerials(row, master = this.serialMaster(row)) {
			if (!row || (isSales(this.frm) && !this.frm.doc.update_stock) || this.frm.doc.doctype === "Purchase Order" || row.serial_and_batch_bundle || !Number(master.has_serial_no)) return;
			const count = String(row.serial_no || "").split(/\r?\n/).filter(value => value.trim()).length;
			const expected = Math.abs((flt(row.qty) + flt(row.custom_foc_qty)) * flt(row.conversion_factor || 1));
			if (count !== expected)
				frappe.throw(__("Enter exactly {0} serial numbers, one per line. Currently entered: {1}.", [expected, count]));
		}

		async applyEdits(checkSerialQuantity = true, preparedEdits = null) {
			if (!this.dirtyFields.size) return this.applyEditsChanges(checkSerialQuantity, preparedEdits);
			return this.withApplyRollback(() => this.applyEditsChanges(checkSerialQuantity, preparedEdits));
		}
		async applyEditsChanges(checkSerialQuantity = true, preparedEdits = null) {
			const preview = this.salesPricing || this.salesEdit;
			const row = this.salesEdit ? (this.frm.doc.items || []).find(item => item.name === this.name) : this.row();
			if (!this.dirtyFields.size) { this.error = null; return; }
			if (!row || !allowed(this.frm)) frappe.throw(__("Select an editable item first."));
			// Capture before callbacks repaint values. One bounded cache per user action;
			// quantity-dependent native pricing requests are never cached.
			const edits = preparedEdits || [...this.dirtyFields].map(name => [name, this.controls[name].get_value()]);
			if (this.frm.doc.is_return) {
				for (const edit of edits) if (edit[0] === "qty") edit[1] = -Math.abs(flt(edit[1]));
			}
			if (this.frm.doc.doctype === "Sales Order") {
				if (!edits.some(([name]) => name === "delivery_date")) edits.push(["delivery_date", row.delivery_date || this.frm.doc.delivery_date || ""]);
				for (const edit of edits) if (edit[0] === "delivery_date" && !edit[1]) edit[1] = this.frm.doc.delivery_date || "";
				edits.sort((a, b) => Number(a[0] === "delivery_date") - Number(b[0] === "delivery_date"));
			}
			if (this.frm.doc.doctype === "Purchase Order") {
				if (!edits.some(([name]) => name === "schedule_date")) edits.push(["schedule_date", row.schedule_date || this.frm.doc.schedule_date || ""]);
				for (const edit of edits) if (edit[0] === "schedule_date" && !edit[1]) edit[1] = this.frm.doc.schedule_date || "";
				// Native quantity/pricing updates can return the header date.
				// Apply the user's item date after those updates have completed.
				edits.sort((a, b) => Number(a[0] === "schedule_date") - Number(b[0] === "schedule_date"));
			}
			if (!preparedEdits && this.controls.serial_no && Number(this.serialMaster(row).has_serial_no) && !this.dirtyFields.has("serial_no"))
				edits.push(["serial_no", this.controls.serial_no.get_value()]);
			for (const [name, value] of edits) {
				if (["Float", "Currency", "Percent"].includes(this.controls[name].df.fieldtype) && flt(value) < 0 && !this.returnValueAllowed(name))
					frappe.throw(__("Quantities and rates cannot be negative."));
			}
			const pending = {...row, ...Object.fromEntries(edits)};
			const master = this.serialMaster(row);
			if (checkSerialQuantity) this.validateSerials(pending, master);
			this.reads ||= new Map(); this.frm.__retail_active_pi_panel = this;
			try {
				for (const [name, value] of edits) {
					if (isSales(this.frm) && (preview?.salesPriceInput || preview?.salesDiscountInput) &&
						["rate", "custom_rate_including_vat", "amount", "custom_amount_including_vat", "discount_percentage", "discount_amount"].includes(name)) continue;
					if (value == row[name]) continue;
					await this.ready(row);
					if (["batch_no", "serial_no"].includes(name)) row.use_serial_batch_fields = 1;
					if (name === "serial_no") row.__retail_panel_serial_total = true;
					await frappe.model.set_value(row.doctype, row.name, name, value);
					await this.ready(row);
				}
				if (isSales(this.frm)) await this.applySalesPricing(row, preview);
				delete this.salesPricing;
				await window.retail.transaction_items?.flushVatTaxRows?.(this.frm, this.preparedPurchase?.vat);
				this.dirtyFields.clear(); this.error = null;
				this.frm.refresh_field("items"); this.sync(true); this.changed();
			} finally { if (!this.preparedPurchase) { this.reads = null; delete this.frm.__retail_active_pi_panel; } }
		}
		sync(force = false) {
			this.wrapper.toggle(Boolean(allowed(this.frm)));
			if (this.dirtyFields.size && !force) return;
			if (this.salesEdit && !this.dirtyFields.size) {
				const actual = (this.frm.doc.items || []).find(item => item.name === this.name);
				if (actual) this.salesEdit = this.salesRowPreview(actual, this.salesEdit.message);
				else this.salesEdit = null;
			}
			this.syncing = true;
			try {
				const selectorRows = this.rows().map(row => [row.name, `${row.idx}. ${row.item_name || row.item_code} (${row.uom || ""})`]);
				const selectorSignature = JSON.stringify([__("Edit existing item…"), selectorRows]);
				// Native quantity/tax callbacks sync every panel repeatedly. Reuse
				// options only while every identity, label and order is unchanged.
				if (this.selectorSignature !== selectorSignature) {
					const options = document.createDocumentFragment();
					options.appendChild(new Option(__("Edit existing item…"), ""));
					for (const [name, label] of selectorRows) options.appendChild(new Option(label, name));
					this.selector.empty().append(options);
					this.selectorSignature = selectorSignature;
				}
				const row = this.row();
				this.selector.val(this.draft ? "" : row?.name || "");
				this.selectorButton.text(!this.draft && row ? `${row.idx}. ${row.item_name || row.item_code} (${row.uom || ""}) ▾` : __("Edit existing item…") + " ▾");
				this.syncing = true;
				this.search.value = row?.item_code || "";
				this.search.set_input(this.search.value); this.search.last_value = this.search.value;
				const barcode = row?.barcode || row?.custom_item_barcode || "";
				this.barcode.text(barcode ? `${__("Barcode:")} ${barcode}` : "");
				const actionLabel = __(this.draft ? "Add Item" : row ? "Update Item" : "Add Item");
				this.applyButton.attr("aria-label", actionLabel).text("+ " + actionLabel);
				const master = this.serialMaster(row);
				for (const [name, control] of Object.entries(this.controls)) {
					let show = true;
					if (["custom_upd_sell_price", "custom_new_sell_rate", "custom_new_sell_incl", "custom_cur_sell_rate"].includes(name)) show = Boolean(this.frm.doc.custom_allow_selling_price);
					control.$wrapper.parent().toggle(show);
					if (["batch_no", "serial_no"].includes(name)) this.wrapper.toggleClass(`pi-entry-has-${name}`, show);
					if (!(name === "qty" && this.qtyTyping && document.activeElement === control.$input?.[0]))
						control.set_input(name === "serial_no" ? this.panelSerials(row) : row?.[name] ?? "");
					if (["batch_no", "serial_no"].includes(name)) {
						const enabled = Number(master[name === "batch_no" ? "has_batch_no" : "has_serial_no"]);
						control.df.read_only = !enabled || Boolean(row?.serial_and_batch_bundle); control.refresh();
						if (!isSales(this.frm) && row && !this.draft && !control.df.read_only) window.retail.purchase_tracking?.bindCreate(this.frm, row, name, control);
					}
				}
				this.info[0].style.setProperty("--preview-count", Object.entries(this.controls).filter(([name, control]) => control.$wrapper.parent().parent()[0] === this.info[0] && control.$wrapper.parent().css("display") !== "none").length || 3);
				this.resizeSerialInput();
				this.wrapper[0].style.setProperty("--tracking-columns", ["batch_no", "serial_no"].filter(name => this.wrapper.hasClass(`pi-entry-has-${name}`)).map(() => "minmax(100px,1fr)").join(" ") || " ");
			} finally { this.syncing = false; }
		}
	}
	window.retail.PurchaseInvoiceItemPanel = ItemPanel;
	window.retail.PurchaseItemPanel = ItemPanel;
	if (!document.getElementById("retail-pi-panel-style")) $('<style id="retail-pi-panel-style"></style>').text(`
		.retail-pi-item-settings .frappe-control{margin-bottom:12px}
		.retail-pi-item-panel{width:100%;margin-bottom:24px;border:1px solid #cbd6e2;border-left:4px solid #15998e;border-radius:9px;background:#f0f5fa;color:#172033;container-type:inline-size;overflow:visible;box-shadow:0 5px 14px #243c531a,0 2px 3px #243c5320}
		.retail-pi-item-panel .pi-entry-heading{display:flex;align-items:center;gap:12px;padding:12px 16px;background:transparent;border-bottom:0;border-radius:11px 11px 0 0;font-size:14px;font-weight:500;min-height:57px}
		.retail-pi-item-panel .pi-entry-cart{width:21px;height:21px;color:#365ce0;flex-shrink:0}
		.retail-pi-item-panel .pi-entry-cart{display:none}
		.retail-pi-item-panel .pi-entry-title{font-weight:600;font-size:15px}
		.retail-pi-item-panel .pi-entry-title-line{display:flex;align-items:center;gap:9px;flex-wrap:wrap}
		.retail-pi-item-panel .pi-entry-step{font-size:10px;letter-spacing:.3px;font-weight:600;padding:3px 9px;border-radius:20px;background:#e2e9f1;color:#536478}
		.retail-pi-item-panel .pi-entry-subtitle{font-size:13px;color:#5b6878;font-weight:400;margin-top:4px}
		.retail-pi-item-panel .pi-entry-preview-label{display:flex;align-items:center;gap:12px;margin:0 16px 8px;font-size:12px;color:#637185}
		.retail-pi-item-panel .pi-entry-preview-label:after{content:"";height:1px;background:#d5dfe9;flex:1}
		.retail-pi-item-panel .pi-entry-selector{position:relative;display:flex;align-items:center;gap:7px;margin-left:auto;background:#fff;border:1px solid #cdd6e2;border-radius:6px;padding:5px 9px;box-shadow:0 1px 2px #182d4810;color:#8090a5}
		.retail-pi-item-panel .pi-entry-picker-button{border:0;background:transparent;color:#172033;font-size:13px;max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:0;text-align:left}
		.retail-pi-item-panel .pi-entry-picker{position:absolute;z-index:1050;right:0;top:calc(100% + 5px);width:340px;max-width:75vw;padding:8px;background:#fff;border:1px solid #cdd6e2;border-radius:7px;box-shadow:0 5px 18px #182d4826;color:#172033}
		.retail-pi-item-panel .pi-entry-picker[hidden]{display:none}
		.retail-pi-item-panel .pi-entry-picker-list{max-height:240px;overflow-y:auto;margin-top:6px}
		.retail-pi-item-panel .pi-entry-picker-option{display:block;width:100%;text-align:left;border:0;border-radius:4px;background:#fff;padding:8px;font-size:13px;color:#172033;white-space:normal}
		.retail-pi-item-panel .pi-entry-picker-option:hover,.retail-pi-item-panel .pi-entry-picker-option:focus{background:#eaf5f4;outline:2px solid #15998e;outline-offset:-2px}
		.retail-pi-item-panel .pi-entry-picker-empty{padding:10px;font-size:13px;color:#68788f}
		.retail-pi-item-panel .pi-entry-heading select{max-width:280px;border:0;background:transparent;font-size:13px;color:#172033}
		.retail-pi-item-panel .pi-entry-row{display:grid;grid-template-columns:minmax(150px,1.8fr) minmax(60px,.67fr) var(--foc-column,minmax(60px,.67fr)) var(--tracking-columns, ) var(--required-by-column, ) minmax(110px,1.13fr) minmax(110px,1.13fr) 110px;gap:12px;padding:16px 16px 15px;align-items:start}
		.retail-pi-item-panel .pi-entry-cell{min-width:0}
		.retail-pi-item-panel .frappe-control,.retail-pi-item-panel .form-group{margin-bottom:0!important}
		.retail-pi-item-panel .control-label{font-size:13px;font-weight:400;white-space:nowrap;margin-bottom:5px;color:#172033;line-height:18px}
		.retail-pi-item-panel .pi-entry-item .control-label{color:#68788f}
		.retail-pi-item-panel .pi-entry-with-icon .form-control{padding-left:32px}
		.retail-pi-item-panel textarea[data-fieldname="serial_no"]{resize:none;white-space:pre;overflow-x:auto;overflow-y:hidden;line-height:20px}
		.retail-pi-item-panel .pi-entry-field-icon{position:absolute;left:10px;top:10px;width:16px;height:16px;color:#8c9bb0;pointer-events:none}
		.retail-pi-item-panel .form-control,.retail-pi-item-panel .control-value{min-height:36px;height:36px;font-size:13px;padding:7px 11px;border-radius:6px;border:1px solid #cdd6e2;box-shadow:0 1px 2px #182d4810;color:#172033;background:#fff}
		.retail-pi-item-panel .form-control:focus{border-color:#61a9e4!important;box-shadow:0 0 0 3px #cce7fc!important;outline:none}
		.retail-pi-item-panel .control-value{background:#e7ecf3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
		.retail-pi-item-panel .pi-entry-barcode-line{display:inline-flex;align-items:baseline;gap:9px;max-width:100%;min-height:22px;margin-top:7px;padding:2px 7px;background:#edf4ff;border:1px solid #d4e3ff;border-radius:5px;font-size:11px;line-height:16px;color:#2758ca;white-space:nowrap}
		.retail-pi-item-panel .pi-entry-barcode{min-width:0;overflow:hidden;text-overflow:ellipsis}
		.retail-pi-item-panel .pi-entry-uom{flex:0 0 auto;display:flex;align-items:baseline;gap:3px}
		.retail-pi-item-panel .pi-entry-uom:before{content:"•";color:#abc0e5;margin-right:5px}
		.retail-pi-item-panel .pi-entry-uom-label{font-size:11px;color:#6382bb;font-weight:400}
		.retail-pi-item-panel .pi-entry-uom .control-label,.retail-pi-item-panel .pi-entry-uom .help-box{display:none}
		.retail-pi-item-panel .pi-entry-uom .control-value{min-height:0;height:auto;padding:0;background:transparent;border:0;box-shadow:none;font-size:11px;line-height:16px;color:#2758ca}
		.retail-pi-item-panel .pi-entry-actions{padding-top:23px;text-align:center;min-width:0;position:relative}
		.retail-pi-item-panel .pi-entry-actions .btn{width:100%;height:36px;background:linear-gradient(#159f92,#108b80)!important;color:white!important;border:1px solid #167d8e;border-radius:6px;box-shadow:0 1px 2px #182d4820!important;font-size:13px;line-height:32px;white-space:nowrap;padding:0;font-weight:400}
		.retail-pi-item-panel .pi-entry-actions small{position:absolute;right:0;top:100%;white-space:nowrap;font-size:9px;color:#78899a;margin-top:5px}
		.retail-pi-item-panel .pi-entry-info{display:grid;grid-template-columns:repeat(var(--preview-count,6),minmax(0,1fr));gap:20px;margin:0 16px 16px;padding:0;background:transparent;border:0;border-radius:0}
		.retail-pi-item-panel .pi-entry-status:empty{display:none}.retail-pi-item-panel .pi-entry-status{padding:0 16px 10px;color:#a33}
		.retail-pi-item-panel .pi-entry-clear{font-size:12px;padding:6px 9px;color:#42516a;background:#fff;border:1px solid #cdd6e2;border-radius:6px;box-shadow:0 1px 2px #182d4810;text-decoration:none}
		@container(max-width:1000px){.retail-pi-item-panel .pi-entry-row{grid-template-columns:repeat(4,minmax(0,1fr))}.retail-pi-item-panel .pi-entry-item{grid-column:span 2}.retail-pi-item-panel .pi-entry-info{grid-template-columns:repeat(3,minmax(0,1fr))}.retail-pi-item-panel .pi-entry-actions{padding-top:23px}}
		@container(max-width:600px){.retail-pi-item-panel .pi-entry-heading{flex-wrap:wrap}.retail-pi-item-panel .pi-entry-selector{margin-left:0}.retail-pi-item-panel .pi-entry-row{grid-template-columns:repeat(2,minmax(0,1fr))}.retail-pi-item-panel .pi-entry-info{grid-template-columns:repeat(2,minmax(0,1fr))}}

	`).appendTo(document.head);

	for (const doctype of panelDoctypes) frappe.ui.form.on(doctype, {
		refresh(frm) {
			compactItemSettings(frm);
			if (!frm.__pi_item_panel && allowed(frm) && frm.fields_dict.items?.$wrapper) {
				const host = $('<div></div>').insertBefore(frm.fields_dict.items.$wrapper);
				frm.__pi_item_panel = new ItemPanel(frm, host);
				frm.fields_dict.items.grid.wrapper.on("click.piPanel", '.grid-static-col[data-fieldname="item_name"], .grid-static-col[data-fieldname="item_code"]', event => {
					frm.__pi_item_panel.select($(event.target).closest(".grid-row").attr("data-name"));
				});
			}
			if ((frm.doc.doctype === "Purchase Invoice" || isSales(frm)) && frm.__pi_item_panel) {
				frm.fields_dict.scan_barcode?.$wrapper
					.css("width", "50%")
					.insertBefore(frm.__pi_item_panel.wrapper);
			}
			frm.__pi_item_panel?.bindScanner();
			frm.__pi_item_panel?.bindSalesGridDiscounts();
			if (frm.__pi_item_panel && frm.__pi_item_panel.documentName !== frm.doc.name) {
				frm.__pi_item_panel.clear();
				frm.__pi_item_panel.documentName = frm.doc.name;
			}
			frm.__pi_item_panel?.sync();
		},
		async validate(frm) {
			await frm.__retail_grid_discount_queue;
			for (const panel of [frm.__pi_item_panel, frm.__quick_receipt?.itemPanel].filter(Boolean)) {
				await panel.queue;
				await panel.apply();
				if (panel.error) throw panel.error;
			}
		},
	});
	for (const name of ["update_stock", "custom_allow_selling_price", "is_return", "is_internal_supplier", "is_internal_customer", "is_pos"]) {
		for (const doctype of panelDoctypes) frappe.ui.form.on(doctype, {[name](frm) {
			if (name === "is_return") { frm.__pi_item_panel?.clear(); frm.__quick_receipt?.itemPanel?.clear(); }
			frm.__pi_item_panel?.sync(); frm.__quick_receipt?.itemPanel?.sync();
		}});
	}
	// Native grid edits and recalculations update this editor without an Item read.
	for (const name of [...editableFields, "custom_cur_sell_rate", "custom_vat_amount", "item_code", "items_remove"]) {
		for (const doctype of panelDoctypes) frappe.ui.form.on(doctype + " Item", {[name](frm) {
			clearTimeout(frm.__pi_panel_sync_timer);
			frm.__pi_panel_sync_timer = setTimeout(() => {
				if (name === "is_return") { frm.__pi_item_panel?.clear(); frm.__quick_receipt?.itemPanel?.clear(); }
			frm.__pi_item_panel?.sync(); frm.__quick_receipt?.itemPanel?.sync();
			}, 120);
		}});
	}
})();
