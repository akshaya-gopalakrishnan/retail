import unittest
from unittest.mock import patch
from unittest.mock import MagicMock

import frappe
from retail.domains.item import scale_item_validation as scale


class TestScaleBarcodeGeneration(unittest.TestCase):
	def setUp(self):
		automatic = patch.object(scale, "barcode_generation_enabled", return_value=True)
		automatic.start()
		self.addCleanup(automatic.stop)

	def test_preview_is_reallocated_on_save_and_retained_on_second_hook(self):
		doc = MagicMock()
		values = {"custom_scale_item": 1, "custom_barcode": "9900001",
			"__retail_scale_barcode_preview": "9900001", "name": "NEW"}
		doc.get.side_effect = lambda key: values.get(key, getattr(doc, key, None))
		doc.get_doc_before_save.return_value = None
		with patch.object(scale, "validate_unique_item_barcodes"), \
			patch.object(scale, "get_unique_item_barcode", return_value="9900002") as allocate:
			scale.ensure_item_barcode(doc)
			self.assertEqual(doc.custom_barcode, "9900002")
			self.assertIsNone(getattr(doc, "__retail_scale_barcode_preview"))
			allocate.assert_called_once_with("NEW", scale_item=True)

	def test_starts_at_one_and_does_not_reserve_unsaved_numbers(self):
		with patch.object(frappe.db, "sql", return_value=[]):
			self.assertEqual(scale.get_unique_item_barcode(scale_item=True), "9900001")
			self.assertEqual(scale.get_unique_item_barcode(scale_item=True), "9900001")

	def test_fills_first_gap_and_checks_child_barcodes(self):
		with patch.object(frappe.db, "sql", side_effect=[
			[], [("9900001",), ("9900004",)], [("9900002",)], [],
		]) as query:
			self.assertEqual(scale.get_unique_item_barcode(scale_item=True), "9900003")
			self.assertIn("for update", query.call_args_list[0].args[0])
			self.assertTrue(all("for update" in call.args[0] for call in query.call_args_list))

	def test_exhaustion_does_not_fall_back_to_duplicates_or_zero(self):
		rows = [(f"99{number:05d}",) for number in range(1, 100000)]
		with patch.object(frappe.db, "sql", side_effect=[[], rows, [], []]):
			with self.assertRaises(frappe.ValidationError):
				scale.get_unique_item_barcode(scale_item=True)

	def test_normal_starts_at_one_and_has_valid_check_digit(self):
		with patch.object(frappe.db, "sql", return_value=[]):
			self.assertEqual(scale.get_unique_item_barcode(), "2000000000015")
			self.assertEqual(scale.get_unique_item_barcode(), "2000000000015")

	def test_normal_fills_gap_including_child_barcodes(self):
		with patch.object(frappe.db, "sql", side_effect=[
			[], [(scale.normal_barcode(1),), (scale.normal_barcode(4),)],
			[(scale.normal_barcode(2),)], [],
		]) as query:
			self.assertEqual(scale.get_unique_item_barcode(), "2000000000039")
			self.assertTrue(all("for update" in call.args[0] for call in query.call_args_list))

	def test_normal_ignores_unrelated_and_invalid_check_digits(self):
		with patch.object(frappe.db, "sql", side_effect=[
			[], [("2000000000010",), ("200abcdefghij",)], [], [],
		]):
			self.assertEqual(scale.get_unique_item_barcode(), "2000000000015")

	def test_normal_preview_is_reallocated_at_save(self):
		doc = frappe._dict(custom_scale_item=0, custom_barcode="2000000000015",
			__retail_normal_barcode_preview="2000000000015", name="NEW")
		doc.get_doc_before_save = lambda: None
		with patch.object(scale, "validate_unique_item_barcodes"), \
			patch.object(scale, "get_unique_item_barcode", return_value="2000000000022") as allocate:
			scale.ensure_item_barcode(doc)
			self.assertEqual(doc.custom_barcode, "2000000000022")
			self.assertIsNone(doc.__retail_normal_barcode_preview)
			allocate.assert_called_once_with("NEW", scale_item=False)

	def test_manual_barcode_is_preserved(self):
		doc = frappe._dict(custom_scale_item=0, custom_barcode="1234567890128", name="NEW")
		doc.get_doc_before_save = lambda: None
		with patch.object(frappe.db, "sql", return_value=[]), \
			patch.object(scale, "get_unique_item_barcode") as allocate:
			scale.ensure_item_barcode(doc)
			self.assertEqual(doc.custom_barcode, "1234567890128")
			allocate.assert_not_called()

	def test_preview_from_previous_mode_is_reallocated_after_fast_toggle(self):
		for is_scale, preview, marker, allocated in (
			(1, "2000000000015", "__retail_normal_barcode_preview", "9900009"),
			(0, "9900009", "__retail_scale_barcode_preview", "2000000000015"),
		):
			with self.subTest(is_scale=is_scale):
				doc = frappe._dict(name="NEW", custom_scale_item=is_scale, custom_barcode=preview)
				doc[marker] = preview
				doc.get_doc_before_save = lambda: None
				with patch.object(scale, "validate_unique_item_barcodes"), patch.object(
					scale, "get_unique_item_barcode", return_value=allocated) as allocate:
					scale.ensure_item_barcode(doc)
					self.assertEqual(doc.custom_barcode, allocated)
					allocate.assert_called_once_with("NEW", scale_item=bool(is_scale))

	def test_manual_scale_barcode_requires_exactly_seven_ascii_digits(self):
		for barcode in ("123456", "12345678", "1234567890123", "123a567", "１２３４５６７"):
			with self.subTest(barcode=barcode):
				doc = frappe._dict(custom_scale_item=1, custom_barcode=barcode, name="NEW")
				doc.get_doc_before_save = lambda: None
				with self.assertRaises(frappe.ValidationError):
					scale.ensure_item_barcode(doc)

	def test_manual_scale_barcode_preserves_leading_zeroes_and_any_prefix(self):
		doc = frappe._dict(custom_scale_item=1, custom_barcode="0000001", name="NEW")
		doc.get_doc_before_save = lambda: None
		with patch.object(frappe.db, "sql", return_value=[]), \
			patch.object(scale, "get_unique_item_barcode") as allocate:
			scale.ensure_item_barcode(doc)
			self.assertEqual(doc.custom_barcode, "0000001")
			allocate.assert_not_called()

	def test_duplicates_rejected_across_master_child_and_packing_barcodes(self):
		for duplicate_table in range(3):
			for packing in (False, True):
				with self.subTest(table=duplicate_table, packing=packing):
					doc = frappe._dict(name="CURRENT", custom_retail_packing_detail=[
						frappe._dict(barcode="7654321")
					] if packing else [])
					responses = [[]] + [[]] * (3 if packing else 0) + [[]] * duplicate_table + [[("OTHER",)]]
					with patch.object(frappe.db, "sql", side_effect=responses), \
						self.assertRaises(frappe.ValidationError):
						scale.validate_unique_item_barcodes(doc, "1234567")

	def test_distinct_barcodes_are_allowed_and_reads_are_locked(self):
		doc = frappe._dict(name="CURRENT", custom_retail_packing_detail=[])
		with patch.object(frappe.db, "sql", return_value=[]) as query:
			scale.validate_unique_item_barcodes(doc, "1234567")
			self.assertEqual(query.call_count, 4)
			for call in query.call_args_list:
				self.assertIn("for update", call.args[0])
			for call in query.call_args_list[1:]:
				self.assertEqual(call.args[1], ("1234567", "CURRENT"))

	def test_master_and_packing_cannot_share_barcode(self):
		for value in ("1234567", " 1234567 "):
			with self.subTest(value=value), patch.object(frappe.db, "sql", return_value=[]):
				doc = frappe._dict(name="CURRENT", custom_retail_packing_detail=[
					frappe._dict(barcode=value)])
				with self.assertRaises(frappe.ValidationError):
					scale.validate_unique_item_barcodes(doc, "1234567")

	def test_packing_rows_cannot_share_barcode_even_with_same_uom(self):
		doc = frappe._dict(name="CURRENT", custom_retail_packing_detail=[
			frappe._dict(barcode="packing", uom="Box-10"),
			frappe._dict(barcode=" packing ", uom="Box-10", disabled=1)])
		with patch.object(frappe.db, "sql", return_value=[]), self.assertRaises(frappe.ValidationError):
			scale.validate_unique_item_barcodes(doc, "master")


