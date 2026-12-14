import type { PDFDocumentProxy } from 'pdfjs-dist';

interface SaveFilePickerWindow {
  showSaveFilePicker?: (opts: {
    suggestedName?: string;
    types?: { description: string; accept: Record<string, string[]> }[];
  }) => Promise<{ createWritable(): Promise<{ write(d: Blob): Promise<void>; close(): Promise<void> }> }>;
}

export function pdfFileName(title: string, fallbackUrl?: string | null): string {
  let name = '';
  if (fallbackUrl) {
    try {
      name = decodeURIComponent(new URL(fallbackUrl).pathname.split('/').pop() || '');
    } catch {
      /* ignore */
    }
  }
  if (!/\.pdf$/i.test(name)) name = (title || 'document').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 120);
  return /\.pdf$/i.test(name) ? name : `${name || 'document'}.pdf`;
}

async function pdfBlob(pdf: PDFDocumentProxy): Promise<Blob> {
  const data = await pdf.getData();
  return new Blob([data as Uint8Array<ArrayBuffer>], { type: 'application/pdf' });
}

function anchorDownload(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** Saves the PDF bytes to the browser's Downloads folder (no extra permissions needed). */
export async function downloadPdf(pdf: PDFDocumentProxy, name: string): Promise<void> {
  anchorDownload(await pdfBlob(pdf), name);
}

/**
 * "Save as…": native file picker where available (Chrome/Edge), otherwise a normal download,
 * which shows the browser's own Save As dialog if the user enabled "Ask where to save".
 * Returns false if the user cancelled.
 */
export async function saveAsPdf(pdf: PDFDocumentProxy, name: string): Promise<boolean> {
  const w = window as unknown as SaveFilePickerWindow;
  const blob = await pdfBlob(pdf);
  if (w.showSaveFilePicker) {
    try {
      const handle = await w.showSaveFilePicker({
        suggestedName: name,
        types: [{ description: 'PDF document', accept: { 'application/pdf': ['.pdf'] } }],
      });
      const out = await handle.createWritable();
      await out.write(blob);
      await out.close();
      return true;
    } catch (e) {
      if ((e as Error).name === 'AbortError') return false;
      // SecurityError etc.: fall through to a plain download.
    }
  }
  anchorDownload(blob, name);
  return true;
}

/**
 * Renders every page to an image inside #print-root and opens the print dialog. The rest of the
 * UI is hidden with @media print. onProgress reports 0..1.
 */
export async function printPdf(
  pdf: PDFDocumentProxy,
  rotation: number,
  onProgress?: (p: number) => void,
  signal?: AbortSignal,
): Promise<void> {
  document.getElementById('print-root')?.remove();
  const root = document.createElement('div');
  root.id = 'print-root';
  const urls: string[] = [];
  const PRINT_SCALE = 150 / 72;
  try {
    for (let n = 1; n <= pdf.numPages; n++) {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      const page = await pdf.getPage(n);
      const vp = page.getViewport({ scale: PRINT_SCALE, rotation: (page.rotate + rotation) % 360 });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(vp.width);
      canvas.height = Math.ceil(vp.height);
      const ctx = canvas.getContext('2d', { alpha: false })!;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport: vp, intent: 'print' }).promise;
      const blob = await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('render failed')))));
      canvas.width = canvas.height = 0;
      const url = URL.createObjectURL(blob);
      urls.push(url);
      const wrap = document.createElement('div');
      wrap.className = 'print-page';
      const img = document.createElement('img');
      img.src = url;
      wrap.append(img);
      root.append(wrap);
      onProgress?.(n / pdf.numPages);
    }
    document.body.append(root);
    await Promise.all([...root.querySelectorAll('img')].map((i) => i.decode().catch(() => undefined)));
    const cleanup = () => {
      root.remove();
      urls.forEach((u) => URL.revokeObjectURL(u));
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    window.print();
  } catch (e) {
    root.remove();
    urls.forEach((u) => URL.revokeObjectURL(u));
    throw e;
  }
}
