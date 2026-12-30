// «المطابقة»: what in an inspection counts against each sample.
// A sample is suspect when its reading is outside the sewer discharge limits, or when the worker recorded a
// violation on the inspection (then every sample of it is). The checklist alone does not count (most places
// answer «لا» to something). The admin's decision overrides either way.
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

function reviewInspection(violationLevel, samples) {
  const level = violationLevel && violationLevel !== 'none' ? violationLevel : 'none';
  return {
    level,
    samples: samples.map((s) => {
      const reasons = sampleReasons(s);
      return { ...s, reasons, suspect: level !== 'none' || reasons.length > 0 };
    }),
  };
}

module.exports = { reviewInspection, sampleReasons };
