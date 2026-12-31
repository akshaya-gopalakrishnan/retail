const fs=require('node:fs'), vm=require('node:vm'), assert=require('node:assert/strict');
(async()=>{
 for(const [slug,title] of [['accounts_payable','Accounts Payable'],['general_ledger','General Ledger'],['accounts_payable_summary','Accounts Payable Summary']]) {
  let requested;
  class Dialog {
   constructor(options){Object.assign(this,options);this.values=Object.fromEntries(options.fields.map(f=>[f.fieldname,f.default]));}
   async set_value(field,value){this.values[field]=value;}
   show(){} hide(){} get_value(field){return this.values[field];}
  }
  const context=vm.createContext({TextEncoder,Uint8Array,btoa:s=>Buffer.from(s,'binary').toString('base64'),__:s=>s,locals:{},
   frappe:{query_reports:{[title]:{}},db:{get_value:async()=>({message:{}}),get_list:async()=>[]},
    model:{can_write:()=>false},defaults:{get_default:()=>''},ui:{Dialog},
    xcall:async(method,args)=>{requested=args;return {html:'<p>Layout</p>',css:''};}},
  });
  const nativePrint=()=> 'native print';
  const report={report_name:title,data:[{voucher_no:'PI-1'}],report_doc:{},
   get_filter_value:()=>'',get_visible_columns:()=>[],get_menu_items:()=>[{label:'Print',action:nativePrint},{label:'PDF',action:nativePrint},{label:'Export',action:nativePrint}],
   get_custom_format:()=>'',get_print_template:()=>'',page:{clear_menu(){}},set_menu_items(){},
  };
  vm.runInContext(fs.readFileSync(`apps/retail/retail/core_compat/${slug}_print.js`,'utf8'),context);
  const onload=context.frappe.query_reports[title].onload;
  await onload(report);
  for(let revisit=0;revisit<2;revisit++){
   const menus=report.get_menu_items();
   for(const label of ['Print','PDF']) { const dialog=await menus.find(item=>item.label===label).action(); assert.equal(dialog.get_value('print_format'),title+' - A4'); assert.equal(dialog.get_value('include_filters'),0); }
   assert.equal(menus.find(item=>item.label==='Export').action,nativePrint);
   report.report_name='Other report';assert.equal(report.get_menu_items()[0].action,nativePrint);
   report.report_name=title;await onload(report);
  }
  const settings={};await report.get_custom_format(settings);assert.equal(settings.print_format,title+' - A4');assert.equal(requested.format_name,title+' - A4');
  await report.get_custom_format({print_format:'My chosen layout'});assert.equal(requested.format_name,'My chosen layout');
  console.log(title+': default Print/PDF, rebuilt menus, report revisit, direct printing and explicit format selection passed');
 }
})().catch(error=>{console.error(error);process.exitCode=1});
