"""Internal v1 catalogue snapshot transport, deliberately not an enabled API.

The adapter must authorize every call and supply a permission-scoped, consistent
source snapshot in strictly increasing (entity, key) order. This store does not
read ERP data, establish freshness, or change eligibility/pricing/availability.
Never publish a live keyset traversal as a consistent source snapshot. A resumed
producer needs the SAME durable source generation, not a fresh DB transaction.
"""
import json
import os
from pathlib import Path
import sqlite3

PAGE_PAYLOAD_BYTES = 1024 * 1024


def bounded_rows(cursor):
    """Read at most one lookahead row beyond a one MiB encoded row budget.

    Count limits alone allow 200 maximum-sized payloads to allocate 50 MiB.
    Bound encoded rows before decoding JSON; never truncate a record.
    The response envelope is additional to this row budget.
    """
    selected = []
    size = 0
    for row in cursor:
        # Include identifiers and escaping in the budget, not just payload text.
        encoded_size = len(canonical(dict(row)).encode("utf-8"))
        if selected and size + encoded_size > PAGE_PAYLOAD_BYTES:
            return selected, True
        selected.append(row)
        size += encoded_size
    return selected, False


def canonical(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False)


class CatalogSyncStore:
    """Private local storage with atomic publication and durable acknowledgments.

    Scope must include principal, permission revision, company, warehouse and
    counter/session identity. Authorization and revocation are adapter duties on
    EVERY request; possession of generation IDs is never authorization.
    No retention/pruning or public download route is installed here.
    """

    def __init__(self, path):
        path = Path(path)
        # An adapter chooses a private site path; never accept a client path.
        if path.parent.stat().st_mode & 0o077:
            raise ValueError("Catalogue storage requires a private parent directory")
        descriptor = os.open(path, os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
        os.fchmod(descriptor, 0o600)
        os.close(descriptor)
        self.db = sqlite3.connect(path)
        self.db.row_factory = sqlite3.Row
        self.db.execute("PRAGMA journal_mode=WAL")
        self.db.execute("PRAGMA synchronous=FULL")
        self.db.executescript("""
            CREATE TABLE IF NOT EXISTS generation (
                id INTEGER PRIMARY KEY, scope TEXT NOT NULL, source TEXT NOT NULL,
                baseline INTEGER, state TEXT NOT NULL DEFAULT 'building',
                last_entity TEXT NOT NULL DEFAULT '', last_key TEXT NOT NULL DEFAULT '');
            CREATE TABLE IF NOT EXISTS record (
                generation INTEGER NOT NULL, entity TEXT NOT NULL, key TEXT NOT NULL,
                payload TEXT NOT NULL, PRIMARY KEY(generation, entity, key));
            CREATE TABLE IF NOT EXISTS event (
                sequence INTEGER PRIMARY KEY AUTOINCREMENT, generation INTEGER NOT NULL,
                entity TEXT NOT NULL, key TEXT NOT NULL, operation TEXT NOT NULL, payload TEXT);
            CREATE INDEX IF NOT EXISTS generation_event ON event(generation, sequence);
            CREATE TABLE IF NOT EXISTS acknowledgment (
                scope TEXT NOT NULL, client TEXT NOT NULL, generation INTEGER NOT NULL,
                PRIMARY KEY(scope, client));
        """)

    def close(self):
        self.db.close()

    def _generation(self, generation, scope, state=None):
        row = self.db.execute("SELECT * FROM generation WHERE id=? AND scope=?",
                              (generation, canonical(scope))).fetchone()
        if row is None or (state and row["state"] != state):
            raise ValueError("Unknown or unavailable scoped generation")
        return row

    def begin(self, scope, source, baseline=None):
        required_scope = ("user", "permission_revision", "company", "warehouse", "counter")
        if (not isinstance(scope, dict) or any(not scope.get(key) for key in required_scope)
                or not isinstance(source, dict) or not source.get("source_id") or not source.get("generation")):
            raise ValueError("Scope and durable source identity are required")
        if any(len(canonical(value).encode("utf-8")) > 16384 for value in (scope, source)):
            raise ValueError("Scope and source identities must be bounded")
        if baseline is not None:
            self._generation(baseline, scope, "published")
        with self.db:
            return self.db.execute(
                "INSERT INTO generation(scope, source, baseline) VALUES(?,?,?)",
                (canonical(scope), canonical(source), baseline)).lastrowid

    def checkpoint(self, generation, scope):
        row = self._generation(generation, scope)
        return dict(state=row["state"], after=[row["last_entity"], row["last_key"]],
                    source=json.loads(row["source"]))

    def client_watermark(self, scope, client):
        """Return a durable receipt; adapter must reauthorize current scope first."""
        row = self.db.execute("SELECT generation FROM acknowledgment WHERE scope=? AND client=?",
                              (canonical(scope), client)).fetchone()
        return row[0] if row else None

    def append(self, generation, scope, source, records):
        """Commit one bounded producer batch and its resume checkpoint atomically.

        Each entry is (entity, key, complete replacement payload). Related child
        deletions require complete replacement payloads or their own entity keys.
        An interrupted committed batch resumes AFTER checkpoint(), not by replay.
        """
        with self.db:
            self.db.execute("BEGIN IMMEDIATE")
            row = self._generation(generation, scope, "building")
            if row["source"] != canonical(source):
                raise ValueError("Producer source generation changed")
            previous = (row["last_entity"], row["last_key"])
            count = 0
            for entity, key, payload in records:
                count += 1
                if count > 1000:
                    raise ValueError("Producer batch exceeds 1000 records")
                if not isinstance(entity, str) or not isinstance(key, str) or not entity or not key:
                    raise ValueError("Nonempty string entity and key required")
                if any(len(part.encode("utf-8")) > 4096 for part in (entity, key)):
                    raise ValueError("Entity and key exceed transport limit")
                if (entity, key) <= previous:
                    raise ValueError("Producer keys must strictly increase")
                encoded = canonical(payload)
                if len(encoded.encode("utf-8")) > 262144:
                    raise ValueError("Record exceeds transport limit; adapter must use child entities")
                self.db.execute("INSERT INTO record VALUES(?,?,?,?)", (generation, entity, key, encoded))
                previous = (entity, key)
            self.db.execute("UPDATE generation SET last_entity=?,last_key=? WHERE id=?",
                            (*previous, generation))

    def publish(self, generation, scope, source, *, source_complete=False):
        """Publish only after adapter proves complete stable source enumeration.

        source_complete is an adapter assertion, not financial freshness proof.
        Missing records produce tombstones only at this atomic publication point.
        """
        with self.db:
            self.db.execute("BEGIN IMMEDIATE")
            row = self._generation(generation, scope)
            if row["source"] != canonical(source) or not source_complete:
                raise ValueError("Complete original source generation required")
            if row["state"] == "published":
                return  # Retry after an interrupted response is idempotent.
            baseline = row["baseline"]
            self.db.execute("""INSERT INTO event(generation,entity,key,operation,payload)
                SELECT ?, n.entity,n.key,'upsert',n.payload FROM record n
                LEFT JOIN record o ON o.generation=? AND o.entity=n.entity AND o.key=n.key
                WHERE n.generation=? AND (o.key IS NULL OR o.payload<>n.payload)
                ORDER BY n.entity,n.key""", (generation, baseline, generation))
            self.db.execute("""INSERT INTO event(generation,entity,key,operation,payload)
                SELECT ?,o.entity,o.key,'delete',NULL FROM record o
                LEFT JOIN record n ON n.generation=? AND n.entity=o.entity AND n.key=o.key
                WHERE o.generation=? AND n.key IS NULL ORDER BY o.entity,o.key""",
                (generation, generation, baseline))
            self.db.execute("UPDATE generation SET state='published' WHERE id=?", (generation,))

    def page(self, generation, scope, *, after=0, limit=200):
        if type(limit) is not int or not 1 <= limit <= 200 or type(after) is not int or after < 0:
            raise ValueError("Invalid page bounds")
        row = self._generation(generation, scope, "published")
        if after and not self.db.execute("SELECT 1 FROM event WHERE generation=? AND sequence=?",
                                        (generation, after)).fetchone():
            raise ValueError("Cursor does not belong to generation")
        records, byte_more = bounded_rows(self.db.execute("""SELECT sequence,entity,key,operation,payload FROM event
            WHERE generation=? AND sequence>? ORDER BY sequence LIMIT ?""",
            (generation, after, limit + 1)))
        more = byte_more or len(records) > limit
        selected = records[:limit]
        return dict(protocol_version=1, generation=generation, baseline=row["baseline"],
                    source=json.loads(row["source"]),
                    events=[dict(sequence=r["sequence"], entity=r["entity"], key=r["key"],
                                 operation=r["operation"], payload=json.loads(r["payload"]) if r["payload"] else None)
                            for r in selected],
                    next_after=selected[-1]["sequence"] if selected else after,
                    has_more=more, watermark=generation if not more else None,
                    financial_freshness_certified=False)

    def snapshot_page(self, generation, scope, *, after=None, limit=200):
        """Bootstrap directly from any published generation without delta replay."""
        if type(limit) is not int or not 1 <= limit <= 200:
            raise ValueError("Invalid page bounds")
        row = self._generation(generation, scope, "published")
        if after is None:
            after = ("", "")
        elif (not isinstance(after, (list, tuple)) or len(after) != 2
                or any(not isinstance(part, str) or not part for part in after)
                or not self.db.execute("SELECT 1 FROM record WHERE generation=? AND entity=? AND key=?",
                                       (generation, *after)).fetchone()):
            raise ValueError("Invalid snapshot cursor")
        records, byte_more = bounded_rows(self.db.execute("""SELECT entity,key,payload FROM record WHERE generation=?
            AND (entity,key)>(?,?) ORDER BY entity,key LIMIT ?""",
            (generation, *after, limit + 1)))
        more = byte_more or len(records) > limit
        selected = records[:limit]
        return dict(protocol_version=1, mode="snapshot", generation=generation,
                    source=json.loads(row["source"]),
                    records=[dict(entity=r["entity"], key=r["key"], payload=json.loads(r["payload"]))
                             for r in selected],
                    next_after=[selected[-1]["entity"], selected[-1]["key"]] if selected else list(after),
                    has_more=more, watermark=generation if not more else None,
                    financial_freshness_certified=False)

    def acknowledge_snapshot(self, generation, scope, client, *, final_key):
        """A complete bootstrap may replace the client's entire old catalogue.

        Client must remove all old keys absent from the snapshot and commit the
        new catalogue plus generation atomically before acknowledging.
        """
        if not isinstance(client, str) or not client or len(client) > 200:
            raise ValueError("Bounded client identity required")
        with self.db:
            self.db.execute("BEGIN IMMEDIATE")
            self._generation(generation, scope, "published")
            last = self.db.execute("""SELECT entity,key FROM record WHERE generation=?
                ORDER BY entity DESC,key DESC LIMIT 1""", (generation,)).fetchone()
            expected = list(last) if last else ["", ""]
            if final_key != expected:
                raise ValueError("Complete snapshot cursor required")
            old = self.db.execute("SELECT generation FROM acknowledgment WHERE scope=? AND client=?",
                                  (canonical(scope), client)).fetchone()
            if old and old[0] > generation:
                raise ValueError("Watermark cannot move backwards")
            self.db.execute("INSERT OR REPLACE INTO acknowledgment VALUES(?,?,?)",
                            (canonical(scope), client, generation))

    def acknowledge(self, generation, scope, client, *, final_after):
        """Client calls ONLY after atomically applying all pages locally.

        Transport cannot prove client persistence. Acknowledgments never serve as
        permission checks or certify stock availability at future posting time.
        """
        if not isinstance(client, str) or not client or len(client) > 200:
            raise ValueError("Bounded client identity required")
        with self.db:
            self.db.execute("BEGIN IMMEDIATE")
            row = self._generation(generation, scope, "published")
            final = self.db.execute("SELECT COALESCE(MAX(sequence),0) FROM event WHERE generation=?",
                                    (generation,)).fetchone()[0]
            if type(final_after) is not int or final_after != final:
                raise ValueError("Complete generation cursor required")
            old = self.db.execute("SELECT generation FROM acknowledgment WHERE scope=? AND client=?",
                                  (canonical(scope), client)).fetchone()
            if old and old[0] == generation:
                return
            if row["baseline"] is not None and (old is None or old[0] != row["baseline"]):
                raise ValueError("Client must first acknowledge exact baseline")
            if old and old[0] > generation:
                raise ValueError("Watermark cannot move backwards")
            self.db.execute("INSERT OR REPLACE INTO acknowledgment VALUES(?,?,?)",
                            (canonical(scope), client, generation))
