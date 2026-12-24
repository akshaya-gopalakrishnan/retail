"""Retail-only durable snapshot reducers. No native function replacement.

Calculator point parity is not application-dashboard or live freshness acceptance.
Retains the existing compact artifacts and atomic reducer checkpoints.
"""
from guard import ROOT, verify
from capture import connection, query
from scale_projection import CONTROL
from compact_scale_projection import FIELDS, INVOICE_FIELDS, unpack
import reporting, json, time, uuid, argparse, hashlib

def build(scope):
    verify(); db=connection(True,'phase5_scale'); f=None; start=time.monotonic()
    try:
        assert query(db,'SELECT GET_LOCK(%s,0) owned','scale_dashboard:'+scope)[0]['owned']==1
        source=query(db,f'SELECT * FROM {CONTROL}.scope WHERE name=%s',scope)[0]
        compact=query(db,f'SELECT * FROM {CONTROL}.compact_progress WHERE scope=%s',scope)[0]
        assert source['state']==compact['state']=='BuiltUncertified'
        assert source['actual_lines']==source['target_lines']==compact['lines']
        f=reporting.connect(scratch=True)
        from retail.retail_app.report.profitability import profitability_total
        numeric=','.join('`'+k+'` DECIMAL(65,30)' for k in INVOICE_FIELDS)
        query(db,f'''CREATE TABLE IF NOT EXISTS {CONTROL}.dashboard_invoice (
          scope CHAR(32),invoice VARCHAR(140),posting_date DATE NOT NULL,is_return TINYINT NOT NULL,
          {numeric},PRIMARY KEY(scope,invoice)) ENGINE=InnoDB''')
        query(db,f'''CREATE TABLE IF NOT EXISTS {CONTROL}.dashboard_status (
          scope CHAR(32),posting_date DATE,digest CHAR(64),status LONGTEXT NOT NULL,
          PRIMARY KEY(scope,posting_date,digest)) ENGINE=InnoDB''')
        query(db,f'''CREATE TABLE IF NOT EXISTS {CONTROL}.dashboard_progress (
          scope CHAR(32) PRIMARY KEY,after_name VARCHAR(140) NOT NULL DEFAULT '',
          invoices BIGINT NOT NULL DEFAULT 0,`lines` BIGINT NOT NULL DEFAULT 0,
          seconds DOUBLE NOT NULL DEFAULT 0,state VARCHAR(24) NOT NULL,
          source_identity LONGTEXT NOT NULL) ENGINE=InnoDB''')
        identity=source['source_identity']
        query(db,f'''INSERT IGNORE INTO {CONTROL}.dashboard_progress(scope,state,source_identity)
          VALUES (%s,'Building',%s)''',(scope,identity))
        prior=query(db,f'SELECT * FROM {CONTROL}.dashboard_progress WHERE scope=%s',scope)[0]
        after=prior['after_name'];invoices=prior['invoices'];lines=prior['lines']
        assert invoices<=source['invoices'] and lines<=source['actual_lines']
        query(db,f"UPDATE {CONTROL}.dashboard_progress SET state='Building' WHERE scope=%s",scope)
        fields=','.join('`'+k+'`' for k in FIELDS)
        while True:
            parents=query(db,f'''SELECT invoice,posting_date,shared_line_display FROM {CONTROL}.compact_invoice
              WHERE scope=%s AND invoice>%s ORDER BY invoice LIMIT 100''',(scope,after))
            if not parents:break
            names=tuple(p['invoice'] for p in parents)
            stored=query(db,f'''SELECT invoice,presence,display,{fields} FROM {CONTROL}.compact_line
              WHERE scope=%s AND invoice IN %s ORDER BY invoice,line_no''',(scope,names))
            grouped={name:[] for name in names}
            for row in stored:grouped[row['invoice']].append((row['presence'],row['display'],*(row[k] for k in FIELDS)))
            values=[];statuses=[];count=0
            for parent in parents:
                rows=[f._dict(r) for r in unpack(json.loads(parent['shared_line_display']),grouped[parent['invoice']])]
                assert rows and len({r.invoice_no for r in rows})==1
                assert len({r.is_return for r in rows})==1
                total=profitability_total(rows,'label')
                values.append((scope,parent['invoice'],parent['posting_date'],bool(rows[0].is_return),*(total.get(k) for k in INVOICE_FIELDS)))
                for status in {r.source_status for r in rows if r.source_status!='Recorded / Posted'}:
                    statuses.append((scope,parent['posting_date'],hashlib.sha256(status.encode()).hexdigest(),status))
                count+=len(rows)
            db.begin()
            with db.cursor() as cursor:
                cursor.executemany(f'INSERT INTO {CONTROL}.dashboard_invoice VALUES ('+','.join(['%s']*(4+len(INVOICE_FIELDS)))+')',values)
                if statuses:cursor.executemany(f'INSERT IGNORE INTO {CONTROL}.dashboard_status VALUES (%s,%s,%s,%s)',statuses)
            after=parents[-1]['invoice'];invoices+=len(parents);lines+=count
            query(db,f'''UPDATE {CONTROL}.dashboard_progress SET after_name=%s,invoices=%s,`lines`=%s,
              seconds=%s WHERE scope=%s''',(after,invoices,lines,prior['seconds']+time.monotonic()-start,scope))
            db.commit()
            if invoices%10000==0:print(dict(scope=scope,invoices=invoices,lines=lines),flush=True)
        assert invoices==source['invoices'] and lines==source['actual_lines']
        query(db,f'''CREATE TABLE IF NOT EXISTS {CONTROL}.dashboard_daily (
          scope CHAR(32),posting_date DATE,invoice_count BIGINT NOT NULL,{numeric},
          PRIMARY KEY(scope,posting_date)) ENGINE=InnoDB''')
        sums=','.join('IF(COUNT(`'+k+'`)=COUNT(*),SUM(`'+k+'`),NULL)' for k in INVOICE_FIELDS)
        db.begin()
        query(db,f'DELETE FROM {CONTROL}.dashboard_daily WHERE scope=%s',scope)
        query(db,f'''INSERT INTO {CONTROL}.dashboard_daily SELECT scope,posting_date,SUM(is_return=0),{sums}
          FROM {CONTROL}.dashboard_invoice WHERE scope=%s GROUP BY scope,posting_date''',scope)
        query(db,f'''UPDATE {CONTROL}.dashboard_progress SET state='BuiltUncertified',source_identity=%s
          WHERE scope=%s''',(identity,scope));db.commit()
        # Validate the newly implemented reducer before the next larger tier.
        # This is a bounded native endpoint point-control, not a full-source replay.
        from scale_dashboard_reader import read
        from validate_helpers import normalize
        from retail.retail_app import retail_dashboard as dashboard
        names=[r['invoice'] for r in query(db,f'SELECT invoice FROM {CONTROL}.dashboard_invoice WHERE scope=%s ORDER BY invoice LIMIT 20',scope)]
        prefix='P5_SCALE_POS_' if source['source_type']=='POS Invoice' else 'P5_SCALE_SI_'
        names=sorted(set(names+[prefix+str(n) for n in (1,10,17)]))
        filters=dict(company='Performance Synthetic',from_date='2026-01-01',to_date='2026-12-31')
        # Use the calculator's supported explicit invoice filter. Never replace
        # frappe.get_list or any other native function, even inside this probe.
        from retail.retail_app.report.profitability import profitability_rows
        selected_filters = dict(filters)
        selected_filters['pos_invoice' if source['source_type'] == 'POS Invoice' else 'sales_invoice'] = ['in', names]
        rows = profitability_rows(selected_filters, source['source_type'], dashboard=True)
        native = profitability_total(rows, 'label')
        native.invoice_count = len({r.invoice_no for r in rows if not r.is_return})
        native.return_amount = native.get('sales_returns', 0)
        native.source_status = '; '.join(sorted({r.source_status for r in rows if r.source_status != 'Recorded / Posted'})) or 'Recorded / Posted'
        assert normalize(native)==normalize(read(scope,**filters,names=names)),('Native calculator point control failed',scope)
        result=dict(scope=scope,lines=lines,invoices=invoices,seconds=prior['seconds']+time.monotonic()-start,
                    source_identity=json.loads(identity),native_line_reducer=True,reader_enabled=False,
                    native_calculator_point_invoices=len(names),native_calculator_point_parity=True,
                    actual_dashboard_dispatcher_tested=False,native_function_replacement=False)
        path=ROOT/'phase5/evidence'/('retail-only-scale-dashboard-built-'+scope+'-'+str(lines)+'-'+uuid.uuid4().hex+'.json')
        path.write_text(json.dumps(result,indent=2,default=str));print(json.dumps(result,default=str),flush=True)
    except BaseException:
        db.rollback()
        if 'prior' in locals():
            query(db,f"UPDATE {CONTROL}.dashboard_progress SET state='Failed' WHERE scope=%s",scope)
        raise
    finally:
        if f:f.db.rollback();f.destroy()
        db.close()

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('scope');build(p.parse_args().scope)
