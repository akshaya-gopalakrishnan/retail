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
    console.log('browser connected');const target = await send('Target.createTarget', {url: 'about:blank'});
    const session = (await send('Target.attachToTarget', {targetId: target.targetId, flatten: true})).sessionId;
    const call = (method, params) => send(method, params, session);
    const evaluate = async expression => {
        const result = await call('Runtime.evaluate', {expression, awaitPromise: true, returnByValue: true, timeout: 30000});
        if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
        return result.result.value;
    };
    const wait = async expression => {
        for (let i = 0; i < 40; i++) { if (await evaluate(expression)) return; await pause(300); }
        console.log(await evaluate('JSON.stringify({url:location.href,body:document.body.textContent.slice(-14000),frappe:!!window.frappe,requests:performance.getEntriesByType("resource").slice(-8).map(r=>r.name)})'));throw new Error('Timeout: ' + expression + '; ' + JSON.stringify(errors));
    };
    const base = process.env.RETAIL_URL;
    await call('Network.enable'); await call('Runtime.enable'); await call('Page.enable');
    await call('Network.setCookie', {name: 'sid', value: process.env.RETAIL_SID, url: base});
    await call('Emulation.setDeviceMetricsOverride', {width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false});
    console.log("navigating");await call('Page.navigate', {url: base + '/app/purchase-receipt/new-purchase-receipt'});
    await wait('window.cur_frm?.doc?.doctype === "Purchase Receipt" && window.retail?.purchase_packing_search');


    console.log('purchase receipt loaded');await evaluate('cur_frm.doc.__unsaved=0;frappe.new_doc("Purchase Invoice");true');
    await wait('cur_frm?.doc?.doctype === "Purchase Invoice" && Boolean(cur_frm.__pi_item_panel)');
    console.log('invoice loaded');console.log(await evaluate(`(async()=>{
      window.panel=cur_frm.__pi_item_panel;
      const suppliers=await frappe.db.get_list('Supplier',{fields:['name'],limit:1});
      const warehouses=await frappe.db.get_list('Warehouse',{fields:['name'],filters:{company:cur_frm.doc.company,is_group:0},limit:1});
      await cur_frm.set_value({supplier:suppliers[0].name,set_warehouse:warehouses[0].name,custom_allow_selling_price:1,update_stock:0});
      await new Promise(resolve=>frappe.after_ajax(resolve));
      const items=await frappe.db.get_list('Item',{fields:['name'],filters:{disabled:0,is_purchase_item:1,has_variants:0,has_batch_no:0,has_serial_no:0},limit:1});
      window.code=items[0].name;window.bundleDebug=null;return {item:code};
    })()`));

    await call('Performance.enable');
    const results=[];
    const selectorCheck=await evaluate(`(()=>{panel.sync(true);const first=panel.selector[0].firstChild;panel.sync(true);const reused=first===panel.selector[0].firstChild;return {reused};})()`);
    assert(selectorCheck.reused,'PI selector options must be reused');
    await evaluate(`window.syncStats={calls:0,ms:0};window.originalPanelSync=panel.sync;panel.sync=function(...args){const start=performance.now();try{return originalPanelSync.apply(this,args);}finally{syncStats.calls++;syncStats.ms+=performance.now()-start;}};true`);
    await evaluate(`(async()=>{await panel.run(()=>panel.add({item_code:code}));await panel.run(()=>panel.apply());window.seed=JSON.parse(JSON.stringify(cur_frm.doc.items.find(r=>r.item_code)));await frappe.after_ajax();})()`);
    await call('Profiler.enable');await call('Profiler.start');
    for(const count of [0,10,50,100,250,500,1000]) {
      const result=await evaluate(`(async()=>{
        panel.clear();frappe.model.clear_table(cur_frm.doc,'items');
        for(let i=0;i<${count};i++){const row=cur_frm.add_child('items');const name=row.name;Object.assign(row,JSON.parse(JSON.stringify(seed)),{name,idx:i+1});}
        let start=performance.now();cur_frm.refresh_field('items');const gridMs=performance.now()-start;
        await frappe.after_ajax();await new Promise(r=>setTimeout(r,500));
        syncStats={calls:0,ms:0};performance.clearResourceTimings();start=performance.now();
        await panel.run(()=>panel.add({item_code:code}));if(panel.error)throw panel.error;
        const previewMs=performance.now()-start;const payloadBytes=JSON.stringify(cur_frm.doc).length;
        start=performance.now();await panel.run(()=>panel.apply());if(panel.error)throw panel.error;
        await frappe.after_ajax();const commitMs=performance.now()-start;
        start=performance.now();await panel.select(cur_frm.doc.items.find(r=>r.item_code).name);await panel.controls.qty.set_value(2);await panel.run(()=>panel.apply());await frappe.after_ajax();const editMs=performance.now()-start;
        start=performance.now();await cur_frm.cscript.calculate_taxes_and_totals();const nativeTotalsMs=performance.now()-start;
        return {syncStats,count:${count},gridMs,previewMs,commitMs,editMs,nativeTotalsMs,payloadBytes,total:cur_frm.doc.grand_total,rows:cur_frm.doc.items.length,requests:performance.getEntriesByType('resource').filter(r=>r.name.includes('/api/')).map(r=>({url:r.name.replace(location.origin,''),ms:r.duration,bytes:r.encodedBodySize}))};
      })()`);
      result.browserMetrics=(await call('Performance.getMetrics')).metrics;
      results.push(result);console.log(JSON.stringify(result));
      fs.writeFileSync(process.env.RETAIL_MATRIX_RESULTS||'/tmp/pi-urgent-matrix.json',JSON.stringify({results,errors},null,2));
    }
    fs.writeFileSync(process.env.RETAIL_CPU_RESULTS||'/tmp/pi-urgent-cpu.json',JSON.stringify(await call('Profiler.stop')));
    const recovery=await evaluate(`(async()=>{frappe.model.clear_table(cur_frm.doc,'items');const row=cur_frm.add_child('items');const name=row.name;Object.assign(row,seed,{name,idx:1,qty:37});cur_frm.dirty();await new Promise(r=>setTimeout(r,30));window.dispatchEvent(new Event('pagehide'));const matches=Object.keys(localStorage).filter(k=>k.startsWith('retail_local_draft_recovery_emergency::')).map(k=>JSON.parse(localStorage[k])).filter(r=>r.docname==='__new__');const recovered=matches.at(-1);return {found:!!recovered,rowCount:recovered?.doc.items.length,qty:recovered?.doc.items[0].qty,actualQty:cur_frm.doc.items[0].qty};})()`);
    assert(recovery.found);assert.equal(recovery.rowCount,1);assert.equal(recovery.qty,recovery.actualQty);
    fs.writeFileSync('/tmp/pi-hotfix-recovery.json',JSON.stringify({selectorCheck,recovery,errors},null,2));
    assert.deepEqual(errors,[]);
})().catch(error => {console.error(error); process.exitCode=1;}).finally(async ()=>{
    socket?.close();
    try { process.kill(-chrome.pid, 'SIGTERM'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
    if (chrome.exitCode === null) await Promise.race([new Promise(resolve=>chrome.once('exit',resolve)),pause(2000)]);
    fs.rmSync(profile,{recursive:true,force:true,maxRetries:20,retryDelay:100});
});
