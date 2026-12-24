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

    let failVat=false;
    const intercepted=[];
    socket.on('message', bytes=>{
      const msg=JSON.parse(bytes);
      if(msg.method==='Fetch.requestPaused'){
        intercepted.push({url:msg.params.request.url,bytes:msg.params.request.postData?.length||0,injected:failVat});
        const method=failVat?'Fetch.fulfillRequest':'Fetch.continueRequest';
        const params=failVat?{requestId:msg.params.requestId,responseCode:Number(process.env.RETAIL_VAT_INJECT_STATUS||500),responseHeaders:[{name:'Content-Type',value:'application/json'}],body:Buffer.from(JSON.stringify({exc_type:'ValidationError',exception:'ValidationError: INJECTED local VAT failure; not a Total traceback'})).toString('base64')}:{requestId:msg.params.requestId};
        send(method,params,msg.sessionId).catch(console.error);
      }
    });
    await call('Fetch.enable',{patterns:[{urlPattern:'*/api/method/retail.domains.transactions.vat.get_transaction_vat_tax_rows*',requestStage:'Request'}]});
    const results=[];
    for(const mode of ['new','merge','edit','autoedit']){
      failVat=false;
      await evaluate(`(async()=>{panel.clear();frappe.model.clear_table(cur_frm.doc,'items');cur_frm.refresh_field('items');await panel.run(()=>panel.add({item_code:code}));if(panel.error)throw panel.error;if('${mode}'!=='new'){await panel.run(()=>panel.apply());if(panel.error)throw panel.error;await panel.run(()=>panel.add({item_code:code}));await panel.controls.qty.set_value(2);if(['edit','autoedit'].includes('${mode}')){panel.clear();await panel.select(cur_frm.doc.items.find(r=>r.item_code).name);await panel.controls.qty.set_value(4);}}if(panel.draft)panel.draft.message.vat_tax=null;cur_frm.__retail_vat_tax_key=null;await frappe.after_ajax();})()`);
      const original=await evaluate(`JSON.stringify(cur_frm.doc,(key,value)=>key.startsWith('__')?undefined:value)`);
      failVat=true;
      const failed=await evaluate(`(async()=>{const start=performance.now();let error='';try{if('${mode}'==='autoedit')await panel.add({item_code:code});else await panel.apply();}catch(e){error=e.responseJSON?.exception||e.message||e.statusText||JSON.stringify(e);}return {business:JSON.stringify(cur_frm.doc,(key,value)=>key.startsWith('__')?undefined:value),mode:'${mode}',ms:performance.now()-start,error,rows:cur_frm.doc.items.map(r=>({item:r.item_code,qty:r.qty,rate:r.rate,amount:r.amount})),hasDraft:!!panel.draft,dirty:[...panel.dirtyFields],name:panel.name,total:cur_frm.doc.grand_total};})()`);
      if(process.env.RETAIL_VAT_ASSERT_ROLLBACK==='1'){
        assert(failed.error,'Apply must expose the failed request');
        assert.deepEqual(JSON.parse(failed.business),JSON.parse(original),'Every unsaved business value must roll back: '+mode);
      }
      failVat=false;
      const retry=await evaluate(`(async()=>{const start=performance.now();let error='';try{await panel.apply();}catch(e){error=e.message||e.statusText||JSON.stringify(e);}await frappe.after_ajax();return {ms:performance.now()-start,error,rows:cur_frm.doc.items.map(r=>({item:r.item_code,qty:r.qty,rate:r.rate,amount:r.amount})),hasDraft:!!panel.draft,dirty:[...panel.dirtyFields],total:cur_frm.doc.grand_total};})()`);
      if(process.env.RETAIL_VAT_ASSERT_ROLLBACK==='1'){
        assert.equal(retry.error,'');assert.equal(retry.rows.length,1);
        assert.equal(retry.rows[0].qty,{new:1,merge:3,edit:4,autoedit:4}[mode]);
        assert.equal(retry.rows[0].rate,10);
      }
      delete failed.business;
      results.push({failed,retry});console.log(JSON.stringify(results.at(-1)));
    }
    await call('Fetch.disable');
    fs.writeFileSync(process.env.RETAIL_VAT_FAILURE_RESULTS||'/tmp/pi-vat-failure-before.json',JSON.stringify({qualification:'Injected HTTP 500 in local Chromium; not client root-cause evidence',results,intercepted,errors},null,2));
})().catch(error => {console.error(error); process.exitCode=1;}).finally(async ()=>{
    socket?.close();
    try { process.kill(-chrome.pid, 'SIGTERM'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
    if (chrome.exitCode === null) await Promise.race([new Promise(resolve=>chrome.once('exit',resolve)),pause(2000)]);
    fs.rmSync(profile,{recursive:true,force:true,maxRetries:20,retryDelay:100});
});
