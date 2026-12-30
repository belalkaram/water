import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { COLORS } from '../theme';
import { LEVEL_LABELS, formatYmd } from '../constants';
import { FilterBar } from '../components/FilterBar';
import type { ConformityItem, ConformityVerdict } from '../types';

type State = 'pending' | 'non_conforming' | 'conforming';
type Filter = 'all' | State;

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'الكل' },
  { key: 'pending', label: 'محتاجة قرار' },
  { key: 'non_conforming', label: 'غير مطابقة' },
  { key: 'conforming', label: 'مطابقة' },
];

const VERDICTS: { key: ConformityVerdict; label: string; color: string }[] = [
  { key: 'non_conforming', label: 'غير مطابقة', color: COLORS.red },
  { key: 'conforming', label: 'مطابقة', color: COLORS.green },
];

// the admin's decision wins; without one, a sample with nothing against it counts as conforming
const stateOf = (s: ConformityItem['samples'][number]): State => s.review?.verdict || (s.suspect ? 'pending' : 'conforming');

// month of the visit itself, as YYYY-MM. The months start at December 2026 (the owner's data reset):
// the few visits dated just before it belong to the December plan and are counted there.
const FIRST_MONTH = '2026-12';
const monthOf = (x: ConformityItem) => {
  const ym = (x.visit_date || x.created_at).slice(0, 7);
  return ym < FIRST_MONTH ? FIRST_MONTH : ym;
};
const monthLabel = (ym: string) => new Date(`${ym}-01T12:00:00`).toLocaleDateString('ar-EG-u-nu-latn', { month: 'long', year: 'numeric' });

