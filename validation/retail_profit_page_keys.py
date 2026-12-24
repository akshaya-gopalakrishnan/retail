"""Bounded mixed-order paging for retained Retail projection snapshots.

The ascending (scope, posting_date, invoice) index supports date discovery and
each equality-date invoice page without sorting the full filtered invoice set.
The caller must validate snapshot identity, filters, permissions and page tokens.
"""


def page_keys(query, db, scope, lo, hi, page_length, after=None):
    if not 1 <= page_length <= 500:
        raise ValueError("Page length must be between 1 and 500")
    if not lo <= hi:
        raise ValueError("Invalid date range")
    frontier = hi
    if after is not None:
        if not lo <= after["posting_date"] <= hi:
            raise ValueError("Page cursor outside date range")
        frontier = after["posting_date"]
    rows = []
    inclusive = True
    # MAX uses the index endpoint; GROUP BY date would still walk many entries.
    # One exhausted cursor date plus one row per day needs at most limit+2 dates.
    for _ in range(page_length + 1 + int(after is not None)):
        day = query(db, """SELECT MAX(posting_date) posting_date
            FROM phase5_scale_projection.compact_invoice
            WHERE scope=%s AND posting_date>=%s AND posting_date"""
            + ("<=%s" if inclusive else "<%s"), (scope, lo, frontier))[0]["posting_date"]
        if day is None:
            break
        args = [scope, day]
        continuation = ""
        if after is not None and str(day) == after["posting_date"]:
            continuation = " AND invoice>%s"
            args.append(after["invoice"])
        args.append(page_length + 1 - len(rows))
        rows.extend(query(db, """SELECT invoice,posting_date
            FROM phase5_scale_projection.compact_invoice WHERE scope=%s AND posting_date=%s"""
            + continuation + " ORDER BY invoice LIMIT %s", tuple(args)))
        if len(rows) == page_length + 1:
            break
        frontier, inclusive = day, False
    return rows
