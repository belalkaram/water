require('dotenv').config();
const { Pool } = require('pg');
const { v4: uuidv4 } = require('uuid');
const { tagSql, installAuditLog } = require('./utils/auditLog');

let pool = null;


function getPool() {
  if (!pool) {
    const connStr = process.env.DATABASE_URL;
    if (!connStr) {
      throw new Error('DATABASE_URL is not defined in environment variables! Please add DATABASE_URL in Vercel settings.');
    }
    pool = new Pool({
      connectionString: connStr,
      // Local development databases usually run without SSL
      ssl: /@(localhost|127\.0\.0\.1)[:/]/.test(connStr) ? false : { rejectUnauthorized: false },
      max: 10,
    });
  }
  return pool;
}

// Execute a query and return all rows
async function queryAll(sql, params = []) {
  const pgSql = tagSql(toPgPlaceholders(sql));
  const { rows } = await getPool().query(pgSql, params);
  return rows;
}

// Execute a query and return the first row (or null)
async function queryOne(sql, params = []) {
  const rows = await queryAll(sql, params);
  return rows.length > 0 ? rows[0] : null;
}

// Execute a statement (INSERT / UPDATE / DELETE)
async function run(sql, params = []) {
  const pgSql = tagSql(toPgPlaceholders(sql));
  await getPool().query(pgSql, params);
}

