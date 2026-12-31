/* All Item Master form behaviour lives here: pricing, VAT and barcode cleanup. */
(function () {
	if (!window.frappe?.ui?.form) return;

	const vatPriceFields = {
		sales: {
			template: "custom_tax", entry: "custom_sales_rate_entry",
			inclusive: "custom_sales_rate_includes_vat", net: "custom_sales_net_rate",
			vat: "custom_sales_vat_amount", gross: "custom_sales_gross_rate", base: "standard_rate",
		},
		purchase: {
			template: "custom_purchase_tax_template", entry: "custom_purchase_rate_entry",
			inclusive: "custom_purchase_rate_includes_vat", net: "custom_purchase_net_rate",
			vat: "custom_purchase_vat_amount", gross: "custom_purchase_gross_rate",
			base: "custom_default_purchase_rate",
		},
	};

	const packingVatFields = {
		purchase: {
			entry: "purchase_rate", mode: "purchase_vat_mode", rate: "purchase_vat_rate",
			confirmed: "purchase_vat_confirmed", net: "purchase_net_rate",
			vat: "purchase_vat_amount", gross: "purchase_gross_rate",
			status: "purchase_vat_status", template: "custom_purchase_tax_template",
			label: __("Purchase"),
		},
		selling: {
			entry: "selling_rate", mode: "selling_vat_mode", rate: "selling_vat_rate",
			confirmed: "selling_vat_confirmed", net: "selling_net_rate",
			vat: "selling_vat_amount", gross: "selling_gross_rate",
			status: "selling_vat_status", template: "custom_tax",
			label: __("Selling"),
		},
	};
	const arabicItemNameField = "custom_arabic_item_name";
	const arabicTranslationDelay = 900;
	const packingGridLabels = {
		packing_name: "Pack Name",
		barcode: "Barcode",
		packing_uom: "UOM",
		uom: "Internal UOM",
		conversion_factor: "Conv fac",
		purchase_net_rate: "PR Excl VAT",
		purchase_gross_rate: "PR Incl VAT",
		selling_net_rate: "SR Excl VAT",
		selling_gross_rate: "SR Incl VAT",
		is_fast_plu_item: "Fast PLU",
		disabled: "Disabled",
	};
	const packingGridCheckboxFields = ["is_fast_plu_item", "disabled"];

	frappe.ui.form.on("Item", {
		async onload(frm) {
			if (!frm.is_new() || frm.doc.__retail_vat_defaults_applied) return;
			frm.doc.__retail_vat_defaults_applied = true;
			const before = Object.fromEntries(["custom_tax", "custom_purchase_tax_template", "custom_purchase_rate_includes_vat", "custom_sales_rate_includes_vat"].map(field => [field, frm.doc[field]]));
			const {message} = await frappe.call({method: "retail.domains.item.vat_pricing.get_company_item_vat_defaults"});
			for (const [field, value] of Object.entries(message || {})) {
				if ((field.endsWith("_includes_vat") || !before[field]) && frm.doc[field] === before[field]) await frm.set_value(field, value);
			}
		},
		refresh(frm) {
			(frm.doc.custom_retail_packing_detail || []).forEach((row) => {
				row.__retail_price_conversion_factor = flt(row.conversion_factor);
			});
			loadBarcodeSettings(frm, true).then(() => renderBarcodeButtons(frm));
			setupPricingSummaryMetrics(frm);
			setupSaveAndNew(frm);
			setupLinkedMasterKeyboard(frm);
			loadStockMarginCost(frm);
			frm.set_df_property("custom_barcode", "reqd", true);
			ensureItemBarcode(frm);
			setupArabicItemNameField(frm);
			addArabicTranslationButton(frm);
			queueLastPurchaseRateLookup(frm);
			refreshVatPrices(frm)
				.then(() => refreshPackingFromItemRates(frm, "selling"))
				.then(() => refreshPackingVatRows(frm));
			refreshMargin(frm);
			addPackingVatButton(frm);
			addZebraLabelButton(frm);
			setScaleItemDefaults(frm);
		},
		after_save(frm) {
			refreshPackingGridPresentation(frm);
		},
		item_name(frm) {
			queueArabicItemNameTranslation(frm);
			queueLastPurchaseRateLookup(frm);
		},
		item_code(frm) {
			queueArabicItemNameTranslation(frm);
		},
		custom_arabic_item_name(frm) {
			const currentArabic = (frm.doc[arabicItemNameField] || "").trim();
			const lastAutoValue = (frm._arabic_item_name_auto_value || "").trim();
			if (frm._setting_arabic_item_name || currentArabic === lastAutoValue) return;
			frm._arabic_item_name_touched = true;
		},
		custom_tax(frm) {
			return refreshVatPrices(frm, "sales").then(() => refreshPackingVatRows(frm, "selling"));
		},
		custom_purchase_tax_template(frm) {
			return refreshVatPrices(frm, "purchase").then(() => refreshPackingFromItemRates(frm, "purchase"));
		},
		custom_sales_rate_entry(frm) { return refreshManuallyChangedItemRate(frm, "selling"); },
		custom_sales_rate_includes_vat(frm) { return refreshManuallyChangedItemRate(frm, "selling"); },
		custom_purchase_rate_entry(frm) { return refreshManuallyChangedItemRate(frm, "purchase"); },
		custom_purchase_rate_includes_vat(frm) { return refreshManuallyChangedItemRate(frm, "purchase"); },
		custom_average_purchase_rate(frm) { refreshMargin(frm); },
		custom_b2b(frm) { refreshMargin(frm); },
		is_scale_item(frm) { return setScaleItemDefaults(frm); },
		custom_scale_item(frm) {
			frm._retail_scale_barcode_change = updateScaleItemBarcode(frm);
			return frm._retail_scale_barcode_change;
		},
		custom_scale_barcode_type(frm) { return syncInternalScaleType(frm); },
		async validate(frm) {
			await frm._retail_scale_barcode_change;
			await ensureItemBarcode(frm);
			removeEmptyBarcodeRows(frm);
		},
		before_save(frm) { removeEmptyBarcodeRows(frm); },
	});

	function setupLinkedMasterKeyboard(frm) {
		if (frm._retail_linked_master_keyboard) return;
		frm.wrapper.addEventListener("keydown", (event) => {
			if (event.isComposing || event.key !== "Tab" || event.shiftKey
				|| event.ctrlKey || event.metaKey || event.altKey) return;
			const field = ["item_group", "brand"].map((name) => frm.fields_dict[name])
				.find((control) => control?.$input?.[0] === event.target);
			if (!field || field.df.read_only || field.df.only_select || event.target.disabled
				|| event.target.readOnly || !frappe.model.can_create(field.get_options())) return;
			event.preventDefault();
			event.stopImmediatePropagation();
			field.awesomplete?.close();
			if (frm._retail_creating_linked_master) return;
			frm._retail_creating_linked_master = true;
			const previousEntry = frappe.quick_entry;
			const callingLink = frappe._from_link;
			const restore = () => {
				frappe.quick_entry = previousEntry;
				frappe._from_link = callingLink;
				frm._retail_creating_linked_master = false;
			};
			frappe._from_link = null;
			frappe.route_options = { name_field: field.get_label_value() };
			frappe.ui.form.make_quick_entry(
				field.get_options(),
				(saved) => field.set_value(saved.name),
				(dialog) => {
					dialog.$wrapper.one("hidden.bs.modal", () => {
						restore();
						field.$input.focus();
					});
					// Native Quick Entry invokes its save callback just after hiding.
					dialog.onhide = () => setTimeout(() => {
						frappe._from_link = callingLink;
					}, 0);
				},
				null,
				true
			).catch((error) => {
				restore();
				console.error(error);
			});
		}, true);
		frm._retail_linked_master_keyboard = true;
	}

	function setupSaveAndNew(frm) {
		if (!frm._retail_save_and_new_button) {
			frm._retail_save_and_new_button = $("<button type='button' class='btn btn-primary btn-sm'></button>")
				.text(__("Save + New"))
				.insertBefore(frm.page.btn_primary)
				.on("click", async () => {
					if (frm._retail_save_and_new_busy) return;
					frm._retail_save_and_new_busy = true;
					const button = frm._retail_save_and_new_button;
					button.prop("disabled", true);
					const openNewItem = () => {
						const doc = frappe.model.get_new_doc("Item");
						return frappe.set_route("Form", "Item", doc.name);
					};
					try {
						if (frm.is_dirty() || frm.is_new()) {
							await frm.save("Save", (response) => {
								if (!response.exc) openNewItem();
							}, button, () => {});
						} else {
							await openNewItem();
						}
					} finally {
						frm._retail_save_and_new_busy = false;
						button.prop("disabled", false);
					}
				});
		}
		frm._retail_save_and_new_button.toggle(
			Boolean(frappe.model.can_create("Item") && (frm.is_new() || frm.perm[0]?.write)
				&& frm.toolbar.can_save() && !frm.save_disabled)
		);
	}

	function loadBarcodeSettings(frm, reload = false) {
		if (reload || !frm._retail_barcode_settings_ready) {
			frm._retail_barcode_settings_ready = frappe.call({
				method: "retail.retail_app.doctype.retail_settings.retail_settings.get_barcode_settings",
			}).then(({message}) => (frm._retail_barcode_settings = message));
		}
		return frm._retail_barcode_settings_ready;
	}

	function renderBarcodeButtons(frm) {
		const settings = frm._retail_barcode_settings;
		if (!settings) return;
		const editable = !frm.save_disabled && (frm.is_new() ? frappe.model.can_create("Item") : frm.perm?.[0]?.write);
		const add = ($parent, visible, action) => {
			if (!$parent?.length) return;
			$parent.children(".retail-generate-barcode").remove();
			if (!visible || !editable) return;
			return $("<button type='button' class='btn btn-xs retail-generate-barcode'></button>")
				.text(__("Generate Barcode")).appendTo($parent).on("click", async function(event) {
					event.preventDefault();
					event.stopPropagation();
					$(this).prop("disabled", true);
					try { await action(); } finally { $(this).prop("disabled", false); }
				});
		};
		add(frm.fields_dict.custom_barcode?.$wrapper.find(".control-label").first().parent(),
			!settings.auto_generate_barcode, () => ensureItemBarcode(frm, true));
		const grid = frm.fields_dict.custom_retail_packing_detail?.grid;
		add(grid?.wrapper, !settings.auto_generate_packing_barcode, async () => {
			if (frm._retail_packing_generate_busy) return;
			const rows = (frm.doc.custom_retail_packing_detail || []).filter(row =>
				!row.barcode && (row.packing_uom || row.uom) && flt(row.conversion_factor) > 0);
			if (!rows.length) {
				frappe.msgprint(__("Add a packing row with a UOM and a positive conversion factor. Only empty barcodes are generated."));
				return;
			}
			frm._retail_packing_generate_busy = true;
			try {
				for (const row of rows) await previewPackingBarcode(frm, row.doctype, row.name, true);
			} finally {
				frm._retail_packing_generate_busy = false;
				renderBarcodeButtons(frm);
			}
		})?.insertAfter(grid.wrapper.children(".control-label").first())
			.prop("disabled", !!frm._retail_packing_generate_busy);
		if (!frm._retail_barcode_grid_events) {
			$(frm.wrapper).on("grid-row-render.retailBarcode", (_event, gridRow) => {
				if (gridRow.grid.df.fieldname === "custom_retail_packing_detail") renderBarcodeButtons(frm);
			});
			frm._retail_barcode_grid_events = true;
		}
	}

	frappe.realtime?.on("retail_barcode_settings_changed", () => {
		const frm = window.cur_frm;
		if (frm?.doctype === "Item") loadBarcodeSettings(frm, true).then(() => renderBarcodeButtons(frm));
	});

	async function ensureItemBarcode(frm, manual = false) {
		const settings = await loadBarcodeSettings(frm);
		if ((!manual && !settings.auto_generate_barcode) || frm.doc.custom_barcode) return;
		if (cint(frm.doc.custom_scale_item)) await previewScaleItemBarcode(frm);
		else await frm.set_value("custom_barcode", await previewNormalItemBarcode(frm));
		const newBarcode = frm.doc.custom_barcode;
		if (newBarcode) {
			frappe.show_alert({
				message: __("Barcode was empty, so a unique barcode was generated: {0}", [newBarcode]),
				indicator: "green",
			});
		}
	}

	async function updateScaleItemBarcode(frm) {
		setScaleBarcodeInputLimit(frm);
		const settings = await loadBarcodeSettings(frm);
		if (!settings.auto_generate_barcode) {
			if (frm.doc.custom_barcode && [frm.doc.__retail_scale_barcode_preview, frm.doc.__retail_normal_barcode_preview].includes(frm.doc.custom_barcode)) {
				await frm.set_value("custom_barcode", "");
			}
			frm.doc.__retail_scale_barcode_preview = null;
			frm.doc.__retail_normal_barcode_preview = null;
			return setScaleItemDefaults(frm);
		}
		if (cint(frm.doc.custom_scale_item)) await previewScaleItemBarcode(frm);
		else {
			frm.doc.__retail_scale_barcode_preview = null;
			await frm.set_value("custom_barcode", await previewNormalItemBarcode(frm));
		}
		return setScaleItemDefaults(frm);
	}

	async function setScaleItemDefaults(frm) {
		setScaleBarcodeInputLimit(frm);
		if (!cint(frm.doc.custom_scale_item)) {
			const updates = {};
			if (cint(frm.doc.is_scale_item)) updates.is_scale_item = 0;
			if (cint(frm.doc.scale_enabled)) updates.scale_enabled = 0;
			if (frm.doc.custom_scale_barcode_type) updates.custom_scale_barcode_type = "";
			if (frm.doc.scale_barcode_type) updates.scale_barcode_type = "";
			if (Object.keys(updates).length) return frm.set_value(updates);
			return;
		}
		const updates = {};
		if (!frm.doc.custom_barcode) await ensureItemBarcode(frm);
		if (!frm.doc.custom_scale_barcode_type) updates.custom_scale_barcode_type = "Weight+TotPrice";
		updates.is_scale_item = 1;
		updates.scale_enabled = 1;
		updates.scale_barcode_type = normalizeScaleBarcodeType(
			updates.custom_scale_barcode_type || frm.doc.custom_scale_barcode_type
		);
		if (Object.keys(updates).length) return frm.set_value(updates);
	}

	function setScaleBarcodeInputLimit(frm) {
		const input = frm.fields_dict.custom_barcode?.$input;
		if (!input) return;
		input.off("input.retailScaleBarcode");
		if (cint(frm.doc.custom_scale_item)) {
			input.attr({ maxlength: 7, inputmode: "numeric" });
			input.on("input.retailScaleBarcode", function () {
				const value = this.value.replace(/[^0-9]/g, "").slice(0, 7);
				if (this.value !== value) this.value = value;
			});
		} else {
			input.removeAttr("maxlength inputmode");
		}
	}

	function syncInternalScaleType(frm) {
		if (!cint(frm.doc.custom_scale_item)) return;
		const normalized = normalizeScaleBarcodeType(frm.doc.custom_scale_barcode_type);
		if (normalized && frm.doc.scale_barcode_type !== normalized) {
			return frm.set_value("scale_barcode_type", normalized);
		}
	}

	function normalizeScaleBarcodeType(value) {
		const normalized = String(value || "").trim().toUpperCase().replace(/ /g, "_");
		if (["WEIGHT+UNIT_PRICE", "WEIGHT+UNITPRICE", "WEIGHT+UPRICE", "WEIGHT+TOTPRICE"].includes(normalized)) return "WEIGHT";
		return normalized || "WEIGHT";
	}

	async function previewScaleItemBarcode(frm) {
		const request = (frm._scale_barcode_request || 0) + 1;
		frm._scale_barcode_request = request;
		const previous = frm.doc.custom_barcode;
		const { message } = await frappe.call({
			method: "retail.api.scale_item_api.preview_scale_barcode",
		});
		if (request !== frm._scale_barcode_request || !cint(frm.doc.custom_scale_item)
			|| frm.doc.custom_barcode !== previous) return;
		frm.doc.__retail_scale_barcode_preview = message;
		await frm.set_value("custom_barcode", message);
	}

	async function previewNormalItemBarcode(frm) {
		const request = (frm._normal_barcode_request || 0) + 1;
		frm._normal_barcode_request = request;
		const previous = frm.doc.custom_barcode;
		const { message } = await frappe.call({
			method: "retail.api.scale_item_api.preview_scale_barcode",
			args: { scale_item: 0, excluded: JSON.stringify((frm.doc.custom_retail_packing_detail || []).map(row => row.barcode).filter(Boolean)) },
		});
		if (request !== frm._normal_barcode_request || cint(frm.doc.custom_scale_item)
			|| frm.doc.custom_barcode !== previous) return frm.doc.custom_barcode;
		frm.doc.__retail_normal_barcode_preview = message;
		return message;
	}

	function addZebraLabelButton(frm) {
		if (frm.is_new()) return;
		frm.add_custom_button(__("Print Zebra Label"), () => showZebraLabelDialog(frm), __("Retail"));
	}

	async function showZebraLabelDialog(frm) {
		const defaultFormat = await getDefaultZebraLabelFormat();
		const dialog = new frappe.ui.Dialog({
			title: __("Print Zebra Label"),
			fields: [
				{
					fieldname: "label_format",
					label: __("Label Format"),
					fieldtype: "Link",
					options: "Zebra Label Format",
					reqd: 1,
					default: defaultFormat,
					get_query: () => ({ filters: { enabled: 1, reference_doctype: "Item" } }),
				},
				{
					fieldname: "copies",
					label: __("Copies"),
					fieldtype: "Int",
					default: 1,
					reqd: 1,
				},
				{
					fieldname: "price",
					label: __("Price"),
					fieldtype: "Currency",
					default: frm.doc.standard_rate || frm.doc.custom_sales_gross_rate || frm.doc.custom_sales_rate_entry || 0,
				},
				{
					fieldname: "currency",
					label: __("Currency"),
					fieldtype: "Data",
					default: "AED",
				},
				{
					fieldname: "preview",
					fieldtype: "HTML",
				},
				{
					fieldname: "rendered_zpl",
					label: __("Rendered ZPL"),
					fieldtype: "Code",
					options: "ZPL",
					read_only: 1,
				},
			],
			primary_action_label: __("Print"),
			primary_action: async (values) => {
				await frappe.call({
					method: "retail.retail_app.doctype.zebra_label_format.zebra_label_format.print_label",
					args: {
						label_format: values.label_format,
						item: frm.doc.name,
						copies: values.copies,
						price: values.price,
						currency: values.currency,
					},
					freeze: true,
					freeze_message: __("Sending to Zebra printer"),
				});
				dialog.hide();
				frappe.show_alert({ message: __("Sent to Zebra printer"), indicator: "green" });
			},
			secondary_action_label: __("Preview"),
			secondary_action: () => previewZebraLabelDialog(frm, dialog),
		});

		dialog.show();
		await previewZebraLabelDialog(frm, dialog);
	}

	async function getDefaultZebraLabelFormat() {
		const { message } = await frappe.call({
			method: "retail.retail_app.doctype.zebra_label_format.zebra_label_format.get_default_format",
			args: { label_type: "Barcode Label" },
		});
		return message;
	}

	async function previewZebraLabelDialog(frm, dialog) {
		const values = dialog.get_values();
		if (!values?.label_format) return;
		const { message } = await frappe.call({
			method: "retail.retail_app.doctype.zebra_label_format.zebra_label_format.render_label",
			args: {
				label_format: values.label_format,
				item: frm.doc.name,
				copies: values.copies,
				price: values.price,
				currency: values.currency,
			},
		});
		dialog.fields_dict.preview.$wrapper.html(message.preview_html);
		dialog.set_value("rendered_zpl", message.zpl);
	}

	frappe.ui.form.on("Retail Packing Detail", {
		purchase_rate(frm, cdt, cdn) {
			if (isPackingRowProgrammaticUpdate(cdt, cdn)) return;
			resetPackingVatConfirmation(cdt, cdn, "purchase");
			return refreshPackingVatRow(frm, cdt, cdn, "purchase", "entry").then(() => updateItemRateFromPacking(frm, cdt, cdn, "purchase", "entry"));
		},
		selling_rate(frm, cdt, cdn) {
			if (isPackingRowProgrammaticUpdate(cdt, cdn)) return;
			locals[cdt][cdn].__retail_manual_selling_price = true;
			resetPackingVatConfirmation(cdt, cdn, "selling");
			return refreshPackingVatRow(frm, cdt, cdn, "selling", "entry");
		},
		purchase_net_rate(frm, cdt, cdn) {
			if (isPackingRowProgrammaticUpdate(cdt, cdn)) return;
			resetPackingVatConfirmation(cdt, cdn, "purchase");
			return refreshPackingVatRow(frm, cdt, cdn, "purchase", "net").then(() => updateItemRateFromPacking(frm, cdt, cdn, "purchase", "net"));
		},
		purchase_gross_rate(frm, cdt, cdn) {
			if (isPackingRowProgrammaticUpdate(cdt, cdn)) return;
			resetPackingVatConfirmation(cdt, cdn, "purchase");
			return refreshPackingVatRow(frm, cdt, cdn, "purchase", "gross").then(() => updateItemRateFromPacking(frm, cdt, cdn, "purchase", "gross"));
		},
		selling_net_rate(frm, cdt, cdn) {
			if (isPackingRowProgrammaticUpdate(cdt, cdn)) return;
			locals[cdt][cdn].__retail_manual_selling_price = true;
			resetPackingVatConfirmation(cdt, cdn, "selling");
			return refreshPackingVatRow(frm, cdt, cdn, "selling", "net");
		},
		selling_gross_rate(frm, cdt, cdn) {
			if (isPackingRowProgrammaticUpdate(cdt, cdn)) return;
			locals[cdt][cdn].__retail_manual_selling_price = true;
			resetPackingVatConfirmation(cdt, cdn, "selling");
			return refreshPackingVatRow(frm, cdt, cdn, "selling", "gross");
		},
		purchase_vat_mode(frm, cdt, cdn) {
			if (isPackingRowProgrammaticUpdate(cdt, cdn)) return;
			resetPackingVatConfirmation(cdt, cdn, "purchase");
			return refreshPackingVatRow(frm, cdt, cdn, "purchase");
		},
		selling_vat_mode(frm, cdt, cdn) {
			if (isPackingRowProgrammaticUpdate(cdt, cdn)) return;
			resetPackingVatConfirmation(cdt, cdn, "selling");
			return refreshPackingVatRow(frm, cdt, cdn, "selling");
		},
		purchase_vat_rate(frm, cdt, cdn) {
			if (isPackingRowProgrammaticUpdate(cdt, cdn)) return;
			resetPackingVatConfirmation(cdt, cdn, "purchase");
			return refreshPackingVatRow(frm, cdt, cdn, "purchase");
		},
		selling_vat_rate(frm, cdt, cdn) {
			if (isPackingRowProgrammaticUpdate(cdt, cdn)) return;
			resetPackingVatConfirmation(cdt, cdn, "selling");
			return refreshPackingVatRow(frm, cdt, cdn, "selling");
		},
		purchase_vat_confirmed(frm, cdt, cdn) {
			if (isPackingRowProgrammaticUpdate(cdt, cdn)) return;
			return refreshPackingVatRow(frm, cdt, cdn, "purchase");
		},
		is_fast_plu_item(frm) {
			refreshPackingGridPresentation(frm);
		},
		disabled(frm) {
			refreshPackingGridPresentation(frm);
		},
		selling_vat_confirmed(frm, cdt, cdn) {
			if (isPackingRowProgrammaticUpdate(cdt, cdn)) return;
			return refreshPackingVatRow(frm, cdt, cdn, "selling");
		},
		form_render(frm) { renderBarcodeButtons(frm); },
		custom_retail_packing_detail_add(frm, cdt, cdn) {
			return setPackingIdentity(frm, cdt, cdn)
				.then(() => setPackingRowFromItemRates(frm, cdt, cdn))
				.then(() => refreshPackingVatRow(frm, cdt, cdn));
		},
		uom(frm, cdt, cdn) {
			return setPackingIdentity(frm, cdt, cdn);
		},
		packing_uom(frm, cdt, cdn) {
			return setPackingIdentity(frm, cdt, cdn);
		},
		conversion_factor(frm, cdt, cdn) {
			const row = locals[cdt]?.[cdn];
			const priceUpdate = row && !row.__islocal
				? scaleSavedPackingPrices(cdt, cdn) : Promise.resolve();
			return setPackingIdentity(frm, cdt, cdn)
				.then(() => priceUpdate)
				.then(() => setPackingRowFromItemRates(frm, cdt, cdn, undefined, true))
				.then(() => row && !row.__islocal ? null : refreshPackingVatRow(frm, cdt, cdn));
		},
	});

	function scaleSavedPackingPrices(cdt, cdn) {
		const row = locals[cdt][cdn];
		const oldFactor = flt(row.__retail_price_conversion_factor);
		const newFactor = flt(row.conversion_factor);
		// Advance even for invalid factors or disabled settings; never reuse a stale ratio.
		row.__retail_price_conversion_factor = newFactor;
		if (oldFactor <= 0 || newFactor <= 0 || oldFactor === newFactor) return Promise.resolve();
		const updates = {};
		["purchase", "selling"].forEach((side) => {
			if (frappe.boot?.retail_packing_price_settings?.[`auto_calculate_packing_${side}_price`] === false) return;
			const fields = packingVatFields[side];
			const entered = flt(flt(row[fields.entry]) * newFactor / oldFactor, 2);
			const rate = flt(row[fields.rate]);
			const inclusive = row[fields.mode] === "Including VAT";
			const net = inclusive ? entered / (1 + rate / 100) : entered;
			const gross = inclusive ? entered : net * (1 + rate / 100);
			Object.assign(updates, {
				[fields.entry]: entered, [fields.net]: flt(net, 2),
				[fields.gross]: flt(gross, 2), [fields.vat]: flt(gross - net, 2),
			});
		});
		return setPackingValuesWithoutReentry(row, cdt, cdn, updates)
			.then(() => setPackingMargin(cdt, cdn));
	}

	function setPackingIdentity(frm, cdt, cdn) {
		const row = locals[cdt][cdn];
		if (!row || !(row.packing_uom || row.uom)) return Promise.resolve();
		const updates = {};
		if (!row.packing_code && frm.doc.item_code) {
			updates.packing_code = [frm.doc.item_code, row.packing_uom || row.uom, row.conversion_factor].join("-").replace(/\s+/g, "-").toUpperCase();
		}

		const itemName = frm.doc.item_name || frm.doc.item_code || "";
		const packingName = getAutoPackingName(itemName, row.packing_uom || row.uom, row.conversion_factor);
		if (packingName && (!row.packing_name || row.packing_name === row.__retail_last_auto_packing_name || isAutoPackingName(row.packing_name, itemName, row.packing_uom || row.uom))) {
			row.__retail_last_auto_packing_name = packingName;
			updates.packing_name = packingName;
		}
		return frappe.model.set_value(cdt, cdn, updates)
			.then(() => previewPackingBarcode(frm, cdt, cdn));
	}

	function previewPackingBarcode(frm, cdt, cdn, manual = false) {
		// Serialize rows so previews in the same unsaved Item remain distinct.
		const run = async () => {
			const settings = await loadBarcodeSettings(frm);
			if (!manual && !settings.auto_generate_packing_barcode) return;
			const row = locals[cdt]?.[cdn];
			if (!row || row.barcode || !(row.packing_uom || row.uom) || flt(row.conversion_factor) <= 0) return;
			const excluded = [frm.doc.custom_barcode,
				...(frm.doc.custom_retail_packing_detail || []).map(pack => pack.barcode),
				...(frm.doc.barcodes || []).map(pack => pack.barcode)].filter(Boolean);
			const { message } = await frappe.call({
				method: "retail.api.scale_item_api.preview_packing_barcode",
				args: { excluded: JSON.stringify(excluded) },
			});
			if (locals[cdt]?.[cdn] !== row || row.barcode ||
				!(row.packing_uom || row.uom) || flt(row.conversion_factor) <= 0 ||
				!(frm.doc.custom_retail_packing_detail || []).includes(row)) return;
			row.__retail_packing_barcode_preview = message;
			await frappe.model.set_value(cdt, cdn, "barcode", message);
		};
		const pending = (frm._packing_barcode_queue || Promise.resolve()).then(run, run);
		frm._packing_barcode_queue = pending;
		return pending;
	}

	function getAutoPackingName(itemName, uom, conversionFactor) {
		if (!itemName || !uom) return "";
		const factor = flt(conversionFactor);
		return factor ? `${itemName} - ${uom} x${formatPackingFactor(factor)}` : `${itemName} - ${uom}`;
	}

	function isAutoPackingName(packingName, itemName, uom) {
		if (!packingName || !itemName || !uom) return false;
		const prefix = `${itemName} - ${uom}`;
		return packingName === prefix || packingName.startsWith(`${prefix} x`);
	}

	function formatPackingFactor(value) {
		return Number.isInteger(value) ? String(value) : String(value);
	}

	function queueLastPurchaseRateLookup(frm) {
		if (!frm.is_new()) return;

		clearTimeout(frm._last_purchase_rate_lookup);
		const itemName = (frm.doc.item_name || "").trim();
		if (!itemName) {
			clearFetchedItemPrices(frm);
			return;
		}

		frm._last_purchase_rate_lookup = setTimeout(() => {
			setLastPurchaseRateFromSameItemName(frm, itemName);
		}, 350);
	}

	function setLastPurchaseRateFromSameItemName(frm, requestedItemName) {
		if (!frm.is_new() || !requestedItemName) return;

		frappe.call({
			method: "retail.domains.item.item_price_sync.get_latest_item_name_prices",
			args: {
				item_name: requestedItemName,
				uom: frm.doc.stock_uom || "Nos",
			},
			callback({ message }) {
				if (!frm.is_new() || (frm.doc.item_name || "").trim() !== requestedItemName) return;
				const prices = message || {};
				const buyingRate = flt(prices.buying_rate);
				const sellingRate = flt(prices.selling_rate);
				if (!buyingRate && !sellingRate) {
					clearFetchedItemPrices(frm);
					return;
				}

				frm._last_purchase_rate_source = prices.source_item || prices.selling_source_item || null;
				const updates = {};
				if (buyingRate) {
					updates.custom_default_purchase_rate = buyingRate;
				}
				if (sellingRate) {
					updates.custom_sales_rate_entry = sellingRate;
					updates.custom_sales_net_rate = sellingRate;
					updates.custom_sales_gross_rate = sellingRate;
					updates.standard_rate = sellingRate;
				}
				frm._setting_fetched_item_prices = true;
				Promise.resolve(frappe.model.set_value("Item", frm.doc.name, updates)).then(() => {
					frm._setting_fetched_item_prices = false;
					refreshMargin(frm);
				});
			},
		});
	}

	function clearFetchedItemPrices(frm) {
		frm._last_purchase_rate_source = null;
		frm.set_value("custom_default_purchase_rate", 0);
	}

	function refreshVatPrices(frm, direction) {
		const work = (direction ? [direction] : ["sales", "purchase"]).map((side) => calculateVatPrice(frm, side));
		return Promise.all(work);
	}

	function calculateVatPrice(frm, direction) {
		const fields = vatPriceFields[direction];
		const entry = frm.doc[fields.entry];
		if (entry === undefined || entry === null || entry === "") return Promise.resolve();

		return getTemplateVatRate(frm, frm.doc[fields.template]).then((rate) => {
			const entered = flt(entry);
			const inclusive = cint(frm.doc[fields.inclusive]);
			const net = inclusive && rate ? entered / (1 + rate / 100) : entered;
			const vat = inclusive ? entered - net : net * rate / 100;
			const gross = inclusive ? entered : net + vat;
			const updates = {
				[fields.base]: flt(net, 2), [fields.net]: flt(net, 2),
				[fields.vat]: flt(vat, 2), [fields.gross]: flt(gross, 2),
			};
			return setValuesIfChanged(frm.doc, "Item", frm.doc.name, updates)
				.then(() => refreshMargin(frm));
		});
	}

	function addPackingVatButton(frm) {
		if (!frm.fields_dict.custom_retail_packing_detail) return;
		frm.add_custom_button(__("Confirm Packing VAT"), () => {
			refreshPackingVatRows(frm).then(() => showPackingVatDialog(frm));
		}, __("Retail"));
	}

	function refreshPackingVatRows(frm, direction, skipGridRefresh) {
		if (!Array.isArray(frm.doc.custom_retail_packing_detail)) return Promise.resolve();

		const work = [];
		(frm.doc.custom_retail_packing_detail || []).forEach((row) => {
			work.push(refreshPackingVatRow(frm, row.doctype, row.name, direction));
		});
		return Promise.all(work).then(() => {
			if (!skipGridRefresh) frm.refresh_field("custom_retail_packing_detail");
			refreshPackingGridPresentation(frm);
			return null;
		});
	}

	function refreshPackingGridPresentation(frm) {
		const grid = frm.fields_dict.custom_retail_packing_detail?.grid;
		if (!grid) return;
		setTimeout(() => {
			Object.entries(packingGridLabels).forEach(([fieldname, label]) => {
				const $header = grid.wrapper.find(`.grid-heading-row [data-fieldname="${fieldname}"] .static-area`).first();
				if ($header.length) $header.text(__(label));
			});

			renderBarcodeButtons(frm);
			(frm.doc.custom_retail_packing_detail || []).forEach((row) => {
				const gridRow = grid.grid_rows_by_docname?.[row.name];
				const $row = gridRow?.row || gridRow?.wrapper;
				if (!$row?.length) return;

				packingGridCheckboxFields.forEach((fieldname) => {
					const $cell = $row.find(`[data-fieldname="${fieldname}"]`);
					if (!$cell?.length) return;
					const checked = cint(row[fieldname]) ? 1 : 0;
					$cell.find('input[type="checkbox"]').prop("checked", Boolean(checked));
					const $static = $cell.find(".static-area");
					if ($static.length && !$static.find('input[type="checkbox"]').length) {
						$static.html(checked ? `<span class="retail-grid-check">&check;</span>` : "");
					}
				});
			});
		}, 0);
	}

	function refreshPackingVatRow(frm, cdt, cdn, direction, sourceField) {
		const row = locals[cdt]?.[cdn];
		if (!row) return Promise.resolve();
		if (row.__retail_price_conversion_factor === undefined) {
			row.__retail_price_conversion_factor = flt(row.conversion_factor);
		}

		const sides = direction ? [direction] : ["purchase", "selling"];
		return Promise.all(sides.map((side) => calculatePackingVatSide(frm, cdt, cdn, side, sourceField)))
			.then(() => setPackingMargin(cdt, cdn));
	}

	function calculatePackingVatSide(frm, cdt, cdn, direction, sourceField) {
		const row = locals[cdt]?.[cdn];
		const fields = packingVatFields[direction];
		if (!row || !fields) return Promise.resolve();
		if (!sourceField && row[fields.entry] === undefined) return Promise.resolve();

		return getTemplateVatRate(frm, frm.doc[fields.template]).then((defaultRate) => {
			let entered = flt(row[fields.entry]);
			// The selected Item VAT template is authoritative, including zero-rated templates.
			const rate = frm.doc[fields.template] ? flt(defaultRate)
				: (hasEnteredValue(row[fields.rate]) ? flt(row[fields.rate]) : 0);
			let mode = row[fields.mode] || getDefaultPackingVatMode(frm, direction);
			let net;
			let gross;
			let vat;
			const divisor = 1 + rate / 100;

			if (sourceField === "net") {
				net = flt(row[fields.net]);
				vat = net * rate / 100;
				gross = net + vat;
				mode = "Excluding VAT";
				entered = net;
			} else if (sourceField === "gross") {
				gross = flt(row[fields.gross]);
				net = rate && divisor ? gross / divisor : gross;
				vat = gross - net;
				mode = "Including VAT";
				entered = gross;
			} else {
				const inclusive = mode === "Including VAT";
				net = inclusive && rate ? entered / divisor : entered;
				vat = inclusive ? entered - net : net * rate / 100;
				gross = inclusive ? entered : net + vat;
			}
			const status = getPackingVatStatus(mode, rate, row[fields.confirmed]);

			return setPackingValuesWithoutReentry(row, cdt, cdn, {
				[fields.entry]: flt(entered, 2),
				[fields.mode]: mode,
				[fields.rate]: flt(rate, 3),
				[fields.net]: flt(net, 2),
				[fields.vat]: flt(vat, 2),
				[fields.gross]: flt(gross, 2),
				[fields.status]: status,
			});
		});
	}

	function refreshManuallyChangedItemRate(frm, side) {
		// Loading prices or deriving a unit rate from a packing is not a manual master edit.
		const allowSaved = !frm._setting_fetched_item_prices
			&& !(frm.doc.custom_retail_packing_detail || []).some(row => row.__retail_updating_item_rate);
		return refreshVatPrices(frm, side === "selling" ? "sales" : "purchase")
			.then(() => refreshPackingFromItemRates(frm, side, true, allowSaved));
	}

	function refreshPackingFromItemRates(frm, direction, overwriteSelling = false, allowSaved = false) {
		if (!Array.isArray(frm.doc.custom_retail_packing_detail)) return Promise.resolve();
		const work = [];
		(frm.doc.custom_retail_packing_detail || []).forEach((row) => {
			work.push(setPackingRowFromItemRates(frm, row.doctype, row.name, direction, overwriteSelling, allowSaved));
		});
		return Promise.all(work).then(() => refreshPackingVatRows(frm, direction));
	}

	function setPackingRowFromItemRates(frm, cdt, cdn, direction, overwriteSelling = false, allowSaved = false) {
		const row = locals[cdt]?.[cdn];
		// Saved rows only follow explicit edits of the maintained unit price.
		if (!row || (!row.__islocal && !allowSaved) || row.__retail_syncing_from_item) return Promise.resolve();

		const sides = direction ? [direction] : ["purchase", "selling"];
		const updates = {};
		sides.forEach((side) => {
			if (frappe.boot?.retail_packing_price_settings?.[`auto_calculate_packing_${side}_price`] === false) return;
			const fields = packingVatFields[side];
			const state = getItemRateState(frm, side);
			const factor = flt(row.conversion_factor || 1) || 1;
			const unitEntry = row[fields.mode] === "Including VAT" ? state.gross : state.net;
			const unscaledNewRow = row.__islocal && factor !== 1
				&& !row.__retail_manual_selling_price
				&& flt(row[fields.entry], 2) === flt(unitEntry, 2);
			// A newly seeded unit price still needs scaling; it is not a pack override.
			if (side === "selling" && !overwriteSelling && !unscaledNewRow
				&& (flt(row[fields.entry]) || row.__retail_manual_selling_price)) return;
			const mode = (!row.__islocal && row[fields.mode]) || getDefaultPackingVatMode(frm, side);
			const net = state.net * factor;
			const gross = state.gross * factor;
			updates[fields.mode] = mode;
			updates[fields.entry] = flt(mode === "Including VAT" ? gross : net, 2);
			updates[fields.net] = flt(net, 2);
			updates[fields.vat] = flt(gross - net, 2);
			updates[fields.gross] = flt(gross, 2);
		});

		row.__retail_syncing_from_item = true;
		return setPackingValuesWithoutReentry(row, cdt, cdn, updates).finally(() => {
			row.__retail_syncing_from_item = false;
		});
	}

	function updateItemRateFromPacking(frm, cdt, cdn, direction, sourceField) {
		const row = locals[cdt]?.[cdn];
		const fields = packingVatFields[direction];
		if (!row || row.__retail_syncing_from_item || row.__retail_updating_item_rate) return Promise.resolve();
		if (direction === "selling") return Promise.resolve();

		const factor = flt(row.conversion_factor || 1) || 1;
		const rowNet = sourceField === "gross" || sourceField === "entry" ? flt(row[fields.net]) : flt(row[fields.net]);
		const rowGross = sourceField === "net" || sourceField === "entry" ? flt(row[fields.gross]) : flt(row[fields.gross]);
		if (rowNet <= 0 || factor <= 0) return Promise.resolve();

		const net = flt(rowNet / factor, 2);
		const gross = flt(rowGross / factor, 2);
		const updates = direction === "purchase"
			? {
				custom_purchase_rate_entry: gross,
				custom_purchase_rate_includes_vat: 1,
				custom_purchase_net_rate: net,
				custom_purchase_vat_amount: flt(gross - net, 2),
				custom_purchase_gross_rate: gross,
				custom_default_purchase_rate: net,
			}
			: {
				custom_sales_rate_entry: gross,
				custom_sales_rate_includes_vat: 1,
				custom_sales_net_rate: net,
				custom_sales_vat_amount: flt(gross - net, 2),
				custom_sales_gross_rate: gross,
				standard_rate: net,
			};

		row.__retail_updating_item_rate = true;
		return frm.set_value(updates).then(() => {
			refreshMargin(frm);
			return refreshPackingVatRows(frm, direction, true);
		}).finally(() => {
			row.__retail_updating_item_rate = false;
		});
	}

	function isPackingRowProgrammaticUpdate(cdt, cdn) {
		const row = locals[cdt]?.[cdn];
		return !!(row?.__retail_calculating_vat || row?.__retail_syncing_from_item || row?.__retail_updating_item_rate);
	}

	function setPackingValuesWithoutReentry(row, cdt, cdn, values) {
		row.__retail_calculating_vat = (row.__retail_calculating_vat || 0) + 1;
		return frappe.model.set_value(cdt, cdn, values).finally(() => {
			row.__retail_calculating_vat -= 1;
		});
	}

	function getItemRateState(frm, direction) {
		const prefix = direction === "purchase" ? "custom_purchase" : "custom_sales";
		const fallbackNet = direction === "purchase"
			? flt(frm.doc.custom_default_purchase_rate)
			: flt(frm.doc.standard_rate);
		const net = flt(frm.doc[`${prefix}_net_rate`] || fallbackNet);
		const gross = flt(frm.doc[`${prefix}_gross_rate`] || net);
		return { net, gross };
	}

	function getDefaultPackingVatMode(frm, direction) {
		const inclusiveField = direction === "purchase"
			? "custom_purchase_rate_includes_vat"
			: "custom_sales_rate_includes_vat";
		return cint(frm.doc[inclusiveField]) ? "Including VAT" : "Excluding VAT";
	}

	function setPackingMargin(cdt, cdn) {
		const row = locals[cdt]?.[cdn];
		if (!row || row.packing_margin === undefined) return Promise.resolve();

		return frappe.model.set_value(
			cdt,
			cdn,
			"packing_margin",
			flt(flt(row.selling_net_rate) - flt(row.purchase_net_rate), 2)
		);
	}

	function resetPackingVatConfirmation(cdt, cdn, direction) {
		const row = locals[cdt]?.[cdn];
		const fields = packingVatFields[direction];
		if (!row || !fields || !row[fields.confirmed]) return;
		return setPackingValuesWithoutReentry(row, cdt, cdn, { [fields.confirmed]: 0 });
	}

	function getTemplateVatRate(frm, template) {
		if (!template) return Promise.resolve(0);

		frm._packing_vat_rate_cache = frm._packing_vat_rate_cache || {};
		if (frm._packing_vat_rate_cache[template] !== undefined) {
			return Promise.resolve(frm._packing_vat_rate_cache[template]);
		}

		return frappe.call({
			method: "retail.domains.item.vat_pricing.get_item_tax_rate",
			args: { template },
		}).then(({ message }) => {
			frm._packing_vat_rate_cache[template] = flt(message || 0);
			return frm._packing_vat_rate_cache[template];
		});
	}

	function getPackingVatStatus(mode, rate, confirmed) {
		if (!rate) return __("Exempt");
		const prefix = mode === "Including VAT" ? __("Incl") : __("Excl");
		const text = `${prefix} ${flt(rate, 3)}%`;
		return confirmed ? __("{0} OK", [text]) : __("{0} Pending", [text]);
	}

	function showPackingVatDialog(frm) {
		const rows = frm.doc.custom_retail_packing_detail || [];
		if (!rows.length) {
			frappe.msgprint(__("Add packing rows before confirming VAT."));
			return;
		}

		const dialog = new frappe.ui.Dialog({
			title: __("Confirm Packing VAT"),
			size: "extra-large",
			fields: [{ fieldtype: "HTML", fieldname: "preview" }],
			primary_action_label: __("Confirm All VAT"),
			primary_action() {
				const updates = [];
				rows.forEach((row) => {
					updates.push(frappe.model.set_value(row.doctype, row.name, {
						purchase_vat_confirmed: 1,
						selling_vat_confirmed: 1,
					}));
				});

				Promise.all(updates)
					.then(() => refreshPackingVatRows(frm))
					.then(() => {
						dialog.hide();
						frappe.show_alert({ message: __("Packing VAT confirmed"), indicator: "green" });
					});
			},
		});

		dialog.fields_dict.preview.$wrapper.html(getPackingVatDialogHtml(rows));
		dialog.show();
	}

	function getPackingVatDialogHtml(rows) {
		const cards = rows.map((row, index) => `
			<div class="packing-vat-card">
				<div class="packing-vat-card__head">
					<strong>${index + 1}. ${escapeHtml(row.barcode || row.packing_uom || __("Packing Row"))}</strong>
					<span>${escapeHtml(row.packing_uom || "")}</span>
				</div>
				<div class="packing-vat-sides">
					${getPackingVatSideHtml(row, "purchase")}
					${getPackingVatSideHtml(row, "selling")}
				</div>
			</div>
		`).join("");

		return `
			<style>
				.packing-vat-help { color: var(--text-muted); margin-bottom: 12px; }
				.packing-vat-card { border: 1px solid var(--border-color); border-radius: 8px; margin-bottom: 12px; overflow: hidden; }
				.packing-vat-card__head { align-items: center; background: var(--subtle-fg); display: flex; justify-content: space-between; padding: 10px 12px; }
				.packing-vat-sides { display: grid; gap: 0; grid-template-columns: repeat(2, minmax(0, 1fr)); }
				.packing-vat-side { padding: 12px; }
				.packing-vat-side + .packing-vat-side { border-left: 1px solid var(--border-color); }
				.packing-vat-side__title { align-items: center; display: flex; justify-content: space-between; margin-bottom: 8px; }
				.packing-vat-pill { border-radius: 999px; font-size: 12px; padding: 3px 8px; }
				.packing-vat-pill.ok { background: var(--green-100); color: var(--green-700); }
				.packing-vat-pill.pending { background: var(--orange-100); color: var(--orange-700); }
				.packing-vat-lines { display: grid; gap: 6px; }
				.packing-vat-line { display: flex; justify-content: space-between; }
				.packing-vat-line span:first-child { color: var(--text-muted); }
				@media (max-width: 768px) {
					.packing-vat-sides { grid-template-columns: 1fr; }
					.packing-vat-side + .packing-vat-side { border-left: 0; border-top: 1px solid var(--border-color); }
				}
			</style>
			<div class="packing-vat-help">${__("Check the inclusive/exclusive decision for purchase and selling. Open a packing row to change the mode or VAT rate.")}</div>
			${cards}
		`;
	}

	function getPackingVatSideHtml(row, direction) {
		const fields = packingVatFields[direction];
		const confirmed = cint(row[fields.confirmed]);
		const pillClass = confirmed || !flt(row[fields.rate]) ? "ok" : "pending";

		return `
			<div class="packing-vat-side">
				<div class="packing-vat-side__title">
					<strong>${fields.label}</strong>
					<span class="packing-vat-pill ${pillClass}">${escapeHtml(row[fields.status] || "")}</span>
				</div>
				<div class="packing-vat-lines">
					<div class="packing-vat-line"><span>${__("Entered Rate")}</span><strong>${formatCurrency(row[fields.entry])}</strong></div>
					<div class="packing-vat-line"><span>${__("VAT Mode")}</span><strong>${escapeHtml(row[fields.mode] || "Excluding VAT")}</strong></div>
					<div class="packing-vat-line"><span>${__("Rate Excl. VAT")}</span><strong>${formatCurrency(row[fields.net])}</strong></div>
					<div class="packing-vat-line"><span>${__("VAT Amount")}</span><strong>${formatCurrency(row[fields.vat])}</strong></div>
					<div class="packing-vat-line"><span>${__("Rate Incl. VAT")}</span><strong>${formatCurrency(row[fields.gross])}</strong></div>
				</div>
			</div>
		`;
	}

	function formatCurrency(value) {
		return format_currency(flt(value), frappe.defaults.get_default("currency"));
	}

	function escapeHtml(value) {
		if (frappe.utils?.escape_html) return frappe.utils.escape_html(String(value || ""));
		return String(value || "").replace(/[&<>"']/g, (char) => ({
			"&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;",
		})[char]);
	}

	function setupArabicItemNameField(frm) {
		const field = frm.fields_dict[arabicItemNameField];
		if (!field) return;
		frm._arabic_item_name_auto_value = frm._arabic_item_name_auto_value || "";
		if (field.$input) field.$input.attr("dir", "rtl").css("text-align", "right");
		addArabicFieldButton(frm);
		if (!frm.doc[arabicItemNameField]) queueArabicItemNameTranslation(frm);
	}

	function addArabicTranslationButton(frm) {
		if (!frm.fields_dict[arabicItemNameField]) return;
		frm.add_custom_button(__("Translate Arabic"), () => {
			frm._arabic_item_name_touched = false;
			translateArabicItemName(frm, true);
		}, __("Retail"));
	}

	function addArabicFieldButton(frm) {
		const field = frm.fields_dict[arabicItemNameField];
		if (!field || field._arabic_translate_button_added || !field.$wrapper) return;
		field._arabic_translate_button_added = true;

		const button = $(`<button class="btn btn-xs btn-default" type="button" style="margin-top: 6px;">
			${__("Translate Arabic")}
		</button>`);
		button.on("click", () => {
			frm._arabic_item_name_touched = false;
			translateArabicItemName(frm, true);
		});
		field.$wrapper.append(button);
	}

	function queueArabicItemNameTranslation(frm) {
		if (!frm.fields_dict[arabicItemNameField]) return;

		clearTimeout(frm._arabic_item_name_timer);
		frm._arabic_item_name_timer = setTimeout(() => {
			translateArabicItemName(frm);
		}, arabicTranslationDelay);
	}

	function translateArabicItemName(frm, showFeedback = false) {
		const sourceText = getArabicTranslationSource(frm);
		const currentArabic = (frm.doc[arabicItemNameField] || "").trim();
		const lastAutoValue = (frm._arabic_item_name_auto_value || "").trim();
		const manuallyChanged = frm._arabic_item_name_touched && currentArabic && currentArabic !== lastAutoValue;
		if (!sourceText) {
			if (showFeedback) frappe.show_alert({ message: __("Enter Item Name first"), indicator: "orange" });
			return;
		}
		if (manuallyChanged) {
			if (showFeedback) frappe.show_alert({ message: __("Arabic name was manually changed"), indicator: "orange" });
			return;
		}

		frm._arabic_item_name_source = sourceText;
		frappe.call({
			method: "retail.domains.item.arabic_name.translate_item_name_to_arabic",
			args: { text: sourceText },
			freeze: false,
			callback: ({ message }) => {
				if (!message || frm._arabic_item_name_source !== getArabicTranslationSource(frm)) return;
				if (message.configured === false) {
					return;
				}
				if (message.error) {
					showArabicTranslationErrorOnce(frm);
					return;
				}
				if (!message.translated_text) return;

				frm._arabic_item_name_auto_value = message.translated_text;
				frm._arabic_item_name_touched = false;
				frm._setting_arabic_item_name = true;
				Promise.resolve(frm.set_value(arabicItemNameField, message.translated_text)).finally(() => {
					frm._setting_arabic_item_name = false;
				});
				if (showFeedback) frappe.show_alert({ message: __("Arabic translated"), indicator: "green" });
			},
			error: () => showArabicTranslationErrorOnce(frm),
		});
	}

	function getArabicTranslationSource(frm) {
		return (frm.doc.item_name || frm.doc.item_code || "").trim();
	}

	function showArabicTranslationErrorOnce(frm) {
		if (frm._arabic_item_name_error_shown) return;
		frm._arabic_item_name_error_shown = true;
		frappe.show_alert({ message: __("Arabic translation failed"), indicator: "orange" });
	}

	function loadStockMarginCost(frm) {
		frm._retail_stock_margin_cost = null;
		if (frm.doc.__islocal) return;
		const itemCode = frm.doc.name;
		frappe.call({
			method: "retail.domains.item.margin_cost.get_stock_margin_cost",
			args: { item_code: itemCode },
		}).then((response) => {
			if (frm.doc.name !== itemCode) return;
			frm._retail_stock_margin_cost = response.message;
			refreshMargin(frm);
		});
	}

	function refreshMargin(frm) {
		const sellingNet = getSellingNetRate(frm);
		const costNet = getCostNetRate(frm);
		const margin = costNet === null ? null : (sellingNet ? sellingNet - costNet : 0);
		const marginPercent = margin === null ? null : (sellingNet ? (margin / sellingNet) * 100 : 0);
		const purchaseCost = getPurchaseMarginCost(frm);
		const source = purchaseCost !== null ? __("Maintained purchase cost")
			: (frm._retail_stock_margin_cost?.source || __("Cost unavailable; margin cannot be calculated"));
		if (frm.set_df_property) {
			frm.set_df_property("custom_margin", "description",
				costNet === null ? __("Cost unavailable; margin cannot be calculated")
					: __("Cost per stock unit: {0}. Source: {1}", [costNet.toFixed(5), source]));
		}
		return setValuesIfChanged(frm.doc, "Item", frm.doc.name, {
			custom_margin: margin === null ? null : flt(margin, 2),
			custom_margin_: marginPercent === null ? null : flt(marginPercent, 3),
		});
	}

	function setValuesIfChanged(doc, doctype, name, values) {
		const changed = {};
		Object.keys(values || {}).forEach((fieldname) => {
			const current = doc ? doc[fieldname] : undefined;
			const next = values[fieldname];
			if (current !== next && (next === null || flt(current) !== flt(next))) {
				changed[fieldname] = next;
			}
		});
		if (!Object.keys(changed).length) return Promise.resolve();
		return frappe.model.set_value(doctype, name, changed);
	}

	function getSellingNetRate(frm) {
		if (flt(frm.doc.custom_sales_rate_entry) > 0) {
			return flt(frm.doc.custom_sales_net_rate);
		}
		return flt(frm.doc.standard_rate);
	}

	function getPurchaseMarginCost(frm) {
		for (const field of ["custom_purchase_net_rate", "custom_default_purchase_rate", "last_purchase_rate"]) {
			if (flt(frm.doc[field]) > 0) return flt(frm.doc[field]);
		}
		return null;
	}

	function getCostNetRate(frm) {
		const purchaseCost = getPurchaseMarginCost(frm);
		if (purchaseCost !== null) return purchaseCost;
		if (frm._retail_stock_margin_cost?.cost != null) return flt(frm._retail_stock_margin_cost.cost);
		for (const field of ["valuation_rate", "custom_average_purchase_rate"]) {
			if (flt(frm.doc[field]) > 0) return flt(frm.doc[field]);
		}
		return null;
	}

	function removeEmptyBarcodeRows(frm) {
		if (!Array.isArray(frm.doc.barcodes)) return;
		let removed = false;
		for (let index = frm.doc.barcodes.length - 1; index >= 0; index--) {
			const row = frm.doc.barcodes[index];
			if (row.barcode) continue;
			if (row.doctype && row.name) frappe.model.clear_doc(row.doctype, row.name);
			frm.doc.barcodes.splice(index, 1);
			removed = true;
		}
		if (removed) frm.refresh_field("barcodes");
	}

	function setupPricingSummaryMetrics(frm) {
		const fields = ["last_purchase_rate", "custom_average_purchase_rate", "valuation_rate", "custom_b2b"];
		if (fields.some(name => !frm.fields_dict[name])) return;
		const body = frm.fields_dict.last_purchase_rate.$wrapper.closest(".section-body");
		if (body.hasClass("retail-item-pricing-metrics")) return;
		body.addClass("retail-item-pricing-metrics");
		$(`<style>
			.retail-item-pricing-metrics > .form-column {
				flex: 0 0 25%; max-width: 25%; min-width: 0;
			}
			.retail-item-empty-metric-column { display: none !important; }
			@media (max-width: 575px) {
				.retail-item-pricing-metrics > .form-column { flex-basis: 50%; max-width: 50%; }
			}
		</style>`).appendTo(body);
		for (const name of fields.slice(2)) {
			const field = frm.fields_dict[name];
			const oldColumn = field.$wrapper.closest(".form-column");
			const column = $('<div class="form-column col-sm-3"><form></form></div>').appendTo(body);
			column.find("form").on("submit", () => false).append(field.$wrapper);
			if (!oldColumn.find(".frappe-control").length) oldColumn.addClass("retail-item-empty-metric-column");
		}
	}

	function hasEnteredValue(value) {
		return value !== undefined && value !== null && value !== "";
	}
})();

