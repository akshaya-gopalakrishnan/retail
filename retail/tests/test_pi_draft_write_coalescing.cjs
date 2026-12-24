const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../public/js/local_draft_recovery.js'),'utf8');
function harness(doctype='Purchase Invoice') {
 const timers=[],writes=[];
 const frm={doctype,doc:{doctype,name:'new-test',items:[{item_code:'ITEM',qty:1,rate:12.5,__temporary:true}]},is_dirty:()=>true};
 const context=vm.createContext({setTimeout:fn=>(timers.push(fn),timers.length),shouldTrack:()=>true,getFormSubPath:()=>'',scheduleDraftSave:()=>{},hasChangedFromCleanBaseline:()=>true,getDraftKey:()=> 'key',getChildRowCount:doc=>doc.items.length,isCriticalDoctype:()=>true,MAX_SMALL_FORM_ROWS:100,MAX_FULL_DOC_ROWS:2000,MAX_DRAFT_BYTES:10000000,Blob,console,isLocalDoc:()=>true,hasRecoverableLocalDraftContent:()=>true,getExpiryMs:()=>100000,getDocName:()=>frm.doc.name,getBrowserSessionId:()=> 'test',getEmergencyDraftKey:key=>key,frappe:{session:{user:'test'}},localStorage:{setItem:(key,value)=>writes.push(JSON.parse(value))}});
 vm.runInContext('let dirty_form_state;'+source.slice(source.indexOf('\tfunction handleTrackedFormDirty('),source.indexOf('\n\tfunction clearDirtyFormState('))+source.slice(source.indexOf('\tfunction saveEmergencyDraft('),source.indexOf('\n\tfunction getEmergencyDraft('))+source.slice(source.indexOf('\tfunction serializeDoc('),source.indexOf('\n\tfunction updateCleanBaseline(')),context);
 return {frm,timers,writes,context};
}
test('PI dirty bursts persist the latest full document once without temporary fields',()=>{
 const h=harness();for(let qty=1;qty<=40;qty++){h.frm.doc.items[0].qty=qty;h.context.handleTrackedFormDirty(h.frm);}
 assert.equal(h.timers.length,1);assert.equal(h.writes.length,0);h.timers.shift()();
 assert.equal(h.writes.length,1);assert.equal(h.writes[0].doc.items[0].qty,40);assert.equal(h.writes[0].doc.items[0].rate,12.5);assert(!('__temporary' in h.writes[0].doc.items[0]));
 h.context.handleTrackedFormDirty(h.frm);assert.equal(h.timers.length,1);
});
test('page lifecycle emergency flush remains immediate and includes newest values',()=>{
 const h=harness();h.context.handleTrackedFormDirty(h.frm);h.frm.doc.items[0].qty=99;h.context.saveEmergencyDraft(h.frm);assert.equal(h.writes[0].doc.items[0].qty,99);
});
test('discarded and successfully saved invoices cannot be resurrected by pending callback',()=>{
 for(const reason of ['discard','saved']){const h=harness();h.context.handleTrackedFormDirty(h.frm);if(reason==='discard')h.frm.__retail_local_draft_discarded=true;else h.frm.is_dirty=()=>false;h.timers.shift()();assert.equal(h.writes.length,0);}
});
test('other document types retain synchronous emergency persistence',()=>{
 const h=harness('Purchase Receipt');h.context.handleTrackedFormDirty(h.frm);assert.equal(h.timers.length,0);assert.equal(h.writes.length,1);
});
