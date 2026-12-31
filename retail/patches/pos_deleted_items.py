"""Retain available historical item deletions for POS master sync."""

from retail.pos_deleted_items import backfill


def execute():
	backfill()
