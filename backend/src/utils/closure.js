// «مغلق نهائياً»: the place no longer exists as an establishment. It stays in the registry (closed list)
// but never enters or is carried into a plan. A temporary closure found during a visit is a different
// thing: the visit outcome «المنشأة مغلقة», which is carried to the next month.
const CLOSED_FOR_GOOD = 'مغلق نهائي';

// Returns the number of plan rows removed: untouched rows in the plan of `ym` and later ones.
// Rows someone reserved or inspected, and older plans, are kept as history.
async function closeForGood({ queryAll, run }, code, ym) {
  await run(
    'UPDATE establishments SET is_active = 0, status_raw = ?, reinspect_flag = 0, updated_at = ? WHERE facility_code = ?',
    [CLOSED_FOR_GOOD, new Date().toISOString(), code]
  );
  const open = await queryAll(
    `SELECT f.id, f.plan_id FROM facilities f JOIN plans p ON p.id = f.plan_id
     WHERE f.facility_code = ? AND f.status = 'available' AND p.plan_month >= ?
       AND NOT EXISTS (SELECT 1 FROM inspections i WHERE i.facility_id = f.id)`,
    [code, ym]
  );
  for (const row of open) {
    await run('DELETE FROM activity_feed WHERE facility_id = ?', [row.id]);
    await run('DELETE FROM facilities WHERE id = ?', [row.id]);
    await run('UPDATE plans SET total_facilities = GREATEST(0, total_facilities - 1) WHERE id = ?', [row.plan_id]);
  }
  return open.length;
}

// Back to active. Plan rows are not recreated: the normal due rules pick it up in the next generated plan.
async function reopen({ run }, code) {
  await run(
    "UPDATE establishments SET is_active = 1, status_raw = 'Open', updated_at = ? WHERE facility_code = ?",
    [new Date().toISOString(), code]
  );
}

module.exports = { CLOSED_FOR_GOOD, closeForGood, reopen };
