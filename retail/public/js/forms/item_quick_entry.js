// Item-only layout and barcode previews; saving retains the existing Item hooks.
(() => {
	frappe.ui.form.ItemQuickEntryForm = class extends frappe.ui.form.RetailQuickEntryForm {
		set_meta_and_mandatory_fields() {
			super.set_meta_and_mandatory_fields();
			const fields = this.mandatory.map((df) => ({ ...df }));
			// Keep site-selected fields, splitting the long single column evenly.
			const midpoint = Math.ceil(fields.length / 2);
			this.mandatory = [
				{ fieldtype: "Section Break", fieldname: "retail_item_details" },
				...fields.slice(0, midpoint),
				{ fieldtype: "Column Break", fieldname: "retail_item_column" },
				...fields.slice(midpoint),
			];
		}

		render_dialog() {
			super.render_dialog();
			this.dialog.$wrapper.find(".modal-dialog").css({
				width: "960px",
				"max-width": "calc(100vw - 32px)",
			});
			this.align_rate_checkboxes();
			const scale = this.dialog.fields_dict.custom_scale_item;
			if (scale) {
				const onchange = scale.df.onchange;
				scale.df.onchange = (...args) => {
					if (this.resetting) return;
					onchange?.apply(scale, args);
					return this.generate_barcode(true);
				};
			}
			this.vat_defaults_ready = this.apply_company_vat_defaults();
			this.barcode_settings_ready = this.setup_barcode_settings();
		}

		align_rate_checkboxes() {
			for (const [rateName, checkName] of [
				["custom_purchase_rate_entry", "custom_purchase_rate_includes_vat"],
				["custom_sales_rate_entry", "custom_sales_rate_includes_vat"],
			]) {
				const rate = this.dialog.fields_dict[rateName];
				const check = this.dialog.fields_dict[checkName];
				if (!rate || !check) continue;
				const heading = rate.$wrapper.find(".clearfix").first();
				if (!heading.length) continue;
				heading.css({display: "flex", "align-items": "center", "justify-content": "space-between", gap: "8px", "flex-wrap": "wrap"});
				check.$wrapper.appendTo(heading).css({"margin-bottom": 0});
				check.$wrapper.find(".checkbox, label").css({"margin-top": 0, "margin-bottom": 0});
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
			if (!dialog.doc.__islocal || dialog.doc.__retail_vat_defaults_applied) return;
			dialog.doc.__retail_vat_defaults_applied = true;
			const before = Object.fromEntries(["custom_tax", "custom_purchase_tax_template", "custom_purchase_rate_includes_vat", "custom_sales_rate_includes_vat"].map(field => [field, dialog.fields_dict[field] ? dialog.get_value(field) : dialog.doc[field]]));
			const {message} = await frappe.call({method: "retail.domains.item.vat_pricing.get_company_item_vat_defaults"});
			for (const [field, value] of Object.entries(message || {})) {
				const current = dialog.fields_dict[field] ? dialog.get_value(field) : dialog.doc[field];
				if ((field.endsWith("_includes_vat") || !before[field]) && current === before[field]) {
					if (dialog.fields_dict[field]) await dialog.set_value(field, value);
					else dialog.doc[field] = value;
				}
			}
		}

		async setup_barcode_settings() {
			const {message} = await frappe.call({method: "retail.retail_app.doctype.retail_settings.retail_settings.get_barcode_settings"});
			this.barcode_settings = message;
			const field = this.dialog.fields_dict.custom_barcode;
			field?.$wrapper.find(".retail-generate-barcode").remove();
			if (!message.auto_generate_barcode && field) {
				$("<button type='button' class='btn btn-xs retail-generate-barcode'></button>")
					.text(__("Generate Barcode")).appendTo(field.$wrapper.find(".control-label").first().parent())
					.on("click", async function () {
						$(this).prop("disabled", true);
						try { await field._retail_generate(); } finally { $(this).prop("disabled", false); }
					});
				field._retail_generate = () => this.generate_barcode(false, true);
			}
			return this.generate_barcode(false, false, true);
		}

		async generate_barcode(force = false, manual = false, ready = false) {
			if (!ready) await this.barcode_settings_ready;
			const dialog = this.dialog;
			if (!dialog.fields_dict.custom_barcode) return;
			this.set_scale_barcode_input_limit();
			const generation = (this.barcode_generation = (this.barcode_generation || 0) + 1);
			const previous = dialog.get_value("custom_barcode");
			if (!force && previous) return;
			const scale = Number(dialog.get_value("custom_scale_item")) === 1;
			if (dialog.fields_dict.custom_scale_barcode_type) {
				await dialog.set_value(
					"custom_scale_barcode_type",
					scale ? dialog.get_value("custom_scale_barcode_type") || "Weight+TotPrice" : ""
				);
			}
			if (!manual && !this.barcode_settings?.auto_generate_barcode) {
				if (force && previous && [dialog.doc.__retail_scale_barcode_preview, dialog.doc.__retail_normal_barcode_preview].includes(previous)) {
					await dialog.set_value("custom_barcode", "");
					dialog.doc.__retail_scale_barcode_preview = null;
					dialog.doc.__retail_normal_barcode_preview = null;
				}
				return;
			}
			const { message } = await frappe.call({
				method: "retail.api.scale_item_api.preview_scale_barcode",
				args: { scale_item: scale ? 1 : 0 },
			});
			if (
				generation !== this.barcode_generation ||
				(Number(dialog.get_value("custom_scale_item")) === 1) !== scale ||
				dialog.get_value("custom_barcode") !== previous
			)
				return;
			dialog.doc.__retail_scale_barcode_preview = scale ? message : null;
			dialog.doc.__retail_normal_barcode_preview = scale ? null : message;
			await dialog.set_value("custom_barcode", message);
		}

		set_scale_barcode_input_limit() {
			const input = this.dialog.fields_dict.custom_barcode?.$input;
			if (!input) return;
			input.off("input.retailScaleBarcode");
			if (Number(this.dialog.get_value("custom_scale_item")) === 1) {
				input.attr({ maxlength: 7, inputmode: "numeric" });
				input.on("input.retailScaleBarcode", function () {
					const value = this.value.replace(/[^0-9]/g, "").slice(0, 7);
					if (this.value !== value) this.value = value;
				});
			} else {
				input.removeAttr("maxlength inputmode");
			}
		}
	};
})();
