"""Empty native candidate reads must not be repeated by the Retail wrapper."""
import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch

import frappe
from erpnext.accounts.doctype import pricing_rule
from retail.promotions import whole_bill


class TestEmptyPricingCandidates(unittest.TestCase):
	def setUp(self):
		self.original = Mock(return_value='native-fallback')
		self.original._retail_whole_bill = False
		self.core = SimpleNamespace(get_pricing_rules=self.original,
			_get_pricing_rules=Mock(return_value=[]),
			filter_pricing_rule_based_on_condition=Mock(side_effect=lambda rules, doc: rules))
		self.exists = Mock(return_value=True)
		for target in [patch.object(pricing_rule, 'utils', self.core),
			patch.object(frappe, 'get_installed_apps', return_value=['retail']),
			patch.object(frappe, 'db', SimpleNamespace(exists=self.exists))]:
			target.start()
			self.addCleanup(target.stop)
		whole_bill.install()
		self.args = frappe._dict(doctype='Sales Invoice', transaction_type='selling')
		self.doc = frappe._dict(items=[])

	def test_enabled_rules_with_no_item_matches_keep_empty_list_without_repeat(self):
		self.assertEqual(self.core.get_pricing_rules(self.args,self.doc), [])
		self.assertEqual([c.args[0] for c in self.core._get_pricing_rules.call_args_list], ['Item Code','Item Group','Brand'])
		self.original.assert_not_called()
		self.exists.assert_called_once_with('Pricing Rule', {'disable':0,'selling':1})

	def test_no_enabled_rules_keep_native_none_contract(self):
		self.exists.return_value = None
		self.assertIsNone(self.core.get_pricing_rules(self.args,self.doc))
		self.original.assert_not_called()

	def test_delivery_note_uses_the_correct_transaction_type(self):
		self.args.doctype='Delivery Note'
		self.assertEqual(self.core.get_pricing_rules(self.args,self.doc), [])
		self.original.assert_not_called()

	def test_other_documents_retain_original_resolver(self):
		self.args.doctype='Purchase Invoice'
		self.assertEqual(self.core.get_pricing_rules(self.args,self.doc), 'native-fallback')
		self.core._get_pricing_rules.assert_not_called()

	def test_missing_document_retains_original_resolver(self):
		self.assertEqual(self.core.get_pricing_rules(self.args,None), 'native-fallback')
		self.core._get_pricing_rules.assert_not_called()

	def test_matching_rules_still_pass_through_conditions_and_existing_selection(self):
		rule=frappe._dict(name='PROMO')
		self.core._get_pricing_rules.side_effect=[[rule],[],[]]
		with patch.object(whole_bill,'choose_rules',return_value=[rule]) as choose:
			self.assertEqual(self.core.get_pricing_rules(self.args,self.doc), [rule])
			self.core.filter_pricing_rule_based_on_condition.assert_called_once_with([rule],self.doc)
			choose.assert_called_once_with(self.core,self.args,self.doc,[rule],set())
		self.exists.assert_not_called()

	def test_native_candidate_failure_is_propagated(self):
		self.core._get_pricing_rules.side_effect=RuntimeError('database unavailable')
		with self.assertRaisesRegex(RuntimeError,'database unavailable'):
			self.core.get_pricing_rules(self.args,self.doc)
		self.original.assert_not_called()
