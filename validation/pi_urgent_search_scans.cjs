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

    const results=[];
    const title=await evaluate(`(async()=>{return (await frappe.db.get_doc('Item','I-54')).item_name;})()`);
    for(const txt of ['', 'I-54', title, 'AJB123']) {
      const result=await evaluate(`(async()=>{const input=panel.search.$input;performance.clearResourceTimings();const start=performance.now();input[0].focus();input.val(${JSON.stringify(txt)}).trigger('input');for(let i=0;i<100;i++){await new Promise(r=>setTimeout(r,20));if(panel.search.awesomplete._list?.some(r=>panel.search.awesomplete.get_item(r.value)?.packing))break;}return {txt:${JSON.stringify(txt)},ms:performance.now()-start,choices:panel.search.awesomplete._list.filter(r=>panel.search.awesomplete.get_item(r.value)?.packing).length,requests:performance.getEntriesByType('resource').filter(r=>r.name.includes('/api/')).map(r=>({url:r.name.replace(location.origin,''),ms:r.duration,bytes:r.encodedBodySize}))};})()`);
      console.log(JSON.stringify(result));assert(result.choices>0);results.push(result);
    }
    const scans=await evaluate(`(async()=>{panel.search.$input.blur();panel.clear();const start=performance.now();const queue=[];for(let i=0;i<20;i++)queue.push(panel.run(()=>panel.add({search_value:'AJB123'},true)));await Promise.all(queue);if(panel.error)throw panel.error;const previewQty=panel.row().qty;await panel.run(()=>panel.apply());await frappe.after_ajax();const row=cur_frm.doc.items.find(r=>r.item_code==='I-54');panel.sync(true);const option=panel.selector[0].lastChild;panel.sync(true);const reused=panel.selector[0].lastChild===option;const old=row.item_name;row.item_name='Hotfix label check';panel.sync(true);const updated=panel.selector.text().includes('Hotfix label check');row.item_name=old;panel.sync(true);return {ms:performance.now()-start,previewQty,qty:row.qty,factor:row.conversion_factor,stockQty:row.stock_qty,reused,updated,total:cur_frm.doc.grand_total};})()`);
    assert.equal(scans.previewQty,20);assert.equal(scans.qty,20);assert.equal(scans.stockQty,200);assert(scans.reused);assert(scans.updated);assert.deepEqual(errors,[]);
    const existing=await evaluate(`(async()=>{const docs=await frappe.db.get_list('Purchase Invoice',{fields:['name','docstatus'],limit:1});if(!docs.length)return {skipped:'No saved invoice'};cur_frm.doc.__unsaved=0;const start=performance.now();await frappe.set_route('Form','Purchase Invoice',docs[0].name);await frappe.after_ajax();await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));return {name:cur_frm.doc.name,docstatus:cur_frm.doc.docstatus,rows:cur_frm.doc.items.length,ms:performance.now()-start};})()`);
    fs.writeFileSync('/tmp/pi-focused.json',JSON.stringify({results,scans,existing,errors},null,2));console.log(JSON.stringify(scans));
})().catch(error => {console.error(error); process.exitCode=1;}).finally(async ()=>{
    socket?.close();
    try { process.kill(-chrome.pid, 'SIGTERM'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
    if (chrome.exitCode === null) await Promise.race([new Promise(resolve=>chrome.once('exit',resolve)),pause(2000)]);
    fs.rmSync(profile,{recursive:true,force:true,maxRetries:20,retryDelay:100});
});
