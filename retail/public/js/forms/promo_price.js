(function () {
	if (!window.frappe?.ui?.form || frappe._retail_promo_entry_registered) return;
	frappe._retail_promo_entry_registered = true;

	const BARCODE_FIELD = "scan_barcode";
	const PROMO_FIELDS = ["promo_price", "promo_price_including_tax", "discount_percent", "discount_amount"];
	const DEFAULT_PRICE_LIST = "Standard Selling";

	frappe.router.on("change", () => {
		const route = frappe.get_route();
		$(".promo-save-status").each(function () {
			if (route[0] !== "Form" || route[1] !== "Promo Price"
				|| route[2] !== this.dataset.promoDocument) this.remove();
		});
		if (!document.querySelector(".promo-save-status")) {
			document.body.classList.remove("retail-promo-saving");
		}
	});

	frappe.ui.form.on("Promo Price", {
		on_hide(frm) {
			// Hide feedback on navigation without unlocking a real pending save.
			frm._promo_save_state?.hideFeedback();
		},
		after_save(frm) {
			frm._promo_entry_editing = false;
			updateEntryVisibility(frm);
		},
		before_save(frm) {
			// Native mandatory validation can return without settling save().
			// Use its validation failure path so our save indicator is cleaned up.
			if (!frappe.ui.form.check_mandatory(frm)) frappe.validated = false;
		},
		promotion_scope(frm) {
			applyScope(frm, true);
		},
		refresh(frm) {
			frm._promo_lookup_cache = new Map();
			prepareSaveFeedback(frm);
			setupNotes(frm);
			applyScope(frm);
			preparePromoPriceFormatters(frm);
			refreshPromoMethodLocks(frm);
			addScanItemButton(frm);
			prepareBarcodeInput(frm);
			prepareItemEntry(frm);
		},
		onload_post_render(frm) {
			(frm.doc.products || []).forEach((row) => {
				const qty = flt(row.qty) || 1;
				row._promo_unit_current_price ??= flt(row.current_price) / qty;
				row._promo_unit_current_price_including_tax ??= flt(row.current_price_including_tax) / qty;
				if (flt(row.discount_percent) || flt(row.discount_amount)) {
					synchronizeDiscount(frm, row.doctype, row.name, row.discount_input || "Percent");
				}
			});
			preparePromoPriceFormatters(frm);
			refreshPromoMethodLocks(frm);
			prepareBarcodeInput(frm);
			prepareItemEntry(frm);
		},
		notes(frm) { requestAnimationFrame(() => resizeNotes(frm)); },
		scan_barcode(frm) {
			consumeBarcode(frm);
		},
	});

	frappe.ui.form.on("Promo Price Item", {
		async item(frm, cdt, cdn) {
			const row = locals[cdt]?.[cdn];
			if (row?.item && !row._promo_populating) {
				await frappe.model.set_value(cdt, cdn, "item_group", "");
				await populateSelectedItem(frm, cdt, cdn);
			}
			lockPromoMethodFields(frm, cdt, cdn);
		},
		async item_group(frm, cdt, cdn) {
			const row = locals[cdt]?.[cdn];
			if (!row?.item_group) return;
			await frappe.model.set_value(cdt, cdn, "item", "");
			for (const field of ["barcode", "uom", "price_list"]) row[field] = "";
			for (const field of ["current_price", "current_price_including_tax", "purchase_price", "purchase_price_including_tax", "vat_rate", "discount_amount"]) row[field] = 0;
			row._promo_unit_current_price = row._promo_unit_current_price_including_tax = 0;
			if (row.discount_input === "Amount") {
				row.discount_percent = 0;
				row.discount_input = "";
			}
			frm.refresh_field("products");
			lockPromoMethodFields(frm, cdt, cdn);
		},
		uom(frm, cdt, cdn) {
			const row = locals[cdt]?.[cdn];
			if (row && !row._promo_populating) return loadPurchasePrices(frm, row);
		},
		qty(frm, cdt, cdn) {
			recalculateCurrentPrices(frm, cdt, cdn);
		},
		form_render(frm, cdt, cdn) {
			lockPromoMethodFields(frm, cdt, cdn);
		},
		promo_price(frm, cdt, cdn) {
			syncPromoPrices(frm, cdt, cdn, "exclusive");
			lockPromoMethodFields(frm, cdt, cdn);
		},
		promo_price_including_tax(frm, cdt, cdn) {
			syncPromoPrices(frm, cdt, cdn, "inclusive");
			lockPromoMethodFields(frm, cdt, cdn);
		},
		discount_percent(frm, cdt, cdn) {
			synchronizeDiscount(frm, cdt, cdn, "Percent");
		},
		discount_amount(frm, cdt, cdn) {
			synchronizeDiscount(frm, cdt, cdn, "Amount");
		},
	});

	function prepareSaveFeedback(frm) {
		if (frm._promo_save_feedback_ready) return;
		frm._promo_save_feedback_ready = true;
		if (!document.getElementById("promo-save-feedback-style")) {
			$('<style id="promo-save-feedback-style">' + `
			body.retail-promo-saving #freeze{background:transparent!important;opacity:1!important}
			body.retail-promo-saving #freeze .freeze-message-container{background:transparent!important}
			body.retail-promo-saving #freeze .freeze-message{visibility:hidden}
			.promo-save-status{position:fixed;right:24px;bottom:24px;z-index:1060;display:flex;align-items:center;gap:8px;padding:10px 16px;background:var(--fg-color,#fff);color:var(--text-color);border:1px solid var(--border-color);border-radius:8px;box-shadow:var(--shadow-sm);font-size:13px}
			` + '</style>').appendTo(document.head);
		}
		const nativeSave = frm.save;
		frm.save = function (...args) {
			if (frm._promo_save_promise) return frm._promo_save_promise;
			if ((!args[0] || args[0] === "Save") && !frm.is_new() && !frm.is_dirty()) {
				// Native Save does not settle its promise when there is no request.
				frappe.show_alert({ message: __("No changes in document"), indicator: "orange" });
				return Promise.resolve();
			}
			const status = $('<div class="promo-save-status" role="status" aria-live="polite"><i class="fa fa-spinner fa-spin" aria-hidden="true"></i><span></span></div>');
			status.find('span').text(__("Saving…"));
			status.attr("data-promo-document", frm.doc.name);
			// A hidden form must never leave feedback visible on another page.
			status.appendTo(frm.wrapper);
			document.body.classList.add("retail-promo-saving");
			$(frm.wrapper).attr("aria-busy", "true");
			const state = {};
			frm._promo_save_state = state;
			state.hideFeedback = () => {
				status.remove();
				if (!document.querySelector(".promo-save-status")) {
					document.body.classList.remove("retail-promo-saving");
				}
				$(frm.wrapper).removeAttr("aria-busy");
			};
			const cleanup = () => {
				if (frm._promo_save_state !== state) return;
				state.hideFeedback();
				frm._promo_save_state = null;
				frm._promo_save_promise = null;
			};
			try {
				const onSaved = args[1];
				args[1] = function (...response) {
					cleanup();
					return onSaved?.apply(this, response);
				};
				const onError = args[3];
				args[3] = function (...errors) {
					cleanup();
					return onError?.apply(this, errors);
				};
				const promise = Promise.resolve(nativeSave.apply(this, args)).finally(cleanup);
				// Validation can call cleanup synchronously before save() returns.
				if (frm._promo_save_state === state) frm._promo_save_promise = promise;
				return promise;
			} catch (error) {
				cleanup();
				throw error;
			}
		};
	}

	function resizeNotes(frm) {
		const input = frm.fields_dict.notes?.$input?.[0];
		if (!input || !input.getClientRects().length) return;
		input.style.height = "0px";
		const style = getComputedStyle(input);
		const border = parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth);
		input.style.height = Math.max(32, input.scrollHeight + border) + "px";
	}

	function setupNotes(frm) {
		const input = frm.fields_dict.notes?.$input;
		if (!input?.length) return;
		input.attr("rows", 1).css({ "min-height": "32px", "overflow-y": "hidden", resize: "none" });
		input.off("input.promo-notes").on("input.promo-notes", () => resizeNotes(frm));
		frm._promo_notes_observer?.disconnect();
		let width;
		frm._promo_notes_observer = new ResizeObserver(entries => {
			const nextWidth = entries[0].contentRect.width;
			if (nextWidth !== width) {
				width = nextWidth;
				requestAnimationFrame(() => resizeNotes(frm));
			}
		});
		frm._promo_notes_observer.observe(input[0]);
		requestAnimationFrame(() => resizeNotes(frm));
	}

	function applyScope(frm, clear = false) {
		const scope = frm.doc.promotion_scope || ((frm.doc.products || []).some(row => row.item_group) ? "CATEGORY" : "ITEM");
		const target = { ITEM: "item", CATEGORY: "item_group", BRAND: "brand" }[scope];
		const grid = frm.fields_dict.products?.grid;
		// Native Save refreshes the rows already. Rebuild columns only when the scope changes.
		const layoutKey = `${frm.doc.name}|${scope}`;
		const sameLayout = grid?._promo_scope_layout === layoutKey;
		if (!clear && scope === "ITEM" && grid?._promo_scope_layout === layoutKey
			&& grid._promo_scope_docfields === grid.docfields) return;
		if (grid) grid.retail_promotion_target = target;
		for (const field of ["item", "item_group", "brand"]) {
			grid?.update_docfield_property(field, "hidden", field !== target ? 1 : 0);
			grid?.update_docfield_property(field, "read_only", field !== target ? 1 : 0);
		}
		frm.toggle_display("scan_barcode", scope === "ITEM");
		if (scope !== "ITEM") frm.remove_custom_button(__("Scan Barcode (Camera)"));
		if (clear) {
			for (const row of frm.doc.products || []) {
				for (const field of ["item", "item_group", "brand", "barcode", "uom", "price_list"]) row[field] = "";
				for (const field of ["current_price", "current_price_including_tax", "purchase_price", "purchase_price_including_tax", "vat_rate", "discount_amount"]) row[field] = 0;
				row._promo_unit_current_price = row._promo_unit_current_price_including_tax = 0;
				if (row.discount_input === "Amount") row.discount_percent = 0;
				row.discount_input = row.discount_percent ? "Percent" : "";
			}
			frm.dirty();
		}
		grid?.update_docfield_property("discount_amount", "read_only", scope !== "ITEM" ? 1 : 0);
		prepareScopeLayout(frm, scope);
		updateEntryVisibility(frm);
		if (clear || !sameLayout) grid?.reset_grid();
		if (grid) {
			grid._promo_scope_layout = layoutKey;
			grid._promo_scope_docfields = grid.docfields;
		}
	}

	// Presentation only: all promotion values still use the existing child rows.
	function prepareScopeLayout(frm, scope) {
		const grid = frm.fields_dict.products?.grid;
		if (!grid) return;
		const optional = ["max_qty", "price_list", "promo_price", "promo_price_including_tax"];
		grid._promo_scope_defaults ??= Object.fromEntries(grid.docfields.map(df => [
			df.fieldname, { hidden: df.hidden || 0, in_list_view: df.in_list_view || 0 },
		]));
		for (const df of grid.docfields) {
			if (["item", "item_group", "brand"].includes(df.fieldname)) continue;
			const original = grid._promo_scope_defaults[df.fieldname];
			const relevant = df.fieldname === "discount_percent" || optional.includes(df.fieldname);
			const restriction = ["max_qty", "price_list"].includes(df.fieldname);
			// Preserve populated restrictions and fixed rates on existing promotions.
			const populated = (frm.doc.products || []).some(row => row[df.fieldname]);
			grid.update_docfield_property(df.fieldname, "hidden", scope === "ITEM"
				? original.hidden : relevant && (df.fieldname === "discount_percent" || restriction || populated) ? 0 : 1);
			grid.update_docfield_property(df.fieldname, "in_list_view", scope === "ITEM"
				? original.in_list_view : relevant && (df.fieldname === "discount_percent" || populated) ? 1 : 0);
		}
		frm.set_df_property("products", "label", scope === "BRAND" ? __("Brands")
			: scope === "CATEGORY" ? __("Categories") : __("Items"));
		frm.set_df_property("products_section", "label", scope === "ITEM" ? __("Items and Promo Prices")
			: scope === "WHOLE BILL" ? __("Whole Bill Discount") : __("Promotion Discounts"));
		const wholeBill = scope === "WHOLE BILL" && (frm.doc.products || []).length <= 1;
		frm.toggle_display("products", !wholeBill);
		frm._whole_bill_controls?.remove();
		frm._whole_bill_controls = null;
		if (!wholeBill) return;

		const wrapper = $('<div class="whole-bill-discount"></div>')
			.insertBefore(frm.fields_dict.products.$wrapper);
		frm._whole_bill_controls = wrapper;
		const row = frm.doc.products?.[0];
		const controls = {};
		for (const fieldname of ["discount_percent", ...optional.filter(field => row?.[field])]) {
			const df = grid.get_docfield(fieldname);
			const control = frappe.ui.form.make_control({
				parent: wrapper,
				df: {
					fieldname, fieldtype: df.fieldtype, label: df.label, options: df.options,
					precision: df.precision,
					async onchange() {
						const product = frm.doc.products?.[0] || frm.add_child("products");
						try {
							await frappe.model.set_value(product.doctype, product.name, fieldname, control.get_value());
						} finally {
							frm.dirty();
							updateLocks();
						}
					},
				},
				render_input: true,
			});
			controls[fieldname] = control;
			control.set_input(row?.[fieldname] || (df.fieldtype === "Link" ? "" : 0));
		}
		function updateLocks() {
			const product = frm.doc.products?.[0];
			const readOnly = !frm.perm?.[0]?.write;
			for (const [field, control] of Object.entries(controls)) {
				control.df.read_only = readOnly || (field === "discount_percent"
					? !!(flt(product?.promo_price) || flt(product?.promo_price_including_tax))
					: field.startsWith("promo_price") ? !!flt(product?.discount_percent) : false);
				control.refresh();
				control.set_input(product?.[field] || (control.df.fieldtype === "Link" ? "" : 0));
			}
		}
		updateLocks();
	}

	function synchronizeDiscount(frm, cdt, cdn, source) {
		const row = locals[cdt]?.[cdn];
		if (!row || row._promo_populating) return;
		const base = flt(row.current_price_including_tax);
		if (source === "Amount") {
			if (flt(row.discount_amount) && (row.item_group || base <= 0 || flt(row.discount_amount) < 0 || flt(row.discount_amount) > base)) {
				row.discount_amount = 0;
				row.discount_percent = 0;
				row.discount_input = "";
				frm.refresh_field("products");
				lockPromoMethodFields(frm, cdt, cdn);
				frappe.throw(__("Discount Amount requires an Item and must be between zero and its selling price including VAT."));
			}
			row.discount_percent = base ? flt(flt(row.discount_amount) / base * 100, 6) : 0;
			row.discount_input = flt(row.discount_amount) ? "Amount" : "";
		} else {
			if (flt(row.discount_percent) < 0 || flt(row.discount_percent) > 100) {
				row.discount_percent = row.discount_amount = 0;
				row.discount_input = "";
				frm.refresh_field("products");
				lockPromoMethodFields(frm, cdt, cdn);
				frappe.throw(__("Discount % must be between 0 and 100."));
			}
			row.discount_amount = row.item_group ? 0 : flt(base * flt(row.discount_percent) / 100, 2);
			row.discount_input = flt(row.discount_percent) ? "Percent" : "";
		}
		frm.refresh_field("products");
		lockPromoMethodFields(frm, cdt, cdn);
	}

	async function loadPurchasePrices(frm, row) {
		if (!row.item) return;
		const item = row.item;
		const uom = row.uom;
		const response = await frappe.call({
			method: "retail.promotions.promo_price.get_item_for_promo_price",
			args: { item_code: item, uom, price_list: row.price_list || frm.doc.price_list || DEFAULT_PRICE_LIST },
		});
		if (row.item !== item || row.uom !== uom || !(frm.doc.products || []).includes(row)) return;
		row.purchase_price = response.message.purchase_price;
		row.purchase_price_including_tax = response.message.purchase_price_including_tax;
		frm.refresh_field("products");
	}

	// Discount prices are previews, not fixed-rate inputs. Keep the saved price
	// fields untouched so validation and promotion consumers retain the discount rule.
	function promoDisplayPrice(row, field, value = row?.[field]) {
		const current = field === "promo_price" ? "current_price" : "current_price_including_tax";
		return flt(row?.discount_percent)
			? flt(flt(row[current]) * (1 - flt(row.discount_percent) / 100), 2) : value;
	}

	function preparePromoPriceFormatters(frm) {
		const grid = frm.fields_dict.products?.grid;
		if (!grid) return;
		$(frm.wrapper).off("grid-row-render.promo-price-preview").on("grid-row-render.promo-price-preview", (event, row) => {
			if (row.grid === grid) prepareInlinePromoPreviews(row);
		});
		for (const row of grid.grid_rows || []) prepareInlinePromoPreviews(row);
		grid._promo_price_formatters ||= {};
		let changed = false;
		for (const fieldname of ["promo_price", "promo_price_including_tax"]) {
			const formatter = grid._promo_price_formatters[fieldname] ||= (value, df, options, doc) =>
				frappe.form.formatters.Currency(promoDisplayPrice(doc, fieldname, value), df, options, doc);
			const df = frappe.meta.get_docfield("Promo Price Item", fieldname, frm.doc.name);
			const previewReadOnly = "eval:!!doc.discount_percent || !!doc.discount_amount";
			if (df) {
				changed ||= df.formatter !== formatter;
				df.formatter = formatter;
				df.read_only_depends_on = previewReadOnly;
			}
			if (grid.fields_map?.[fieldname]) {
				grid.fields_map[fieldname].formatter = formatter;
				grid.fields_map[fieldname].read_only_depends_on = previewReadOnly;
			}
			for (const row of grid.grid_rows || []) {
				const rowDf = row.docfields?.find(field => field.fieldname === fieldname);
				if (rowDf) {
					changed ||= rowDf.formatter !== formatter;
					rowDf.formatter = formatter;
					rowDf.read_only_depends_on = previewReadOnly;
				}
			}
		}
		if (changed) grid.debounced_refresh();
	}

	function prepareInlinePromoPreviews(gridRow) {
		if (gridRow._promo_preview_controls_ready) return;
		gridRow._promo_preview_controls_ready = true;
		const makeControl = gridRow.make_control;
		gridRow.make_control = function (column) {
			const result = makeControl.call(this, column);
			prepareControl(column.field);
			return result;
		};
		function prepareControl(control) {
			const fieldname = control?.df.fieldname;
			if (!["promo_price", "promo_price_including_tax"].includes(fieldname)
				|| control._promo_preview_ready) return;
			control._promo_preview_ready = true;
			const setInput = control.set_input;
			control.set_input = function (value) {
				// Only change the rendered control. Persist the discount rule and leave
				// fixed-price model fields empty, including while the row is active.
				return setInput.call(this, promoDisplayPrice(gridRow.doc, fieldname, value));
			};
			control.df.read_only = flt(gridRow.doc.discount_percent) || flt(gridRow.doc.discount_amount) ? 1 : 0;
			control.refresh();
		}
		for (const control of gridRow.on_grid_fields || []) prepareControl(control);
	}

	function refreshPromoMethodLocks(frm) {
		(frm.doc.products || []).forEach((row) => {
			lockPromoMethodFields(frm, row.doctype, row.name);
		});
	}

	function recalculateCurrentPrices(frm, cdt, cdn) {
		const row = locals[cdt]?.[cdn];
		if (!row) return;

		const quantity = flt(row.qty);
		const unitCurrent = row._promo_unit_current_price ?? flt(row.current_price);
		const unitCurrentIncl =
			row._promo_unit_current_price_including_tax ?? flt(row.current_price_including_tax);
		row.current_price = unitCurrent * quantity;
		row.current_price_including_tax = unitCurrentIncl * quantity;
		if (row.discount_input || flt(row.discount_percent)) {
			synchronizeDiscount(frm, cdt, cdn, row.discount_input || "Percent");
		}
		frm.refresh_field("products");
	}

	function syncPromoPrices(frm, cdt, cdn, source) {
		const row = locals[cdt]?.[cdn];
		if (!row || row._syncing_promo_prices) return;

		const vatRate = flt(row.vat_rate) || getVatRateFromCurrentPrices(row);
		row._syncing_promo_prices = true;
		if (source === "exclusive") {
			row.promo_price_including_tax = flt(row.promo_price * (1 + vatRate / 100), 2);
		} else if (source === "inclusive") {
			row.promo_price = flt(row.promo_price_including_tax / (1 + vatRate / 100), 2);
		}
		row._syncing_promo_prices = false;
		frm.refresh_field("products");
	}

	function getVatRateFromCurrentPrices(row) {
		const exclusive = flt(row.current_price);
		const inclusive = flt(row.current_price_including_tax);
		return exclusive ? (inclusive / exclusive - 1) * 100 : 0;
	}

	async function populateSelectedItem(frm, cdt, cdn) {
		const row = locals[cdt]?.[cdn];
		if (!row?.item || row._promo_populating) return;

		row._promo_populating = true;
		try {
			const response = await frappe.call({
				method: "retail.promotions.promo_price.get_item_for_promo_price",
				args: { item_code: row.item, price_list: frm.doc.price_list || DEFAULT_PRICE_LIST },
				freeze: true,
				freeze_message: __("Loading item prices..."),
			});
			const item = response.message;
			if (!item || locals[cdt]?.[cdn] !== row || row.item !== item.item) return;

			row._promo_unit_current_price = flt(item.current_price);
			row._promo_unit_current_price_including_tax = flt(item.current_price_including_tax);
			const updates = Object.entries(item).map(([fieldname, value]) => {
				if (["item", "qty"].includes(fieldname) || !frappe.meta.get_docfield(row.doctype, fieldname)) return null;
				return frappe.model.set_value(row.doctype, row.name, fieldname, value);
			});
			if (!flt(row.qty)) await frappe.model.set_value(row.doctype, row.name, "qty", 1);
			await Promise.all(updates);
			row._promo_populating = false;
			recalculateCurrentPrices(frm, cdt, cdn);
			lockPromoMethodFields(frm, cdt, cdn);
		} catch (error) {
			frappe.show_alert({ message: __("Could not load item prices"), indicator: "red" });
		} finally {
			row._promo_populating = false;
		}
	}

	function addScanItemButton(frm) {
		if (frm.doc.promotion_scope && frm.doc.promotion_scope !== "ITEM") return;
		frm.remove_custom_button(__("Scan Barcode"));
		frm.remove_custom_button(__("Scan Item"));
		frm.add_custom_button(__("Scan Barcode (Camera)"), () => scanItem(frm), null, "scan-item");
	}

	function consumeBarcode(frm) {
		const field = frm.fields_dict?.[BARCODE_FIELD];
		const barcode = String(field?.$input?.val() || "").trim();
		if (!barcode) return;
		// Consume the physical input once, before asynchronous field-change handlers run.
		field.set_input("");
		field.last_value = "";
		frm.doc[BARCODE_FIELD] = "";
		return addScannedItem(frm, barcode);
	}

	function prepareBarcodeInput(frm) {
		const field = frm.fields_dict?.[BARCODE_FIELD];
		if (!field?.$input) return;
		if (frappe._promo_scan_keys) window.removeEventListener("keydown", frappe._promo_scan_keys, true);
		const handler = event => {
			if (window.cur_frm !== frm || event.target !== field.$input[0] || event.altKey || event.metaKey) return;
			// Some keyboard-wedge scanners send LF as Ctrl+J (Chrome Downloads), or CR as Ctrl+M.
			const controlSuffix = event.ctrlKey && ["j", "m"].includes(event.key.toLowerCase());
			if (!controlSuffix && !["Enter", "Tab"].includes(event.key)) return;
			event.preventDefault();
			event.stopImmediatePropagation();
			if (!event.repeat) consumeBarcode(frm);
		};
		frappe._promo_scan_keys = handler;
		window.addEventListener("keydown", handler, true);
	}

	function scanItem(frm) {
		if (frappe.ui.Scanner) {
			new frappe.ui.Scanner({
				dialog: true,
				multiple: false,
				on_scan(data) {
					addScannedItem(frm, data?.decodedText || data?.text || data);
				},
			});
			return;
		}

		frappe.prompt(
			[
				{
					fieldname: "barcode",
					fieldtype: "Data",
					options: "Barcode",
					label: __("Barcode or QR Code"),
					reqd: 1,
				},
			],
			(values) => addScannedItem(frm, values.barcode),
			__("Add Item"),
			__("Add"),
		);
	}
	// A short-lived, form-local cache shares in-flight lookups and never caches failures.
	function lookupPromoItem(frm, args) {
		const cache = frm._promo_lookup_cache ||= new Map();
		const context = [frm.doc.company || "", args.price_list || DEFAULT_PRICE_LIST];
		const keyFor = values => JSON.stringify([...context, values.barcode || "", values.item_code || "", values.uom || ""]);
		const key = keyFor(args);
		const cached = cache.get(key);
		if (cached && (cached.pending || Date.now() - cached.time < 15000)) {
			return cached.promise.then(message => ({message: {...message}}));
		}
		const record = {pending: true};
		cache.set(key, record);
		record.promise = Promise.resolve(frappe.call({
			method: "retail.promotions.promo_price.get_item_for_promo_price", args,
		})).then(({message}) => {
			if (!message?.item) throw new Error("Missing promotion item");
			if (message.item_name) frappe.utils.add_link_title("Item", message.item, message.item_name);
			record.pending = false;
			record.time = Date.now();
			// A scan also supplies the exact item/UOM lookup used by the panel.
			cache.set(keyFor({item_code: message.item, uom: message.uom}), record);
			if (message.uom === message.stock_uom) cache.set(keyFor({item_code: message.item}), record);
			while (cache.size > 150) cache.delete(cache.keys().next().value);
			return {...message};
		}).catch(error => {
			if (cache.get(key) === record) cache.delete(key);
			throw error;
		});
		return record.promise.then(message => ({message: {...message}}));
	}

	// Serialize actual scan deliveries; duplicate Enter/change events consume an empty input.
	function addScannedItem(frm, barcode) {
		barcode = String(barcode || "").trim();
		if (!barcode || frm._promo_save_promise || (frm.doc.promotion_scope && frm.doc.promotion_scope !== "ITEM")) return;
		prepareItemEntry(frm);
		const entry = frm._promo_entry;
		const version = entry.version;
		entry.scansPending = (entry.scansPending || 0) + 1;
		entry.loading = true;
		entry.button.prop("disabled", true);
		entry.pending = (entry.pending || Promise.resolve()).then(async () => {
			if (version !== entry.version) return;
			const {message: item} = await lookupPromoItem(frm, {barcode, price_list: frm.doc.price_list || DEFAULT_PRICE_LIST});
			if (version !== entry.version) return;
			const same = entry.data.item === item.item && entry.data.uom === item.uom && entry.data.price_list === item.price_list;
			if (same) entry.data.qty = flt(entry.data.qty) + (flt(item.qty) || 1);
			else entry.data = {...item};
			entry.unit = flt(item.current_price);
			entry.unitIncl = flt(item.current_price_including_tax);
			updateEntryPrices(entry);
			renderEntry(entry);
		}).catch(() => {
			if (version === entry.version) {
				entry.data = {};
				renderEntry(entry);
				frappe.show_alert({message: __("Could not load barcode {0}", [barcode]), indicator: "red"});
			}
		}).finally(() => {
			entry.scansPending--;
			if (version === entry.version && !entry.scansPending) {
				entry.loading = false;
				entry.button.prop("disabled", false);
			}
		});
		return entry.pending;
	}

	function updateEntryVisibility(frm) {
		const itemScope = !frm.doc.promotion_scope || frm.doc.promotion_scope === "ITEM";
		const editable = Number(frm.doc.docstatus || 0) === 0 && Boolean(frm.perm?.[0]?.write);
		const visible = itemScope && editable && (frm.is_new() || frm._promo_entry_editing === true);
		frm._promo_entry?.wrapper.toggle(Boolean(visible));
		frm.remove_custom_button(__("Edit Items"));
		if (itemScope && editable && !visible) {
			frm.add_custom_button(__("Edit Items"), () => {
				frm._promo_entry_editing = true;
				prepareItemEntry(frm);
				frm._promo_entry.controls.item?.set_focus();
			});
		}
	}

	function prepareItemEntry(frm) {
		if (!frm._promo_entry) {
			const wrapper = $('<div class="promo-item-entry"></div>').insertBefore(frm.fields_dict.products.$wrapper);
			const heading = $('<div class="promo-entry-heading"></div>').text(__("Items & Promo Prices")).appendTo(wrapper);
			if (!document.getElementById("promo-entry-layout-style")) {
				$('<style id="promo-entry-layout-style">' + `
				.promo-item-entry{width:100%;margin-bottom:16px;border:2px solid #aebbc9;border-radius:9px;background:#fff;color:#163653;container-type:inline-size;overflow:visible}
				.promo-item-entry .promo-entry-heading{padding:9px 12px;background:#f4f6f9;border-radius:9px 9px 0 0;font-size:13px;font-weight:500}
				.promo-item-entry .promo-entry-row{display:grid;grid-template-columns:minmax(150px,2.1fr) minmax(52px,.55fr) minmax(60px,.65fr) minmax(114px,1.2fr) minmax(62px,.8fr) minmax(100px,1fr) minmax(114px,1.2fr) minmax(110px,1.2fr) 36px;gap:10px;padding:12px 12px 8px;align-items:start}
				.promo-item-entry .promo-entry-cell{min-width:0}
				.promo-item-entry .frappe-control,.promo-item-entry .form-group{margin-bottom:0!important}
				.promo-item-entry .control-label{font-size:13px;font-weight:500;white-space:nowrap;margin-bottom:5px;color:#244461}
				.promo-item-entry .form-control,.promo-item-entry .control-value{min-height:32px;height:32px;font-size:12px;padding:5px 9px;border-radius:4px}
				.promo-item-entry .control-value{background:#f2f5f8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
				.promo-item-entry .promo-entry-highlight .form-control{background:#effbf4!important;border:1px solid #95c9ae!important}
				.promo-item-entry .promo-entry-barcode{font-size:14px;font-weight:500;color:#244461;min-height:22px;padding:4px 8px 0;overflow-wrap:anywhere}
				.promo-item-entry .promo-entry-actions{padding-top:23px;text-align:center;min-width:0;position:relative}
				.promo-item-entry .promo-entry-actions .btn{width:100%;height:32px;background:#253f37!important;color:white!important;border:1px solid #253f37;border-radius:4px;box-shadow:none!important;font-size:24px;line-height:28px;padding:0;font-weight:500}
				.promo-item-entry .promo-entry-actions small{position:absolute;right:0;top:100%;white-space:nowrap;font-size:11px;color:#78899a;margin-top:5px}
				.promo-item-entry .promo-entry-info{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:12px;margin:0 12px 12px;padding:8px 12px;background:#f4f6f9;border-radius:4px}
				.promo-item-entry .promo-entry-info-label{font-size:13px;color:#74879b;margin-bottom:2px}
				.promo-item-entry .promo-entry-info-value{font-size:14px;color:#173653;white-space:nowrap}
				@container(max-width:850px){.promo-item-entry .promo-entry-row{grid-template-columns:repeat(4,minmax(0,1fr))}.promo-item-entry .promo-entry-cell:first-child{grid-column:span 2}.promo-item-entry .promo-entry-info{grid-template-columns:repeat(3,minmax(0,1fr))}}
				` + '</style>').appendTo(document.head);
			}
			const entry = frm._promo_entry = {wrapper, controls: {}, info: {}, data: {}, version: 0, detailFields: []};
			entry.clearButton = $('<button type="button" class="btn btn-link btn-xs promo-entry-clear"></button>').text("× " + __("Clear"))
				.css("float", "right").appendTo(heading).on("click", () => clearEntry(frm));
			entry.editButton = $('<button type="button" class="btn btn-default btn-xs promo-entry-edit"></button>').text(__("Edit Existing Item"))
				.css({float: "right", "margin-right": "12px"}).appendTo(heading).on("click", () => {
					const rows = (frm.doc.products || []).filter(row => row.item);
					if (!rows.length) return frappe.msgprint(__("No matching items"));
					const dialog = new frappe.ui.Dialog({title: __("Edit Existing Item"), fields: [
						{fieldname: "search", fieldtype: "Data", label: __("Search items")},
						{fieldname: "items", fieldtype: "HTML"}
					]});
					const filter = () => {
						const list = dialog.fields_dict.items.$wrapper.empty();
						const query = String(dialog.get_value("search") || "").toLocaleLowerCase();
						for (const row of rows.filter(row => [row.idx, row.item, row.item_name, row.barcode, row.uom]
							.some(value => String(value || "").toLocaleLowerCase().includes(query)))) {
							$('<button type="button" class="btn btn-link btn-block text-left"></button>')
								.text(`${row.idx}. ${row.item_name || row.item} (${row.uom || ""})`).appendTo(list).on("click", () => {
									clearEntry(frm, false);
									entry.editing = row.name;
									entry.data = {...row};
									for (const key of ["name", "doctype", "parent", "parenttype", "parentfield", "idx", "__islocal", "owner", "creation", "modified", "modified_by"]) delete entry.data[key];
									entry.unit = row._promo_unit_current_price ?? (flt(row.current_price) / (flt(row.qty) || 1));
									entry.unitIncl = row._promo_unit_current_price_including_tax ?? (flt(row.current_price_including_tax) / (flt(row.qty) || 1));
									entry.button.attr({"aria-label": __("Update Item"), title: __("Update Item (Alt+Enter)")});
									renderEntry(entry); dialog.hide(); entry.controls.qty.set_focus();
								});
						}
					};
					dialog.fields_dict.search.$input.on("input", filter);
					dialog.show(); filter();
				});
			const labels = {item: "Item / Barcode", qty: "Qty", uom: "UOM",
				current_price_including_tax: "Selling (Incl. VAT)", discount_percent: "Disc. %",
				discount_amount: "Disc. Amount", promo_price_including_tax: "Promo (Incl. VAT)", max_qty: "Max. Qty / Sale"};
			const row = $('<div class="promo-entry-row"></div>').appendTo(wrapper);
			for (const field of Object.keys(labels)) {
				const df = frm.fields_dict.products.grid.get_docfield(field);
				const cell = $('<div class="promo-entry-cell"></div>').appendTo(row);
				if (field === "promo_price_including_tax") cell.addClass("promo-entry-highlight");
				entry.controls[field] = frappe.ui.form.make_control({parent: cell, render_input: true,
					df: {...df, label: __(labels[field]), hidden: 0, description: "",
						read_only_depends_on: null, depends_on: null,
						onchange: () => (entry.change = changeEntry(frm, field))}});
				if (field === "item") entry.barcode = $('<div class="promo-entry-barcode"></div>').appendTo(cell);
			}
			const actions = $('<div class="promo-entry-actions"></div>').appendTo(row);
			entry.button = $('<button type="button" class="btn"></button>').text("+").attr({"aria-label": __("Add Item"), title: __("Add Item (Alt+Enter)")})
				.appendTo(actions).on('click', () => commitEntry(frm));
			$('<small></small>').text(__("Alt + Enter")).appendTo(actions);
			const info = $('<div class="promo-entry-info"></div>').appendTo(wrapper);
			for (const [field, label] of Object.entries({purchase_price_including_tax: "Purchase Incl. VAT",
				purchase_price: "Purchase Excl. VAT", vat_rate: "VAT Rate", current_price: "Selling Excl. VAT",
				promo_price: "Promo Excl. VAT", gross_margin: "Gross Margin"})) {
				const cell = $('<div></div>').appendTo(info);
				if (field === "promo_price") {
					const df = frm.fields_dict.products.grid.get_docfield(field);
					entry.controls[field] = frappe.ui.form.make_control({parent: cell, render_input: true,
						df: {...df, label: __(label), hidden: 0, description: "",
							read_only_depends_on: null, depends_on: null,
							onchange: () => (entry.change = changeEntry(frm, field))}});
					continue;
				}
				$('<div class="promo-entry-info-label"></div>').text(__(label)).appendTo(cell);
				entry.info[field] = $('<div class="promo-entry-info-value"></div>').text("—").appendTo(cell);
			}
			const shortcut = async event => {
				if (!event.altKey || event.key !== "Enter" || window.cur_frm !== frm
					|| !wrapper[0].isConnected || !wrapper.is(":visible")
					|| frappe.ui?.open_dialogs?.length) return;
				event.preventDefault();
				event.stopPropagation();
				if (event.repeat || entry.adding || frm._promo_save_promise || frappe.ui.form.is_saving) return;
				entry.adding = true;
				try {
					const control = Object.values(entry.controls).find(control => control.$input?.is(event.target));
					if (control && !control.df.read_only) {
						const input = control.get_input_value();
						const value = control.parse ? control.parse(input) : input;
						if (String(value ?? "") !== String(entry.data[control.df.fieldname] ?? "")) {
							await control.parse_validate_and_set_in_model(input);
						}
					}
					await entry.change;
					await entry.pending;
					commitEntry(frm);
				} finally { entry.adding = false; }
			};
			// Capture before Link controls and Desk shortcuts consume Enter.
			if (frappe._promo_entry_shortcut) window.removeEventListener("keydown", frappe._promo_entry_shortcut, true);
			entry.shortcut = shortcut;
		}
		if (frappe._promo_entry_shortcut) window.removeEventListener("keydown", frappe._promo_entry_shortcut, true);
		frappe._promo_entry_shortcut = frm._promo_entry.shortcut;
		window.addEventListener("keydown", frm._promo_entry.shortcut, true);
		updateEntryVisibility(frm);
	}

	function renderEntry(entry) {
		entry.rendering = true;
		try {
			for (const [field, control] of Object.entries(entry.controls)) {
				const selected = entry.data.discount_input;
				const fixed = flt(entry.data.promo_price) || flt(entry.data.promo_price_including_tax);
				control.df.read_only = entry.detailFields.includes(field) || !!frappe.meta.get_docfield("Promo Price Item", field)?.read_only
					|| (field.startsWith("promo_price") && !!selected)
					|| (field === "discount_percent" && (fixed || selected === "Amount"))
					|| (field === "discount_amount" && (fixed || selected === "Percent"));
				control.refresh();
				control.value = (field.startsWith("promo_price")
					? promoDisplayPrice(entry.data, field) : entry.data[field]) ?? "";
				control.set_input(control.value);
				// Programmatically loaded Link values are already resolved; blur need not validate them again.
				if (control.df.fieldtype === "Link") control.last_value = control.value;

			}
			entry.barcode.text(entry.data.barcode || "");
			const data = entry.data;
			const effective = flt(data.discount_percent) ? flt(promoDisplayPrice(data, "promo_price"))
				: flt(data.promo_price) || flt(data.current_price);
			const currency = frappe.defaults.get_default("currency") || frappe.boot.sysdefaults.currency || "";
			for (const [field, element] of Object.entries(entry.info)) {
				let value = "—";
				if (data.item) {
					if (field === "gross_margin") value = effective > 0
						? (100 * (effective - flt(data.purchase_price) * flt(data.qty)) / effective).toFixed(2) + "%" : "—";
					else if (field === "vat_rate") value = flt(data[field]).toFixed(2) + "%";
					else value = `${currency} ${flt(field === "promo_price" ? promoDisplayPrice(data, field) : data[field]).toFixed(2)}`.trim();
				}
				element.text(value);
			}
		} finally { entry.rendering = false; }
	}

	async function changeEntry(frm, field) {
		const entry = frm._promo_entry;
		if (entry.rendering) return;
		const value = entry.controls[field].get_value();
		if (String(entry.data[field] ?? "") === String(value ?? "")) return;
		entry.data[field] = value;
		if (["item", "uom", "price_list"].includes(field) && entry.data.item) {
			const version = ++entry.version;
			entry.loading = true;
			entry.button.prop("disabled", true);
			try {
				const {message} = await lookupPromoItem(frm, {item_code: entry.data.item,
					uom: field === "item" ? null : entry.data.uom,
					price_list: entry.data.price_list || frm.doc.price_list || DEFAULT_PRICE_LIST});
				if (version !== entry.version) return;
				entry.data = field === "item" ? {...message} : {...entry.data, ...message, qty: entry.data.qty};
				entry.unit = flt(message.current_price);
				entry.unitIncl = flt(message.current_price_including_tax);
			} finally {
				if (version === entry.version) { entry.loading = false; entry.button.prop("disabled", false); }
			}
		}
		updateEntryPrices(entry, field);
		renderEntry(entry);
	}

	function updateEntryPrices(entry, field) {
		const row = entry.data;
		row.current_price = entry.unit * flt(row.qty);
		row.current_price_including_tax = entry.unitIncl * flt(row.qty);
		if (field === "discount_percent") row.discount_input = flt(row.discount_percent) ? "Percent" : "";
		if (field === "discount_amount") row.discount_input = flt(row.discount_amount) ? "Amount" : "";
		if (row.discount_input === "Percent") row.discount_amount = flt(row.current_price_including_tax * flt(row.discount_percent) / 100, 2);
		if (row.discount_input === "Amount") row.discount_percent = row.current_price_including_tax ? flt(row.discount_amount / row.current_price_including_tax * 100, 6) : 0;
		if (field === "promo_price") row.promo_price_including_tax = flt(row.promo_price * (1 + flt(row.vat_rate) / 100), 2);
		if (field === "promo_price_including_tax") row.promo_price = flt(row.promo_price_including_tax / (1 + flt(row.vat_rate) / 100), 2);
	}

	function clearEntry(frm, focus = true) {
		const entry = frm._promo_entry;
		++entry.version;
		entry.data = {};
		entry.editing = null;
		entry.unit = entry.unitIncl = 0;
		entry.loading = false;
		entry.button.prop("disabled", false).attr({"aria-label": __("Add Item"), title: __("Add Item (Alt+Enter)")});
		renderEntry(entry);
		if (focus) entry.controls.item.set_focus();
	}

	function commitEntry(frm) {
		const entry = frm._promo_entry;
		if (entry.loading || frm._promo_save_promise || frappe.ui.form.is_saving || !entry.data.item || !frm.perm?.[0]?.write) return;
		const data = entry.data;
		if (flt(data.qty) <= 0) return frappe.msgprint(__("Qty must be greater than zero."));
		if (flt(data.discount_percent) < 0 || flt(data.discount_percent) > 100) return frappe.msgprint(__("Discount % must be between 0 and 100."));
		const empty = (frm.doc.products || []).find(row => !row.item && !row.item_group && !row.brand);
		const existing = entry.editing && (frm.doc.products || []).find(row => row.name === entry.editing);
		if (entry.editing && !existing) return frappe.msgprint(__("This item was removed. Clear the panel and select another item."));
		const row = existing ? Object.assign(existing, data) : empty ? Object.assign(empty, data) : frm.add_child("products", {...data});
		row._promo_unit_current_price = entry.unit;
		row._promo_unit_current_price_including_tax = entry.unitIncl;
		frm.dirty();
		frm.refresh_field("products");
		lockPromoMethodFields(frm, row.doctype, row.name);
		clearEntry(frm, false);
		frm.fields_dict.scan_barcode?.$input?.trigger("focus");
	}

	function lockPromoMethodFields(frm, cdt, cdn) {
		const row = locals[cdt]?.[cdn];
		if (!row) return;

		const selectedField = (flt(row.discount_percent) || flt(row.discount_amount))
			? (row.discount_input === "Amount" ? "discount_amount" : "discount_percent")
			: (flt(row.promo_price) || flt(row.promo_price_including_tax))
				? "promo_price"
				: null;
		const gridRow = frm.fields_dict.products?.grid?.grid_rows_by_docname?.[cdn];
		if (!gridRow) return;

		PROMO_FIELDS.forEach((fieldname) => {
			const isPromoPriceField = fieldname === "promo_price" || fieldname === "promo_price_including_tax";
			const readOnly = (fieldname === "discount_amount" && !row.item) ||
				(selectedField && selectedField !== fieldname && !(selectedField === "promo_price" && isPromoPriceField)) ? 1 : 0;
			const df = gridRow.docfields?.find((field) => field.fieldname === fieldname);
			if (df) df.read_only = readOnly;
			// Inline controls do not exist until the row is opened for editing.
			const field = gridRow.on_grid_fields_dict?.[fieldname] || gridRow.grid_form?.fields_dict?.[fieldname];
			if (field) {
				field.df.read_only = readOnly;
				field.refresh();
			}
		});
	}

})();