class TestPackingBarcodeGeneration(unittest.TestCase):
	def setUp(self):
		automatic = patch.object(scale, "barcode_generation_enabled", return_value=True)
		automatic.start()
		self.addCleanup(automatic.stop)

	def test_saved_packing_and_unsaved_exclusions_share_normal_sequence(self):
		with patch.object(frappe.db, "sql", side_effect=[[], [], [], [(scale.normal_barcode(1),)]]):
			self.assertEqual(scale.get_next_normal_barcode([scale.normal_barcode(2)]), scale.normal_barcode(3))

	def test_previews_reallocate_and_manual_values_survive(self):
		rows = [frappe._dict(packing_uom="Box", conversion_factor=10, barcode="preview",
			__retail_packing_barcode_preview="preview"),
			frappe._dict(packing_uom="Carton", conversion_factor=20, barcode="manual"),
			frappe._dict(packing_uom="Pack", conversion_factor=5),
			frappe._dict(packing_uom="Pack", conversion_factor=0)]
		doc = frappe._dict(custom_barcode="master", custom_retail_packing_detail=rows)
		with patch.object(scale, "get_next_normal_barcode", side_effect=["first", "second"]) as allocate, \
			patch.object(scale, "validate_unique_item_barcodes"):
			scale.ensure_packing_barcodes(doc)
			self.assertEqual([r.barcode for r in rows], ["first", "manual", "second", None])
			self.assertIsNone(rows[0].__retail_packing_barcode_preview)
			scale.ensure_packing_barcodes(doc)
			self.assertEqual(allocate.call_count, 2)


