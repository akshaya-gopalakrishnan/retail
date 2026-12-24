"""Retail-only bounded snapshot-artifact reader candidate. No registration, hooks or live freshness claim.

Only the recorded unrestricted Administrator can benchmark this frozen artifact.
Other principals require the existing native reader; no partial permission set.
"""
from capture import connection,query
from guard import ROOT,verify
from scale_projection import CONTROL
from compact_scale_projection import INVOICE_FIELDS
import reporting,json,time,math,argparse,uuid
from retail_profit_page_keys import page_keys

def read(scope,filters,page_length=20,after=None):
    import frappe
    if frappe.session.user!='Administrator':frappe.throw('Snapshot benchmark requires its recorded unrestricted principal',frappe.PermissionError)
    reporting.authorize_report('POS Invoice Profit')
    if any(k not in ('company','from_date','to_date','pos_invoice') and v not in (None,'') for k,v in filters.items()):raise RuntimeError('Unsupported snapshot filter; use native report')
    if filters.get('company')!='Performance Synthetic':raise RuntimeError('Company outside snapshot')
    lo=str(filters.get('from_date') or '2026-01-01');hi=str(filters.get('to_date') or '2026-12-31')
    assert '2026-01-01'<=lo<=hi<='2026-12-31'
    assert 1<=page_length<=500
    db=connection(True,'phase5_scale')
    try:
        stored=query(db,f'SELECT * FROM {CONTROL}.scope WHERE name=%s',scope)
        assert len(stored)==1
        stored=stored[0];identity=json.loads(stored['source_identity'])
        assert stored['source_type']=='POS Invoice' and stored['principal']==frappe.session.user
        assert stored['state']=='BuiltUncertified' and stored['actual_lines']==stored['target_lines']
        if filters.get('pos_invoice')!=['<=',stored['after_name']]:
            raise RuntimeError('An explicit native invoice tier filter is required; never serve a partial tier as an unfiltered source report')
        import retail,hashlib
        from retail.retail_app.report import profitability as calculator
        assert retail.__file__==identity.get('runtime_retail_package'),'Unverified runtime package identity'
        assert calculator.__file__==identity.get('runtime_calculator'),'Unverified calculator identity'
        assert hashlib.sha256(open(calculator.__file__,'rb').read()).hexdigest()==identity.get('runtime_calculator_sha256'),'Calculator source changed'
        actual=frappe.db.sql('SELECT DATABASE() database_name,@@socket socket,@@server_id server_id',as_dict=True)[0]
        assert all(actual[k]==identity[k] for k in actual),'Snapshot source identity mismatch'
        progress=query(db,f'SELECT * FROM {CONTROL}.compact_progress WHERE scope=%s',scope)
        assert len(progress)==1 and progress[0]['state']=='BuiltUncertified' and progress[0]['lines']==stored['actual_lines']
        args=[scope,lo,hi];where='scope=%s AND posting_date BETWEEN %s AND %s'
        if after:
            assert after['scope']==scope and after['snapshot']==identity['snapshot_uuid'] and after['dates']==[lo,hi]
            where+=' AND (posting_date<%s OR (posting_date=%s AND invoice>%s))'
            args.extend([after['posting_date'],after['posting_date'],after['invoice']])
        keys=page_keys(query,db,scope,lo,hi,page_length,after)
        visible=keys[:page_length];names=tuple(r['invoice'] for r in visible)
        payloads=query(db,f'SELECT * FROM {CONTROL}.compact_invoice WHERE scope=%s AND invoice IN %s',(scope,names)) if names else []
        hydrated={}
        for record in payloads:
            row=json.loads(record['display'])
            row.update({k:None if record[k] is None else float(record[k]) for i,k in enumerate(INVOICE_FIELDS) if record['presence']&(1<<i)})
            row['total_sales']=None if row.get('net_sales') is None or row.get('vat') is None else row['net_sales']+row['vat']
            hydrated[record['invoice']]=row
        sums=','.join('IF(COUNT(`'+k+'`)=COUNT(*),SUM(`'+k+'`),NULL) AS `'+k+'`' for k in INVOICE_FIELDS)
        totals=query(db,f'SELECT COALESCE(SUM(invoices),0) invoices,'+sums+f' FROM {CONTROL}.compact_daily WHERE scope=%s AND posting_date BETWEEN %s AND %s',(scope,lo,hi))[0]
        statuses=query(db,f'SELECT DISTINCT source_status FROM {CONTROL}.compact_status WHERE scope=%s AND posting_date BETWEEN %s AND %s',(scope,lo,hi))
        from retail.retail_app.report.profitability import profit_values,combined_source_status,profitability_columns
        summary={k:None if totals[k] is None else float(totals[k]) for k in INVOICE_FIELDS}
        summary.update(is_total_row=1,pos_invoice=frappe._('Total'),source_status=combined_source_status(statuses))
        summary['gross_profit'],summary['profit_percent']=profit_values(summary['net_sales'],summary['cost_amount'])
        summary['total_sales']=None if summary['net_sales'] is None or summary['vat'] is None else summary['net_sales']+summary['vat']
        from retail.retail_app.report.pos_invoice_profit.pos_invoice_profit import get_columns
        from retail.transaction_identity import append_columns,columns as identity_columns
        body=[hydrated[r['invoice']] for r in visible]
        columns=get_columns()
        if any('retail_packing_breakdown' in row for row in body):columns=append_columns(columns,identity_columns(grouped=True))
        columns=profitability_columns(columns)
        columns.insert(next(i for i,c in enumerate(columns) if c['fieldname']=='gross_sales'),dict(label=frappe._('Total Sales'),fieldname='total_sales',fieldtype='Currency',width=145))
        token=None
        if len(keys)>page_length:
            token=dict(scope=scope,snapshot=identity['snapshot_uuid'],dates=[lo,hi],invoice=visible[-1]['invoice'],posting_date=str(visible[-1]['posting_date']))
        return dict(columns=columns,result=body+([summary] if totals['invoices'] else []),summary=summary,
            next_token=token,count=totals['invoices'],source_identity=identity,reader_enabled=False,snapshot_only=True)
    finally:db.close()
