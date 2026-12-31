import React, { useEffect, useMemo, useState } from 'react';
import { FeedItemSkeleton, SkeletonList } from '../components/Skeleton';
import { COLORS } from '../theme';
import type { ActivityItem, AddedEstablishment, MonthlyPlan } from '../types';
import { api } from '../api';
import { FilterBar } from '../components/FilterBar';
import { BottomSheet } from '../components/BottomSheet';
import { usePersistedState } from '../utils/usePersistedState';
import {
  CarIcon,
  CheckCircleIcon,
  ClipboardListIcon,
  ClockIcon,
  FilterIcon,
  LockIcon,
  MapPinIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  SearchIcon,
  Trash2Icon,
  UnlockIcon,
  XIcon,
} from '../components/Icons';

interface Props {
  feed: ActivityItem[];
  onRefresh: () => void;
  refreshing: boolean;
  loading?: boolean;
  onSelectFacilityId?: (facilityId: string) => void;
  onResumeInspection: (facilityId: string) => void;
  userId: string;
  isAdmin?: boolean;
  plans: MonthlyPlan[];
  selectedPlanId: string;
  onSelectPlan: (id: string) => void;
}

// Every kind of entry the log can hold. A finished visit is split by how it ended.
// «مغلق معاينة» (found closed during a visit, carried to next month) is not «مغلق نهائياً» (leaves the plans).
const ACTIVITY_KINDS = [
  { key: 'inspected', label: 'تمت المعاينة' },
  { key: 'first_visit', label: 'معاينة أول مرة' },
  { key: 'followup', label: 'زيارة متابعة' },
  { key: 'visit_closed', label: 'مغلق معاينة' },
  { key: 'refused', label: 'رفض المعاينة' },
  { key: 'not_found', label: 'غير موجودة بالعنوان' },
  { key: 'visit_other', label: 'زيارة: سبب آخر' },
  { key: 'unfinished', label: 'معاينة لم تنتهِ' },
  { key: 'reserved', label: 'حجز (في الطريق)' },
  { key: 'released', label: 'إلغاء حجز' },
  { key: 'expired', label: 'حجز انتهت مدته' },
  { key: 'closed_for_good', label: 'مغلق نهائياً' },
  { key: 'reopened', label: 'رجوع منشأة نشطة' },
  { key: 'reopened_visit', label: 'إعادة فتح للمعاينة' },
  { key: 'rejected', label: 'معاينة رفضها الأدمن' },
  { key: 'facility_created', label: 'إضافة منشأة' },
  { key: 'facility_updated', label: 'تعديل بيانات منشأة' },
  { key: 'facility_deleted', label: 'حذف منشأة' },
  { key: 'carried_over', label: 'ترحيل من شهر سابق' },
  { key: 'plan_uploaded', label: 'رفع خطة' },
] as const;

type ActivityKind = (typeof ACTIVITY_KINDS)[number]['key'];

const KIND_LABELS = Object.fromEntries(ACTIVITY_KINDS.map((k) => [k.key, k.label])) as Record<ActivityKind, string>;

function kindOf(item: ActivityItem): ActivityKind {
  switch (item.action) {
    case 'completed':
      if (item.is_followup) return 'followup';
      if (item.visit_outcome === 'closed') return 'visit_closed';
      if (item.visit_outcome === 'other') return 'visit_other';
      if (item.visit_outcome === 'refused' || item.visit_outcome === 'not_found') return item.visit_outcome;
      return 'inspected';
    case 'visit_added':
      return 'unfinished';
    case 'unlocked':
    case 'reset_reopen':
    case 'reset_wipe':
    case 'bulk_reset':
      return 'reopened_visit';
    default:
      return item.action;
  }
}

// «أول مرة» sits on top of the other kinds: those entries are also «تمت المعاينة» (or a follow-up)
const matchesKind = (item: ActivityItem, kind: ActivityKind) =>
  kind === 'first_visit' ? Boolean(item.first_visit) : kindOf(item) === kind;

