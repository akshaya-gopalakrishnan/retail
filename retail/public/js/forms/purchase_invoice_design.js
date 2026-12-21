/* Purchase Invoice appearance shared by development and scoped live UI patches. */
(() => {
    function design(frm) {
        $(frm.wrapper).addClass("retail-pi-local-design");
        if (!document.getElementById("retail-pi-local-design-style")) {
            $("<style>", {id: "retail-pi-local-design-style"}).text(`
                .retail-pi-local-design .form-section:has(> .section-body > [data-fieldname="custom_header_warehouse_column"]) > .section-body > .form-column {
                    flex: 0 0 25%; max-width: 25%;
                }
                .retail-pi-local-design .retail-purchase-scan-row {
                    display: grid; grid-template-columns: minmax(0, 1fr) auto;
                    column-gap: 12px; align-items: start;
                }
                .retail-pi-local-design .retail-purchase-scan-row > .clearfix { grid-column: 1 / -1; }
                .retail-pi-local-design .retail-purchase-scan-row > .control-input-wrapper { min-width: 0; }
                .retail-pi-local-design .retail-purchase-scan-row > .retail-purchase-history-panel {
                    grid-column: 2; grid-row: 2;
                }
                .retail-pi-local-design .retail-purchase-history-panel > .btn { white-space: nowrap; }
                @media (max-width: 575.98px) {
                    .retail-pi-local-design .form-section:has(> .section-body > [data-fieldname="custom_header_warehouse_column"]) > .section-body > .form-column {
                        flex-basis: 100%; max-width: 100%;
                    }
                }
            `).appendTo(document.head);
        }
        const rateCheck = frm._retail_history?.panel;
        const scanGroup = frm.fields_dict.scan_barcode?.$wrapper.find(".form-group").first();
        if (rateCheck?.length && scanGroup?.length) {
            scanGroup.addClass("retail-purchase-scan-row");
            rateCheck.removeClass("mb-3").appendTo(scanGroup);
        }
        frm.__pi_item_panel?.wrapper.find(".pi-entry-subtitle")
            .text(__("Enter: next field. Enter on the last field: add item."));
    }
    frappe.ui.form.on("Purchase Invoice", {refresh: design});
})();
