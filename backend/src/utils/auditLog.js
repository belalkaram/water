// Change history of the database, for the developer only: no API route reads it.
// Triggers record every insert / update / delete (from the app or from scripts) in audit_log.
// The writes of one request share an op_id, which is what «commit» means in src/scripts/history.js.
const { AsyncLocalStorage } = require('async_hooks');
const crypto = require('crypto');

const requestContext = new AsyncLocalStorage();

// Express middleware: authMiddleware later fills in the user
function trackRequest(req, res, next) {
  requestContext.run({ id: crypto.randomBytes(5).toString('hex'), what: `${req.method} ${req.path}`, user: '' }, next);
}

function setRequestUser(user) {
  const ctx = requestContext.getStore();
  if (ctx) ctx.user = user.name;
}

// Say who is writing in a comment the trigger reads back with current_query()
function tagSql(sql) {
  const ctx = requestContext.getStore();
  if (!ctx || !/^\s*(INSERT|UPDATE|DELETE|WITH)\b/i.test(sql)) return sql;
  const clean = (v) => String(v).replace(/[*|]/g, ' ');
  return `/*by:${ctx.id}|${clean(ctx.user)}|${clean(ctx.what)}*/ ${sql}`;
}

// One multi-statement query = one transaction; the lock keeps two cold starts from colliding
const INSTALL_SQL = `
SELECT pg_advisory_xact_lock(724001);

CREATE TABLE IF NOT EXISTS audit_log (
  seq BIGSERIAL PRIMARY KEY,
  op_id TEXT NOT NULL,
  at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  actor TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL DEFAULT '',
  table_name TEXT NOT NULL,
  op TEXT NOT NULL,
  pk JSONB NOT NULL,
  before JSONB,
  after JSONB
);
CREATE INDEX IF NOT EXISTS idx_audit_op ON audit_log(op_id);

CREATE OR REPLACE FUNCTION audit_row() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE o jsonb; n jsonb; b jsonb; a jsonb; key jsonb := '{}'; col text; who text[];
BEGIN
  IF TG_OP <> 'INSERT' THEN o := to_jsonb(OLD); END IF;
  IF TG_OP <> 'DELETE' THEN n := to_jsonb(NEW); END IF;
  FOREACH col IN ARRAY TG_ARGV LOOP key := key || jsonb_build_object(col, COALESCE(o, n) -> col); END LOOP;
  IF TG_OP = 'UPDATE' THEN
    SELECT jsonb_object_agg(e.key, o -> e.key), jsonb_object_agg(e.key, e.value) INTO b, a
      FROM jsonb_each(n) e WHERE o -> e.key IS DISTINCT FROM e.value;
    IF a IS NULL THEN RETURN NULL; END IF;
  ELSIF TG_OP = 'DELETE' THEN b := o;
  ELSE a := n - 'signature_base64';
  END IF;
  who := regexp_match(current_query(), '^/[*]by:([^|]*)[|]([^|]*)[|]([^*]*)[*]/');
  INSERT INTO audit_log (op_id, actor, action, table_name, op, pk, before, after)
  VALUES (COALESCE(who[1], 'tx' || txid_current()), COALESCE(who[2], ''), COALESCE(who[3], ''), TG_TABLE_NAME, TG_OP, key, b, a);
  RETURN NULL;
END $fn$;

DO $do$
DECLARE t record;
BEGIN
  FOR t IN
    SELECT c.oid, c.relname, string_agg(quote_literal(att.attname), ', ') AS cols
    FROM pg_class c
    JOIN pg_index i ON i.indrelid = c.oid AND i.indisprimary
    JOIN pg_attribute att ON att.attrelid = c.oid AND att.attnum = ANY (i.indkey)
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname NOT IN ('audit_log', 'sessions')
    GROUP BY c.oid, c.relname
  LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = t.oid AND tgname = 'zz_audit') THEN
      EXECUTE format('CREATE TRIGGER zz_audit AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION audit_row(%s)', t.relname, t.cols);
    END IF;
  END LOOP;
END $do$;
`;

const installAuditLog = (pool) => pool.query(INSTALL_SQL);

module.exports = { trackRequest, setRequestUser, tagSql, installAuditLog };