class TestBarcodeAutomationSettings(unittest.TestCase):
	def test_disabled_master_requires_explicit_generation_or_manual_entry(self):
		doc = frappe._dict(custom_scale_item=0, custom_barcode="", name="NEW")
		doc.get_doc_before_save = lambda: None
		with patch.object(scale, "barcode_generation_enabled", return_value=False), patch.object(scale, "get_unique_item_barcode") as allocate:
			with self.assertRaises(frappe.ValidationError):
				scale.ensure_item_barcode(doc)
			allocate.assert_not_called()

	def test_manual_button_previews_reallocate_when_automation_disabled(self):
		for is_scale, marker, barcode in ((0, "__retail_normal_barcode_preview", "2000000000015"), (1, "__retail_scale_barcode_preview", "9900001")):
			doc = frappe._dict(custom_scale_item=is_scale, custom_barcode=barcode, name="NEW")
			doc[marker] = barcode
			doc.get_doc_before_save = lambda: None
			with patch.object(scale, "barcode_generation_enabled", return_value=False), patch.object(scale, "get_unique_item_barcode", return_value=barcode) as allocate, patch.object(scale, "validate_unique_item_barcodes"):
				scale.ensure_item_barcode(doc)
				allocate.assert_called_once()
				self.assertEqual(doc.custom_barcode, barcode)

	def test_disabled_packing_preserves_blank_and_manual_but_allocates_clicked_row(self):
		rows = [frappe._dict(packing_uom="Box", conversion_factor=10, barcode=""),
			frappe._dict(packing_uom="Carton", conversion_factor=20, barcode="manual"),
			frappe._dict(packing_uom="Pack", conversion_factor=5, barcode="preview", __retail_packing_barcode_preview="preview")]
		doc = frappe._dict(custom_barcode="master", custom_retail_packing_detail=rows)
		with patch.object(scale, "barcode_generation_enabled", return_value=False), patch.object(scale, "get_next_normal_barcode", return_value="allocated") as allocate, patch.object(scale, "validate_unique_item_barcodes"):
			scale.ensure_packing_barcodes(doc)
			self.assertEqual([r.barcode for r in rows], ["", "manual", "allocated"])
			allocate.assert_called_once()

	def test_scale_generator_checks_packing_barcodes(self):
		with patch.object(frappe.db, "sql", side_effect=[[], [], [], [("9900001",)]]):
			self.assertEqual(scale.get_next_scale_barcode(), "9900002")


class TestBarcodeSaveIntegration(unittest.TestCase):
	def test_disabled_automation_manual_buttons_save_unique_master_and_packings(self):
		frappe.db.savepoint("barcode_settings_save")
		try:
			group = frappe.db.get_value("Item Group", {"is_group": 0}, "name") or "All Item Groups"
			preview = scale.get_next_normal_barcode()
			with patch.object(scale, "barcode_generation_enabled", return_value=False):
				def save_item(label, barcode, is_scale=0):
					doc = frappe.get_doc({"doctype": "Item", "item_code": "_Test Barcode " + frappe.generate_hash(length=10),
						"item_name": label, "item_group": group, "stock_uom": "Nos", "is_stock_item": 0,
						"custom_scale_item": is_scale, "custom_barcode": barcode,
						"custom_retail_packing_detail": [{"packing_uom": "Nos", "conversion_factor": 1}]})
					doc.set("__retail_scale_barcode_preview" if is_scale else "__retail_normal_barcode_preview", barcode)
					return doc.insert(ignore_permissions=True)
				first = save_item("Barcode test first", preview)
				second = save_item("Barcode test second", preview)
				self.assertNotEqual(first.custom_barcode, second.custom_barcode)
				self.assertEqual(len(first.custom_barcode), 13)
				self.assertFalse(first.custom_retail_packing_detail[0].barcode)
				scale_item = save_item("Barcode scale test", scale.get_next_scale_barcode(), 1)
				self.assertEqual(len(scale_item.custom_barcode), 7)
				row = second.custom_retail_packing_detail[0]
				row.barcode = scale.get_next_normal_barcode()
				row.set("__retail_packing_barcode_preview", row.barcode)
				second.save(ignore_permissions=True)
				self.assertEqual(len(row.barcode), 13)
				self.assertNotIn(row.barcode, [first.custom_barcode, second.custom_barcode])
				duplicate = save_item("Barcode duplicate test", scale.get_next_normal_barcode())
				duplicate.custom_barcode = first.custom_barcode
				with self.assertRaises(frappe.ValidationError):
					duplicate.save(ignore_permissions=True)
		finally:
			frappe.db.rollback(save_point="barcode_settings_save")
