"""Bounded live-list paging for opt-in Retail endpoints, not a sync protocol."""
import re


def page(query, doctype, filters, fields, *, after=None, page_length=100):
    """Use permission-aware query supplied by caller, with a fixed projection.

    Cursor only narrows the server-selected scope; it never carries permissions.
    There is no total-count scan, offset, document hydration or nested row fetch.
    Concurrent mutations may change membership: this is deliberately a live list.
    """
    if isinstance(page_length, bool) or not re.fullmatch(r"[0-9]{1,3}", str(page_length)):
        raise ValueError("page_length must be an integer from 1 to 200")
    length = int(page_length)
    if not 1 <= length <= 200:
        raise ValueError("page_length must be an integer from 1 to 200")
    if after is not None and (not isinstance(after, str) or not after or len(after) > 140):
        raise ValueError("after must be a non-empty document name, maximum 140 characters")
    if "name" not in fields or "name" in filters:
        raise ValueError("Paging requires an unaliased name and no caller name filter")
    filters = dict(filters)
    if after:
        filters["name"] = [">", after]
    rows = query(doctype, filters=filters, fields=fields, order_by="name asc",
                 limit_page_length=length + 1)
    more = len(rows) > length
    visible = rows[:length]
    return dict(rows=visible, has_more=more,
                next_after=visible[-1]["name"] if more else None,
                consistency="live", order_by="name asc", page_length=length)
