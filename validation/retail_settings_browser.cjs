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


    await call('Page.navigate', {url: process.env.RETAIL_URL + '/app/retail-settings'});
    await wait('window.cur_frm?.doctype === "Retail Settings" && !!cur_frm.fields_dict.auto_calculate_packing_selling_price');
    await sleep(1500);
    await evaluate(`(() => {
        const a = Array.from(document.querySelectorAll('.sidebar-item-container a')).find(a => a.textContent.trim() === 'Settings');
        const c = a?.closest('.sidebar-item-container');
        const toggle = c?.querySelector(':scope > .desk-sidebar-item .drop-icon');
        if (c?.querySelector(':scope > .sidebar-child-item')?.classList.contains('hidden')) toggle?.click();
    })()`);
    await sleep(500);
    const result = await evaluate(`({
        doctype: cur_frm.doctype,
        selling: cur_frm.doc.auto_calculate_packing_selling_price,
        purchase: cur_frm.doc.auto_calculate_packing_purchase_price,
        fields: ['auto_calculate_packing_selling_price','auto_calculate_packing_purchase_price'].map(f => ({label:cur_frm.fields_dict[f].df.label,visible:cur_frm.fields_dict[f].$wrapper.is(':visible')})),
        sidebar: Array.from(document.querySelectorAll('a')).filter(a => a.textContent.trim() === 'Retail Settings').map(a => ({text:a.textContent.trim(),href:a.getAttribute('href')})),
        placement: (() => {
            const anchor = Array.from(document.querySelectorAll('.sidebar-item-container a')).find(a => a.textContent.trim() === 'Retail Settings');
            const container = anchor?.closest('.sidebar-item-container');
            const siblings = Array.from(container?.parentElement?.children || []).filter(e => e.classList.contains('sidebar-item-container'));
            const index = siblings.indexOf(container);
            return {previous: siblings[index - 1]?.querySelector('.item-anchor')?.textContent.trim(),
                icon: anchor?.querySelector('.fa-sliders')?.className,
                visible: !!anchor && !!(anchor.offsetWidth || anchor.offsetHeight || anchor.getClientRects().length)};
        })(),
        boot: frappe.boot.retail_packing_price_settings,
    })`);
    assert.equal(result.selling, 1);
    assert.equal(result.purchase, 1);
    assert.ok(result.fields.every(f => f.visible));
    assert.ok(result.sidebar.length > 0, 'Retail Settings sidebar entry missing');
    assert.equal(result.placement.previous, 'Employee List');
    assert.ok(result.placement.icon, 'Retail Settings icon missing');
    assert.ok(result.placement.visible, 'Retail Settings sidebar entry hidden');
    const shot = await call('Page.captureScreenshot', {format:'png'});
    fs.writeFileSync('/tmp/retail-settings.png', Buffer.from(shot.data,'base64'));
    await evaluate(`cur_frm.fields_dict.company_vat_settings.tab.set_active()`);
    await wait('!!cur_frm.__vat_editor?.modified && !cur_frm.__vat_editor.loading && Object.values(cur_frm.__vat_editor.controls).every(c=>c.$wrapper.is(":visible"))');
    const vat = await evaluate(`(async () => {
        const editor = cur_frm.__vat_editor;
        const company = editor.company.get_value();
        const data = (await frappe.call({method:'retail.retail_app.doctype.retail_settings.retail_settings.get_company_vat_settings',args:{company}})).message;
        return {company, values: Object.fromEntries(Object.entries(editor.controls).map(([key,control])=>[key,control.get_value()])),
            expected:data.values, visible:Object.values(editor.controls).every(c=>c.$wrapper.is(':visible')),
            tab:frappe.meta.get_docfield('Retail Settings','vat_settings_tab').label};
    })()`);
    assert.equal(vat.tab,'VAT Settings');
    assert.ok(vat.visible);
    for (const [key,value] of Object.entries(vat.expected)) assert.equal(String(vat.values[key] ?? ''),String(value ?? ''));
    const vatShot=await call('Page.captureScreenshot',{format:'png'});
    fs.writeFileSync('/tmp/retail-vat-settings.png',Buffer.from(vatShot.data,'base64'));
    await evaluate(`frappe.set_route('Form','Company',${JSON.stringify(vat.company)})`);
    await wait('cur_frm?.doctype === "Company" && !cur_frm.is_new()');
    await sleep(500);
    const moved=await evaluate(`['custom_default_purchase_vat_template','custom_default_sales_vat_template','custom_default_purchase_rate_includes_vat','custom_default_sales_rate_includes_vat','custom_enable_trading_sales_vat'].every(f=>!!cur_frm.fields_dict[f].df.hidden)`);
    assert.ok(moved,'VAT settings still shown in Company');
    console.log(JSON.stringify({result,vat,moved,errors}));
    assert.equal(errors.length,0,JSON.stringify(errors));
})().catch(error=>{console.error(error);process.exitCode=1}).finally(async()=>{
    socket?.close();
    const exited=new Promise(resolve=>chrome.once('exit',resolve));chrome.kill('SIGTERM');await exited;
    await fs.promises.rm(profile,{recursive:true,force:true,maxRetries:10,retryDelay:200});
});
