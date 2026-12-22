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


    const results=[];
    for (const [doctype,route] of [["Item","item"],["Bin","bin"]]) {
        await call('Page.navigate',{url:process.env.RETAIL_URL+'/app/'+route});
        await wait(`window.cur_list?.doctype === "${doctype}" && !!cur_list.__retail_supplier_identity`);
        const expected=await evaluate(`(async()=>{
            const list=cur_list;
            const rows=await frappe.db.get_list(${JSON.stringify(doctype)},{
                filters:{custom_default_supplier:["is","set"]},
                fields:["name","custom_default_supplier",${doctype==='Item'?'"item_name","disabled","has_variants"':'"item_code","warehouse"'}],limit:10
            });
            if(!rows.length) throw Error("No supplier rows to verify");
            const id=rows[0].custom_default_supplier;
            const supplier=(await frappe.db.get_list("Supplier",{filters:{name:id},fields:["name","supplier_name","tax_id"],limit:1}))[0];
            list.columns=list.columns.filter(c=>c.df?.fieldname!=="custom_default_supplier");
            list.columns.push({type:"Field",df:frappe.get_meta(${JSON.stringify(doctype)}).fields.find(f=>f.fieldname==="custom_default_supplier")});
            list.data=rows;
            list.render_list();
            return supplier;
        })()`);
        await wait(`(()=>{const cell=document.querySelector('.retail-list-supplier[data-supplier="${expected.name}"]');return !!cell && cell.textContent.includes(${JSON.stringify(expected.supplier_name)}) && cell.textContent.includes(${JSON.stringify(expected.tax_id||expected.name)});})()`);
        const actual=await evaluate(`(()=>{
            const cell=document.querySelector('.retail-list-supplier[data-supplier="${expected.name}"]');
            const link=cell.querySelector('a'),name=cell.querySelector('strong'),reference=cell.querySelector('small');
            const box=cell.getBoundingClientRect(),row=cell.closest('.list-row').getBoundingClientRect();
            return {text:cell.textContent,href:link.getAttribute('href'),name:name.textContent,reference:reference.textContent,height:box.height,rowHeight:row.height};
        })()`);
        assert.equal(actual.name,expected.supplier_name);
        assert.ok(actual.reference.includes(expected.name));
        if(expected.tax_id) assert.ok(actual.reference.includes(expected.tax_id));
        assert.equal(actual.href,'/app/supplier/'+encodeURIComponent(expected.name));
        assert.ok(actual.height<=actual.rowHeight,JSON.stringify(actual));
        results.push({doctype,expected,actual});
    }
    console.log(JSON.stringify({results,errors}));
    assert.equal(errors.length,0,JSON.stringify(errors));

})().catch(error=>{console.error(error);process.exitCode=1}).finally(async()=>{
    socket?.close();
    const exited=new Promise(resolve=>chrome.once('exit',resolve));chrome.kill('SIGTERM');await exited;
    await fs.promises.rm(profile,{recursive:true,force:true,maxRetries:10,retryDelay:200});
});
