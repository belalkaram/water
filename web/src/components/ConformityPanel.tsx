import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { COLORS } from '../theme';
import { LEVEL_LABELS, formatYmd } from '../constants';
import type { ConformityItem, ConformityVerdict } from '../types';

type Filter = 'pending' | 'non_conforming' | 'conforming';

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'pending', label: 'محتاجة قرار' },
  { key: 'non_conforming', label: 'غير مطابقة' },
  { key: 'conforming', label: 'مطابقة' },
];

const VERDICTS: { key: ConformityVerdict; label: string; color: string }[] = [
  { key: 'non_conforming', label: 'غير مطابقة', color: COLORS.red },
  { key: 'conforming', label: 'مطابقة', color: COLORS.green },
];

const stateOf = (s: ConformityItem['samples'][number]): Filter => s.review?.verdict || 'pending';

/** «المطابقة» (admin only): the admin decides whether each suspect sample really is non-conforming */
export const ConformityPanel: React.FC = () => {
  const [items, setItems] = useState<ConformityItem[]>([]);
  const [filter, setFilter] = useState<Filter>('pending');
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

  const count = (f: Filter) => items.reduce((n, x) => n + x.samples.filter((s) => stateOf(s) === f).length, 0);
  const shown = items
    .map((x) => ({ ...x, samples: x.samples.filter((s) => stateOf(s) === filter) }))
    .filter((x) => x.samples.length);

  return (
    <section
      style={{
        backgroundColor: COLORS.surface, border: `1px solid ${COLORS.border}`, borderRadius: '16px', padding: '14px',
        display: 'flex', flexDirection: 'column', gap: '10px', flexShrink: 0,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h3 style={{ fontSize: '15px', fontWeight: '800', color: COLORS.ink }}>المطابقة</h3>
        <button type="button" onClick={load} style={{ fontSize: '12px', fontWeight: '700', color: COLORS.primary }}>
          تحديث
        </button>
      </div>

      <div className="fb-seg" role="radiogroup" aria-label="حالة المطابقة">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            role="radio"
            aria-checked={filter === f.key}
            className={`fb-seg-btn${filter === f.key ? ' fb-seg-on' : ''}`}
            onClick={() => setFilter(f.key)}
          >
            <span className="fb-seg-label">{f.label}</span>
            <span className="fb-seg-badge">{count(f.key)}</span>
          </button>
        ))}
      </div>

      {error && <div style={{ color: COLORS.red, fontSize: '12px' }}>{error}</div>}
      {!error && shown.length === 0 && (
        <div style={{ color: COLORS.muted, fontSize: '13px', textAlign: 'center', padding: '10px' }}>
          {loading ? 'جارٍ التحميل...' : 'مفيش عينات هنا.'}
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '60vh', overflowY: 'auto' }}>
        {shown.map((item) => (
          <div key={item.id} style={{ border: `1px solid ${COLORS.border}`, borderRadius: '12px', padding: '10px', backgroundColor: COLORS.bg }}>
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
                    const on = s.review?.verdict === v.key;
                    return (
                      <button
                        key={v.key}
                        type="button"
                        aria-pressed={on}
                        disabled={busy === `${item.id}:${s.id}`}
                        onClick={() => decide(item, s.id, on ? null : v.key)}
                        style={{
                          padding: '7px 16px', borderRadius: '8px', fontSize: '12px', fontWeight: '800',
                          border: `1.5px solid ${v.color}`, backgroundColor: on ? v.color : 'transparent', color: on ? '#FFFFFF' : v.color,
                        }}
                      >
                        {v.label}
                      </button>
                    );
                  })}
                  {s.review && <span style={{ fontSize: '11px', color: COLORS.muted }}>قرار {s.review.by}</span>}
                </div>
              </div>
            ))}
          </div>
        ))}
      </div>
    </section>
  );
};
