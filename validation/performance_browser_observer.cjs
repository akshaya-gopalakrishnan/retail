// Real Chromium validation; credentials come only from the temporary Python harness.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawn} = require('node:child_process');
const WebSocket = require('../../frappe/node_modules/ws');
const assert = require('node:assert/strict');
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'retail-performance-observer-'));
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
    const config = JSON.parse(process.env.RETAIL_BROWSER_CONFIG);
    await call('Page.addScriptToEvaluateOnNewDocument', {source: `
        window.retailProfileLongTasks=[];
        new PerformanceObserver(list=>{
            for(const entry of list.getEntries()) retailProfileLongTasks.push({start:entry.startTime,duration:entry.duration});
        }).observe({type:'longtask',buffered:true});
    `});
    const started=Date.now();
    await call('Page.navigate', {url:base+'/app/purchase-invoice/new-purchase-invoice'});
    await wait('window.cur_frm?.doc?.doctype === "Purchase Invoice" && Boolean(cur_frm.__pi_item_panel)');
    const readyMs=Date.now()-started;
    await evaluate(`(async()=>{
        const config=${JSON.stringify(config)};
        window.retail.performance_flags ||= {};
        window.retail.performance_flags.panel_selector_cache=config.panel_selector_cache;
        if(config.panel_selector_cache && !String(window.retail.PurchaseItemPanel.prototype.sync).includes('selectorSignature'))
            throw Error('Candidate source not loaded; refusing stale-source benchmark');
        await cur_frm.set_value('company',config.company);
        await cur_frm.set_value('supplier',config.supplier);
        await cur_frm.set_value('set_warehouse',config.warehouse);
        await new Promise(resolve=>frappe.after_ajax(resolve));
    })()`);
    if(config.selector_only) {
        const samples=await evaluate(`(async()=>{
            const config=${JSON.stringify(config)},frm=cur_frm,panel=frm.__pi_item_panel;
            panel.clear();frm.clear_table('items');
            for(let i=0;i<500;i++)frm.add_child('items',{
                item_code:config.items[0].name,item_name:config.items[0].item_name,
                uom:config.items[0].stock_uom,stock_uom:config.items[0].stock_uom,
                qty:1,conversion_factor:1,rate:1,amount:1,warehouse:config.warehouse});
            frm.refresh_field('items');
            await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
            const samples=[];
            for(const enabled of [false,true,true,false,false,true,true,false]) {
                window.retail.performance_flags.panel_selector_cache=enabled;
                panel.sync(true);
                await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
                const first=panel.selector[0].options[1],start=performance.now();
                panel.sync(true);
                const sync_ms=performance.now()-start;
                await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
                const render_ms=performance.now()-start;
                if(panel.selector[0].options.length!==501)throw Error('Incomplete options');
                samples.push({enabled,sync_ms,render_ms,option_reused:first===panel.selector[0].options[1]});
            }
            return samples;
        })()`);
        const result={site:'retail-test.localhost',samples,errors,rows:500,
            qualification:'Paired Retail panel sync component only; not item addition or native grid performance.',
            financial_documents_saved:false,harness_native_function_replacement:false};
        fs.writeFileSync(process.env.RETAIL_BROWSER_OUTPUT,JSON.stringify(result,null,2));
        console.log(JSON.stringify(result));
        return;
    }
    const samples=[];
    for(const size of [0,100,500]) {
        const sample=await evaluate(`(async()=>{
            const config=${JSON.stringify(config)};
            const frm=cur_frm, panel=frm.__pi_item_panel;
            panel.clear(); frm.clear_table('items');
            const make=performance.now();
            for(let i=0;i<${size};i++) frm.add_child('items',{
                item_code:config.items[0].name,item_name:config.items[0].item_name,
                uom:config.items[0].stock_uom,stock_uom:config.items[0].stock_uom,
                qty:1,conversion_factor:1,rate:1,amount:1,warehouse:config.warehouse
            });
            frm.refresh_field('items');
            await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
            const renderMs=performance.now()-make;
            const before=frm.doc.items.filter(r=>r.item_code===config.items[1].name).reduce((n,r)=>n+Number(r.qty||0),0);
            const start=performance.now();
            await panel.add({item_code:config.items[1].name,uom:config.items[1].stock_uom});
            await panel.apply();
            await new Promise(resolve=>frappe.after_ajax(resolve));
            await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
            const end=performance.now();
            const after=frm.doc.items.filter(r=>r.item_code===config.items[1].name).reduce((n,r)=>n+Number(r.qty||0),0);
            return {initial_rows:${size},grid_render_ms:renderMs,item_add_ms:end-start,
                quantity_increment:after-before,actual_rows:frm.doc.items.length,
                long_tasks:retailProfileLongTasks.filter(r=>r.start>=start && r.start<end),
                requests:performance.getEntriesByType('resource').filter(r=>r.startTime>=start&&r.startTime<end)
                    .map(r=>({name:r.name.split('?')[0],duration:r.duration})),
                totals:{net_total:frm.doc.net_total,grand_total:frm.doc.grand_total},
                unsaved:frm.doc.__islocal===1};
        })()`);
        samples.push(sample);
        assert.equal(sample.quantity_increment,1);
        assert.equal(sample.unsaved,true);
    }
    const selectorChecks=await evaluate(`(()=>{
        const panel=cur_frm.__pi_item_panel;
        panel.sync(true);
        const expected=panel.rows().map(row=>[row.name,row.idx+'. '+(row.item_name||row.item_code)+' ('+(row.uom||'')+')']);
        const actual=[...panel.selector[0].options].slice(1).map(o=>[o.value,o.text]);
        if(JSON.stringify(expected)!==JSON.stringify(actual))throw Error('Selector lost rows or labels');
        const first=panel.selector[0].options[1];
        panel.sync(true);
        const reused=first===panel.selector[0].options[1];
        const row=cur_frm.doc.items[0],original=row.item_name;
        row.item_name='Unicode العربية café direct edit';
        panel.sync(true);
        const editVisible=panel.selector[0].options[1].text.includes(row.item_name);
        row.item_name=original;panel.sync(true);
        if(!editVisible)throw Error('Direct edit did not update selector');
        return {complete_options:true,unchanged_options_reused:reused,direct_edit_visible:editVisible};
    })()`);
    if(config.panel_selector_cache)assert.equal(selectorChecks.unchanged_options_reused,true);
    const result={site:'retail-test.localhost',ready_ms:readyMs,samples,errors,
        panel_selector_cache:config.panel_selector_cache,selectorChecks,
        harness_native_function_replacement:false,financial_documents_saved:false,
        qualification:'Local browser: known Item selection, preview, apply, outstanding Ajax and two animation frames. Unsaved synthetic grid fixtures; not ranked search, hardware scanner or WAN.'};
    fs.writeFileSync(process.env.RETAIL_BROWSER_OUTPUT,JSON.stringify(result,null,2));
    console.log(JSON.stringify(result));
})().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{
    socket?.close();
    try {process.kill(-chrome.pid,'SIGTERM');}catch(error){if(error.code!=='ESRCH')throw error;}
    if(chrome.exitCode===null)await Promise.race([new Promise(resolve=>chrome.once('exit',resolve)),pause(2000)]);
    fs.rmSync(profile,{recursive:true,force:true,maxRetries:20,retryDelay:100});
});
