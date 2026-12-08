// An inspection belongs to the plan of the month it was done in. When it is recorded on a row of an
// OLDER plan, use (or add) the establishment's row in the visit month's plan instead.
// The old row stays unfinished, as history. If the visit month has no plan, nothing changes.
async function visitMonthRow({ queryOne, run, newId }, facility, visitDate) {
  const month = String(visitDate || '').slice(0, 7);
  const own = await queryOne('SELECT plan_month FROM plans WHERE id = ?', [facility.plan_id]);
  if (!own?.plan_month || !facility.facility_code || month <= own.plan_month) return facility;
  const plan = await queryOne('SELECT id FROM plans WHERE plan_month = ?', [month]);
  if (!plan) return facility;

  // same lock as the direct visit from «عرض المنشآت»: one row per code per plan
  await queryOne('SELECT pg_advisory_xact_lock(7340022)');
  const find = () => queryOne(
    'SELECT * FROM facilities WHERE plan_id = ? AND facility_code = ? ORDER BY serial_no LIMIT 1',
    [plan.id, facility.facility_code]
  );
  const existing = await find();
  if (existing) return existing;

  const max = await queryOne('SELECT COALESCE(MAX(serial_no), 0) AS m FROM facilities WHERE plan_id = ?', [plan.id]);
  await run(
    `INSERT INTO facilities (id, plan_id, serial_no, name, address, center, facility_code, target_date, plan_notes, activity_type, status, updated_at, carried_from)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'available', ?, '')`,
    [newId(), plan.id, Number(max.m) + 1, facility.name, facility.address, facility.center, facility.facility_code,
      visitDate, 'معاينة من خطة شهر سابق', facility.activity_type, new Date().toISOString()]
  );
  await run('UPDATE plans SET total_facilities = (SELECT COUNT(*) FROM facilities WHERE plan_id = ?) WHERE id = ?', [plan.id, plan.id]);
  return find();
}

module.exports = { visitMonthRow };
