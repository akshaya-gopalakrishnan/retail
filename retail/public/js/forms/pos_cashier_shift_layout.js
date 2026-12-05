// Keep native controls and validation while using the full form width.
(() => {
	const scope = ".retail-cashier-shift-layout";
	function layout(frm) {
		frm.$wrapper.addClass(scope.slice(1));
		if (!document.getElementById("retail-cashier-shift-layout")) {
			$(`<style id="retail-cashier-shift-layout">
				${scope} .form-section .section-body {
					display: grid; grid-template-columns: repeat(4, minmax(0, 1fr));
					gap: 16px 24px; align-items: start;
				}
				${scope} .section-body > .form-column:not(.hide),
				${scope} .section-body > .form-column > form { display: contents; }
				${scope} .section-body .frappe-control { min-width: 0; margin-bottom: 0; }
				/* Native single-column forms cap controls at 50%. Each control now
				   occupies its own grid cell and must use that cell's full width. */
				${scope} .form-section .section-body > .form-column > form > .input-max-width {
					width: 100%; max-width: 100%; padding-right: 0;
				}
				${scope} .form-section { padding: 16px 22px; }
				${scope} .section-head { margin-bottom: 12px; }
				${scope} .section-body .control-label { margin-bottom: 6px; line-height: 1.4; }
				${scope} .section-body .control-input-wrapper,
				${scope} .section-body .control-input { width: 100%; min-width: 0; }
				${scope} .section-body .control-value { overflow-wrap: anywhere; }
				${scope} .retail-shift-credit-row {
					grid-column: 1 / -1; display: grid;
					grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 16px 24px;
				}
				${scope} .retail-shift-credit-row > .frappe-control {
					width: 100%; max-width: 100%; padding-right: 0;
				}
				${scope} .form-section .section-body.retail-shift-identity-body {
					display: flex; flex-wrap: wrap; gap: 16px 24px;
				}
				${scope} .retail-shift-identity-body .retail-shift-credit-row {
					flex: 0 0 100%; min-width: 0;
				}
				${scope} .form-section .section-body .retail-shift-identity-field {
					flex: 0 0 auto; max-width: 100%; padding-right: 0;
				}
				${scope} [data-fieldname="amounts_section"] .section-body {
					display: flex; flex-wrap: wrap; gap: 16px 16px;
				}
				${scope} [data-fieldname="amounts_section"] .section-body > .form-column > form > .frappe-control {
					width: auto; max-width: 100%; flex: 1 1 130px;
				}
				${scope} [data-fieldname="amounts_section"] .control-label { white-space: nowrap; }
				${scope} [data-fieldname="reference_section"] .section-body {
					grid-template-columns: repeat(2, minmax(0, 1fr));
				}
				${scope} [data-fieldname="counter_section"] .section-body {
					grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
				}
				${scope} .retail-shift-counter-fields { display: grid; gap: 12px; min-width: 0; }
				${scope} .retail-shift-counter-fields > .frappe-control,
				${scope} [data-fieldname="counter_section"] .section-body > [data-fieldname="notes"] {
					width: 100%; max-width: 100%; padding-right: 0;
				}
				${scope} [data-fieldname="notes"] textarea {
					min-height: 34px; overflow-y: hidden; resize: none;
				}
				@media (max-width: 1199px) {
					${scope} .form-section .section-body { grid-template-columns: repeat(2, minmax(0, 1fr)); }
					${scope} .retail-shift-credit-row { grid-template-columns: repeat(2, minmax(0, 1fr)); }
				}
				@media (max-width: 575px) {
					${scope} [data-fieldname="counter_section"] .section-body { grid-template-columns: minmax(0, 1fr); }
					${scope} .form-section .section-body { grid-template-columns: minmax(0, 1fr); }
					${scope} .retail-shift-credit-row { grid-template-columns: minmax(0, 1fr); }
				}
			</style>`).appendTo(document.head);
		}
		const credits = ["pos_credit_notes_unresolved", "pos_credit_notes_redeemed",
			"pos_credit_notes_applied", "pos_credit_notes_issued", "pos_credit_sales"]
			.map(name => frm.fields_dict[name]).filter(Boolean);
		if (credits.length && !frm.$wrapper.find(".retail-shift-credit-row").length) {
			const row = $('<div class="retail-shift-credit-row"></div>');
			credits[0].$wrapper.before(row);
			credits.forEach(field => row.append(field.$wrapper));
		}
		frm.set_df_property("floating_amount", "description", "");
		const counterBody = frm.$wrapper.find('[data-fieldname="counter_section"] > .section-body');
		if (counterBody.length && !counterBody.children(".retail-shift-counter-fields").length) {
			const counterFields = $('<div class="retail-shift-counter-fields"></div>').prependTo(counterBody);
			["current_counter", "current_counter_session", "device_api_user"].forEach(name => {
				const field = frm.fields_dict[name];
				if (field) counterFields.append(field.$wrapper);
			});
			if (frm.fields_dict.notes) counterBody.append(frm.fields_dict.notes.$wrapper);
		}
		const identityNames = ["branch", "cashier_employee", "cashier_name", "status",
			"business_date", "opening_time", "closing_time"];
		const sizeIdentity = () => {
			const canvas = document.createElement("canvas");
			const context = canvas.getContext("2d");
			identityNames.forEach(name => {
				const field = frm.fields_dict[name];
				if (!field) return;
				field.$wrapper.closest(".section-body").addClass("retail-shift-identity-body");
				field.$wrapper.addClass("retail-shift-identity-field");
				const label = field.$wrapper.find(".control-label")[0];
				const input = field.$input?.[0];
				const value = field.$wrapper.find(".control-value")[0];
				const measure = (element, text) => {
					if (!element) return 0;
					context.font = getComputedStyle(element).font;
					return context.measureText(text || "").width;
				};
				const text = input?.value || value?.textContent?.trim() || "";
				const width = Math.max(120, measure(label, label?.textContent?.trim()) + 12,
					name === "branch" ? 190 : 0,
					measure(input || value, text) + (field.df.fieldtype === "Link" ? 56 : 40),
					field.df.fieldtype === "Datetime" ? 220 : 0);
				field.$wrapper[0].style.width = `${Math.ceil(width)}px`;
			});
		};
		frm.$wrapper.off("input.retailShiftIdentity change.retailShiftIdentity")
			.on("input.retailShiftIdentity change.retailShiftIdentity",
				".retail-shift-identity-field input, .retail-shift-identity-field select", sizeIdentity);
		requestAnimationFrame(sizeIdentity);
		const input = frm.fields_dict.notes?.$input;
		if (!input?.length) return;
		const grow = () => {
			const element = input[0];
			if (!element.getClientRects().length) return;
			element.style.height = "auto";
			element.style.height = `${element.scrollHeight + element.offsetHeight - element.clientHeight}px`;
		};
		input.attr("rows", 1).off("input.retailShiftNotes").on("input.retailShiftNotes", grow);
		if (!frm._retail_shift_notes_observer) {
			frm._retail_shift_notes_observer = new ResizeObserver(grow);
			frm._retail_shift_notes_observer.observe(input[0]);
		}
		requestAnimationFrame(grow);
	}
	frappe.ui.form.on("POS Cashier Shift", { refresh: layout });
})();
