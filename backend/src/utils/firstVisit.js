// «أول معاينة»: the establishment of a plan row has no inspection before that plan's month.
// Two sources say it was inspected before:
//  - the date imported from the Excel sheet (baseline_visit_date). A baseline that is not OLDER than the first
//    inspection recorded in the app is not from the sheet (it used to be copied from the app's own date), so
//    it does not count.
//  - an inspection recorded in the app in an earlier month's plan.
const VISITS = "i.record_status IN ('valid', 'superseded') AND i.visit_outcome = 'inspected'";

async function firstVisitCodes(queryAll, planId) {
  const rows = await queryAll(
    `SELECT DISTINCT f.facility_code FROM facilities f JOIN plans p ON p.id = f.plan_id
     WHERE f.plan_id = ?
       AND NOT EXISTS (
         SELECT 1 FROM establishments e WHERE e.facility_code = f.facility_code
           AND COALESCE(e.baseline_visit_date, '') <> ''
           AND e.baseline_visit_date < COALESCE((
             SELECT MIN(i.visit_date) FROM inspections i JOIN facilities x ON x.id = i.facility_id
             WHERE x.facility_code = e.facility_code AND i.visit_date <> '' AND ${VISITS}), '9999'))
       AND NOT EXISTS (
         SELECT 1 FROM inspections i JOIN facilities x ON x.id = i.facility_id JOIN plans q ON q.id = x.plan_id
         WHERE x.facility_code = f.facility_code AND q.plan_month < p.plan_month AND ${VISITS})`,
    [planId]
  );
  return new Set(rows.map((r) => r.facility_code));
}

module.exports = { firstVisitCodes };
