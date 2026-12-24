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
        if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails);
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



    const results=[];
    for(const dt of [process.env.RETAIL_SAVE_DOCTYPE || 'Purchase Invoice']){
      await evaluate(`cur_frm.doc.__unsaved=0;frappe.new_doc(${JSON.stringify(dt)});true`);
      await wait(`cur_frm?.doc?.doctype===${JSON.stringify(dt)} && !!cur_frm.__pi_item_panel`);
      const result=await evaluate(`(async()=>{
        const suppliers=await frappe.db.get_list('Supplier',{fields:['name'],limit:1});
        const wh=await frappe.db.get_list('Warehouse',{fields:['name'],filters:{company:cur_frm.doc.company,is_group:0},limit:1});
        await cur_frm.set_value({supplier:suppliers[0].name,set_warehouse:wh[0].name});
        if(cur_frm.doc.doctype==='Purchase Invoice')await cur_frm.set_value({bill_no:'PANEL-VERIFY-'+Date.now(),bill_date:cur_frm.doc.posting_date,update_stock:0});
        await frappe.after_ajax();await new Promise(resolve=>setTimeout(resolve,1200));await frappe.after_ajax();
        const p=cur_frm.__pi_item_panel;
        await p.run(()=>p.add({item_code:'I-54',uom:'Box-10'}));if(p.error)throw p.error;
        await p.controls.qty.set_value(3);await p.controls.rate.set_value(20);
        await p.run(()=>p.apply());if(p.error)throw p.error;
        let name;
        try{
          await cur_frm.save();
          if(cur_frm.is_new()||cur_frm.is_dirty())throw Error('Draft save did not complete');
          name=cur_frm.doc.name;
          const doc=await frappe.db.get_doc(cur_frm.doc.doctype,name),r=doc.items.find(r=>r.item_code==='I-54');
          return {doctype:doc.doctype,qty:r.qty,rate:r.rate,amount:r.amount,stock_qty:r.stock_qty,total:doc.grand_total,docstatus:doc.docstatus};
        }finally{
          if(name)await frappe.call({method:'frappe.client.delete',args:{doctype:cur_frm.doc.doctype,name}});
          cur_frm.doc.__unsaved=0;
        }
      })()`);
      results.push(result);console.log(JSON.stringify(result));
      assert.equal(result.qty,3);assert.equal(result.rate,20);assert.equal(result.amount,60);assert.equal(result.stock_qty,30);assert.equal(result.total,63);assert.equal(result.docstatus,0);
    }
    fs.writeFileSync('/tmp/purchase-panel-save-'+(process.env.RETAIL_SAVE_DOCTYPE || 'Purchase Invoice').replaceAll(' ','-')+'.json',JSON.stringify({results,errors},null,2));
    console.log(JSON.stringify({browserErrors:errors}));assert.deepEqual(errors,[]);console.log('PASS: PI/PR draft save, reload and deletion');
})().catch(error => {console.error(error); process.exitCode=1;}).finally(async ()=>{
    socket?.close();
    try { process.kill(-chrome.pid, 'SIGTERM'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
    if (chrome.exitCode === null) await Promise.race([new Promise(resolve=>chrome.once('exit',resolve)),pause(2000)]);
    fs.rmSync(profile,{recursive:true,force:true,maxRetries:20,retryDelay:100});
});