// Priority ranks used by sales invoice and delivery note promotions.
frappe.ui.form.on("Promo Price", {
    refresh(frm) {
        if (!document.getElementById("promo-header-layout")) {
            $("<style id='promo-header-layout'>").text(`
                @media (min-width: 768px) {
                    .promo-header-section > .section-body {
                        display: grid;
                        grid-template-columns: 33.333333% minmax(0, 1fr) minmax(0, 1fr) 100px;
                    }
                    .promo-header-section > .section-body > .form-column {
                        width: auto !important; max-width: none; min-width: 0;
                    }
                }
            `).appendTo(document.head);
        }
        frm.fields_dict.description.$wrapper.closest(".form-section").addClass("promo-header-section");
        ["promotion_scope", "priority"].forEach(fieldname => {
            const field = frm.fields_dict[fieldname];
            field.$input?.css("width", "100%");
            field.$wrapper.css("width", "100%");
        });
        // Keep the status checkbox at the right edge beside Description.
        const disabled = frm.fields_dict.disabled?.$wrapper;
        disabled?.closest(".form-column").css({
            display: "flex", "flex-direction": "column",
            "justify-content": "flex-start", "align-items": "flex-end",
            "padding-top": "30px",
        });
        frm.set_df_property("priority", "description", __("1 is highest priority; lower numbers win."));
    },
});
