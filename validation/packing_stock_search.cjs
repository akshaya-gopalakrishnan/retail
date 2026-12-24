// Real Chromium validation; credentials come only from the temporary Python harness.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawn} = require('node:child_process');
const WebSocket = require('../../frappe/node_modules/ws');
const assert = require('node:assert/strict');
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'purchase-packing-chrome-'));
const chrome = spawn('/home/adler/.cache/ms-playwright/chromium-1228/chrome-linux64/chrome', [
    '--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--remote-debugging-port=0',
    '--autoplay-policy=no-user-gesture-required',
    '--host-resolver-rules=MAP retail-test.localhost 127.0.0.1', '--no-proxy-server', '--user-data-dir=' + profile
], {stdio: 'ignore', detached: true});
let socket;
(async () => {
    const portFile = path.join(profile, 'DevToolsActivePort');
    for (let i = 0; i < 100 && !fs.existsSync(portFile); i++) await pause(100);
    const [port, endpoint] = fs.readFileSync(portFile, 'utf8').trim().split('\n');
    socket = new WebSocket('ws://127.0.0.1:' + port + endpoint);
    await new Promise(resolve => socket.once('open', resolve));
    let id = 0;
    const pending = new Map();
    const errors = [];
    socket.on('message', bytes => {
        const msg = JSON.parse(bytes);
        if (msg.id) {
            const waiter = pending.get(msg.id);
            pending.delete(msg.id);
            if (msg.error) waiter.reject(new Error(JSON.stringify(msg.error)));
            else waiter.resolve(msg.result);
        }
        if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
    });
    const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
        const next = ++id; pending.set(next, {resolve, reject});
        socket.send(JSON.stringify({id: next, method, params, sessionId}));
    });
    const target = await send('Target.createTarget', {url: 'about:blank'});
    const session = (await send('Target.attachToTarget', {targetId: target.targetId, flatten: true})).sessionId;
    const call = (method, params) => send(method, params, session);
    const evaluate = async expression => {
        const result = await call('Runtime.evaluate', {expression, awaitPromise: true, returnByValue: true});
        if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
        return result.result.value;
    };
    const wait = async expression => {
        for (let i = 0; i < 100; i++) { if (await evaluate(expression)) return; await pause(300); }
        throw new Error('Timeout: ' + expression + '; ' + JSON.stringify(errors));
    };
    const base = process.env.RETAIL_URL;
    await call('Network.enable'); await call('Runtime.enable'); await call('Page.enable');
    await call('Network.setCookie', {name: 'sid', value: process.env.RETAIL_SID, url: base});
    await call('Emulation.setDeviceMetricsOverride', {width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false});
    // Disable unrelated browser draft-recovery prompts in this isolated test profile.
    await call('Page.addScriptToEvaluateOnNewDocument',{source:'window.__retail_local_draft_recovery_booted=true;'});

    await call('Page.navigate', {url: base + '/app/sales-invoice/new-sales-invoice'});
    await wait('window.cur_frm?.doc?.doctype === "Sales Invoice" && Boolean(cur_frm.__pi_item_panel)');
    const initial = await evaluate(`(async()=>{
        window.panel=cur_frm.__pi_item_panel;
        const warehouses=await frappe.db.get_list('Warehouse',{fields:['name'],filters:{is_group:0},limit:2});
        cur_frm.doc.set_warehouse=warehouses[0].name;
        const realTimings=[];
        for(let i=0;i<5;i++){
            const start=performance.now();
            const response=await frappe.call({method:'retail.domains.purchase.packing_search.stock_quantities',args:{item_codes:['I-1','I-98'],warehouse:warehouses[0].name},no_spinner:true});
            if(typeof response.message['I-1']!=='number')throw Error('Missing real stock balance');
            realTimings.push(performance.now()-start);
        }
        window.realStockTimings=realTimings;
        window.stockCalls=[];window.realCall=frappe.call;
        frappe.call=function(opts,...rest){
            if(opts.method==='retail.domains.purchase.packing_search.stock_quantities'){
                stockCalls.push(opts.args);
                return new Promise(resolve=>setTimeout(()=>resolve({message:Object.fromEntries(opts.args.item_codes.map(code=>[code,125]))}),700));
            }
            return realCall.call(this,opts,...rest);
        };
        window.stockStart=performance.now();
        panel.search.$input[0].focus();panel.search.$input.val('Water').trigger('input');
        return warehouses;
    })()`);
    await wait(`document.querySelector('[data-retail-stock-index]')`);
    const loading=await evaluate(`({text:document.querySelector('[data-retail-stock-index]').textContent,ms:performance.now()-stockStart,heading:document.querySelector('.retail-packing-heading').textContent})`);
    assert.equal(loading.text,'…');assert(loading.heading.includes('Stock Qty'));
    await wait(`document.querySelector('[data-retail-stock-index]')?.textContent !== '…'`);
    const loaded=await evaluate(`({values:[...document.querySelectorAll('[data-retail-stock-index]')].map(el=>el.textContent),ms:performance.now()-stockStart,calls:stockCalls})`);
    assert(loaded.values.includes('125.000')||loaded.values.includes('125'));
    assert(loaded.values.includes('12.500')||loaded.values.includes('12.5'));
    assert.equal(loaded.calls.length,1);
    await evaluate(`cur_frm.doc.set_warehouse=${JSON.stringify(initial[1].name)}`);
    await wait(`document.querySelector('[data-retail-stock-index]')?.textContent === '…'`);
    await wait(`stockCalls.length===2 && document.querySelector('[data-retail-stock-index]')?.textContent !== '…'`);
    assert.equal(await evaluate(`stockCalls[1].warehouse`),initial[1].name);
    console.log(JSON.stringify({loading,loaded,realStockRequestMs:await evaluate('realStockTimings')}));
    assert.deepEqual(errors,[]);
    console.log('PASS: results render while stock is delayed; unit and box quantities fill in place; warehouse changes reload.');
})().catch(error => {console.error(error); process.exitCode=1;}).finally(async ()=>{
    socket?.close();
    try { process.kill(-chrome.pid, 'SIGTERM'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
    if (chrome.exitCode === null) await Promise.race([new Promise(resolve=>chrome.once('exit',resolve)),pause(2000)]);
    fs.rmSync(profile,{recursive:true,force:true,maxRetries:20,retryDelay:100});
});
