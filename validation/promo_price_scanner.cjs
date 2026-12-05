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
let addRequests = null;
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
        if(addRequests && msg.method==='Network.requestWillBeSent' && ['XHR','Fetch'].includes(msg.params.type)) { const path=new URL(msg.params.request.url).pathname; if(!path.startsWith('/socket.io'))addRequests.push(path); }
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


    await call('Page.navigate',{url:base+'/app/promo-price/new-promo-price'});
    await wait('window.cur_frm?.doc?.doctype==="Promo Price" && !!cur_frm._promo_entry');
    const sample=await evaluate(`(async()=>{
        const rows=await frappe.db.get_list('Item',{fields:['name','custom_barcode'],filters:{custom_barcode:['!=','']},limit:2});
        window.scanBefore=cur_frm.doc.products.filter(row=>row.item).length;
        window.scanCalls=0;window.originalCall=frappe.call;
        frappe.call=function(opts,...args){if(opts?.method==='retail.promotions.promo_price.get_item_for_promo_price')scanCalls++;return originalCall.call(this,opts,...args)};
        return rows;
    })()`);
    await call('Network.emulateNetworkConditions',{offline:false,latency:150,downloadThroughput:-1,uploadThroughput:-1});
    const suffix=async(key,modifiers=0)=>{
        await call('Input.dispatchKeyEvent',{type:'keyDown',key,code:key==='Enter'?'Enter':key==='Tab'?'Tab':'Key'+key.toUpperCase(),modifiers});
        await call('Input.dispatchKeyEvent',{type:'keyUp',key,code:key==='Enter'?'Enter':key==='Tab'?'Tab':'Key'+key.toUpperCase(),modifiers});
    };
    const scan=async(key,modifiers=0)=>{
        await evaluate('cur_frm.fields_dict.scan_barcode.$input[0].focus();true');
        await call('Input.insertText',{text:sample[0].custom_barcode});
        await suffix(key,modifiers);
    };
    // Six separate physical scan deliveries while the first server lookup is still pending.
    await scan('j',2);
    for(const [key,modifiers] of [['Enter',0],['Tab',0],['m',2],['j',2],['Enter',0]])await scan(key,modifiers);
    await wait('!cur_frm._promo_entry.loading && cur_frm._promo_entry.data.qty===6');
    const afterSix=await evaluate(`(()=>{
        const e=cur_frm._promo_entry;
        if(cur_frm.doc.products.filter(row=>row.item).length!==scanBefore)throw Error('Scan added a grid row');
        if(document.activeElement!==cur_frm.fields_dict.scan_barcode.$input[0])throw Error('Scanner focus lost');
        return {qty:e.data.qty,calls:scanCalls,barcode:e.data.barcode};
    })()`);
    assert.equal(afterSix.calls,1,'Repeated scans fetched prices again');
    // CR/LF suffix pairs and delayed field-change callbacks are one scan, not two.
    await suffix('Enter');await suffix('j',2);
    await evaluate(`(async()=>{await cur_frm.script_manager.trigger('scan_barcode');await cur_frm._promo_entry.pending;return true})()`);
    assert.equal(await evaluate('cur_frm._promo_entry.data.qty'),6);
    const prevented=await evaluate(`(()=>{
        const input=cur_frm.fields_dict.scan_barcode.$input[0];
        const event=new KeyboardEvent('keydown',{key:'j',ctrlKey:true,bubbles:true,cancelable:true});
        input.dispatchEvent(event);return event.defaultPrevented;
    })()`);
    assert.equal(prevented,true,'Ctrl+J shortcut not prevented');
    await evaluate(`(async()=>{await cur_frm._promo_entry.controls.discount_percent.set_value(10);await cur_frm._promo_entry.change;return true})()`);
    await scan('Enter');
    await wait('!cur_frm._promo_entry.loading && cur_frm._promo_entry.data.qty===7');
    const repeated=await evaluate(`(()=>{
        const e=cur_frm._promo_entry;
        if(e.data.discount_percent!==10)throw Error('Repeat scan lost entered discount');
        if(flt(e.controls.promo_price_including_tax.get_value())!==flt(e.unitIncl*7*.9,2))throw Error('Repeat scan did not recalculate prices');
        e.button[0].click();
        const row=cur_frm.doc.products.find(row=>row.item);
        if(row.qty!==7)throw Error('Added quantity incorrect');
        if(e.data.item)throw Error('Entry did not clear');
        return {qty:row.qty,calls:scanCalls};
    })()`);
    assert.equal(repeated.calls,1);
    await scan('Enter');
    await wait('!cur_frm._promo_entry.loading && cur_frm._promo_entry.data.qty===1');
    // A different item begins at one and doesn't inherit the previous discount.
    if(sample[1]){
        await call('Input.insertText',{text:sample[1].custom_barcode});await suffix('Tab');
        await wait('!cur_frm._promo_entry.loading');
        const changed=await evaluate('({item:cur_frm._promo_entry.data.item,qty:cur_frm._promo_entry.data.qty,discount:cur_frm._promo_entry.data.discount_percent||0})');
        assert.equal(changed.item,sample[1].name);assert.equal(changed.qty,1);assert.equal(changed.discount,0);
    }
    const targets=await send('Target.getTargets');
    assert.equal(targets.targetInfos.some(target=>target.url.startsWith('chrome://downloads')),false);
    assert.equal(errors.length,0,JSON.stringify(errors));
    console.log(JSON.stringify({site:'retail-test.localhost',sixRapidScans:afterSix,added:repeated,duplicateSuffixNotCounted:true,ctrlJPrevented:true,downloadsTabOpened:false,newPanelStartsAtOne:true,discountAndPricesPreserved:true},null,2));
})().catch(error=>{console.error(error);process.exitCode=1}).finally(()=>{socket?.close();try{process.kill(-chrome.pid,'SIGTERM')}catch{}try{fs.rmSync(profile,{recursive:true,force:true,maxRetries:10,retryDelay:100})}catch{}});
