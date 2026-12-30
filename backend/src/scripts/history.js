// Developer tool over audit_log (see utils/auditLog.js). Uses DATABASE_URL from backend/.env.
//   node src/scripts/history.js log [count]          latest commits
//   node src/scripts/history.js show <id>            what one commit changed
//   node src/scripts/history.js revert <id>          undo that commit only
//   node src/scripts/history.js checkout <id>        put the data back as it was right after that commit
// revert and checkout only preview; add --yes to apply. An applied one is itself a commit, so it can be reverted.
require('dotenv').config({ path: require('path').join(__dirname, '../../.env') });
const { Client } = require('pg');

const ident = (s) => '"' + s.replace(/"/g, '""') + '"';
const where = (pk, from) => Object.keys(pk).map((k, i) => `${ident(k)} = $${from + i}`).join(' AND ');
const asText = (v) => (v !== null && typeof v === 'object' ? JSON.stringify(v) : v);
const short = (v) => { const s = JSON.stringify(v); return s.length > 80 ? s.slice(0, 77) + '...' : s; };

async function undo(c, e) {
  const table = ident(e.table_name);
  // only columns the table still has
  const cols = new Set((await c.query('SELECT column_name FROM information_schema.columns WHERE table_schema = \'public\' AND table_name = $1', [e.table_name])).rows.map((r) => r.column_name));
  const pk = { ...e.pk };
  if (e.op === 'UPDATE') for (const k of Object.keys(pk)) if (k in e.after) pk[k] = e.after[k];
  let res;
  if (e.op === 'INSERT') {
    res = await c.query(`DELETE FROM ${table} WHERE ${where(pk, 1)}`, Object.values(pk));
  } else if (e.op === 'DELETE') {
    const keys = Object.keys(e.before).filter((k) => cols.has(k));
    res = await c.query(`INSERT INTO ${table} (${keys.map(ident).join(', ')}) VALUES (${keys.map((_, i) => '$' + (i + 1)).join(', ')})`, keys.map((k) => asText(e.before[k])));
  } else {
    const keys = Object.keys(e.before).filter((k) => cols.has(k));
    res = await c.query(`UPDATE ${table} SET ${keys.map((k, i) => `${ident(k)} = $${i + 1}`).join(', ')} WHERE ${where(pk, keys.length + 1)}`, [...keys.map((k) => asText(e.before[k])), ...Object.values(pk)]);
  }
  return res.rowCount;
}

async function main() {
  const [cmd = 'log', arg] = process.argv.slice(2).filter((a) => a !== '--yes');
  const apply = process.argv.includes('--yes');
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');
  const c = new Client({ connectionString: url, ssl: /@(localhost|127\.0\.0\.1)[:/]/.test(url) ? false : { rejectUnauthorized: false } });
  await c.connect();
  try {
    if (cmd === 'log') {
      const { rows } = await c.query(
        `SELECT op_id, MIN(at) AS at, MAX(actor) AS actor, MAX(action) AS action,
                string_agg(DISTINCT table_name || ' ' || op || ' x' || n, ', ') AS changes
         FROM (SELECT *, COUNT(*) OVER (PARTITION BY op_id, table_name, op) AS n FROM audit_log) x
         GROUP BY op_id ORDER BY MAX(seq) DESC LIMIT $1`, [Number(arg) || 30]);
      if (!rows.length) console.log('No changes recorded yet.');
      for (const r of rows) console.log(`${r.op_id}  ${r.at.toLocaleString('en-GB')}  ${r.actor || '-'}  ${r.action || '(script / system)'}\n    ${r.changes}`);
      return;
    }
    if (!['show', 'revert', 'checkout'].includes(cmd) || !arg) throw new Error('usage: history.js log [n] | show <id> | revert <id> [--yes] | checkout <id> [--yes]');
    const target = (await c.query('SELECT MAX(seq) AS last FROM audit_log WHERE op_id = $1', [arg])).rows[0].last;
    if (!target) throw new Error('No commit with id ' + arg);

    if (cmd === 'show') {
      const { rows } = await c.query('SELECT * FROM audit_log WHERE op_id = $1 ORDER BY seq', [arg]);
      for (const e of rows) {
        console.log(`${e.op} ${e.table_name} ${Object.values(e.pk).join(',')}`);
        if (e.op === 'UPDATE') for (const k of Object.keys(e.after)) console.log(`    ${k}: ${short(e.before[k])} -> ${short(e.after[k])}`);
        else { const row = e.before || e.after; console.log('    ' + short(row.name || row.facility_name || row.summary || row.month_label || row)); }
      }
      return;
    }

    await c.query('BEGIN');
    // nobody writes while we rewind
    await c.query('LOCK TABLE audit_log IN SHARE ROW EXCLUSIVE MODE');
    const { rows: entries } = await c.query(
      cmd === 'revert'
        ? 'SELECT * FROM audit_log WHERE op_id = $1 ORDER BY seq DESC'
        : 'SELECT * FROM audit_log WHERE op_id IN (SELECT op_id FROM audit_log GROUP BY op_id HAVING MAX(seq) > $1) ORDER BY seq DESC',
      [cmd === 'revert' ? arg : target]);
    if (cmd === 'revert') {
      const later = (await c.query(
        `SELECT DISTINCT b.op_id FROM audit_log a JOIN audit_log b ON b.table_name = a.table_name AND b.pk = a.pk AND b.seq > $2
         WHERE a.op_id = $1 AND b.op_id <> $1`, [arg, target])).rows.map((r) => r.op_id);
      if (later.length) console.log(`Warning: the same rows were changed again later (${later.slice(0, 10).join(', ')}); revert can overwrite those changes.`);
    }
    // the revert is logged under its own name
    const tag = `/*by:undo${Date.now().toString(36)}|developer|${cmd} ${arg.replace(/[*|]/g, '')}*/ `;
    const plain = c.query.bind(c);
    c.query = (sql, params) => plain(/^(INSERT|UPDATE|DELETE)/.test(sql) ? tag + sql : sql, params);
    const totals = {};
    for (const e of entries) {
      const n = await undo(c, e);
      const key = `${e.table_name}: ${{ INSERT: 'remove added', DELETE: 'bring back deleted', UPDATE: 'restore edited' }[e.op]}${n ? '' : ' (row no longer there)'}`;
      totals[key] = (totals[key] || 0) + 1;
    }
    console.log(entries.length ? totals : 'Nothing to undo.');
    await c.query(apply ? 'COMMIT' : 'ROLLBACK');
    console.log(apply ? 'Applied.' : 'Preview only, nothing changed. Add --yes to apply.');
  } finally {
    await c.end();
  }
}

main().catch((e) => { console.error(e.message); process.exit(1); });
