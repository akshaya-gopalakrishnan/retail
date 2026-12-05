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
    for(const kind of ['notes','one_row']){
        await evaluate(`frappe.dom.unfreeze();$('.modal:visible').modal('hide');true`);
        observed.length=0;
        const result=await evaluate(`(async()=>{
            const frm=cur_frm;
            const before=frm.doc.linked_schemes.map(row=>row.promotional_scheme);
            if(${JSON.stringify(kind)}==='notes')await frm.set_value('notes','Browser save timing');
            else {
                const row=frm.doc.products[0];
                row.promo_price=row.promo_price_including_tax=0;
                row.discount_input='Percent';row.discount_percent=19;
                frm.dirty();frm.refresh_field('products');
            }
            const grid=frm.fields_dict.products.grid;
            let gridRefreshes=0,gridResets=0,maxFreezeOpacity=0,opaqueFrames=0;
            const refresh=grid.refresh,reset=grid.reset_grid;
            grid.refresh=function(...args){gridRefreshes++;return refresh.apply(this,args)};
            grid.reset_grid=function(...args){gridResets++;return reset.apply(this,args)};
            let sampling=true;
            function sample(){const freeze=document.getElementById('freeze');if(freeze){maxFreezeOpacity=Math.max(maxFreezeOpacity,Number(getComputedStyle(freeze).opacity));if(getComputedStyle(freeze).backgroundColor!=='rgba(0, 0, 0, 0)'||getComputedStyle(freeze.querySelector('.freeze-message-container')).backgroundColor!=='rgba(0, 0, 0, 0)')opaqueFrames++;}if(sampling)requestAnimationFrame(sample)}
            sample();
            const start=performance.now();
            await frm.save();
            const responseMs=Math.round(performance.now()-start);
            await new Promise(resolve=>setTimeout(resolve,200));
            sampling=false;
            grid.refresh=refresh;grid.reset_grid=reset;
            const ms=Math.round(performance.now()-start);
            if(frm.is_dirty())throw Error('Form remains unsaved');
            const after=frm.doc.linked_schemes.map(row=>row.promotional_scheme);
            return {kind:${JSON.stringify(kind)},saveMs:responseMs,visibleCompleteMs:ms,gridRefreshes,gridResets,maxFreezeOpacity,opaqueFrames,changedSchemes:after.filter((name,i)=>name!==before[i]).length};
        })()`);
        await pause(300);
        assert.equal(result.gridResets,0,'Save rebuilt the entire grid');
        assert.equal(result.opaqueFrames,0,'Save obscured the form');
        const itemRequests=observed.filter(path=>path.includes('get_item_for_promo_price'));
        assert.equal(itemRequests.length,0,'Save refetched item prices');
        assert.equal(result.changedSchemes,kind==='notes'?0:1);
        const saveRequests=observed.slice();
        const persisted=await evaluate(`(async()=>{const d=await frappe.db.get_doc('Promo Price',cur_frm.doc.name);return {notes:d.notes,discount:d.products[0].discount_percent,rows:d.products.length}})()`);
        assert.equal(persisted.rows,20);
        if(kind==='notes')assert.equal(persisted.notes,'Browser save timing');else assert.equal(persisted.discount,19);
        results.push({...result,itemPriceRequests:0,requests:saveRequests,persistedVerified:true});
    }

    await evaluate('frappe.hide_msgprint(true);true');
    await pause(400);
    await call('Network.emulateNetworkConditions',{offline:false,latency:700,downloadThroughput:-1,uploadThroughput:-1});
    observed.length=0;
    await evaluate(`(async()=>{
        $('.modal:visible').modal('hide');
        const e=cur_frm._promo_entry;
        await e.controls.item.set_value(cur_frm.doc.products[0].item);await e.change;
        await cur_frm.set_value('notes','Slow network visible save');
        window.slowSaveStart=performance.now();window.slowSaveDone=false;
        const first=cur_frm.save();const repeat=cur_frm.save();
        if(first!==repeat)throw Error('Repeated click started another save');
        e.button[0].click();
        e.controls.item.$input[0].dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',altKey:true,bubbles:true,cancelable:true}));
        if(cur_frm.doc.products.length!==20)throw Error('Panel allowed adding during Save');
        window.slowSave=first.then(()=>{window.slowSaveMs=Math.round(performance.now()-slowSaveStart);window.slowSaveDone=true});
        return true;
    })()`);
    await pause(150);
    const during=await evaluate(`(()=>{
        const freeze=document.getElementById('freeze');
        return {freeze:!!freeze,background:freeze&&getComputedStyle(freeze).backgroundColor,
            messageBackground:freeze&&getComputedStyle(freeze.querySelector('.freeze-message-container')).backgroundColor,
            panelVisible:cur_frm._promo_entry.wrapper[0].checkVisibility(),
            indicator:!!document.querySelector('.promo-save-status'),dirty:cur_frm.is_dirty()};
    })()`);
    assert.equal(during.freeze,true,'Native save lock missing');
    assert.equal(during.background,'rgba(0, 0, 0, 0)');
    assert.equal(during.messageBackground,'rgba(0, 0, 0, 0)');
    assert.equal(during.panelVisible,true);assert.equal(during.indicator,true);
    const screenshot=await call('Page.captureScreenshot',{format:'png'});
    fs.writeFileSync('/tmp/promo-price-visible-save.png',Buffer.from(screenshot.data,'base64'));
    await wait('window.slowSaveDone && !frappe.ui.form.is_saving');
    assert.equal(observed.filter(path=>path.endsWith('/frappe.desk.form.save.savedocs')).length,1);
    assert.equal(await evaluate('!!document.querySelector(".promo-save-status") || document.body.classList.contains("retail-promo-saving")'),false);
    const slowSaveMs=await evaluate('window.slowSaveMs');
    await call('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});
    await evaluate(`(async()=>{
        await cur_frm.set_value('notes','Invalid save cleanup check');
        cur_frm.doc.products[0].discount_percent=101;
        await cur_frm.save();
        if(!cur_frm.is_dirty())throw Error('Invalid document saved');
        if(document.querySelector('.promo-save-status')||document.body.classList.contains('retail-promo-saving'))throw Error('Save status stuck after failure');
        return true;
    })()`);
    console.log(JSON.stringify({site:'retail-test.localhost',rows:20,results,slowNetwork:{simulatedLatencyMs:700,saveMs:slowSaveMs,...during},errorCleanupVerified:true},null,2));
    assert.equal(errors.length,0,JSON.stringify(errors));
})().catch(error=>{console.error(error);process.exitCode=1}).finally(()=>{socket?.close();try{process.kill(-chrome.pid,'SIGTERM')}catch{}try{fs.rmSync(profile,{recursive:true,force:true,maxRetries:10,retryDelay:100})}catch{}});