function renderActionBadge(kind: ActivityKind) {
  switch (kind) {
    case 'visit_closed':
    case 'closed_for_good': {
      const [bg, fg] = kind === 'visit_closed' ? [COLORS.amberSoft, COLORS.amber] : [COLORS.redSoft, COLORS.red];
      return (
        <span
          style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: '24px', height: '24px', borderRadius: '6px', backgroundColor: bg }}
        >
          <LockIcon size={14} color={fg} />
        </span>
      );
    }
    case 'reserved':
      return (
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: '24px',
            height: '24px',
            borderRadius: '6px',
            backgroundColor: COLORS.amberSoft,
            color: COLORS.amber,
          }}
        >
          <CarIcon size={14} color={COLORS.amber} />
        </span>
      );
    case 'released':
      return (
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: '24px',
            height: '24px',
            borderRadius: '6px',
            backgroundColor: 'var(--bg-f1f5f9)',
            color: COLORS.muted,
          }}
        >
          <RotateCcwIcon size={14} color={COLORS.muted} />
        </span>
      );
    case 'expired':
      return (
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: '24px',
            height: '24px',
            borderRadius: '6px',
            backgroundColor: COLORS.redSoft,
            color: COLORS.red,
          }}
        >
          <ClockIcon size={14} color={COLORS.red} />
        </span>
      );
    case 'followup':
    case 'inspected':
      return (
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: '24px',
            height: '24px',
            borderRadius: '6px',
            backgroundColor: COLORS.greenSoft,
            color: COLORS.green,
          }}
        >
          <CheckCircleIcon size={14} color={COLORS.green} />
        </span>
      );
    case 'reopened_visit':
      return (
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: '24px',
            height: '24px',
            borderRadius: '6px',
            backgroundColor: COLORS.amberSoft,
            color: COLORS.amber,
          }}
        >
          <UnlockIcon size={14} color={COLORS.amber} />
        </span>
      );
    default:
      return (
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: '24px',
            height: '24px',
            borderRadius: '6px',
            backgroundColor: 'var(--bg-e0f2fe)',
            color: COLORS.primary,
          }}
        >
          <ClipboardListIcon size={14} color={COLORS.primary} />
        </span>
      );
  }
}

