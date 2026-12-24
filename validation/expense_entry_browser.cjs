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
], { stdio: ['ignore','ignore','pipe'] });
let chromeErrors='';chrome.stderr.on('data',chunk=>{chromeErrors+=chunk.toString()});
let socket;
(async () => {
    const portFile = path.join(profile, 'DevToolsActivePort');
    for (let i = 0; i < 100 && !fs.existsSync(portFile); i++) await sleep(100);
    if (!fs.existsSync(portFile)) throw new Error('Chromium startup failed: '+chromeErrors.slice(-1800));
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
        for (let i = 0; i < 60; i++) {
            if (errors.length) throw new Error(JSON.stringify(errors));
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
    await call('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });


    const fixture=JSON.parse(process.env.RETAIL_EXPENSE_FIXTURE);
    await call('Page.addScriptToEvaluateOnNewDocument',{source:'window.__retail_local_draft_recovery_booted=true;'});
    await call('Page.navigate',{url:process.env.RETAIL_URL+'/app/retail-expense-entry'});
    await wait('window.cur_list?.doctype === "Retail Expense Entry" && cur_list.$result && !cur_list.$result.text().includes("Refreshing")');
    const listState=await evaluate(`({title:document.title,heading:cur_list.page.$title_area.text().trim(),
        primary:cur_list.page.btn_primary.text().trim(),breadcrumbs:document.querySelector('#navbar-breadcrumbs').innerText,
        body:document.body.innerText,menus:frappe.boot.allowed_workspaces.filter(r=>["Expenses","Expense Heads"].includes(r.name)).map(r=>r.name)})`);
    assert.ok(listState.heading.includes('Expenses'));
    assert.equal(listState.primary,'Add Expenses');
    assert.ok(listState.breadcrumbs.includes('Accounts'));
    assert.ok(!listState.body.includes('Retail Expense Entry'));
    assert.deepEqual(listState.menus,['Expenses']);
    await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:true}).then(r=>fs.writeFileSync('/tmp/retail-expenses-list.png',Buffer.from(r.data,'base64')));
    await evaluate('frappe.set_route("Form","Retail Expense Entry","new-retail-expense-entry")');
    await wait('window.cur_frm?.doctype === "Retail Expense Entry" && !!cur_frm.fields_dict.items.grid && $(".retail-expense-modal:visible").length === 1');
    await evaluate(`(async()=>{
        await cur_frm.set_value('company',${JSON.stringify(fixture.company)});
        await cur_frm.set_value('cost_center',${JSON.stringify(fixture.cost_center)});
        cur_frm.refresh_field('items');
    })()`);
    const cell=await evaluate(`(()=>{
        const el=cur_frm.fields_dict.items.grid.grid_rows[0].columns.expense_head[0];
        el.scrollIntoView({block:'center'});
        const r=el.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};
    })()`);
    async function click(point) {
        await call('Input.dispatchMouseEvent',{type:'mousePressed',...point,button:'left',clickCount:1});
        await call('Input.dispatchMouseEvent',{type:'mouseReleased',...point,button:'left',clickCount:1});
    }
    await click(cell);
    await wait('!!cur_frm.fields_dict.items.grid.grid_rows[0].on_grid_fields_dict.expense_head?.$input?.is(":visible")');
    assert.equal(await evaluate('!!frappe.ui.form.get_open_grid_form()'),false);
    await call('Input.insertText',{text:fixture.head});
    await wait(`cur_frm.fields_dict.items.grid.grid_rows[0].on_grid_fields_dict.expense_head.awesomplete.ul.querySelector("[role=option]")?.textContent.includes(${JSON.stringify(fixture.head)})`);
    const option=await evaluate(`(()=>{
        const el=cur_frm.fields_dict.items.grid.grid_rows[0].on_grid_fields_dict.expense_head.awesomplete.ul.querySelector('[role=option]');
        const r=el.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};
    })()`);
    await click(option);
    await wait(`cur_frm.doc.items[0].expense_head === ${JSON.stringify(fixture.head)}`);
    const amountCell=await evaluate(`(()=>{
        const el=cur_frm.fields_dict.items.grid.grid_rows[0].on_grid_fields_dict.amount.$input[0];
        const r=el.getBoundingClientRect();el.focus();return {x:r.x+r.width/2,y:r.y+r.height/2};
    })()`);
    await click(amountCell);
    await call('Input.insertText',{text:'1000'});
    await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
    await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
    await wait('cur_frm.doc.items[0].amount == 1000 && cur_frm.doc.grand_total == 1050');
    assert.equal(await evaluate('!!frappe.ui.form.get_open_grid_form()'),false);
    console.log(JSON.stringify(await evaluate(`({titleLink:cur_frm.fields_dict.items.grid.grid_rows[0].on_grid_fields_dict.expense_head.is_title_link(),headValue:cur_frm.fields_dict.items.grid.grid_rows[0].on_grid_fields_dict.expense_head.$input.val(),cachedTitle:frappe.utils.get_link_title('Retail Expense Head',cur_frm.doc.items[0].expense_head)})`)));
    await wait(`cur_frm.fields_dict.items.grid.grid_rows[0].on_grid_fields_dict.expense_head.$input.val() === ${JSON.stringify(fixture.head_title)}`);
    console.log(JSON.stringify({headDisplay:fixture.head_title,storedHead:fixture.head,companyPrefixHidden:true}));
    console.log(JSON.stringify({inlineHeadSelection:true,inlineAmountEntry:true,rowFormOpened:false}));
    await evaluate(`(async()=>{
        const row=cur_frm.doc.items[0];
        await frappe.model.set_value(row.doctype,row.name,'tax_template',null);
    })()`);
    const inclusiveBox=await evaluate(`(()=>{
        const el=cur_frm.fields_dict.items.grid.grid_rows[0].on_grid_fields_dict.tax_inclusive.$input[0];
        const r=el.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};
    })()`);
    await click(inclusiveBox);
    await wait(`cur_frm.doc.items[0].tax_inclusive == 1 && cur_frm.doc.items[0].tax_template === ${JSON.stringify(fixture.real_tax_template)} && cur_frm.doc.tax_total == 47.62 && cur_frm.doc.grand_total == 1000`);
    assert.equal(await evaluate('$(".modal:visible").not(".retail-expense-modal").length'),0);
    console.log(JSON.stringify({checkboxDefaultsVAT:true,net:952.38,tax:47.62,total:1000}));
    await evaluate(`(async()=>{
        const row=cur_frm.doc.items[0];
        await frappe.model.set_value(row.doctype,row.name,'tax_inclusive',0);
    })()`);
    await wait('cur_frm.doc.tax_total == 50 && cur_frm.doc.grand_total == 1050');

    const taxCell=await evaluate(`(()=>{
        const el=cur_frm.fields_dict.items.grid.grid_rows[0].columns.tax_template[0];
        el.scrollIntoView({block:'center'});const r=el.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};
    })()`);
    await click(taxCell);
    await evaluate('cur_frm.fields_dict.items.grid.grid_rows[0].on_grid_fields_dict.tax_template.$input[0].select()');
    await call('Input.insertText',{text:fixture.real_tax_template});
    await wait(`cur_frm.fields_dict.items.grid.grid_rows[0].on_grid_fields_dict.tax_template.awesomplete.ul.querySelector('[role=option]')?.textContent.includes(${JSON.stringify(fixture.real_tax_template)})`);
    const taxOption=await evaluate(`(()=>{
        const el=cur_frm.fields_dict.items.grid.grid_rows[0].on_grid_fields_dict.tax_template.awesomplete.ul.querySelector('[role=option]');
        const r=el.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};
    })()`);
    await click(taxOption);
    await wait(`cur_frm.doc.items[0].tax_template === ${JSON.stringify(fixture.real_tax_template)} && cur_frm.doc.items[0].tax_rate == 5 && cur_frm.doc.items[0].tax_amount == 50`);
    assert.equal(await evaluate('$(".modal:visible").not(".retail-expense-modal").length'),0);
    console.log(JSON.stringify({selectedTaxCode:fixture.real_tax_template,tax:50,total:1050,errorDialog:false}));

    const state=await evaluate(`(async()=>{
        const fixture=${JSON.stringify(fixture)};
        await cur_frm.set_value('company',fixture.company);
        await cur_frm.set_value('cost_center',fixture.cost_center);
        await cur_frm.set_value('remarks',fixture.tag);
        const row=cur_frm.doc.items[0] || cur_frm.add_child('items');
        await frappe.model.set_value(row.doctype,row.name,'expense_head',fixture.head);
        await frappe.model.set_value(row.doctype,row.name,'tax_inclusive',1);
        await frappe.model.set_value(row.doctype,row.name,'amount',1050);
        for (const [mode,account,amount] of [[fixture.cash_mode,fixture.cash,400],[fixture.bank_mode,fixture.bank,650]]) {
            const payment=cur_frm.add_child('payments');
            await frappe.model.set_value(payment.doctype,payment.name,'mode_of_payment',mode);
            await frappe.model.set_value(payment.doctype,payment.name,'paid_from',account);
            await frappe.model.set_value(payment.doctype,payment.name,'reference_no','BROWSER-CHECK');
            await frappe.model.set_value(payment.doctype,payment.name,'reference_date',frappe.datetime.get_today());
            await frappe.model.set_value(payment.doctype,payment.name,'amount',amount);
        }
        cur_frm.refresh_fields();
        await cur_frm.save();
        return {name:cur_frm.doc.name,net:cur_frm.doc.net_total,tax:cur_frm.doc.tax_total,total:cur_frm.doc.grand_total,
            paid:cur_frm.doc.total_paid,outstanding:cur_frm.doc.outstanding,payments:cur_frm.doc.payments.length,
            code:cur_frm.doc.items[0].tax_template,docstatus:cur_frm.doc.docstatus,
            expensesMenu:frappe.boot.retail_sidebar_routes.Expenses,
            columns:cur_frm.fields_dict.items.grid.docfields.filter(f=>f.in_list_view).map(f=>f.fieldname)};
    })()`);
    assert.equal(state.net,1000);assert.equal(state.tax,50);assert.equal(state.total,1050);
    assert.equal(state.paid,1050);assert.equal(state.outstanding,0);assert.equal(state.payments,2);
    assert.ok(state.code);assert.equal(state.docstatus,0);
    assert.deepEqual(state.expensesMenu,['List','Retail Expense Entry']);
    assert.ok(state.columns.includes('tax_template'));
    const menus=await evaluate('frappe.boot.allowed_workspaces.filter(r=>["Expenses","Expense Heads"].includes(r.name)).map(r=>r.name).sort()');
    assert.deepEqual(menus,['Expenses']);
    const formState=await evaluate(`({breadcrumbs:document.querySelector('#navbar-breadcrumbs').innerText,
        newHead:!!cur_frm.custom_buttons[__('New Expense Head')]})`);
    assert.ok(formState.breadcrumbs.includes('Accounts'));
    assert.ok(!formState.breadcrumbs.includes('Retail Expense Entry'));
    assert.ok(formState.newHead);
    const defaultHeads=await evaluate(`frappe.db.get_list('Retail Expense Head',{filters:{company:cur_frm.doc.company,disabled:0},fields:['expense_head'],limit:100}).then(rows=>rows.map(r=>r.expense_head))`);
    for (const head of ['Stationery','Rent','Fuel','Cleaning','Travel','Utilities','Telephone & Internet','Repairs & Maintenance','General Expenses']) assert.ok(defaultHeads.includes(head),head);
    console.log(JSON.stringify({list:{title:listState.title,heading:listState.heading,primary:listState.primary,breadcrumbs:listState.breadcrumbs,menus:listState.menus},formState,defaultHeads}));
    await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:true}).then(r=>fs.writeFileSync('/tmp/retail-expense-entry.png',Buffer.from(r.data,'base64')));
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({state,errors,failedRequests,screenshot:'/tmp/retail-expense-entry.png'}));
})().catch(error=>{console.error(error);process.exitCode=1}).finally(async()=>{
    socket?.close();
    const exited=new Promise(resolve=>chrome.once('exit',resolve));chrome.kill('SIGTERM');await exited;
    await fs.promises.rm(profile,{recursive:true,force:true,maxRetries:10,retryDelay:200});
});
