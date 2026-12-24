/* Compact expense entry using the existing Form controls and native save lifecycle. */
frappe.provide('retail.expenses');

(() => {
    let active;
    let leavingName;
    const doctype = 'Retail Expense Entry';
    const escape = value => frappe.utils.escape_html(String(value || ''));
    const headFields = ['company', 'cost_center', 'posting_date', 'supplier', 'bill_no', 'remarks', 'bill_date', 'due_date'];
    const totalFields = ['net_total', 'tax_total', 'grand_total', 'total_paid', 'outstanding'];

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
            document.body.classList.add('retail-expense-editing');
            active = this;
            this.moved = [];
            this.dialog = new frappe.ui.Dialog({title: __('Expenses'), size:'extra-large', animate:false, fields:[]});
            const d = this.dialog;
            d.$wrapper.addClass('retail-expense-modal');
            d.$wrapper.modal({backdrop:'static', keyboard:false, show:false});
            d.$body.html(`
                <div class="retail-expense-shell">
                    <div class="retail-expense-details"><div class="retail-expense-primary"></div><div class="retail-expense-secondary"></div></div>
                    <div class="retail-expense-main"></div>
                    <div class="retail-expense-bottom">
                        <div class="retail-expense-payment-box">
                            <div class="retail-expense-bottom-heading"><h6>${__('Payments')}</h6><div class="retail-expense-receipt"></div></div>
                            <div class="retail-expense-payments"></div>
                        </div>
                        <div class="retail-expense-totals"></div>
                    </div>
                </div>`);
            this.shell = d.$wrapper.find('.retail-expense-shell');
            headFields.forEach((name, index) => this.move(name, index < 4 ? '.retail-expense-primary' : '.retail-expense-secondary'));
            this.move('items', '.retail-expense-main');
            this.move('receipt', '.retail-expense-receipt');
            this.move('payments', '.retail-expense-payments');
            totalFields.forEach(name => this.move(name, '.retail-expense-totals'));
            this.setLabel('posting_date', 'Date');
            this.setLabel('cost_center', 'Branch / Cost Center');
            this.setLabel('bill_no', 'Bill Number');
            this.setLabel('total_paid', 'Paid');
            this.setLabel('outstanding', 'Outstanding');
            this.actions = $('<div class="retail-expense-actions"></div>').insertBefore(d.header.find('.modal-actions'));
            this.button('Save & New', () => this.save('new'));
            this.button('Save & Close', () => this.save('close'));
            if (frappe.model.can_submit(doctype)) this.button('Post', () => this.post(), 'btn-primary');
            if (frappe.model.can_create('Retail Expense Head')) {
                this.button('New Expense Head', () => frappe.new_doc('Retail Expense Head', {company:frm.doc.company}));
            }
            d.get_close_btn().removeAttr('data-dismiss').off('click').on('click', () => this.close());
            d.onhide = () => { this.disposing = true; this.restore(); };
            this.bindGridAlignment();
            this.bindSuggestions();
            this.update();
            d.show();
        }
        bindGridAlignment() {
            this.gridObservers = ['items', 'payments'].map(name => {
                const grid = this.frm.fields_dict[name].grid;
                const body = grid.wrapper.find('.grid-body')[0];
                const frame = grid.wrapper.find('.form-grid')[0];
                const align = () => {
                    const style = getComputedStyle(body);
                    const borders = parseFloat(style.borderLeftWidth || 0) + parseFloat(style.borderRightWidth || 0);
                    const gutter = Math.max(0, body.offsetWidth - body.clientWidth - borders);
                    const value = `${gutter}px`;
                    if (frame.style.getPropertyValue('--expense-scrollbar-width') !== value) {
                        frame.style.setProperty('--expense-scrollbar-width', value);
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
                const popup = this.suggestions;
                if (!popup) return;
                if (!popup.input.isConnected || popup.list.hidden) { this.closeSuggestions(); return; }
                const rect = popup.input.getBoundingClientRect();
                const clip = popup.input.closest('.grid-body')?.getBoundingClientRect();
                if (clip && (rect.bottom < clip.top || rect.top > clip.bottom)) { this.closeSuggestions(); return; }
                const width = Math.min(Math.max(rect.width, 300), innerWidth - 24);
                const below = innerHeight - rect.bottom - 16;
                const above = below < 200 && rect.top > below;
                Object.assign(popup.host.style, {
                    width: `${width}px`,
                    left: `${Math.max(12, Math.min(rect.left, innerWidth - width - 12))}px`,
                    top: above ? 'auto' : `${rect.bottom}px`,
                    bottom: above ? `${innerHeight - rect.top}px` : 'auto'
                });
                popup.list.style.maxHeight = `${Math.max(60, Math.min(300, above ? rect.top - 16 : below))}px`;
            };
            this.repositionSuggestions = reposition;
            this.dialog.$wrapper.on('awesomplete-open.expenseSuggest', 'input', event => {
                this.closeSuggestions();
                const input = event.target;
                const parent = input.closest('.awesomplete');
                const list = parent?.querySelector('ul');
                if (!list) return;
                const host = document.createElement('div');
                host.className = 'awesomplete retail-expense-suggestions';
                this.dialog.$wrapper[0].appendChild(host);
                host.appendChild(list);
                this.suggestions = {input, parent, list, host};
                reposition();
                window.addEventListener('scroll', reposition, true);
                window.addEventListener('resize', reposition);
            }).on('awesomplete-close.expenseSuggest', 'input', () => this.closeSuggestions());
        }
        closeSuggestions() {
            const popup = this.suggestions;
            if (!popup) return;
            this.suggestions = null;
            popup.parent.appendChild(popup.list);
            popup.host.remove();
            window.removeEventListener('scroll', this.repositionSuggestions, true);
            window.removeEventListener('resize', this.repositionSuggestions);
        }
        move(name, target) {
            const field = this.frm.fields_dict[name];
            if (!field?.$wrapper) return;
            const node = field.$wrapper[0];
            const marker = document.createComment(`expense:${name}`);
            node.parentNode.insertBefore(marker, node);
            this.moved.push({field, marker, label:field.df.label});
            field.$wrapper.appendTo(this.shell.find(target));
        }
        setLabel(name, label) {
            const field = this.frm.fields_dict[name];
            field.df.label = label;
            field.set_label();
        }
        button(label, action, style='btn-default') {
            $(`<button type="button" class="btn btn-sm ${style}">${escape(__(label))}</button>`)
                .attr('data-expense-action', label).appendTo(this.actions).on('click', action);
        }
        update() {
            this.dialog.set_title(this.frm.is_new() ? __('New Expense') : __('Expenses') + ' · ' + escape(this.frm.doc.name));
            this.setLabel('total_paid', 'Paid');
            this.setLabel('outstanding', 'Outstanding');
        }
        async persist(action='Save') {
            if (!frappe.ui.form.check_mandatory(this.frm)) return false;
            if (action === 'Save' && !this.frm.is_new() && !this.frm.is_dirty()) return true;
            await this.frm.save(action, null, null, () => {});
            return action === 'Submit' ? this.frm.doc.docstatus === 1 : !this.frm.is_new() && !this.frm.is_dirty();
        }
        async save(next) {
            if (this.busy) return;
            this.busy = true;
            this.actions.find('button').prop('disabled', true);
            try {
                document.activeElement?.blur();
                await frappe.after_ajax();
                if (!await this.persist()) return;
                const company=this.frm.doc.company, cost_center=this.frm.doc.cost_center;
                leavingName = this.frm.doc.name;
                this.dispose();
                if (next === 'new') frappe.new_doc(doctype, {company, cost_center});
                else frappe.set_route('List', doctype);
            } finally {
                this.busy = false;
                this.actions.find('button').prop('disabled', false);
            }
        }
        post() {
            if (this.busy) return;
            frappe.confirm(__('Post this expense?'), async () => {
                if (this.busy) return;
                this.busy = true;
                this.actions.find('button').prop('disabled', true);
                try {
                    document.activeElement?.blur();
                    await frappe.after_ajax();
                    if (!await this.persist()) return;
                    if (!await this.persist('Submit')) return;
                    leavingName = this.frm.doc.name;
                    this.dispose();
                    frappe.set_route('List', doctype);
                } finally {
                    this.busy = false;
                    this.actions.find('button').prop('disabled', false);
                }
            });
        }
        close() {
            if (this.busy) return;
            const leave = () => { leavingName = this.frm.doc.name; this.dispose(); frappe.set_route('List', doctype); };
            if (this.frm.is_dirty()) frappe.confirm(__('Close this expense? Unsaved changes will remain in this tab.'), leave);
            else leave();
        }
        restore() {
            this.gridObservers?.forEach(observer => observer.disconnect());
            this.closeSuggestions();
            this.dialog.$wrapper.off('.expenseSuggest');
            this.moved.forEach(({field, marker, label}) => {
                if (marker.parentNode) marker.parentNode.replaceChild(field.$wrapper[0], marker);
                field.df.label = label;
                field.set_label?.();
            });
            this.moved = [];
            if (active === this) {
                active = null;
                document.body.classList.remove('retail-expense-editing');
            }
            // Wait for Bootstrap's hidden event before removing the modal element.
            this.dialog.$wrapper.one('hidden.bs.modal', () => this.dialog.$wrapper.remove());
        }
        dispose() {
            if (this.disposing) return;
            this.disposing = true;
            this.dialog.hide();
        }
    }

    async function loadHeadTitles(frm) {
        const names = [...new Set((frm.doc.items || []).map(row => row.expense_head).filter(Boolean))]
            .filter(name => !frappe.utils.get_link_title('Retail Expense Head', name));
        if (!names.length) return;
        const rows = await frappe.db.get_list('Retail Expense Head', {
            filters:{name:['in', names]}, fields:['name','expense_head'], limit:names.length
        });
        rows.forEach(row => frappe.utils.add_link_title('Retail Expense Head', row.name, row.expense_head));
        frm.fields_dict.items.grid.grid_rows.forEach(row => row.refresh_field('expense_head'));
    }

    retail.expenses.present = frm => {
        const route = frappe.get_route();
        if (route[0] !== 'Form' || route[1] !== doctype || route[2] === leavingName) return;
        if (frm.doc.docstatus !== 0) {
            if (active?.frm === frm && !active.busy) active.dispose();
            return;
        }
        loadHeadTitles(frm);
        if (active?.frm === frm && !active.disposing) { active.update(); return; }
        active?.dispose();
        new ExpenseDialog(frm);
    };
    frappe.router.on('change', () => {
        const route = frappe.get_route();
        if (route[2] !== leavingName) leavingName = null;
        if (active && (route[0] !== 'Form' || route[1] !== doctype)) active.dispose();
    });
})();
