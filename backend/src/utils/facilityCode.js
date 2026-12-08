// Each city has its own code letters, and a new establishment's number must come AFTER the highest one used.
const CODE_PREFIXES = {
  'أشمون': 'A', 'الباجور': 'B', 'الشهداء': 'H', 'بركة السبع': 'R', 'تلا': 'T',
  'سرس الليان': 'L', 'شبين الكوم': 'SH', 'قويسنا': 'QA', 'قويسنا المنطقة الصناعية': 'Q', 'منوف': 'M',
};

// query = queryAll (or a transaction's queryAll). Looks at the registry AND every plan row.
async function lastCodeNumber(queryAll, center) {
  const prefix = CODE_PREFIXES[center];
  // «SH64-2» counts as 64. «Q…» does not match «QA…».
  const pattern = new RegExp(`^${prefix}(\\d+)(-\\d+)?$`);
  const rows = await queryAll(
    `SELECT facility_code FROM establishments WHERE facility_code LIKE ?
     UNION SELECT facility_code FROM facilities WHERE facility_code LIKE ?`,
    [`${prefix}%`, `${prefix}%`]
  );
  return rows.reduce((max, r) => {
    const m = String(r.facility_code).trim().toUpperCase().match(pattern);
    return m ? Math.max(max, Number(m[1])) : max;
  }, 0);
}

// '' when the code is acceptable, otherwise the message to show
function codeError(center, code, last) {
  const prefix = CODE_PREFIXES[center];
  const m = code.match(new RegExp(`^${prefix}(\\d{1,7})$`));
  if (!m) return `كود ${center} لازم يكون ${prefix} وبعدها رقم (مثال: ${prefix}${last + 1})`;
  if (Number(m[1]) <= last) return `آخر كود في ${center} هو ${prefix}${last} — ابدأ من ${prefix}${last + 1}`;
  return '';
}

module.exports = { CODE_PREFIXES, lastCodeNumber, codeError };
