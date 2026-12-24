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



    const results=[];
    for(const dt of ['Purchase Invoice','Purchase Receipt','Purchase Order']){
      await call('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});
      await evaluate(`cur_frm.doc.__unsaved=0;frappe.new_doc(${JSON.stringify(dt)});true`);
      await wait(`cur_frm?.doc?.doctype===${JSON.stringify(dt)} && !!cur_frm.__pi_item_panel`);
      console.log(await evaluate(`(async()=>{
        window.panel=cur_frm.__pi_item_panel;
        const suppliers=await frappe.db.get_list('Supplier',{fields:['name'],limit:1});
        const wh=await frappe.db.get_list('Warehouse',{fields:['name'],filters:{company:cur_frm.doc.company,is_group:0},limit:1});
        await cur_frm.set_value({supplier:suppliers[0].name,set_warehouse:wh[0].name});
        if(cur_frm.doc.doctype==='Purchase Order')await cur_frm.set_value('schedule_date',frappe.datetime.get_today());
        await frappe.after_ajax();
        const candidates=await frappe.db.get_list('Item',{fields:['name'],filters:{name:'I-54',disabled:0},limit:1});
        window.testItem=await frappe.db.get_doc('Item',candidates[0]?.name||'I-98');
        window.packing=testItem.uoms.find(r=>r.conversion_factor>1)||testItem.uoms[0];
        await new Promise(resolve=>setTimeout(resolve,1200));await frappe.after_ajax();
        return {doctype:cur_frm.doc.doctype,item:testItem.name,uom:packing.uom,factor:packing.conversion_factor};
      })()`));
      assert.equal(await evaluate("typeof cur_frm.__pi_item_panel.withApplyRollback"),'function');
      assert.equal(await evaluate("String(cur_frm.__pi_item_panel.sync).includes('panel_selector_cache')"),false,'General selector experiment excluded');
      assert.equal(await evaluate("typeof retail.transaction_items.preparePanelVat"),'function');
      await call('Network.emulateNetworkConditions',{offline:false,latency:Number(process.env.RETAIL_SIMULATED_LATENCY_MS||0),downloadThroughput:-1,uploadThroughput:-1});
      for(const scenario of ['plain','repeat','edit','manual','missing-bundle','changed-rows','changed-header']){
        const result=await evaluate(`(async()=>{
          performance.clearResourceTimings();
          let start=performance.now();
          const before=cur_frm.doc.items.filter(r=>r.item_code).reduce((sum,r)=>sum+flt(r.qty),0);
          if('${scenario}'==='edit'){
            const row=cur_frm.doc.items.find(r=>r.item_code===testItem.name);
            await panel.select(row.name);await panel.controls.qty.set_value(4);
          }else{
            await panel.run(()=>panel.add({item_code:testItem.name,uom:packing.uom}));
            if(panel.error)throw panel.error;
            if('${scenario}'==='manual'){
              await panel.controls.qty.set_value(2);await panel.controls.rate.set_value(20);
            }
            if('${scenario}'==='missing-bundle'){
              panel.draft.message.vat_tax=null;cur_frm.__retail_vat_tax_key=null;
            }
            if('${scenario}'==='changed-rows'){
              cur_frm.add_child('items');cur_frm.__retail_vat_tax_key=null;
            }
            if('${scenario}'==='changed-header')cur_frm.doc.ignore_pricing_rule=cur_frm.doc.ignore_pricing_rule?0:1;
          }
          const previewMs=Math.round(performance.now()-start);
          performance.clearResourceTimings();start=performance.now();
          await panel.run(()=>panel.apply());if(panel.error)throw panel.error;
          await frappe.after_ajax();
          const rows=cur_frm.doc.items.filter(r=>r.item_code).map(r=>({item:r.item_code,qty:r.qty,rate:r.rate,amount:r.amount,stock_qty:r.stock_qty,factor:r.conversion_factor,vat:r.custom_vat_amount,incl:r.custom_rate_including_vat}));
          const requests=performance.getEntriesByType('resource').filter(r=>r.name.includes('/api/')).map(r=>r.name.replace(location.origin,''));
          return {doctype:cur_frm.doc.doctype,scenario:'${scenario}',previewMs,commitMs:Math.round(performance.now()-start),before,rows,requests,total:cur_frm.doc.grand_total};
        })()`);
        results.push(result);console.log(JSON.stringify(result));
        for(const row of result.rows){
          assert.equal(Number(row.amount.toFixed(2)),Number((row.qty*row.rate).toFixed(2)));
          assert.equal(Number(row.stock_qty.toFixed(3)),Number((row.qty*row.factor).toFixed(3)));
        }
        if(['plain','repeat'].includes(scenario))assert.equal(result.requests.filter(r=>!r.includes('frappe.client.get_single_value')).length,0,dt+' '+scenario+' should reuse loaded details');
        if(['missing-bundle','changed-rows'].includes(scenario))assert(result.requests.some(r=>r.includes('get_transaction_vat_tax_rows')),dt+' must fall back');
        if(scenario==='changed-header')assert(result.requests.some(r=>r.includes('line_fill.fill_line')),dt+' must resolve changed context');
        if(scenario==='manual')assert.equal(result.rows[0].rate,20);
      }
    }
    fs.writeFileSync(process.env.RETAIL_CANDIDATE_RESULTS||'/tmp/pi-client-candidate-regression.json',JSON.stringify({results,errors},null,2));
    assert.deepEqual(errors,[]);
    console.log('PASS: PI/PR/PO packing, repeat, quantity, manual prices, VAT fallback and changed context');
})().catch(error => {console.error(error); process.exitCode=1;}).finally(async ()=>{
    socket?.close();
    try { process.kill(-chrome.pid, 'SIGTERM'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
    if (chrome.exitCode === null) await Promise.race([new Promise(resolve=>chrome.once('exit',resolve)),pause(2000)]);
    fs.rmSync(profile,{recursive:true,force:true,maxRetries:20,retryDelay:100});
});
