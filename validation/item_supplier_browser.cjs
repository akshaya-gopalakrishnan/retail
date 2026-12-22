// Real Chromium/CDP check; the Python harness supplies a temporary session.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const WebSocket = require('../../frappe/node_modules/ws');
const assert = require('node:assert/strict');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'retail-sidebar-chrome-'));
const chrome = spawn('/home/adler/.cache/ms-playwright/chromium-1228/chrome-linux64/chrome', [
    '--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--remote-debugging-port=0',
    '--autoplay-policy=no-user-gesture-required',
    '--host-resolver-rules=MAP retail-test.localhost 127.0.0.1', '--no-proxy-server',
    '--user-data-dir=' + profile,
], { stdio: 'ignore' });
let socket;
(async () => {
    const portFile = path.join(profile, 'DevToolsActivePort');
    for (let i = 0; i < 100 && !fs.existsSync(portFile); i++) await sleep(100);
    const [port, endpoint] = fs.readFileSync(portFile, 'utf8').trim().split('\n');
    socket = new WebSocket('ws://127.0.0.1:' + port + endpoint);
    await new Promise(resolve => socket.once('open', resolve));
    let id = 0;
    const pending = new Map();
    const errors = [];
    const failedRequests = [];
    socket.on('message', bytes => {
        const message = JSON.parse(bytes);
        if (message.id) {
            const callback = pending.get(message.id);
            pending.delete(message.id);
            if (message.error) callback.reject(new Error(JSON.stringify(message.error)));
            else callback.resolve(message.result);
        }
        if (message.method === 'Runtime.exceptionThrown') {
            const detail = message.params.exceptionDetails;
            errors.push({ text: detail.exception?.description || detail.text, url: detail.url, line: detail.lineNumber });
        }
        if (message.method === 'Page.javascriptDialogOpening') {
            send('Page.handleJavaScriptDialog', { accept: true }, message.sessionId).catch(error => console.error(error));
        }
        if (message.method === 'Network.responseReceived' && message.params.response.status >= 400) {
            failedRequests.push({ url: message.params.response.url, status: message.params.response.status });
        }
    });
    const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
        const next = ++id;
        pending.set(next, { resolve, reject });
        socket.send(JSON.stringify({ id: next, method, params, sessionId }));
    });
    const target = await send('Target.createTarget', { url: 'about:blank' });
    const session = (await send('Target.attachToTarget', { targetId: target.targetId, flatten: true })).sessionId;
    const call = (method, params) => send(method, params, session);
    const evaluate = async expression => {
        const result = await call('Runtime.evaluate', { expression: 'globalThis.__retailCdpValue = (' + expression + ')', awaitPromise: true, returnByValue: true });
        if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
        return result.result.value;
    };
    const wait = async expression => {
        for (let i = 0; i < 120; i++) {
            if (await evaluate(expression)) return;
            await sleep(500);
        }
        const state = await evaluate('({ route: window.frappe?.get_route?.(), user: window.frappe?.session?.user, selection: window.frappe?.boot?.retail_sidebar_selection, allowed: window.frappe?.boot?.allowed_workspaces?.map(page => page.name), list: window.cur_list?.doctype })');
        throw new Error('Timed out waiting for ' + expression + ' ' + JSON.stringify({ state, failedRequests, errors }));
    };
    await call('Runtime.enable');
    await call('Page.enable');
    await call('Network.enable');
    await call('Network.setCacheDisabled', { cacheDisabled: true });
    await call('Network.setCookie', { name: 'sid', value: process.env.RETAIL_SID, url: process.env.RETAIL_URL });
    await call('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1100, deviceScaleFactor: 1, mobile: false });


    await call('Page.navigate',{url:process.env.RETAIL_URL+'/app/item/I-98'});
    await wait('window.cur_frm?.doc?.name === "I-98" && !!cur_frm.__supplier_editor?.supplier');
    await sleep(1500);
    const result=await evaluate(`(async()=>{
        const frm=cur_frm,e=frm.__supplier_editor,c=e.company.get_value();
        const original=e.supplier.get_value();
        const initial={company:c,supplier:original,identity:e.identity.text(),dirty:!!frm.is_dirty(),visible:frm.fields_dict.custom_default_supplier_editor.$wrapper.is(":visible")};
        if(initial.dirty || !initial.visible || !original) throw Error(JSON.stringify(initial));
        const matches=(await frappe.call({method:"retail.item_supplier.supplier_query",args:{doctype:"Supplier",txt:original,searchfield:"name",start:0,page_len:20}})).message;
        if(!matches.some(r=>r[0]===original)) throw Error("Search missing supplier");
        await e.supplier.set_value("");
        if(frm.doc.item_defaults.find(r=>r.company===c).default_supplier) throw Error("Clear failed");
        const originalValue=frappe.db.get_value,originalList=frappe.db.get_list;
        let detailRequests=0,listRequests=0;
        frappe.db.get_value=function(doctype,...args){if(doctype==="Supplier") detailRequests++;return originalValue.call(this,doctype,...args);};
        frappe.db.get_list=function(doctype,...args){if(doctype==="Supplier") listRequests++;return originalList.call(this,doctype,...args);};
        try { await e.supplier.set_value(original); }
        finally { frappe.db.get_value=originalValue;frappe.db.get_list=originalList; }
        if(detailRequests!==1 || listRequests!==1) throw Error("Duplicate supplier refresh: "+JSON.stringify({detailRequests,listRequests}));
        const textBefore=e.identity.text();
        let resolveIdentity;
        frappe.db.get_value=function(doctype,...args){
            if(doctype==="Supplier" && Array.isArray(args[1]) && args[1].includes("tax_id")) {
                return new Promise(resolve=>{resolveIdentity=()=>originalValue.call(this,doctype,...args).then(resolve);});
            }
            return originalValue.call(this,doctype,...args);
        };
        try {
            const refreshing=frm.trigger("refresh");
            for(let i=0;i<100 && !resolveIdentity;i++) await new Promise(resolve=>setTimeout(resolve,10));
            if(!resolveIdentity) throw Error("No pending supplier refresh");
            const retained=e.identity.text()===textBefore;
            resolveIdentity();
            await refreshing;
            if(!retained) throw Error("Supplier identity blanked during refresh");
        } finally { frappe.db.get_value=originalValue; }
        const row=frm.doc.item_defaults.find(r=>r.company===c);
        if(row.default_supplier!==original) throw Error("Selection failed");
        await frappe.model.set_value(row.doctype,row.name,"default_supplier","");
        if(e.supplier.get_value()) throw Error("Accounting sync failed");
        await frappe.model.set_value(row.doctype,row.name,"default_supplier",original);
        return {initial,matches,detailRequests,listRequests,identity:e.identity.text()};
    })()`);
    await evaluate('cur_frm.set_value("custom_inventory_type", "Consignment").then(()=>true)');
    // Exercise the actual renderer with a long supplier name without changing Supplier records.
    const renderTestSupplier = async tax => evaluate(`(async()=>{
        const original=frappe.db.get_value;
        frappe.db.get_value=function(doctype, ...args){
            if(doctype==="Supplier" && Array.isArray(args[1]) && args[1].includes("tax_id")) {
                return Promise.resolve({message:{supplier_name:"ALBAIT ALKABER FOODSTUFF TRADING LLC",tax_id:${JSON.stringify(tax)}}});
            }
            return original.call(this,doctype,...args);
        };
        try { await cur_frm.trigger("refresh"); }
        finally { frappe.db.get_value=original; }
        return true;
    })()`);
    await renderTestSupplier("100123456789003");
    const inline=[];
    for (const width of [1848,1366]) {
        await call('Emulation.setDeviceMetricsOverride',{width,height:950,deviceScaleFactor:1,mobile:false});
        await sleep(500);
        const state=await evaluate(`(()=>{
            const e=cur_frm.__supplier_editor;
            const select=cur_frm.fields_dict.custom_inventory_type.$input[0];
            const css=getComputedStyle(select), canvas=document.createElement("canvas"), ctx=canvas.getContext("2d");
            ctx.font=css.font;
            const needed=ctx.measureText("Consignment").width+parseFloat(css.paddingLeft)+parseFloat(css.paddingRight)+22;
            if(select.getBoundingClientRect().width<needed) throw Error("Consignment does not fit: "+needed);
            const a=e.supplier.$input[0].getBoundingClientRect(), b=e.identity[0].getBoundingClientRect();
            return {idWidth:a.width,inputMiddle:(a.top+a.bottom)/2,identityMiddle:(b.top+b.bottom)/2,identityLeft:b.left,inputRight:a.right,inventoryMiddle:(cur_frm.fields_dict.custom_inventory_type.$input[0].getBoundingClientRect().top+cur_frm.fields_dict.custom_inventory_type.$input[0].getBoundingClientRect().bottom)/2,text:e.identity.text(),height:b.height};
        })()`);
        assert.ok(Math.abs(state.inputMiddle-state.identityMiddle)<2,JSON.stringify(state));
        assert.ok(state.idWidth<=120 && state.identityLeft>state.inputRight,JSON.stringify(state));
        assert.ok(state.height<=32,JSON.stringify(state));
        assert.ok(Math.abs(state.inputMiddle-state.inventoryMiddle)<2,JSON.stringify(state));
        const stacked=await evaluate(`(()=>{
            const e=cur_frm.__supplier_editor, n=e.identity.find(".retail-supplier-editor-name")[0],t=e.identity.find(".retail-supplier-editor-tax")[0];
            const nr=n.getBoundingClientRect(),tr=t.getBoundingClientRect(),outer=e.identity[0].getBoundingClientRect();
            return {name:n.textContent,nameTitle:n.title,tax:t.textContent,taxWidth:t.clientWidth,taxScroll:t.scrollWidth,nameBottom:nr.bottom,taxTop:tr.top,taxBottom:tr.bottom,containerBottom:outer.bottom,nameWidth:nr.width,taxBoxWidth:tr.width};
        })()`);
        assert.ok(stacked.taxTop>=stacked.nameBottom,JSON.stringify(stacked));
        assert.ok(stacked.taxBottom<=stacked.containerBottom,JSON.stringify(stacked));
        assert.ok(stacked.taxScroll<=stacked.taxWidth+1,JSON.stringify(stacked));
        assert.equal(stacked.nameWidth,stacked.taxBoxWidth);
        assert.ok(stacked.tax.includes("100123456789003"));
        inline.push({width,...state,stacked});
        const shot=await call('Page.captureScreenshot',{format:'png'});
        fs.writeFileSync('/tmp/item-supplier-inline-'+width+'.png',Buffer.from(shot.data,'base64'));
    }
    await renderTestSupplier(null);
    const missingTax=await evaluate('cur_frm.__supplier_editor.identity.find(".retail-supplier-editor-tax").length');
    assert.equal(missingTax,0,"A missing Tax ID should not add a blank second line");
    await evaluate('cur_frm.trigger("refresh").then(()=>true)');
    console.log(JSON.stringify({inline,missingTax}));
    const metrics=[];
    for (const width of [1848,1366]) {
        await call('Emulation.setDeviceMetricsOverride',{width,height:950,deviceScaleFactor:1,mobile:false});
        const boxes=await evaluate(`(()=>{
            const names=["last_purchase_rate","custom_average_purchase_rate","valuation_rate","custom_b2b"];
            cur_frm.fields_dict.last_purchase_rate.$wrapper[0].scrollIntoView({block:"center"});
            return names.map(name=>{
                const field=cur_frm.fields_dict[name],r=field.$wrapper[0].getBoundingClientRect();
                return {name,top:r.top,left:r.left,width:r.width,visible:field.$wrapper.is(":visible"),section:field.$wrapper.closest(".form-section").attr("data-fieldname")};
            });
        })()`);
        for(let i=0;i<boxes.length;i++) {
            assert.ok(boxes[i].visible,JSON.stringify(boxes));
            assert.ok(Math.abs(boxes[i].top-boxes[0].top)<2,JSON.stringify(boxes));
            assert.ok(Math.abs(boxes[i].width-boxes[0].width)<2,JSON.stringify(boxes));
            if(i) assert.ok(boxes[i].left>boxes[i-1].left,JSON.stringify(boxes));
        }
        metrics.push({width,boxes});
        await sleep(300);
        const shot=await call('Page.captureScreenshot',{format:'png'});
        fs.writeFileSync('/tmp/item-pricing-metrics-'+width+'.png',Buffer.from(shot.data,'base64'));
    }
    console.log(JSON.stringify({metrics}));

    await evaluate('void cur_frm.$wrapper.find(".form-tabs .nav-link").filter((i,e)=>e.textContent.trim()==="Accounting").click()');
    const layout=[];
    for (const width of [1848,1366]) {
        await call('Emulation.setDeviceMetricsOverride',{width,height:950,deviceScaleFactor:1,mobile:false});
        await sleep(700);
        const bounds=await evaluate(`(()=>{
            const grid=cur_frm.fields_dict.item_defaults.grid.wrapper[0];
            const text=grid.querySelector(".retail-supplier-reference");
            const cell=text.closest(".grid-static-col");
            const row=text.closest(".data-row");
            const rect=e=>{const r=e.getBoundingClientRect();return {top:r.top,bottom:r.bottom,height:r.height,width:r.width}};
            return {text:rect(text),cell:rect(cell),row:rect(row),header:rect(grid.querySelector(".grid-heading-row")),reference:text.textContent,visible:$(text).is(":visible")};
        })()`);
        assert.ok(bounds.visible,JSON.stringify(bounds));
        assert.ok(bounds.text.bottom<=bounds.cell.bottom,JSON.stringify(bounds));
        assert.ok(bounds.text.bottom<=bounds.row.bottom,JSON.stringify(bounds));
        layout.push({width,...bounds});
        const shot=await call('Page.captureScreenshot',{format:'png'});
        fs.writeFileSync('/tmp/item-supplier-accounting-'+width+'.png',Buffer.from(shot.data,'base64'));
    }
    console.log(JSON.stringify({layout}));
    await evaluate('(()=>{cur_frm.doc.__unsaved=0; return frappe.set_route("Form", "Item", frappe.model.get_new_doc("Item").name)})()');
    await wait('window.cur_frm?.is_new() && cur_frm.__supplier_editor?.doc === cur_frm.doc && !!cur_frm.__supplier_editor?.supplier');
    await sleep(1500);
    const created = await evaluate(`(async()=>{
        const frm=cur_frm,e=frm.__supplier_editor;
        await e.supplier.set_value(${JSON.stringify(result.initial.supplier)});
        const rows=frm.doc.item_defaults.filter(r=>r.company===e.company.get_value());
        if(rows.length!==1 || rows[0].default_supplier!==e.supplier.get_value()) throw Error("New item default missing or duplicate");
        const before=rows[0].name;
        await e.supplier.set_value("");
        await e.supplier.set_value(${JSON.stringify(result.initial.supplier)});
        if(frm.doc.item_defaults.filter(r=>r.company===e.company.get_value()).length!==1) throw Error("Duplicate company rows");
        return {company:e.company.get_value(),supplier:e.supplier.get_value(),sameRow:before===rows[0].name};
    })()`);
    console.log(JSON.stringify({result,created,errors}));
    assert.equal(errors.length,0,JSON.stringify(errors));

})().catch(error=>{console.error(error);process.exitCode=1}).finally(async()=>{
    socket?.close();
    const exited=new Promise(resolve=>chrome.once('exit',resolve));chrome.kill('SIGTERM');await exited;
    await fs.promises.rm(profile,{recursive:true,force:true,maxRetries:10,retryDelay:200});
});
