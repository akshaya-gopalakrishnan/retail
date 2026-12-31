const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync(__dirname+'/../public/js/forms/purchase_invoice_item_panel.js','utf8');
const methods=source.slice(source.indexOf('\t\tsalesPreparationTarget('),source.indexOf('\n\n\t\tprepareSalesVat('));
function fixture(){
 const requests=[];let response=async()=>({message:{item_code:'ITEM',details:{price_list_rate:7}}});
 const frm={doc:{doctype:'Sales Invoice',customer:'C1',company:'CO',items:[]}};
 const context=vm.createContext({JSON,Error,flt:x=>Number(x)||0,__:s=>s,frappe:{call(args){requests.push(args);return response(args);},throw(s){throw Error(s);}},window:{retail:{purchaseLine:{lineMatch:()=>null}}}});
 const Panel=vm.runInContext('(class {quantitySign(){return this.frm.doc.is_return ? -1 : 1;}'+methods+'})',context);
 const panel=Object.assign(new Panel(),{frm,generation:0,status:{text(){}},draft:{row:{item_code:'ITEM',uom:'Nos',qty:1,rate:7},childName:'preview',message:{item_code:'ITEM',details:{price_list_rate:7}}}});
 return {panel,requests,context,setResponse(fn){response=fn;}};
}
test('unchanged preview commits its prepared result with no new item request',async()=>{
 const h=fixture();h.panel.rememberSalesPreview();const message=await h.panel.resolveSalesPreparation(h.panel.draft);
 assert.equal(message,h.panel.draft.message);assert.equal(h.requests.length,0);
});
for(const rate of [0,17])test(`manual rate ${rate} and discounts do not reload prepared defaults`,async()=>{
 const h=fixture();h.panel.rememberSalesPreview();h.panel.draft.row.rate=rate;h.panel.draft.row.discount_percentage=10;
 assert.equal(await h.panel.resolveSalesPreparation(h.panel.draft),h.panel.draft.message);assert.equal(h.requests.length,0);
});
test('quantity preparation is shared in flight and reused after it finishes',async()=>{
 const h=fixture();h.panel.rememberSalesPreview();h.panel.draft.row.qty=5;
 let finish;h.setResponse(()=>new Promise(resolve=>{finish=resolve;}));
 h.panel.prefetchSalesDraft();const pending=h.panel.resolveSalesPreparation(h.panel.draft);
 assert.equal(h.requests.length,1);assert.equal(h.requests[0].args.qty,5);
 const message={item_code:'ITEM',details:{price_list_rate:6}};finish({message});
 assert.equal(await pending,message);assert.equal(await h.panel.resolveSalesPreparation(h.panel.draft),message);assert.equal(h.requests.length,1);
});
for(const [field,value] of [['customer','C2'],['set_warehouse','OTHER'],['selling_price_list','NEW'],['conversion_rate',2],['custom_rule_condition','changed']])test(`${field} change refreshes pricing`,async()=>{
 const h=fixture();h.panel.rememberSalesPreview();h.panel.frm.doc[field]=value;
 await h.panel.resolveSalesPreparation(h.panel.draft);assert.equal(h.requests.length,1);
});
test('row quantity changes in the table invalidate the prepared result',async()=>{
 const h=fixture();h.panel.rememberSalesPreview();h.panel.frm.doc.items.push({name:'other',item_code:'OTHER',qty:2});
 await h.panel.resolveSalesPreparation(h.panel.draft);assert.equal(h.requests.length,1);
});
test('native dirty flags do not invalidate a staged business result',async()=>{
 const h=fixture();h.panel.rememberSalesPreview();h.panel.frm.doc.__unsaved=1;
 await h.panel.resolveSalesPreparation(h.panel.draft);assert.equal(h.requests.length,0);
});
test('a repeated table item prepares against its merged total quantity',async()=>{
 const h=fixture();h.panel.frm.doc.items=[{name:'existing',item_code:'ITEM',qty:4}];
 h.context.window.retail.purchaseLine.lineMatch=()=>h.panel.frm.doc.items[0];
 h.panel.rememberSalesPreview();await h.panel.resolveSalesPreparation(h.panel.draft);
 assert.equal(h.requests.length,1);assert.equal(h.requests[0].args.qty,5);assert.equal(h.requests[0].args.child_name,'existing');
});
test('failed preparation never falls back to stale defaults and is retryable',async()=>{
 const h=fixture();h.panel.rememberSalesPreview();h.panel.draft.row.qty=3;
 h.setResponse(async()=>{throw Error('permission denied');});
 await assert.rejects(h.panel.resolveSalesPreparation(h.panel.draft),/permission denied/);
 assert.equal(h.panel.draft.salesPreparation,undefined);
 h.setResponse(async()=>({message:{item_code:'ITEM',details:{}}}));await h.panel.resolveSalesPreparation(h.panel.draft);assert.equal(h.requests.length,2);
});
test('late results after a business-context change or Clear are rejected',async()=>{
 for(const clear of [false,true]){
  const h=fixture();h.panel.draft.row.qty=2;let finish;h.setResponse(()=>new Promise(resolve=>{finish=resolve;}));
  const pending=h.panel.resolveSalesPreparation(h.panel.draft);
  if(clear){h.panel.generation++;h.panel.draft=null;}else h.panel.frm.doc.customer='C2';
  finish({message:{item_code:'ITEM'}});await assert.rejects(pending,/settings changed/);
 }
});

