import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { TextItem } from 'pdfjs-dist/types/src/display/api';
import type { Box } from '../lib/extract';

interface Seg {
  start: number;
  end: number;
  item: TextItem;
}

interface PageIndex {
  text: string;
  segs: Seg[];
}

export interface FindMatch {
  page: number;
  rects: Box[];
}

const cache = new WeakMap<PDFDocumentProxy, Map<number, Promise<PageIndex>>>();

function indexPage(pdf: PDFDocumentProxy, n: number): Promise<PageIndex> {
  let m = cache.get(pdf);
  if (!m) cache.set(pdf, (m = new Map()));
  let p = m.get(n);
  if (!p) {
    p = pdf.getPage(n).then(async (page) => {
      const tc = await page.getTextContent();
      let text = '';
      const segs: Seg[] = [];
      for (const it of tc.items) {
        if (!('str' in it)) continue;
        const start = text.length;
        text += it.str;
        segs.push({ start, end: text.length, item: it });
        text += it.hasEOL ? ' ' : '';
      }
      return { text: text.replace(/\s+/g, (s) => ' '.repeat(s.length)), segs };
    });
    m.set(n, p);
  }
  return p;
}

/** Approximate rect of chars [s,e) of one text item, by proportional width. */
function itemRect(seg: Seg, s: number, e: number): Box {
  const it = seg.item;
  const [a, b, , d, x, y] = it.transform;
  const len = Math.max(1, seg.end - seg.start);
  const h = Math.hypot(b, d) || it.height;
  const f0 = (s - seg.start) / len;
  const f1 = (e - seg.start) / len;
  const vertical = Math.abs(b) > Math.abs(a);
  if (vertical) return { x0: x - h, y0: y + it.width * f0, x1: x, y1: y + it.width * f1 };
  return { x0: x + it.width * f0, y0: y - h * 0.22, x1: x + it.width * f1, y1: y + h * 0.88 };
}

function norm(s: string, caseSensitive: boolean) {
  return caseSensitive ? s : s.toLowerCase();
}

/** Finds every occurrence of `query` across the document, page by page. */
export async function findAll(
  pdf: PDFDocumentProxy,
  query: string,
  opts: { caseSensitive: boolean; wholeWord: boolean },
  signal: AbortSignal,
  onPage?: (found: FindMatch[]) => void,
): Promise<FindMatch[]> {
  const out: FindMatch[] = [];
  const q = norm(query.replace(/\s+/g, ' ').trim(), opts.caseSensitive);
  if (!q) return out;
  for (let n = 1; n <= pdf.numPages; n++) {
    if (signal.aborted) break;
    const idx = await indexPage(pdf, n);
    const hay = norm(idx.text, opts.caseSensitive);
    const pageMatches: FindMatch[] = [];
    for (let i = hay.indexOf(q); i >= 0; i = hay.indexOf(q, i + q.length)) {
      const end = i + q.length;
      if (opts.wholeWord && (/\w/.test(hay[i - 1] ?? '') || /\w/.test(hay[end] ?? ''))) continue;
      const rects: Box[] = [];
      for (const seg of idx.segs) {
        if (seg.end <= i || seg.start >= end) continue;
        rects.push(itemRect(seg, Math.max(i, seg.start), Math.min(end, seg.end)));
      }
      if (rects.length) pageMatches.push({ page: n, rects });
    }
    out.push(...pageMatches);
    if (pageMatches.length) onPage?.(out.slice());
  }
  return out;
}