// Run multiple statements inside a single transaction
async function transaction(fn) {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    // Provide scoped helpers that use the same client
    const clientQueryAll = async (sql, params = []) => {
      const { rows } = await client.query(tagSql(toPgPlaceholders(sql)), params);
      return rows;
    };
    const clientQueryOne = async (sql, params = []) => {
      const rows = await clientQueryAll(sql, params);
      return rows.length > 0 ? rows[0] : null;
    };
    const clientRun = async (sql, params = []) => {
      await client.query(tagSql(toPgPlaceholders(sql)), params);
    };
    const result = await fn({ queryAll: clientQueryAll, queryOne: clientQueryOne, run: clientRun });
    await client.query('COMMIT');
    return result;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

// Convert SQLite-style ? placeholders to PostgreSQL $1, $2, … placeholders
function toPgPlaceholders(sql) {
  let i = 0;
  return sql.replace(/\?/g, () => `$${++i}`);
}

async function initDb() {
  const p = getPool();
  // Create all tables
  await p.query(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      code TEXT UNIQUE NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('admin', 'worker')),
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS plans (
      id TEXT PRIMARY KEY,
      month_label TEXT NOT NULL,
      filename TEXT NOT NULL,
      uploaded_by TEXT NOT NULL,
      total_facilities INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS facilities (
      id TEXT PRIMARY KEY,
      plan_id TEXT NOT NULL,
      serial_no INTEGER NOT NULL,
      name TEXT NOT NULL,
      address TEXT NOT NULL,
      center TEXT NOT NULL,
      facility_code TEXT NOT NULL,
      target_date TEXT DEFAULT '',
      plan_notes TEXT DEFAULT '',
      activity_type TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'available' CHECK(status IN ('available', 'reserved', 'completed')),
      reserved_by_id TEXT,
      reserved_by_name TEXT,
      reserved_at TEXT,
      completed_by_id TEXT,
      completed_by_name TEXT,
      completed_at TEXT,
      visit_outcome TEXT DEFAULT '',
      updated_at TEXT NOT NULL,
      FOREIGN KEY (plan_id) REFERENCES plans(id)
    );

    CREATE TABLE IF NOT EXISTS inspections (
      id TEXT PRIMARY KEY,
      facility_id TEXT NOT NULL,
      plan_id TEXT NOT NULL,
      worker_id TEXT NOT NULL,
      worker_name TEXT NOT NULL,
      samples_json TEXT NOT NULL,
      notes TEXT DEFAULT '',
      gps_lat REAL,
      gps_lng REAL,
      gps_accuracy REAL,
      signature_base64 TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      synced_at TEXT NOT NULL,
      visit_outcome TEXT NOT NULL DEFAULT 'inspected',
      compliance_json TEXT DEFAULT '{}',
      violation_level TEXT NOT NULL DEFAULT 'none',
      representative_name TEXT DEFAULT '',
      representative_phone TEXT DEFAULT '',
      followup_required INTEGER NOT NULL DEFAULT 0,
      followup_date TEXT DEFAULT '',
      client_id TEXT DEFAULT '',
      record_status TEXT NOT NULL DEFAULT 'valid',
      FOREIGN KEY (facility_id) REFERENCES facilities(id)
    );

    CREATE TABLE IF NOT EXISTS activity_feed (
      id TEXT PRIMARY KEY,
      plan_id TEXT NOT NULL,
      facility_id TEXT,
      facility_name TEXT NOT NULL,
      center TEXT DEFAULT '',
      worker_id TEXT NOT NULL,
      worker_name TEXT NOT NULL,
      action TEXT NOT NULL CHECK(action IN ('reserved','released','expired','completed','unlocked','plan_uploaded')),
      summary TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);

  // ── Migrations: permanent establishments registry, monthly plans, worker centers ──
  await p.query(`
    CREATE TABLE IF NOT EXISTS establishments (
      id TEXT PRIMARY KEY,
      facility_code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      address TEXT DEFAULT '',
      center TEXT NOT NULL,
      activity_type TEXT DEFAULT '',
      owner TEXT DEFAULT '',
      phone TEXT DEFAULT '',
      water_qty TEXT DEFAULT '',
      treatment_unit TEXT DEFAULT '',
      status_raw TEXT DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      last_visit_date TEXT DEFAULT '',
      source_file TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
  // جلسات الدخول (لها مدة صلاحية تُدار من السيرفر فقط)
  await p.query(`
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    )
  `);
  await p.query(`CREATE INDEX IF NOT EXISTS idx_sessions_exp ON sessions(expires_at)`);
  // شهور مسح الأدمن خطتها — النظام ما يعيدش إنشاءها تلقائياً (إلا لو الأدمن أنشأها يدوياً)
  await p.query(`
    CREATE TABLE IF NOT EXISTS deleted_plan_months (
      plan_month TEXT PRIMARY KEY,
      deleted_at TEXT NOT NULL,
      deleted_by TEXT NOT NULL DEFAULT ''
    )
  `);
  await p.query(`ALTER TABLE plans ADD COLUMN IF NOT EXISTS plan_month TEXT`);
  await p.query(`ALTER TABLE plans ADD COLUMN IF NOT EXISTS generated_by TEXT DEFAULT 'manual'`);
  await p.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS assigned_centers TEXT NOT NULL DEFAULT '[]'`);
  await p.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS home_center TEXT DEFAULT ''`);
  await p.query(`UPDATE plans SET plan_month = '2026-11' WHERE plan_month IS NULL AND month_label = 'خطة نوفمبر 2026'`);
  await p.query(`ALTER TABLE establishments ADD COLUMN IF NOT EXISTS baseline_visit_date TEXT DEFAULT ''`);
  await p.query(`ALTER TABLE establishments ADD COLUMN IF NOT EXISTS reinspect_flag INTEGER NOT NULL DEFAULT 0`);
  // only for places never inspected in the app: otherwise the app's own date would pose as the sheet's
  await p.query(`UPDATE establishments SET baseline_visit_date = last_visit_date WHERE COALESCE(baseline_visit_date, '') = ''
    AND NOT EXISTS (SELECT 1 FROM inspections i JOIN facilities f ON f.id = i.facility_id WHERE f.facility_code = establishments.facility_code)`);
  await p.query(`ALTER TABLE activity_feed ADD COLUMN IF NOT EXISTS inspection_id TEXT`);
  await p.query(`ALTER TABLE activity_feed DROP CONSTRAINT IF EXISTS activity_feed_action_check`);
  await p.query(`ALTER TABLE inspections ADD COLUMN IF NOT EXISTS reject_reason TEXT DEFAULT ''`);
  // v2: worker-entered inspection day + carry-over tracking
  await p.query(`ALTER TABLE inspections ADD COLUMN IF NOT EXISTS visit_date TEXT DEFAULT ''`);
  await p.query(`UPDATE inspections SET visit_date = SUBSTRING(created_at, 1, 10) WHERE COALESCE(visit_date, '') = ''`);
  await p.query(`ALTER TABLE facilities ADD COLUMN IF NOT EXISTS carried_from TEXT DEFAULT ''`);
  // v3: follow-up visits + the admin's conformity decision per sample
  await p.query(`ALTER TABLE inspections ADD COLUMN IF NOT EXISTS is_followup INTEGER NOT NULL DEFAULT 0`);
  await p.query(`ALTER TABLE inspections ADD COLUMN IF NOT EXISTS review_json TEXT DEFAULT '{}'`);
  await p.query(`CREATE INDEX IF NOT EXISTS idx_fac_code ON facilities(facility_code)`);
  // التسلسل اليدوي للمنشآت المضافة من التطبيق
  await p.query(`ALTER TABLE establishments ADD COLUMN IF NOT EXISTS serial_no INTEGER`);
  // نوع الصرف حسب شيت الإكسيل: صناعي / آدمي / صناعي وآدمي
  await p.query(`ALTER TABLE establishments ADD COLUMN IF NOT EXISTS discharge_type TEXT DEFAULT ''`);
  await p.query(`CREATE INDEX IF NOT EXISTS idx_fac_serial ON facilities(serial_no)`);
  // فصل الأقسام المدمجة القديمة (مطعم/مطبخ، محطة/خدمات، مزرعة/مجزر) إلى قسم واحد لكل منشأة
  {
    const { detectActivityType } = require('./utils/centerParser');
    const fallback = { 'مطعم/مطبخ': 'مطعم', 'محطة/خدمات': 'محطة وقود', 'مزرعة/مجزر': 'مزرعة' };
    for (const table of ['establishments', 'facilities']) {
      const { rows: old } = await p.query(`SELECT id, name, activity_type FROM ${table} WHERE activity_type LIKE '%/%'`);
      const byType = {};
      for (const r of old) {
        let t = detectActivityType(r.name);
        if (t === 'أخرى') t = fallback[r.activity_type] || 'أخرى';
        (byType[t] = byType[t] || []).push(r.id);
      }
      for (const [t, ids] of Object.entries(byType)) {
        await p.query(`UPDATE ${table} SET activity_type = $1 WHERE id = ANY($2)`, [t, ids]);
      }
      if (old.length) console.log(`✅ فصل أقسام النشاط: ${old.length} صف في ${table}`);
    }
  }
  await p.query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_plans_month ON plans(plan_month) WHERE plan_month IS NOT NULL`);
  await p.query(`CREATE INDEX IF NOT EXISTS idx_est_center ON establishments(center, is_active)`);

  // Indexes
  await p.query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_insp_client ON inspections(client_id) WHERE client_id <> ''`);
  await p.query(`CREATE INDEX IF NOT EXISTS idx_fac_plan ON facilities(plan_id, status)`);
  await p.query(`CREATE INDEX IF NOT EXISTS idx_insp_plan ON inspections(plan_id, facility_id)`);

  // Seed default users if table is empty
  const { rows } = await p.query('SELECT COUNT(*) AS cnt FROM users');
  if (parseInt(rows[0].cnt, 10) === 0) {
    const now = new Date().toISOString();
    const seedUsers = [
      { id: uuidv4(), name: 'مدير النظام (الأدمن)', code: 'ADMIN-2026', role: 'admin' },
      { id: uuidv4(), name: 'أحمد علي', code: 'W101', role: 'worker' },
      { id: uuidv4(), name: 'محمد حسن', code: 'W102', role: 'worker' },
      { id: uuidv4(), name: 'كريم محمود', code: 'W103', role: 'worker' },
    ];
    for (const u of seedUsers) {
      await p.query(
        'INSERT INTO users (id, name, code, role, active, created_at) VALUES ($1, $2, $3, $4, 1, $5)',
        [u.id, u.name, u.code, u.role, now]
      );
    }
    console.log('✅ Seeded default users (admin + 3 workers)');
  }

  // last, so that startup migrations don't fill the history
  await installAuditLog(p);

  return p;
}

module.exports = { initDb, queryAll, queryOne, run, transaction, getPool };
