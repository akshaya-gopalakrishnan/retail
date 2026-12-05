"""Enable native purchase imports on existing customer sites."""

from retail.purchase_import_permissions import install


def execute():
	install()
