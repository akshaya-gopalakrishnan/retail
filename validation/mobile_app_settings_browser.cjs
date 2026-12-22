// Real Chromium/CDP check; the Python harness supplies a temporary session.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const WebSocket = require('../../frappe/node_modules/ws');
const assert = require('node:assert/strict');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'retail-sidebar-chrome-'));
const chrome = spawn('/home/adler/.cache/ms-playwright/chromium-1228/chrome-linux64/chrome', [
    '--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--remote-debugging-port=0',
    '--autoplay-policy=no-user-gesture-required',
    '--host-resolver-rules=MAP retail-test.localhost 127.0.0.1', '--no-proxy-server',
    '--user-data-dir=' + profile,
], { stdio: 'ignore' });
let socket;
(async () => {
    const portFile = path.join(profile, 'DevToolsActivePort');
    for (let i = 0; i < 100 && !fs.existsSync(portFile); i++) await sleep(100);
    const [port, endpoint] = fs.readFileSync(portFile, 'utf8').trim().split('\n');
    socket = new WebSocket('ws://127.0.0.1:' + port + endpoint);
    await new Promise(resolve => socket.once('open', resolve));
    let id = 0;
    const pending = new Map();
    const errors = [];
    const failedRequests = [];
    socket.on('message', bytes => {
        const message = JSON.parse(bytes);
        if (message.id) {
            const callback = pending.get(message.id);
            pending.delete(message.id);
            if (message.error) callback.reject(new Error(JSON.stringify(message.error)));
            else callback.resolve(message.result);
        }
        if (message.method === 'Runtime.exceptionThrown') {
            const detail = message.params.exceptionDetails;
            errors.push({ text: detail.exception?.description || detail.text, url: detail.url, line: detail.lineNumber });
        }
        if (message.method === 'Page.javascriptDialogOpening') {
            send('Page.handleJavaScriptDialog', { accept: true }, message.sessionId).catch(error => console.error(error));
        }
        if (message.method === 'Network.responseReceived' && message.params.response.status >= 400) {
            failedRequests.push({ url: message.params.response.url, status: message.params.response.status });
        }
    });
    const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
        const next = ++id;
        pending.set(next, { resolve, reject });
        socket.send(JSON.stringify({ id: next, method, params, sessionId }));
    });
    const target = await send('Target.createTarget', { url: 'about:blank' });
    const session = (await send('Target.attachToTarget', { targetId: target.targetId, flatten: true })).sessionId;
    const call = (method, params) => send(method, params, session);
    const evaluate = async expression => {
        const result = await call('Runtime.evaluate', { expression: 'globalThis.__retailCdpValue = (' + expression + ')', awaitPromise: true, returnByValue: true });
        if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
        return result.result.value;
    };
    const wait = async expression => {
        for (let i = 0; i < 120; i++) {
            if (await evaluate(expression)) return;
            await sleep(500);
        }
        const state = await evaluate('({ route: window.frappe?.get_route?.(), user: window.frappe?.session?.user, selection: window.frappe?.boot?.retail_sidebar_selection, allowed: window.frappe?.boot?.allowed_workspaces?.map(page => page.name), list: window.cur_list?.doctype })');
        throw new Error('Timed out waiting for ' + expression + ' ' + JSON.stringify({ state, failedRequests, errors }));
    };
    await call('Runtime.enable');
    await call('Page.enable');
    await call('Network.enable');
    await call('Network.setCacheDisabled', { cacheDisabled: true });
    await call('Network.setCookie', { name: 'sid', value: process.env.RETAIL_SID, url: process.env.RETAIL_URL });
    await call('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1100, deviceScaleFactor: 1, mobile: false });
    await call('Page.navigate', { url: process.env.RETAIL_URL + '/app/user/' + process.env.RETAIL_USER });
    await wait('window.cur_frm?.doc?.name === ' + JSON.stringify(process.env.RETAIL_USER) + ' && !!cur_frm.fields_dict.retail_mobile_permissions_html?.wrapper.querySelector("input")');
    await evaluate('[...document.querySelectorAll(".form-tabs .nav-link")].find(tab=>tab.textContent.trim()==="Mobile App Settings").click()');
    await wait('cur_frm.fields_dict.retail_mobile_permissions_html.wrapper.querySelector(".retail-sidebar-permissions-grid").getBoundingClientRect().height > 0');
    const layout = await evaluate('(()=>{const root=cur_frm.fields_dict.retail_mobile_permissions_html.wrapper; const grid=root.querySelector(".retail-sidebar-permissions-grid"); return {display:getComputedStyle(grid).display, sections:root.querySelectorAll(".retail-sidebar-permissions-group").length, collapsible:root.querySelectorAll("details").length, compactStyle:root.querySelectorAll("style").length};})()');
    assert.equal(layout.display, "grid");
    assert.equal(layout.sections, 5);
    const labels = await evaluate('[...cur_frm.fields_dict.retail_mobile_permissions_html.wrapper.querySelectorAll(".retail-sidebar-permissions-group")].map(group=>[...group.querySelectorAll("label")].map(label=>label.textContent.trim()))');
    assert.deepEqual(labels, [["Home"], ["Stock Lookup", "Update Price"], ["Van Sales", "Customer", "Load Stock", "Unload Stock", "Sale", "Sale Return", "Customer Payment", "Expense Entry"], ["Inventory", "Supplier", "Purchase Invoice", "Purchase Return", "Stock Adjustment", "Stock Take", "Promo Price"], ["Trading", "Customers", "Sales Order"]]);
    assert.equal(layout.collapsible, 0);
    assert.equal(layout.compactStyle, 0);
    const before = await evaluate('({roles: cur_frm.doc.roles.map(r=>r.role), retail: cur_frm.doc.retail_sidebar_permissions || "", id:cur_frm.fields_dict.retail_mobile_user_id.disp_area.textContent.trim(), readonly:cur_frm.fields_dict.retail_mobile_user_id.df.read_only, name:cur_frm.fields_dict.retail_mobile_user_name.disp_area.textContent.trim(), password:!!cur_frm.fields_dict.retail_mobile_password_info, tabs:[...document.querySelectorAll(".form-tabs .nav-link")].map(x=>x.textContent.trim())})');
    const identityVisible = await evaluate('["retail_mobile_user_id", "retail_mobile_user_name"].every(name => {const field = cur_frm.fields_dict[name]; return !field.wrapper.classList.contains("hide-control") && field.disp_area.getBoundingClientRect().width > 0 && field.disp_area.getBoundingClientRect().height > 0 && getComputedStyle(field.disp_area).visibility === "visible";})');
    assert.equal(identityVisible, true, "User ID and Name must be visible on screen");
    assert.equal(before.id, process.env.RETAIL_USER);
    assert.equal(before.readonly, 1);
    assert(before.tabs.includes('Mobile App Settings'));
    assert.equal(before.name, 'Mobile Settings Regression');
    assert.equal(before.password, false);
    await evaluate('cur_frm.set_value("retail_mobile_permissions", JSON.stringify({version:1, allowed:[]})).then(()=>cur_frm.save())');
    await evaluate('cur_frm.reload_doc()');
    await wait('!!cur_frm.fields_dict.retail_mobile_permissions_html?.wrapper.querySelector("input")');
    const after = await evaluate('({roles:cur_frm.doc.roles.map(r=>r.role), retail:cur_frm.doc.retail_sidebar_permissions || "", mobile:JSON.parse(cur_frm.doc.retail_mobile_permissions)})');
    assert.deepEqual(before.roles, after.roles);
    assert.equal(before.retail, after.retail);
    assert.deepEqual(after.mobile.allowed, []);
    await wait('(()=>{const input=cur_frm.fields_dict.retail_mobile_permissions_html.wrapper.querySelector("input[data-unit=\\"mobile:stock_lookup\\"]");return input && !input.checked;})()');
    const click = async id => evaluate('cur_frm.fields_dict.retail_mobile_permissions_html.wrapper.querySelector(' + JSON.stringify('input[data-unit="' + id + '"]') + ').click()');
    await click('mobile:stock_lookup');
    assert.deepEqual(await evaluate('JSON.parse(cur_frm.doc.retail_mobile_permissions).allowed'), ['mobile:stock_lookup']);
    await click('mobile:stock_lookup.update_price');
    assert.deepEqual(await evaluate('JSON.parse(cur_frm.doc.retail_mobile_permissions).allowed'), ['mobile:stock_lookup', 'mobile:stock_lookup.update_price']);
    await click('mobile:stock_lookup.update_price');
    assert.deepEqual(await evaluate('JSON.parse(cur_frm.doc.retail_mobile_permissions).allowed'), ['mobile:stock_lookup']);
    await evaluate('cur_frm.save().then(()=>cur_frm.reload_doc())');
    await wait('!!cur_frm.fields_dict.retail_mobile_permissions_html?.wrapper.querySelector("input[data-unit=\\"mobile:stock_lookup.update_price\\"]")');
    assert.deepEqual(await evaluate('JSON.parse(cur_frm.doc.retail_mobile_permissions).allowed'), ['mobile:stock_lookup']);
    await click('mobile:stock_lookup.update_price');
    await evaluate('cur_frm.save().then(()=>cur_frm.reload_doc())');
    await wait('!!cur_frm.fields_dict.retail_mobile_permissions_html?.wrapper.querySelector("input[data-unit=\\"mobile:stock_lookup.update_price\\"]")');
    assert.equal(await evaluate('cur_frm.fields_dict.retail_mobile_permissions_html.wrapper.querySelector("input[data-unit=\\"mobile:stock_lookup.update_price\\"]").checked'), true);
    await click('mobile:stock_lookup');
    assert.deepEqual(await evaluate('JSON.parse(cur_frm.doc.retail_mobile_permissions).allowed'), []);
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({layout,tab:true,readonly_user_id:true,user_name:true,identity_visible:true,password_removed:true,save_reload:true,update_price_under_stock_lookup:true,optional_child_save_reload:true,roles_unchanged:true,retail_unchanged:true,runtime_errors:errors}));
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
    socket?.close();
    const exited = chrome.exitCode !== null ? Promise.resolve() : new Promise(resolve => chrome.once('exit', resolve));
    chrome.kill('SIGTERM');
    await exited;
    await fs.promises.rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});