// The «منشآت جديدة» months: December 2026 (the owner's data reset) up to the current month, newest first
const FIRST_MONTH = '2026-12';
function addedMonths() {
  const months: { value: string; label: string }[] = [];
  const now = new Date();
  const [y, m] = FIRST_MONTH.split('-').map(Number);
  for (let d = new Date(y, m - 1, 1, 12); d <= now || months.length === 0; d.setMonth(d.getMonth() + 1)) {
    months.unshift({
      value: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`,
      label: d.toLocaleDateString('ar-EG-u-nu-latn', { month: 'long', year: 'numeric' }),
    });
  }
  return months;
}

const choiceStyle: React.CSSProperties = {
  display: 'flex', flexDirection: 'column', gap: '2px', alignItems: 'flex-start', textAlign: 'right',
  padding: '12px', borderRadius: '12px', backgroundColor: 'transparent', fontSize: '13px',
};
const choiceHint: React.CSSProperties = { fontSize: '11px', color: COLORS.muted };

export const FeedScreen: React.FC<Props> = ({
  feed, onRefresh, refreshing, loading = false, onSelectFacilityId, onResumeInspection, userId, isAdmin = false, plans, selectedPlanId, onSelectPlan,
}) => {
  const [busy, setBusy] = useState(false);
  const planLabel = plans.find((p) => p.id === selectedPlanId)?.month_label || 'هذه الخطة';

  // Admin: delete one entry / all entries of the selected plan (removed for every employee).
  // An entry that records a visit asks first: only the line, or the visit too (the place goes back to the plan).
  const [pendingDelete, setPendingDelete] = useState<ActivityItem | null>(null);

  const removeLine = async (item: ActivityItem) => {
    setBusy(true);
    try {
      await api.deleteFeedItem(item.id);
      setPendingDelete(null);
      onRefresh();
    } catch (err: any) {
      alert('تعذر الحذف: ' + err.message);
    } finally {
      setBusy(false);
    }
  };

  const removeVisit = async (item: ActivityItem) => {
    if (!window.confirm('مسح المعاينة نهائي: كل زيارات المنشأة دي في الخطة دي (بعيناتها وزيارات المتابعة) وكل سطورها في السجل هتتمسح. تأكيد؟')) return;
    setBusy(true);
    try {
      await api.resetFacility('', item.facility_id!, 'wipe');
      setPendingDelete(null);
      onRefresh();
      alert('اتمسحت المعاينة، والمنشأة رجعت للخطة كأنها لسه ما اتعاينتش.');
    } catch (err: any) {
      alert('تعذر مسح المعاينة: ' + err.message);
    } finally {
      setBusy(false);
    }
  };

  const deleteItem = (item: ActivityItem) => {
    if (item.facility_id && (item.action === 'completed' || item.action === 'visit_added')) {
      setPendingDelete(item);
    } else if (window.confirm(`حذف هذا السطر من سجل النشاط؟\n\n«${item.summary}»`)) {
      removeLine(item);
    }
  };

  const clearPlanFeed = async () => {
    if (!selectedPlanId || feed.length === 0) return;
    if (!window.confirm(`حذف كل نشاط ${planLabel} (${feed.length} نشاط) نهائياً؟
سيختفي من عند كل الموظفين ولا يمكن استرجاعه. المعاينات نفسها هتفضل في الخطة.`)) return;
    setBusy(true);
    try {
      const res = await api.clearFeed(selectedPlanId);
      onRefresh();
      alert(`تم حذف ${res.deleted} نشاط`);
    } catch (err: any) {
      alert('تعذر الحذف: ' + err.message);
    } finally {
      setBusy(false);
    }
  };
  const [searchQuery, setSearchQuery] = useState('');
  const [kindFilter, setKindFilter] = usePersistedState<ActivityKind | 'all'>(
    `filters_feed_kind_${userId}`,
    'all',
    ['all', ...ACTIVITY_KINDS.map((k) => k.key)]
  );
  const [centerFilter, setCenterFilter] = usePersistedState<string>(`filters_feed_center_${userId}`, 'الكل');

  // «منشآت جديدة»: picking a month shows the establishments added in it instead of the plan's log
  const [addedMonth, setAddedMonth] = useState('');
  const [added, setAdded] = useState<AddedEstablishment[]>([]);
  const [addedState, setAddedState] = useState<'loading' | 'ready' | string>('ready');
  useEffect(() => {
    if (!addedMonth) return;
    let stale = false;
    setAdded([]);
    setAddedState('loading');
    api.getAddedEstablishments(addedMonth)
      .then((res) => { if (!stale) { setAdded(res.establishments); setAddedState('ready'); } })
      .catch((err) => { if (!stale) setAddedState('تعذر تحميل المنشآت الجديدة: ' + err.message); });
    return () => { stale = true; };
  }, [addedMonth, feed]); // feed changes on «تحديث»

  const shownAdded = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return added.filter((e) => (centerFilter === 'الكل' || e.center === centerFilter)
      && (!q || [e.name, e.facility_code, e.added_by, e.center, e.address].some((v) => v && v.toLowerCase().includes(q))));
  }, [added, searchQuery, centerFilter]);

  // Dynamically extract unique centers present in the feed
  const uniqueCenters = useMemo(() => {
    const centers = new Set<string>();
    (addedMonth ? added : feed).forEach((item) => {
      if (item.center && item.center.trim()) {
        centers.add(item.center.trim());
      }
    });
    return Array.from(centers).sort();
  }, [feed, added, addedMonth]);

  // City + search first, so the count beside each activity kind matches what picking it will show
  const scopedFeed = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return feed.filter((item) => {
      if (centerFilter !== 'الكل' && item.center !== centerFilter) return false;
      if (!q) return true;
      return [item.worker_name, item.summary, item.center].some((v) => v && v.toLowerCase().includes(q));
    });
  }, [feed, searchQuery, centerFilter]);

  const kindCounts = useMemo(() => {
    const counts: Partial<Record<ActivityKind, number>> = {};
    scopedFeed.forEach((item) => {
      const k = kindOf(item);
      counts[k] = (counts[k] || 0) + 1;
      if (item.first_visit) counts.first_visit = (counts.first_visit || 0) + 1;
    });
    return counts;
  }, [scopedFeed]);

  const filteredFeed = useMemo(
    () => (kindFilter === 'all' ? scopedFeed : scopedFeed.filter((item) => matchesKind(item, kindFilter))),
    [scopedFeed, kindFilter]
  );

  const hasActiveFilters = searchQuery.trim() !== '' || kindFilter !== 'all' || centerFilter !== 'الكل';

  return (
    <div
      className="scroll-container screen"
      style={{
        flex: 1,
        padding: '14px',
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
        paddingBottom: '80px',
      }}
    >
      {/* Top Header */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: '2px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <h2 style={{ fontSize: '17px', fontWeight: '800', color: COLORS.ink, margin: 0 }}>
            سجل نشاط الفريق الحي
          </h2>
          <span
            style={{
              fontSize: '11px',
              fontWeight: '700',
              backgroundColor: 'var(--bg-f1f5f9)',
              color: 'var(--fg-475569)',
              padding: '2px 7px',
              borderRadius: '10px',
            }}
          >
            {addedMonth ? shownAdded.length : filteredFeed.length}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        {isAdmin && !addedMonth && feed.length > 0 && (
          <button
            type="button"
            onClick={clearPlanFeed}
            disabled={busy}
            style={{
              color: COLORS.red,
              backgroundColor: COLORS.redSoft,
              fontWeight: '800',
              fontSize: '12px',
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              border: 'none',
              borderRadius: '8px',
              padding: '5px 10px',
              cursor: busy ? 'not-allowed' : 'pointer',
            }}
          >
            <Trash2Icon size={13} color={COLORS.red} />
            <span>{busy ? 'جارٍ الحذف...' : 'مسح النشاط'}</span>
          </button>
        )}
        <button
          type="button"
          onClick={onRefresh}
          style={{
            color: COLORS.primary,
            fontWeight: '700',
            fontSize: '12px',
            display: 'flex',
            alignItems: 'center',
            gap: '4px',
            background: 'none',
            border: 'none',
            cursor: 'pointer',
          }}
        >
          <span style={{ display: 'inline-flex', animation: refreshing ? 'spin 1s linear infinite' : 'none' }}>
            <RefreshCwIcon size={13} color={COLORS.primary} />
          </span>
          <span>{refreshing ? 'جارٍ التحديث...' : 'تحديث'}</span>
        </button>
        </div>
      </div>

      {/* Unified filters */}
      <div
        style={{
          backgroundColor: 'var(--bg-ffffff)',
          borderRadius: '16px',
          padding: '12px',
          border: `1px solid ${COLORS.border}`,
          boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
          flexShrink: 0,
        }}
      >
        <FilterBar
          dropdowns={[
            ...(plans.length > 0 && !addedMonth
              ? [{
                  key: 'plan',
                  label: 'الخطة',
                  value: selectedPlanId,
                  onChange: onSelectPlan,
                  options: plans.map((p) => ({ value: p.id, label: p.month_label })),
                }]
              : []),
            {
              key: 'center',
              label: 'المدينة',
              value: centerFilter,
              onChange: setCenterFilter,
              defaultValue: 'الكل',
              options: [
                { value: 'الكل', label: 'كل المدن', badge: (addedMonth ? added : feed).length },
                ...uniqueCenters.map((c) => ({ value: c, label: c, badge: (addedMonth ? added : feed).filter((i) => i.center === c).length })),
              ],
            },
            {
              key: 'added',
              label: 'منشآت جديدة',
              value: addedMonth,
              onChange: setAddedMonth,
              defaultValue: '',
              options: [{ value: '', label: 'لا' }, ...addedMonths()],
            },
            ...(addedMonth ? [] : [{
              key: 'kind',
              label: 'النشاط',
              value: kindFilter,
              onChange: (v: string) => setKindFilter(v as ActivityKind | 'all'),
              defaultValue: 'all',
              options: [
                { value: 'all', label: 'كل النشاط', badge: scopedFeed.length },
                ...ACTIVITY_KINDS.map((k) => ({ value: k.key, label: k.label, badge: kindCounts[k.key] || 0 })),
              ],
            }]),
          ]}
          search={{ value: searchQuery, onChange: setSearchQuery, placeholder: 'ابحث باسم الموظف، المنشأة، أو الملاحظة...' }}
          resultText={addedMonth ? `${shownAdded.length} منشأة جديدة` : hasActiveFilters ? `عرض ${filteredFeed.length} من ${feed.length} نشاط` : undefined}
        />
      </div>

      {/* Feed List or Empty State */}
      {addedMonth ? (
        addedState !== 'ready' || shownAdded.length === 0 ? (
          addedState === 'loading' ? (
            <SkeletonList count={4}><FeedItemSkeleton /></SkeletonList>
          ) : (
            <div style={{ textAlign: 'center', padding: '50px 20px', color: COLORS.muted, fontSize: '14px' }}>
              {addedState !== 'ready' ? addedState : added.length === 0 ? 'لم تتم إضافة منشآت جديدة في هذا الشهر.' : 'لا توجد منشآت مطابقة للبحث أو المدينة.'}
            </div>
          )
        ) : (
          shownAdded.map((e) => (
            <div
              key={e.id}
              style={{ backgroundColor: COLORS.surface, borderRadius: '14px', padding: '12px 14px', border: `1px solid ${COLORS.border}`, display: 'flex', flexDirection: 'column', gap: '6px' }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '14px', fontWeight: '800', color: COLORS.ink }}>{e.name}</span>
                <span style={{ fontSize: '12px', fontWeight: '800', color: COLORS.primary, direction: 'ltr' }}>{e.facility_code}</span>
              </div>
              <span style={{ fontSize: '12px', color: COLORS.muted }}>
                {[e.center, e.address, e.activity_type].filter(Boolean).join(' • ')}
              </span>
              <span style={{ fontSize: '11px', color: COLORS.muted }}>
                أضافها {e.added_by} — {new Date(e.created_at).toLocaleDateString('ar-EG', { year: 'numeric', month: 'short', day: 'numeric' })}
              </span>
            </div>
          ))
        )
      ) : loading ? (
        <SkeletonList count={6}><FeedItemSkeleton /></SkeletonList>
      ) : feed.length === 0 ? (
        <div
          style={{
            textAlign: 'center',
            padding: '50px 20px',
            color: COLORS.muted,
            fontSize: '14px',
          }}
        >
          لا يوجد نشاط مسجل في الخطة المحددة بعد.
        </div>
      ) : filteredFeed.length === 0 ? (
        <div
          style={{
            textAlign: 'center',
            padding: '40px 20px',
            backgroundColor: 'var(--bg-ffffff)',
            borderRadius: '14px',
            border: `1px solid ${COLORS.border}`,
            color: COLORS.muted,
            fontSize: '13px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '8px' }}>
            <SearchIcon size={32} color={COLORS.muted} />
          </div>
          <p style={{ margin: 0, fontWeight: '600' }}>لا توجد أنشطة مطابقة للبحث أو الفلتر المحدد.</p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setKindFilter('all');
              setCenterFilter('الكل');
            }}
            style={{
              marginTop: '10px',
              padding: '6px 14px',
              backgroundColor: COLORS.primary,
              color: '#FFFFFF',
              borderRadius: '8px',
              fontSize: '12px',
              fontWeight: '700',
              border: 'none',
              cursor: 'pointer',
            }}
          >
            عرض جميع الأنشطة
          </button>
        </div>
      ) : (
        filteredFeed.map((item) => {
          const hasFacility = Boolean(item.facility_id);
          const kind = kindOf(item);
          return (
            <div
              key={item.id}
              onClick={() => {
                if (hasFacility && onSelectFacilityId) {
                  onSelectFacilityId(item.facility_id!);
                }
              }}
              style={{
                backgroundColor: COLORS.surface,
                borderRadius: '14px',
                padding: '12px 14px',
                border: `1px solid ${COLORS.border}`,
                boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
                cursor: hasFacility ? 'pointer' : 'default',
                transition: 'background-color 0.15s ease, border-color 0.15s ease',
              }}
              onMouseEnter={(e) => {
                if (hasFacility) {
                  e.currentTarget.style.backgroundColor = 'var(--bg-f0f9ff)';
                  e.currentTarget.style.borderColor = COLORS.primary;
                }
              }}
              onMouseLeave={(e) => {
                if (hasFacility) {
                  e.currentTarget.style.backgroundColor = COLORS.surface;
                  e.currentTarget.style.borderColor = COLORS.border;
                }
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}
              >
                <span
                  style={{
                    fontSize: '11px',
                    color: COLORS.muted,
                    direction: 'ltr',
                    fontWeight: '500',
                  }}
                >
                  {new Date(item.created_at).toLocaleTimeString('ar-EG', {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}{' '}
                  —{' '}
                  {new Date(item.created_at).toLocaleDateString('ar-EG', {
                    month: 'short',
                    day: 'numeric',
                  })}
                </span>

                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span style={{ fontSize: '13px', fontWeight: '800', color: COLORS.ink }}>
                    {item.worker_name}
                  </span>
                  {renderActionBadge(kind)}
                  {isAdmin && (
                    <button
                      type="button"
                      title="حذف هذا النشاط"
                      aria-label="حذف هذا النشاط"
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteItem(item);
                      }}
                      style={{
                        width: '26px',
                        height: '26px',
                        borderRadius: '7px',
                        border: 'none',
                        backgroundColor: COLORS.redSoft,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: 'pointer',
                        padding: 0,
                      }}
                    >
                      <Trash2Icon size={13} color={COLORS.red} />
                    </button>
                  )}
                </div>
              </div>

              <p style={{ fontSize: '14px', color: COLORS.ink, fontWeight: '500', margin: '2px 0', lineHeight: 1.4 }}>
                {item.summary}
              </p>

              {item.action === 'visit_added' && hasFacility && (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
                  <span style={{ fontSize: '12px', fontWeight: '800', color: COLORS.amber, backgroundColor: COLORS.amberSoft, padding: '3px 9px', borderRadius: '8px' }}>
                    لم يتم إنهاء المعاينة
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onResumeInspection(item.facility_id!);
                    }}
                    style={{ fontSize: '12px', fontWeight: '800', color: '#FFFFFF', backgroundColor: COLORS.primary, border: 'none', borderRadius: '8px', padding: '7px 14px', cursor: 'pointer' }}
                  >
                    أكمل المعاينة
                  </button>
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '4px' }}>
                <span style={{ fontSize: '11px', fontWeight: '800', color: 'var(--fg-475569)', backgroundColor: 'var(--bg-f1f5f9)', padding: '2px 8px', borderRadius: '8px' }}>
                  {KIND_LABELS[kind]}
                </span>
                {item.first_visit && (
                  <span style={{ fontSize: '11px', fontWeight: '800', color: COLORS.primary, backgroundColor: 'var(--bg-e0f2fe)', padding: '2px 8px', borderRadius: '8px' }}>
                    أول مرة
                  </span>
                )}
                {item.center && (
                  <span style={{ fontSize: '11px', color: COLORS.muted }}>
                    المركز: {item.center}
                  </span>
                )}
                {hasFacility && (
                  <span
                    style={{
                      fontSize: '12px',
                      fontWeight: '700',
                      color: item.action === 'completed' ? COLORS.green : COLORS.primary,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                    }}
                  >
                    {item.action === 'completed' ? (
                      <>
                        <ClipboardListIcon size={14} color={COLORS.green} />
                        <span>{kind === 'inspected' ? 'عرض تفاصيل المعاينة والعينات' : 'عرض تفاصيل الزيارة'}</span>
                      </>
                    ) : (
                      <>
                        <MapPinIcon size={14} color={COLORS.primary} />
                        <span>عرض المنشأة</span>
                      </>
                    )}
                    <span>←</span>
                  </span>
                )}
              </div>
            </div>
          );
        })
      )}

      <BottomSheet isOpen={pendingDelete !== null} onClose={() => !busy && setPendingDelete(null)}>
        {pendingDelete && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', direction: 'rtl' }}>
            <h3 style={{ fontSize: '15px', fontWeight: '800', color: COLORS.ink, margin: 0 }}>تحذف إيه؟</h3>
            <p style={{ fontSize: '12px', color: COLORS.muted, margin: 0 }}>«{pendingDelete.summary}»</p>
            <button
              type="button"
              disabled={busy}
              onClick={() => removeLine(pendingDelete)}
              style={{ ...choiceStyle, border: `1.5px solid ${COLORS.border}`, color: COLORS.ink }}
            >
              <strong>السطر من سجل النشاط بس</strong>
              <span style={choiceHint}>المعاينة تفضل في الخطة زي ما هي.</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => removeVisit(pendingDelete)}
              style={{ ...choiceStyle, border: `1.5px solid ${COLORS.red}`, color: COLORS.red }}
            >
              <strong>امسح المعاينة ورجّع المنشأة للخطة</strong>
              <span style={choiceHint}>ترجع «متاح» كأنها لسه ما اتعاينتش.</span>
            </button>
            <button type="button" disabled={busy} onClick={() => setPendingDelete(null)} style={{ padding: '10px', fontSize: '13px', fontWeight: '700', color: COLORS.muted }}>
              إلغاء
            </button>
          </div>
        )}
      </BottomSheet>
    </div>
  );
};
