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


    const observed=[];
    socket.on('message',bytes=>{const msg=JSON.parse(bytes);if(msg.method==='Network.requestWillBeSent' && ['XHR','Fetch'].includes(msg.params.type)){
        const pathname=new URL(msg.params.request.url).pathname;if(!pathname.startsWith('/socket.io'))observed.push(pathname);
    }});
    await call('Page.navigate',{url:base+'/app/promo-price/'+encodeURIComponent(process.env.RETAIL_PROMO)});
    await wait('window.cur_frm?.doc?.doctype==="Promo Price" && !!cur_frm._promo_entry && !frappe.ui.form.is_saving');
    await pause(500);
    if(observed.some(path=>path.includes('get_item_for_promo_price')))throw Error('Opening saved document fetched each row');
    const results=[];
    for (const disabled of [0,1]) {
        await evaluate(`frappe.dom.unfreeze();frappe.hide_msgprint(true);true`);
        const result=await evaluate(`(async()=>{
            const frm=cur_frm;
            const before=frm.doc.linked_schemes.map(r=>r.promotional_scheme);
            await frm.set_value('disabled',${disabled});
            const start=performance.now();
            const finished=await Promise.race([frm.save().then(()=>true),new Promise(r=>setTimeout(()=>r(false),8000))]);
            return {disabled:${disabled},finished,ms:Math.round(performance.now()-start),dirty:frm.is_dirty(),spinner:!!document.querySelector('.promo-save-status'),changedSchemes:frm.doc.linked_schemes.filter((r,i)=>r.promotional_scheme!==before[i]).length};
        })()`);
        assert.equal(result.finished,true,'Disable/enable save hung');
        assert.equal(result.dirty,false);
        assert.equal(result.spinner,false);
        results.push(result);
    }
    const blocked=await evaluate(`(async()=>{
        await cur_frm.set_value('description','');
        const start=performance.now();
        const finished=await Promise.race([cur_frm.save().then(()=>true),new Promise(r=>setTimeout(()=>r(false),1000))]);
        return {finished,ms:Math.round(performance.now()-start),dirty:cur_frm.is_dirty(),spinner:!!document.querySelector('.promo-save-status')};
    })()`);
    assert.equal(blocked.finished,true,'Mandatory validation left save pending');
    assert.equal(blocked.spinner,false,'Mandatory validation left spinner visible');
    assert.equal(blocked.dirty,true);
    assert.equal(errors.length,0,JSON.stringify(errors));
    const noChange=await evaluate(`(async()=>{
        frappe.hide_msgprint(true);await cur_frm.reload_doc();
        await new Promise(r=>setTimeout(r,200));
        const frm=cur_frm;
        if(frm.is_dirty())throw Error('Reloaded form unexpectedly dirty');
        const finished=await Promise.race([frm.save().then(()=>true),new Promise(r=>setTimeout(()=>r(false),800))]);
        return {finished,spinner:!!document.querySelector('.promo-save-status'),dirty:frm.is_dirty()};
    })()`);
    await evaluate(`frappe.hide_msgprint(true);frappe.dom.unfreeze();frappe.set_route('List','Promo Price');true`);
    await wait(`frappe.get_route()[0]==='List'`);
    await pause(300);
    const outside=await evaluate(`({spinner:!!document.querySelector('.promo-save-status'),bodyFlag:document.body.classList.contains('retail-promo-saving')})`);
    assert.equal(noChange.finished,true,'No-change save promise stayed pending');
    assert.equal(noChange.spinner,false,'No-change save showed Saving');
    assert.equal(outside.spinner,false,'Saving leaked to another page');
    assert.equal(outside.bodyFlag,false,'Saving body state leaked to another page');
    await evaluate(`frappe.set_route('Form','Promo Price',${JSON.stringify(process.env.RETAIL_PROMO)});true`);
    await wait(`frappe.get_route()[0]==='Form' && cur_frm?.doc?.name===${JSON.stringify(process.env.RETAIL_PROMO)} && !!cur_frm._promo_entry`);
    await pause(300);
    const rejected=await evaluate(`(async()=>{
        const frm=cur_frm;await frm.reload_doc();
        const originalDate=frm.doc.active_from;
        frm.doc.active_from='2100-01-01';frm.dirty();
        const finished=await Promise.race([frm.save().then(()=>true),new Promise(r=>setTimeout(()=>r(false),5000))]);
        const result={finished,dirty:frm.is_dirty(),spinner:!!document.querySelector('.promo-save-status'),locked:!!frm._promo_save_promise};
        frm.doc.active_from=originalDate;
        frappe.hide_msgprint(true);await frm.reload_doc();return result;
    })()`);
    assert.equal(rejected.finished,true);assert.equal(rejected.dirty,true);
    assert.equal(rejected.spinner,false);assert.equal(rejected.locked,false);
    await call('Network.emulateNetworkConditions',{offline:false,latency:1000,downloadThroughput:-1,uploadThroughput:-1});
    await evaluate(`(async()=>{
        const frm=cur_frm;window.promoSavingFrm=frm;
        await frm.set_value('notes','Navigation during actual save');
        window.promoSavingPromise=frm.save();
        if(window.promoSavingPromise!==frm.save())throw Error('Repeated save did not retain request lock');
        window.promoRouteSnapshot=null;
        frappe.router.on('change',()=>{
            if(frappe.get_route()[0]==='List')window.promoRouteSnapshot={
                spinner:!!document.querySelector('.promo-save-status'),
                bodyFlag:document.body.classList.contains('retail-promo-saving'),
                saving:!!frappe.ui.form.is_saving,locked:!!frm._promo_save_promise};
        });
        await new Promise(r=>setTimeout(r,100));
        frappe.set_route('List','Promo Price');return true;
    })()`);
    await wait(`window.promoRouteSnapshot!==null`);
    const duringNavigation=await evaluate('window.promoRouteSnapshot');
    assert.equal(duringNavigation.spinner,false);
    assert.equal(duringNavigation.bodyFlag,false);
    assert.equal(duringNavigation.saving,true,'Navigation test missed the pending request');
    assert.equal(duringNavigation.locked,true,'Navigation released real save request lock');
    const afterNavigation=await evaluate(`(async()=>{
        await window.promoSavingPromise;
        const saved=await frappe.db.get_doc('Promo Price',window.promoSavingFrm.doc.name);
        return {spinner:!!document.querySelector('.promo-save-status'),locked:!!window.promoSavingFrm._promo_save_promise,notes:saved.notes};
    })()`);
    assert.equal(afterNavigation.spinner,false);assert.equal(afterNavigation.locked,false);
    assert.equal(afterNavigation.notes,'Navigation during actual save');
    assert.equal(errors.length,0,JSON.stringify(errors));
    console.log(JSON.stringify({results,blocked,noChange,outside,rejected,duringNavigation,afterNavigation,errors},null,2));
})().catch(error=>{console.error(error);process.exitCode=1}).finally(()=>{socket?.close();try{process.kill(-chrome.pid,'SIGTERM')}catch{}try{fs.rmSync(profile,{recursive:true,force:true,maxRetries:10,retryDelay:100})}catch{}});
