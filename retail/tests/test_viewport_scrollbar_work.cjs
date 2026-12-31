const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
function fixture(){
 const frames=[],sources=[],bars=[],events={};let scans=0,mutation;
 const element=()=>({style:{},scrollLeft:0,hidden:false,listeners:{},setAttribute(){},addEventListener(k,fn){this.listeners[k]=fn;},removeEventListener(k){delete this.listeners[k];},appendChild(child){return child;},remove(){this.removed=true;},closest(){return null;},matches(){return !!this.isSource;},querySelector(){return null;},nodeType:1});
 const body={appendChild(bar){bars.push(bar);}};
 const document={body,createElement(){const e=element();e.closest=()=>e.className==='retail-viewport-scrollbar'?e:null;return e;},querySelectorAll(){scans++;return sources.filter(s=>s.isSource&&s.isConnected);}};
 const context={document,innerWidth:1200,innerHeight:600,getComputedStyle:()=>({overflowX:'auto',overflowY:'visible',direction:'ltr'}),requestAnimationFrame(fn){frames.push(fn);},window:{addEventListener(k,fn){events[k]=fn;}},MutationObserver:class{constructor(fn){mutation=fn;}observe(){}},ResizeObserver:class{observe(){}disconnect(){this.disconnected=true;}}};
 function source(visible=true){const e=Object.assign(element(),{isSource:true,isConnected:true,parentElement:body,clientLeft:0,clientWidth:400,scrollWidth:1000,getClientRects:()=>visible?[{}]:[],getBoundingClientRect:()=>({left:10,right:410,top:30,bottom:900})});sources.push(e);return e;}
 const first=source();vm.runInNewContext(fs.readFileSync(__dirname+'/../public/js/utils/viewport_scrollbar.js','utf8'),context);
 const flush=()=>{while(frames.length)frames.shift()();};flush();
 return {first,bars,source,events,flush,mutate(records){mutation(records);flush();},get scans(){return scans;}};
}
test('scroll frames reuse discovered tables and retain exact viewport geometry',()=>{
 const h=fixture();assert.equal(h.scans,1);
 for(let n=0;n<60;n++){h.events.scroll();h.flush();}
 assert.equal(h.scans,1);assert.equal(h.bars[0].style.left,'10px');assert.equal(h.bars[0].style.top,'582px');assert.equal(h.bars[0].style.width,'400px');assert.equal(h.bars[0].hidden,false);
});
test('newly mounted tables are discovered without rescanning on ordinary style changes',()=>{
 const h=fixture(),next=h.source();h.mutate([{type:'childList',target:h.first,addedNodes:[next]}]);assert.equal(h.scans,2);assert.equal(h.bars.length,2);
 h.mutate([{type:'attributes',attributeName:'style',target:h.first}]);assert.equal(h.scans,2);
});
test('late source classes are discovered and detached tables are cleaned up',()=>{
 const h=fixture(),next=h.source();h.mutate([{type:'attributes',attributeName:'class',target:next}]);assert.equal(h.bars.length,2);
 next.isConnected=false;h.events.scroll();h.flush();assert.equal(h.bars[1].removed,true);assert.equal(next.listeners.scroll,undefined);
});
test('hidden cached tables are not measured and both scroll directions still synchronize',()=>{
 const h=fixture(),hidden=h.source(false);hidden.getBoundingClientRect=()=>{throw Error('Hidden grid must not be measured');};
 h.mutate([{type:'childList',target:h.first,addedNodes:[hidden]}]);assert.equal(h.bars[1].hidden,true);
 h.first.scrollLeft=175;h.first.listeners.scroll();assert.equal(h.bars[0].scrollLeft,175);
 h.bars[0].scrollLeft=250;h.bars[0].listeners.scroll();assert.equal(h.first.scrollLeft,250);
});
test('the scrollbar own DOM mutations do not schedule another update',()=>{
 const h=fixture();h.mutate([{type:'attributes',attributeName:'style',target:h.bars[0]}]);assert.equal(h.scans,1);
});
