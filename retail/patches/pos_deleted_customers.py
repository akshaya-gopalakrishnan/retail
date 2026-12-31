"""Retain available historical customer deletions for POS master sync."""

from retail.pos_deleted_customers import backfill


def execute():
	backfill()
