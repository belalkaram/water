import React, { useState } from 'react';
import { api } from '../api';
import { exportPlanPdf } from '../utils/pdfExport';
import { deliverFile } from '../utils/fileDelivery';
import { EstablishmentsView } from './EstablishmentsView';
import { navigate, routePath, useRoute } from '../router';

interface Props {
  userCode: string;
  planId: string;
  /** Limit the export to one city ('' / undefined = every city the user can see) */
  center?: string;
  compact?: boolean;
}

/**
 * Three buttons: styled Excel (built on the server), «عرض المنشآت» (view-only registry page, no download)
 * and PDF (built in the browser, same columns as Excel).
 * Labels wrap / shrink instead of overflowing on narrow phones, even with a long city name.
 */
export const ExportButtons: React.FC<Props> = ({ userCode, planId, center, compact = false }) => {
  const [pdfProgress, setPdfProgress] = useState<number | null>(null);
  const [xlsBusy, setXlsBusy] = useState(false);
  // «عرض المنشآت» has its own address (/plan/establishments, /admin/establishments)
  const route = useRoute();
  const showEstablishments = route.view === 'establishments';

  const scope = center && center !== 'الكل' ? center : undefined;

  // The file is fetched by the app and handed over in place: opening the server's link would throw the
  // installed app out to the browser (on the server's address) and show nothing.
  const downloadExcel = async () => {
    if (!planId || xlsBusy) return;
    setXlsBusy(true);
    try {
      const { blob, fileName } = await api.downloadPlanExcel(planId, scope);
      deliverFile(blob, fileName);
    } catch (err: any) {
      alert('تعذر تحميل ملف Excel: ' + (err?.message || 'خطأ غير متوقع'));
    } finally {
      setXlsBusy(false);
    }
  };

  const downloadPdf = async () => {
    if (!planId || pdfProgress !== null) return;
    setPdfProgress(0);
    try {
      const report = await api.getReport(userCode, planId, scope);
      const blob = await exportPlanPdf(report, report.file_name, setPdfProgress);
      deliverFile(blob, report.file_name);
    } catch (err: any) {
      alert('تعذر إنشاء ملف PDF: ' + (err?.message || 'خطأ غير متوقع'));
    } finally {
      setPdfProgress(null);
    }
  };

  const base: React.CSSProperties = {
    flex: '1 1 0',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '6px',
    padding: compact ? '9px 8px' : '11px 10px',
    borderRadius: '12px',
    fontSize: '12.5px',
    fontWeight: 800,
    minWidth: 0,
    lineHeight: 1.25,
    textAlign: 'center',
  };

  return (
    <>
      <div className="export-row" style={{ display: 'flex', gap: '6px', width: '100%', minWidth: 0 }}>
        <button
          type="button"
          onClick={downloadExcel}
          disabled={!planId || xlsBusy}
          style={{ ...base, opacity: xlsBusy ? 0.85 : 1, backgroundColor: 'var(--bg-e8f5ec)', color: 'var(--fg-1e7b34)', border: '1px solid var(--bd-bfe3cb)' }}
          title={`ملف Excel منسّق بالأعمدة: اسم المنشأة، الكود، العنوان، المدينة، تاريخ آخر معاينة، حالة الخطة${scope ? ` — ${scope}` : ''}`}
        >
          <FileBadge label="XLS" color="var(--fg-1e7b34)" />
          <BtnLabel main={xlsBusy ? 'جارٍ التحميل…' : 'تصدير Excel'} sub={xlsBusy ? undefined : scope} />
        </button>
        <button
          type="button"
          onClick={() => navigate(routePath({ tab: route.tab, view: 'establishments' }))}
          style={{ ...base, backgroundColor: 'var(--bg-e6f2f8)', color: 'var(--fg-006b9f)', border: '1px solid var(--bd-b9daea)' }}
          title="عرض كل المنشآت المسجلة في السيستم داخل الموقع (للعرض فقط، بدون تحميل)"
        >
          <EyeBadge />
          <BtnLabel main="عرض المنشآت" />
        </button>
        <button
          type="button"
          onClick={downloadPdf}
          disabled={!planId || pdfProgress !== null}
          style={{ ...base, backgroundColor: 'var(--bg-fdecec)', color: 'var(--fg-b91c1c)', border: '1px solid var(--bd-f5c2c2)', opacity: pdfProgress !== null ? 0.85 : 1 }}
          title={`ملف PDF بنفس أعمدة الإكسيل، A4 عرضي${scope ? ` — ${scope}` : ''}`}
        >
          <FileBadge label="PDF" color="var(--fg-b91c1c)" />
          <BtnLabel main={pdfProgress !== null ? `جارٍ الإنشاء ${pdfProgress}%` : 'تصدير PDF'} sub={pdfProgress !== null ? undefined : scope} />
        </button>
      </div>
      <EstablishmentsView
        isOpen={showEstablishments}
        onClose={() => navigate(routePath({ tab: route.tab }), { replace: true })}
        userCode={userCode}
        initialCenter={scope}
      />
    </>
  );
};

/** Main text + optional small second line (the city). Both shrink with an ellipsis instead of overflowing. */
const BtnLabel: React.FC<{ main: string; sub?: string }> = ({ main, sub }) => (
  <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0, alignItems: 'center' }}>
    <span className="text-ellipsis" style={{ maxWidth: '100%' }}>{main}</span>
    {sub && (
      <span className="text-ellipsis" style={{ maxWidth: '100%', fontSize: '10.5px', fontWeight: 700, opacity: 0.8 }}>
        {sub}
      </span>
    )}
  </span>
);

const EyeBadge: React.FC = () => (
  <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
    <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
);

const FileBadge: React.FC<{ label: string; color: string }> = ({ label, color }) => (
  <span
    aria-hidden="true"
    style={{
      fontSize: '9.5px', fontWeight: 800, letterSpacing: '0.3px', color: '#FFFFFF', backgroundColor: color,
      borderRadius: '5px', padding: '2px 5px', lineHeight: 1.4, direction: 'ltr', flexShrink: 0,
    }}
  >
    {label}
  </span>
);