const pricing=source.slice(source.indexOf('\t\tasync applySalesPricing('),source.indexOf('\n\t\tasync flushFocused('));
function pricingFixture(discount=false){
 let recalculations=0;
 const rate=discount?33.3:37;
 const row={doctype:'Sales Invoice Item',name:'row',rate,price_list_rate:10,margin_type:'Amount',margin_rate_or_amount:rate-10,rate_with_margin:rate,base_rate_with_margin:rate,discount_amount:0,discount_percentage:0};
 const context=vm.createContext({flt:x=>Number(x)||0,__:x=>x,frappe:{model:{set_value:async()=>{}}}});
 const Panel=vm.runInContext('(class {'+pricing+'})',context);
 const panel=Object.assign(new Panel(),{frm:{doc:{conversion_rate:1},cscript:{calculate_taxes_and_totals:async()=>{recalculations++;}}},ready:async()=>{}});
 const preview={row:{rate},salesBase:37,salesPriceInput:{field:'rate',value:37}};
 if(discount)preview.salesDiscountInput={field:'discount_percentage',value:10};
 return {panel,row,preview,get recalculations(){return recalculations;}};
}
test('an already calculated manual rate does not calculate identical margins twice',async()=>{
 const h=pricingFixture();await h.panel.applySalesPricing(h.row,h.preview);assert.equal(h.recalculations,0);assert.equal(h.row.rate,37);
});
test('entered discount margins still trigger the required native recalculation',async()=>{
 const h=pricingFixture(true);await h.panel.applySalesPricing(h.row,h.preview);assert.equal(h.recalculations,1);assert.equal(h.row.margin_rate_or_amount,27);assert.equal(h.row.discount_percentage,10);assert.equal(h.row.discount_amount,3.7);
});

test('return preview reuses signed pricing and merges repeated quantities negatively',async()=>{
 const h=fixture();h.panel.frm.doc.is_return=1;h.panel.draft.row.qty=-1;
 h.panel.rememberSalesPreview();assert.equal(await h.panel.resolveSalesPreparation(h.panel.draft),h.panel.draft.message);
 assert.equal(h.requests.length,0);
 h.panel.frm.doc.items=[{name:'existing',item_code:'ITEM',qty:-3}];
 h.context.window.retail.purchaseLine.lineMatch=()=>h.panel.frm.doc.items[0];
 await h.panel.resolveSalesPreparation(h.panel.draft);
 assert.equal(h.requests[0].args.qty,-4);
});
test('switching to return mode invalidates normal prepared pricing',async()=>{
 const h=fixture();h.panel.rememberSalesPreview();h.panel.frm.doc.is_return=1;h.panel.draft.row.qty=-2;
 await h.panel.resolveSalesPreparation(h.panel.draft);assert.equal(h.requests[0].args.qty,-2);
});
