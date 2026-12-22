// Native MultiCheck markup, bulk buttons and normal User Save behavior.
frappe.ui.form.on("User", {
    async refresh(frm) {
        // Read-only controls derive visibility from model values, not set_input().
        // These are identity mirrors; do not dirty the User just by opening it.
        frm.doc.retail_mobile_user_id = frm.is_new() ? frm.doc.email || "" : frm.doc.name;
        frm.doc.retail_mobile_user_name = frm.doc.full_name ||
            [frm.doc.first_name, frm.doc.middle_name, frm.doc.last_name].filter(Boolean).join(" ");
        frm.refresh_field("retail_mobile_user_id");
        frm.refresh_field("retail_mobile_user_name");
        const field = frm.fields_dict.retail_mobile_permissions_html;
        if (!field || frm.doc.user_type !== "System User") return;
        const name = frm.doc.name;
        const groups = await frappe.xcall("retail.mobile_app_settings.get_editor");
        if (frm.doc.name !== name || cur_frm !== frm) return;
        const canManage = Boolean(frappe.boot.can_manage_access ||
            (frappe.boot.can_delegate_access && frm.doc.name !== frappe.session.user &&
                (frm.is_new() || frm.doc.retail_access_manager === frappe.session.user ||
                    (!frm.doc.retail_access_manager && frm.doc.owner === frappe.session.user))) ||
            (frappe.user_roles || []).includes("Super Admin"));
        const disabled = !canManage;
        const all = groups.flatMap(group => [group, ...group.children]);
        let selected = new Set(all.map(entry => entry.id));
        if (frm.doc.retail_mobile_permissions) {
            try { const data = JSON.parse(frm.doc.retail_mobile_permissions);
                selected = new Set(data.version === 2 ? data.allowed || [] :
                    all.filter(entry => (data.allowed || []).includes(entry.legacy_id) &&
                        entry.id !== "mobile:stock_lookup.update_price").map(entry => entry.id));
                for (const group of groups) {
                    if (group.children.some(child => selected.has(child.id))) selected.add(group.id);
                } }
            catch { selected = new Set(); }
        }
        const wrapper = $(field.wrapper).empty().addClass("retail-sidebar-permissions-editor");
        const commit = () => {
            if (disabled) return;
            control.selected_options = [...selected];
            control.refresh_input();
            updateParents();
            frm.set_value("retail_mobile_permissions", JSON.stringify({ version: 2, allowed: [...selected].sort() }));
        };
        const updateParents = () => {
            for (const group of groups) {
                control.options.find(option => option.value === group.id).$checkbox.find("input")
                    .prop("indeterminate", false).prop("checked", selected.has(group.id));

            }
        };
        const control = frappe.ui.form.make_control({
            parent: wrapper,
            df: {
                fieldname: "retail_mobile_permissions", fieldtype: "MultiCheck",
                select_all: true, sort_options: false, columns: 5,
                get_data: () => all.map(entry => ({ label: frappe.utils.escape_html(__(entry.label)),
                    value: entry.id, checked: selected.has(entry.id) })),
                on_change: () => {
                    if (disabled) return;
                    const next = new Set(control.selected_options);
                    const changed = all.find(entry => next.has(entry.id) !== selected.has(entry.id));
                    if (!changed) return;
                    selected = next;
                    const group = groups.find(group => group.id === changed.id);
                    if (group) {
                        for (const child of group.children) {
                            if (selected.has(group.id) && !group.optional_children) selected.add(child.id);
                            else if (selected.has(group.id)) continue;
                            else selected.delete(child.id);
                        }
                    } else {
                        const parent = groups.find(group => group.id === changed.parent);
                        if (parent.children.some(child => selected.has(child.id))) selected.add(parent.id);
                        else if (!parent.optional_children) selected.delete(parent.id);
                    }
                    commit();
                },
            }, render_input: true,
        });
        control.select_all = (deselect = false) => {
            selected = new Set(deselect ? [] : all.map(entry => entry.id));
            commit();
        };
        const area = control.$checkbox_area.empty().addClass("retail-sidebar-permissions-grid");
        for (const group of groups) {
            const column = $('<div class="retail-sidebar-permissions-group">').appendTo(area);
            control.options.find(option => option.value === group.id).$checkbox
                .addClass("retail-sidebar-permissions-heading").appendTo(column);
            for (const child of group.children) {
                control.options.find(option => option.value === child.id).$checkbox.appendTo(column);
            }
        }
        wrapper.find("input, button").prop("disabled", disabled);
        updateParents();
        if (!frm.doc.retail_mobile_permissions) $('<p class="text-muted small">')
            .text(__("Existing mobile access is preserved until you change and save this selection. Mobile permissions can only restrict existing Retail access. Roles and Desk access stay unchanged."))
            .appendTo(wrapper);
    },
});
