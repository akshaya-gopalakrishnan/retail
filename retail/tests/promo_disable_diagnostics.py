"""Rollback-only diagnostic for a Promo Price save."""
import cProfile
import io
import pstats
from time import perf_counter
import frappe


def profile(name='promo to whole bill -1'):
    print('database_activity', frappe.db.sql("SELECT COMMAND, TIME, STATE FROM information_schema.PROCESSLIST WHERE DB=DATABASE() AND ID<>CONNECTION_ID()", as_dict=True))
    frappe.db.sql('SET SESSION innodb_lock_wait_timeout=3')
    doc = frappe.get_doc('Promo Price', name)
    print('record', dict(name=doc.name, disabled=doc.disabled, rows=len(doc.products), links=len(doc.linked_schemes)))
    before = {dt: frappe.db.count(dt) for dt in ('Promotional Scheme', 'Pricing Rule')}
    profiler = cProfile.Profile()
    started = perf_counter()
    try:
        doc.disabled = 0 if doc.disabled else 1
        profiler.enable()
        doc.save()
        profiler.disable()
        print('save_seconds', round(perf_counter() - started, 4))
        print('created', {dt: frappe.db.count(dt) - count for dt, count in before.items()})
        out = io.StringIO()
        pstats.Stats(profiler, stream=out).sort_stats('cumulative').print_stats(16)
        print(out.getvalue())
    finally:
        profiler.disable()
        frappe.db.rollback()
        print('rolled_back', True)


def verify_toggle(name='promo to whole bill -1'):
    original = frappe.get_doc('Promo Price', name)
    schemes = [link.promotional_scheme for link in original.linked_schemes]
    fields = ['name', 'promotional_scheme', 'condition', 'rate', 'discount_percentage',
              'valid_from', 'valid_upto', 'priority', 'warehouse']
    snapshot = frappe.get_all('Pricing Rule', filters={'promotional_scheme': ['in', schemes]},
                             fields=fields, order_by='name')
    counts = {dt: frappe.db.count(dt) for dt in ('Promotional Scheme', 'Pricing Rule')}
    try:
        for disabled in (1, 0):
            doc = frappe.get_doc('Promo Price', name)
            doc.disabled = disabled
            start = perf_counter()
            doc.save()
            elapsed = perf_counter() - start
            assert [link.promotional_scheme for link in doc.linked_schemes] == schemes
            rules = frappe.get_all('Pricing Rule', filters={'promotional_scheme': ['in', schemes]},
                                   fields=[*fields, 'disable'], order_by='name')
            assert all(rule.pop('disable') == disabled for rule in rules)
            assert rules == snapshot, (rules, snapshot)
            for scheme_name in schemes:
                scheme = frappe.get_doc('Promotional Scheme', scheme_name)
                assert scheme.disable == disabled
                assert all(slab.disable == disabled for slab in scheme.price_discount_slabs)
            assert all(frappe.db.count(dt) == count for dt, count in counts.items())
            print('verified', {'disabled': disabled, 'seconds': round(elapsed, 4),
                               'new_schemes': 0, 'new_rules': 0, 'rule_values_preserved': True})
    finally:
        frappe.db.rollback()
        print('rolled_back', True)