/** «المطابقة» (admin only): the samples of every inspection, and whether each one is conforming */
export const ConformityScreen: React.FC = () => {
  const [items, setItems] = useState<ConformityItem[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  const [center, setCenter] = useState('الكل');
  const [month, setMonth] = useState('all');
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      setItems((await api.getConformity()).items);
    } catch (err: any) {
      setError('تعذر تحميل العينات: ' + err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // pressing the chosen verdict again takes it back
  const decide = async (item: ConformityItem, sampleId: string, verdict: ConformityVerdict | null) => {
    setBusy(`${item.id}:${sampleId}`);
    try {
      const { review } = await api.setConformity(item.id, sampleId, verdict);
      setItems((prev) => prev.map((x) => (x.id !== item.id ? x
        : { ...x, samples: x.samples.map((s) => (s.id === sampleId ? { ...s, review } : s)) })));
    } catch (err: any) {
      alert('تعذر حفظ القرار: ' + err.message);
    } finally {
      setBusy('');
    }
  };

  const q = search.trim().toLowerCase();
  const matching = items.filter((x) => !q || [x.facility_name, x.facility_code, x.worker_name].some((v) => (v || '').toLowerCase().includes(q)));
  const inMonth = (x: ConformityItem) => month === 'all' || monthOf(x) === month;
  const inCenter = (x: ConformityItem) => center === 'الكل' || x.center === center;
  const scoped = matching.filter((x) => inMonth(x) && inCenter(x));
  const months = Array.from(new Set(items.map(monthOf))).sort().reverse();
  const count = (f: Filter) => scoped.reduce((n, x) => n + x.samples.filter((s) => f === 'all' || stateOf(s) === f).length, 0);
  const shown = scoped
    .map((x) => ({ ...x, samples: x.samples.filter((s) => filter === 'all' || stateOf(s) === filter) }))
    .filter((x) => x.samples.length);
  const centers = Array.from(new Set(items.map((x) => x.center))).sort();
  const samplesIn = (list: ConformityItem[]) => list.reduce((n, x) => n + x.samples.length, 0);

  return (
    <div
      className="scroll-container screen"
      style={{ flex: 1, padding: '14px', display: 'flex', flexDirection: 'column', gap: '10px', paddingBottom: '80px' }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h2 style={{ fontSize: '17px', fontWeight: '800', color: COLORS.ink }}>المطابقة</h2>
        <button type="button" onClick={load} style={{ fontSize: '12px', fontWeight: '700', color: COLORS.primary }}>
          تحديث
        </button>
      </div>

      <div
        style={{ backgroundColor: COLORS.surface, border: `1px solid ${COLORS.border}`, borderRadius: '16px', padding: '12px', flexShrink: 0 }}
      >
        <FilterBar
          dropdowns={[{
            key: 'month',
            label: 'الشهر',
            value: month,
            onChange: setMonth,
            defaultValue: 'all',
            options: [
              { value: 'all', label: 'كل الشهور', badge: samplesIn(matching.filter(inCenter)) },
              ...months.map((m) => ({ value: m, label: monthLabel(m), badge: samplesIn(matching.filter((x) => inCenter(x) && monthOf(x) === m)) })),
            ],
          }, {
            key: 'center',
            label: 'المدينة',
            value: center,
            onChange: setCenter,
            defaultValue: 'الكل',
            options: [
              { value: 'الكل', label: 'كل المدن', badge: samplesIn(matching.filter(inMonth)) },
              ...centers.map((c) => ({ value: c, label: c, badge: samplesIn(matching.filter((x) => inMonth(x) && x.center === c)) })),
            ],
          }]}
          search={{ value: search, onChange: setSearch, placeholder: 'ابحث باسم المنشأة، الكود، أو الموظف...' }}
          segmented={{
            label: 'المطابقة',
            value: filter,
            onChange: (v) => setFilter(v as Filter),
            defaultValue: 'all',
            options: FILTERS.map((f) => ({ value: f.key, label: f.label, badge: count(f.key) })),
          }}
        />
      </div>

      {error && <div style={{ color: COLORS.red, fontSize: '12px' }}>{error}</div>}
      {!error && shown.length === 0 && (
        <div style={{ color: COLORS.muted, fontSize: '13px', textAlign: 'center', padding: '10px' }}>
          {loading ? 'جارٍ التحميل...' : 'مفيش عينات هنا.'}
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        {shown.map((item) => (
          <div key={item.id} style={{ border: `1px solid ${COLORS.border}`, borderRadius: '12px', padding: '10px', backgroundColor: COLORS.surface, flexShrink: 0 }}>
            <div style={{ fontSize: '14px', fontWeight: '800', color: COLORS.ink }}>
              {item.facility_name} <span style={{ fontSize: '12px', color: COLORS.muted }}>({item.facility_code})</span>
            </div>
            <div style={{ fontSize: '11px', color: COLORS.muted, marginTop: '2px' }}>
              {item.center} • {formatYmd(item.visit_date || item.created_at)} • {item.worker_name} • {item.month_label}
            </div>
            {item.violation_level !== 'none' && (
              <div style={{ fontSize: '12px', fontWeight: '700', color: COLORS.red, marginTop: '4px' }}>
                الموظف سجّل مخالفة {LEVEL_LABELS[item.violation_level]}
              </div>
            )}
            {item.notes && <div style={{ fontSize: '12px', color: COLORS.ink, marginTop: '4px' }}>ملاحظات: {item.notes}</div>}

            {item.samples.map((s) => (
              <div key={s.id} style={{ borderTop: `1px dashed ${COLORS.border}`, marginTop: '8px', paddingTop: '8px' }}>
                <div style={{ fontSize: '13px', color: COLORS.ink }}>
                  {s.code ? `${s.code} — ` : ''}<strong>{s.name}</strong> ({s.type}) × {s.count}
                  {s.ph != null && ` • pH ${s.ph}`}
                  {s.temperature != null && ` • ${s.temperature}°م`}
                </div>
                {s.reasons.map((r) => (
                  <div key={r} style={{ fontSize: '12px', color: COLORS.red, fontWeight: '700' }}>{r}</div>
                ))}
                <div style={{ display: 'flex', gap: '6px', marginTop: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                  {VERDICTS.map((v) => {
                    const chosen = s.review?.verdict === v.key;
                    const on = stateOf(s) === v.key;
                    return (
                      <button
                        key={v.key}
                        type="button"
                        aria-pressed={on}
                        disabled={busy === `${item.id}:${s.id}`}
                        onClick={() => decide(item, s.id, chosen ? null : v.key)}
                        style={{
                          padding: '7px 16px', borderRadius: '8px', fontSize: '12px', fontWeight: '800',
                          border: `1.5px solid ${v.color}`, backgroundColor: on ? v.color : 'transparent', color: on ? '#FFFFFF' : v.color,
                        }}
                      >
                        {v.label}
                      </button>
                    );
                  })}
                  <span style={{ fontSize: '11px', color: COLORS.muted }}>
                    {s.review ? `قرار ${s.review.by}` : s.suspect ? '' : 'تلقائي — مفيش ملاحظات'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
};