/* Edit the native company supplier default directly from Item Details. */
(() => {
	const query = "retail.item_supplier.supplier_query";
	const escape = value => frappe.utils.escape_html(value || "");

	async function showIdentity(frm, supplier) {
		const editor = frm.__supplier_editor;
		if (!editor) return;
		const version = editor.version = (editor.version || 0) + 1;
		if (!supplier || editor.identity_supplier !== supplier) {
			editor.identity.empty().removeAttr("title");
			editor.identity_supplier = null;
		}
		if (!supplier) return;
		const { message } = await frappe.db.get_value("Supplier", supplier, ["supplier_name", "tax_id"]);
		if (frm.__supplier_editor !== editor || editor.version !== version) return;
		if (message) {
			editor.identity_supplier = supplier;
			const name = message.supplier_name || supplier;
			const tax = message.tax_id ? `${__("Tax ID")}: ${message.tax_id}` : "";
			editor.identity.attr("title", [name, tax].filter(Boolean).join("\n")).html(
				`<strong class="retail-supplier-editor-name" title="${escape(name)}">${escape(name)}</strong>` +
				(tax ? `<small class="retail-supplier-editor-tax text-muted" title="${escape(tax)}">${escape(tax)}</small>` : "")
			);
		}
	}

	async function sync(frm) {
		const editor = frm.__supplier_editor;
		if (!editor || editor.syncing || editor.writing_default) return;
		const company = editor.company.get_value();
		const supplier = (frm.doc.item_defaults || []).find(row => row.company === company)?.default_supplier || "";
		editor.syncing = true;
		try { await editor.supplier.set_value(supplier); }
		finally { editor.syncing = false; }
		editor.supplier.df.read_only = !company || !frm.perm?.[0]?.write;
		editor.supplier.refresh();
		await showIdentity(frm, supplier);
		return formatGrid(frm);
	}

	async function formatGrid(frm) {
		const grid = frm.fields_dict.item_defaults.grid;
		grid.wrapper.addClass("retail-item-supplier-defaults");
		if (!document.getElementById("retail-item-supplier-grid-style")) {
			$(`<style id="retail-item-supplier-grid-style">
				.retail-supplier-editor-name,
				.retail-supplier-editor-tax {
					display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
				}
				.retail-supplier-editor-name { line-height: 16px; }
				.retail-supplier-editor-tax { line-height: 14px; font-size: 12px; }
				.retail-item-inventory-supplier-line {
					display: flex; align-items: flex-start; gap: 16px; min-width: 0;
				}
				.retail-item-inventory-supplier-line > .retail-item-inventory-type {
					flex: 0 0 155px; min-width: 0;
				}
				.retail-item-inventory-supplier-line > .retail-item-supplier-editor {
					flex: 1 1 0; min-width: 0;
				}
				.retail-item-supplier-defaults .grid-body .data-row > .col {
					height: 56px; min-height: 56px;
				}
				.retail-item-supplier-defaults .retail-supplier-name,
				.retail-item-supplier-defaults .retail-supplier-reference {
					display: block; white-space: nowrap; overflow: hidden;
					text-overflow: ellipsis; line-height: 18px;
				}
			</style>`).appendTo(document.head);
		}
		const doc = frm.doc;
		const ids = [...new Set((doc.item_defaults || []).map(row => row.default_supplier).filter(Boolean))];
		const suppliers = ids.length ? await frappe.db.get_list("Supplier", {
			filters: { name: ["in", ids] }, fields: ["name", "supplier_name", "tax_id"], limit: ids.length,
		}) : [];
		if (frm.doc !== doc) return;
		const names = Object.fromEntries(suppliers.map(row => [row.name, row]));
		frm.fields_dict.item_defaults.grid.update_docfield_property("default_supplier", "formatter", value => {
			const row = names[value];
			if (!row) return escape(value);
			const reference = `${value}${row.tax_id ? ` · ${__("Tax ID")}: ${row.tax_id}` : ""}`;
			return `<a class="retail-supplier-name" title="${escape(row.supplier_name || value)}" href="/app/supplier/${encodeURIComponent(value)}"><strong>${escape(row.supplier_name || value)}</strong></a><small class="retail-supplier-reference" title="${escape(reference)}">${escape(reference)}</small>`;
		});
	}

	function positionSupplierEditor(frm, field) {
		const inventory = frm.fields_dict.custom_inventory_type;
		if (!inventory) return;
		let row = inventory.$wrapper.parent(".retail-item-inventory-supplier-line");
		if (!row.length) {
			row = $('<div class="retail-item-inventory-supplier-line">').insertBefore(inventory.$wrapper);
			inventory.$wrapper.addClass("retail-item-inventory-type").appendTo(row);
		}
		field.$wrapper.addClass("retail-item-supplier-editor").appendTo(row);
	}

	async function setup(frm) {
		const field = frm.fields_dict.custom_default_supplier_editor;
		if (!field) return;
		positionSupplierEditor(frm, field);
		if (frm.__supplier_editor?.doc === frm.doc) return sync(frm);
		const doc = frm.doc;
		const { message: context } = await frappe.call("retail.item_supplier.get_context");
		if (frm.doc !== doc) return;
		field.$wrapper.empty();
		const editor = frm.__supplier_editor = { doc, syncing: true };
		const companies = context.companies || [];
		const companySlot = $('<div>').appendTo(field.$wrapper);
		$('<label class="control-label">').text(__("Default Supplier")).appendTo(field.$wrapper);
		const supplierRow = $('<div class="mb-3 retail-supplier-editor-line">').css({
			display: "flex", alignItems: "center", gap: "10px", minWidth: 0,
		}).appendTo(field.$wrapper);
		const supplierSlot = $('<div>').css({ flex: "0 0 85px", minWidth: 0 }).appendTo(supplierRow);
		editor.identity = $('<div>').css({
			flex: "1 1 0", minWidth: 0,
		}).appendTo(supplierRow);
		editor.company = frappe.ui.form.make_control({
			parent: companySlot, render_input: true,
			df: { fieldname: "supplier_default_company", label: __("Company"), fieldtype: "Link", options: "Company",
				get_query: () => ({ filters: { name: ["in", companies] } }),
				onchange: () => { if (!editor.syncing) return sync(frm); } },
		});
		editor.supplier = frappe.ui.form.make_control({
			parent: supplierSlot, render_input: true,
			df: { fieldname: "supplier_default", label: __("Default Supplier"), fieldtype: "Link", options: "Supplier",
				get_query: () => ({ query }),
				onchange: async () => {
					if (editor.syncing || frm.__supplier_editor !== editor) return;
					const company = editor.company.get_value();
					if (!company || !companies.includes(company)) return;
					const supplier = editor.supplier.get_value() || "";
					let row = (frm.doc.item_defaults || []).find(row => row.company === company);
					if (!row && !supplier) return;
					if (!row) row = frm.add_child("item_defaults", { company });
					editor.writing_default = true;
					try {
						await frappe.model.set_value(row.doctype, row.name, "default_supplier", supplier);
					} finally {
						editor.writing_default = false;
					}
					frm.refresh_field("item_defaults");
					await showIdentity(frm, supplier);
					return formatGrid(frm);
				} },
		});
		editor.supplier.$wrapper.css("margin-bottom", 0);
		editor.supplier.$wrapper.find(".form-group").css("margin-bottom", 0);
		editor.supplier.$wrapper.find(".clearfix, .help-box").hide();
		editor.supplier.$wrapper.find(".control-label").addClass("sr-only");
		const existing = (doc.item_defaults || []).filter(row => companies.includes(row.company));
		await editor.company.set_value(existing.length === 1 ? existing[0].company : context.company || "");
		companySlot.toggle(companies.length !== 1);
		editor.syncing = false;
		return sync(frm);
	}

	frappe.ui.form.on("Item", { refresh: setup });
	frappe.ui.form.on("Item Default", {
		default_supplier: sync,
		company: sync,
		item_defaults_remove: sync,
	});
})();
