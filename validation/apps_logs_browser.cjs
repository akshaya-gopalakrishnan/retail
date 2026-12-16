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
    await call('Page.navigate', {url:process.env.RETAIL_URL + '/app/apps-log'});
    await wait('window.cur_list?.doctype === "Apps Log"');
    const listBreadcrumb = await evaluate('document.querySelector("#navbar-breadcrumbs")?.textContent');
    assert(listBreadcrumb.includes('Settings') && !listBreadcrumb.includes('Promotions'), listBreadcrumb);
    const response = await evaluate(`fetch('/api/method/retail.api.purchase_invoice.get_my_purchase_invoices?status=Draft&page_length=1', {credentials:'same-origin'}).then(async response=>({status:response.status,body:await response.json()}))`);
    assert.equal(response.status, 200, JSON.stringify(response));
    const failure = await evaluate(`fetch('/api/method/retail.api.purchase_invoice.get_purchase_return_data?purchase_invoice=APPS-LOG-NONEXISTENT', {credentials:'same-origin'}).then(async response=>({status:response.status,body:await response.json()}))`);
    assert(failure.status >= 400, JSON.stringify(failure));
    const logs = await evaluate(`frappe.xcall('frappe.client.get_list', {doctype:'Apps Log', fields:['name','endpoint','status','request_json','response_json','reason','recommended_action'], filters:[['endpoint','=','retail.api.purchase_invoice.get_purchase_return_data']], order_by:'creation desc', limit_page_length:1})`);
    assert.equal(logs.length,1);
    assert.equal(logs[0].status,'Failed');
    assert(logs[0].reason);
    assert(logs[0].recommended_action);
    assert(logs[0].request_json.includes('APPS-LOG-NONEXISTENT'));
    const loginAttempt = await evaluate(`fetch('/api/method/retail.api.auth.login', {method:'POST',credentials:'omit',headers:{'Content-Type':'application/json'},body:JSON.stringify({usr:'apps-log-test-nonexistent@example.invalid',pwd:'APPS-LOG-SECRET'})}).then(async response=>({status:response.status,body:await response.json()}))`);
    assert(loginAttempt.status >= 400);
    const loginLogs = await evaluate(`frappe.xcall('frappe.client.get_list', {doctype:'Apps Log', fields:['request_json','response_json','status'], filters:[['endpoint','=','retail.api.auth.login'],['user','=','apps-log-test-nonexistent@example.invalid']], order_by:'creation desc', limit_page_length:1})`);
    assert.equal(loginLogs.length,1);
    assert.equal(loginLogs[0].status,'Failed');
    assert(!loginLogs[0].request_json.includes('APPS-LOG-SECRET'));
    assert(loginLogs[0].request_json.includes('[REDACTED]'));
    await evaluate('frappe.set_route("Form", "Apps Log", ' + JSON.stringify(logs[0].name) + ')');
    await wait('window.cur_frm?.doctype === "Apps Log" && !!cur_frm.fields_dict.recommended_action');
    const formBreadcrumb = await evaluate(`(()=>{const entry=frappe.breadcrumbs.all[frappe.breadcrumbs.current_page()];entry.workspace='Promotions';frappe.breadcrumbs.update();return document.querySelector('#navbar-breadcrumbs')?.textContent;})()`);
    assert(formBreadcrumb.includes('Settings') && !formBreadcrumb.includes('Promotions'), formBreadcrumb);
    const fields = await evaluate(`['request_json','response_json','reason','recommended_action'].map(name=>({name,label:cur_frm.fields_dict[name].df.label,value:cur_frm.doc[name]}))`);
    assert(fields.every(field=>field.value));
    const sidebar = await evaluate(`(()=>{const side=document.querySelector('.retail-sidebar-item[item-workspace-name="Apps Logs"]');return {parent:side?.getAttribute('item-parent'),href:side?.querySelector(':scope > .desk-sidebar-item > a')?.getAttribute('href'),icon:!!side?.querySelector('.retail-icon.fa-list-alt')};})()`);
    assert.equal(sidebar.parent,'Settings',JSON.stringify(sidebar));
    assert.equal(sidebar.href,'/app/apps-log',JSON.stringify(sidebar));
    assert.equal(sidebar.icon,true,JSON.stringify(sidebar));
    await evaluate('frappe.set_route("Form", "User", "Administrator")');
    await wait('window.cur_frm?.doctype === "User" && !!document.querySelector(".retail-sidebar-permissions-grid")');
    const permission = await evaluate(`(()=>{const group=frappe.boot.retail_sidebar_registry.find(group=>group.workspace==='Settings');const entry=group.children.find(entry=>entry.workspace==='Apps Logs');return {id:entry?.id,target:entry?.targets,label:entry?.label};})()`);
    assert.equal(permission.id,'workspace:apps_logs');
    assert(permission.target.some(target=>target[0]==='doctype' && target[1]==='Apps Log'));
    const checkbox = await evaluate(`(()=>{const box=cur_frm.fields_dict.retail_sidebar_permissions_html.wrapper.querySelector('input[data-unit="workspace:apps_logs"]');return {exists:!!box,disabled:box?.disabled,parent:box?.closest('.retail-sidebar-permissions-group')?.querySelector('.retail-sidebar-permissions-heading')?.textContent.trim()};})()`);
    assert.equal(checkbox.exists,true);
    assert.equal(checkbox.disabled,false);
    assert.equal(checkbox.parent,'Settings');
    console.log(JSON.stringify({settings_breadcrumb_list_and_form:true,failed_login_redacted:true,checkbox,http_success_logged:true,http_failure_logged:true,payload_response_reason_action:true,sidebar,permission,runtime_errors:errors}));
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
    socket?.close();
    const exited = chrome.exitCode !== null ? Promise.resolve() : new Promise(resolve => chrome.once('exit', resolve));
    chrome.kill('SIGTERM');
    await exited;
    await fs.promises.rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});
