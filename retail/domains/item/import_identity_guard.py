"""Keep imported Item IDs usable when Frappe skips autoname."""


def ensure_item_code(doc, method=None):
	if not doc.get("item_code") and doc.get("name"):
		doc.item_code = doc.name
