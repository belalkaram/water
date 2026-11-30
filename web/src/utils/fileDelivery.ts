// Hands a generated file (Excel / PDF) to the user without leaving the app.
//
// In a normal browser tab the file is simply downloaded.
// In the installed app (home-screen PWA) a download link or window.open() to another address throws the
// user out to the browser (and often shows nothing), so instead a small sheet appears with a button that
// opens the phone's share sheet (save to Files, open in Excel, WhatsApp…), or downloads where sharing
// files is not supported. The button press is a fresh tap, which phones require before sharing.

export function isInstalledApp(): boolean {
  try {
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      window.matchMedia('(display-mode: fullscreen)').matches ||
      (navigator as any).standalone === true
    );
  } catch {
    return false;
  }
}

function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function shareableFile(blob: Blob, fileName: string): File | null {
  try {
    const file = new File([blob], fileName, { type: blob.type || 'application/octet-stream' });
    const nav = navigator as any;
    return nav.canShare && nav.share && nav.canShare({ files: [file] }) ? file : null;
  } catch {
    return null;
  }
}

/** Show the «file ready» sheet inside the app (installed-app mode). */
function showReadySheet(blob: Blob, fileName: string): void {
  document.getElementById('file-ready-sheet')?.remove();
  const file = shareableFile(blob, fileName);
  const isPdf = /\.pdf$/i.test(fileName);

  const overlay = document.createElement('div');
  overlay.id = 'file-ready-sheet';
  overlay.setAttribute('dir', 'rtl');
  overlay.style.cssText =
    'position:fixed;inset:0;z-index:10000;background:rgba(15,41,58,.45);display:flex;align-items:flex-end;justify-content:center;' +
    'padding:16px;padding-bottom:max(16px,env(safe-area-inset-bottom));font-family:inherit';
  const card = document.createElement('div');
  card.style.cssText =
    'width:100%;max-width:420px;background:#fff;border-radius:18px;padding:18px;box-shadow:0 12px 40px rgba(0,0,0,.25);' +
    'display:flex;flex-direction:column;gap:12px;text-align:center';
  const title = document.createElement('div');
  title.textContent = `ملف ${isPdf ? 'PDF' : 'Excel'} جاهز`;
  title.style.cssText = 'font-size:16px;font-weight:800;color:#0F293A';
  const name = document.createElement('div');
  name.textContent = fileName;
  name.style.cssText = 'font-size:12.5px;color:#64748B;word-break:break-all';

  const btn = (label: string, primary: boolean) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.style.cssText =
      `padding:13px;border-radius:12px;font-size:14.5px;font-weight:800;font-family:inherit;cursor:pointer;border:${primary ? '0' : '1px solid #CBD5E1'};` +
      `background:${primary ? '#006B9F' : '#fff'};color:${primary ? '#fff' : '#0F293A'}`;
    return b;
  };
  const close = () => overlay.remove();

  const main = btn(file ? 'حفظ / فتح الملف' : 'تنزيل الملف', true);
  main.onclick = async () => {
    if (file) {
      try {
        await (navigator as any).share({ files: [file], title: fileName });
        close();
        return;
      } catch (err: any) {
        if (err?.name === 'AbortError') return; // user closed the share sheet — keep the sheet open
      }
    }
    downloadBlob(blob, fileName);
    close();
  };
  const cancel = btn('إغلاق', false);
  cancel.onclick = close;
  overlay.onclick = (e) => { if (e.target === overlay) close(); };

  card.append(title, name, main, cancel);
  overlay.appendChild(card);
  document.body.appendChild(overlay);
}

/** Give the user a file the app has built or fetched — never navigates away from the app. */
export function deliverFile(blob: Blob, fileName: string): void {
  if (isInstalledApp()) showReadySheet(blob, fileName);
  else downloadBlob(blob, fileName);
}

/** File name from a Content-Disposition header (prefers the UTF-8 filename*). */
export function fileNameFromDisposition(header: string | null, fallback: string): string {
  if (!header) return fallback;
  const star = header.match(/filename\*\s*=\s*UTF-8''([^;]+)/i);
  if (star) {
    try {
      return decodeURIComponent(star[1].trim());
    } catch {
      // fall through
    }
  }
  const plain = header.match(/filename\s*=\s*"?([^";]+)"?/i);
  return plain ? plain[1] : fallback;
}
