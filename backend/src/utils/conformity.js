// «المطابقة»: which inspections need the admin's decision, and why.
// A sample is suspect when its reading is outside the sewer discharge limits; an inspection is suspect
// when the worker recorded a violation. The checklist alone does not count (most places answer «لا» to something).
const C = require('../constants');

function sampleReasons(s) {
  const out = [];
  if (s.ph !== null && s.ph !== undefined && (s.ph < C.PH_MIN || s.ph > C.PH_MAX)) {
    out.push(`pH ${s.ph} خارج الحدود (${C.PH_MIN} – ${C.PH_MAX})`);
  }
  if (s.temperature !== null && s.temperature !== undefined && s.temperature > C.TEMP_MAX) {
    out.push(`الحرارة ${s.temperature}°م أعلى من ${C.TEMP_MAX}°م`);
  }
  return out;
}

// Returns null when nothing about the inspection needs a decision
function suspectInspection(violationLevel, samples) {
  const flagged = samples.map((s) => ({ ...s, reasons: sampleReasons(s) }));
  const level = violationLevel && violationLevel !== 'none' ? violationLevel : 'none';
  if (level === 'none' && !flagged.some((s) => s.reasons.length)) return null;
  // with a recorded violation every sample is up for decision; otherwise only the out-of-range ones
  return { level, samples: level === 'none' ? flagged.filter((s) => s.reasons.length) : flagged };
}

module.exports = { suspectInspection, sampleReasons };
