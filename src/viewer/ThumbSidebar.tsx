import type { PDFDocumentProxy } from 'pdfjs-dist';
import { memo, useEffect, useRef, useState } from 'react';
import { Icon } from './icons';

interface OutlineNode {
  title: string;
  dest: string | unknown[] | null;
  url?: string | null;
  items: OutlineNode[];
}

const THUMB_W = 116;

function ThumbImpl({ pdf, n, rotation, active, onGo }: { pdf: PDFDocumentProxy; n: number; rotation: number; active: boolean; onGo: (n: number) => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [ratio, setRatio] = useState(1.294);

  useEffect(() => {
    const el = ref.current!;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setVisible(true), {
      root: el.closest('.thumbs'),
      rootMargin: '400px 0px',
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    let task: { cancel(): void; promise: Promise<void> } | null = null;
    (async () => {
      const page = await pdf.getPage(n);
      const base = page.getViewport({ scale: 1, rotation: (page.rotate + rotation) % 360 });
      const scale = (THUMB_W * Math.min(2, window.devicePixelRatio || 1)) / base.width;
      const vp = page.getViewport({ scale, rotation: (page.rotate + rotation) % 360 });
      if (cancelled) return;
      setRatio(base.height / base.width);
      const c = document.createElement('canvas');
      c.width = Math.ceil(vp.width);
      c.height = Math.ceil(vp.height);
      task = page.render({ canvasContext: c.getContext('2d', { alpha: false })!, viewport: vp });
      await task.promise;
      if (!cancelled) host.current?.replaceChildren(c);
    })().catch(() => undefined);
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [visible, pdf, n, rotation]);

  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  return (
    <button ref={ref} className={`thumb ${active ? 'on' : ''}`} onClick={() => onGo(n)} title={`Page ${n}`} aria-current={active ? 'page' : undefined}>
      <div className="thumb-img" ref={host} style={{ width: THUMB_W, height: THUMB_W * ratio }} />
      <span>{n}</span>
    </button>
  );
}
const Thumb = memo(ThumbImpl);

function OutlineTree({ items, onDest }: { items: OutlineNode[]; onDest: (d: OutlineNode) => void }) {
  return (
    <ul className="outline">
      {items.map((it, i) => (
        <OutlineItem key={i} it={it} onDest={onDest} />
      ))}
    </ul>
  );
}

function OutlineItem({ it, onDest }: { it: OutlineNode; onDest: (d: OutlineNode) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <li>
      <div className="ol-row">
        {it.items.length ? (
          <button className="ol-tw" onClick={() => setOpen((v) => !v)} aria-label={open ? 'Collapse' : 'Expand'}>
            {open ? '▾' : '▸'}
          </button>
        ) : (
          <span className="ol-tw" />
        )}
        <button className="ol-t" onClick={() => onDest(it)} title={it.title}>
          {it.title}
        </button>
      </div>
      {open && it.items.length > 0 && <OutlineTree items={it.items} onDest={onDest} />}
    </li>
  );
}

/** Firefox/Edge-style left sidebar: page thumbnails and the document outline. */
export function ThumbSidebar({
  pdf,
  currentPage,
  rotation,
  onGo,
}: {
  pdf: PDFDocumentProxy;
  currentPage: number;
  rotation: number;
  onGo: (n: number) => void;
}) {
  const [tab, setTab] = useState<'thumbs' | 'outline'>('thumbs');
  const [outline, setOutline] = useState<OutlineNode[] | null>(null);

  useEffect(() => {
    let off = false;
    setOutline(null);
    void pdf
      .getOutline()
      .then((o) => !off && setOutline((o as unknown as OutlineNode[]) ?? []))
      .catch(() => !off && setOutline([]));
    return () => {
      off = true;
    };
  }, [pdf]);

  const goDest = async (it: OutlineNode) => {
    if (it.url) {
      window.open(it.url, '_blank', 'noopener');
      return;
    }
    try {
      const dest = typeof it.dest === 'string' ? await pdf.getDestination(it.dest) : it.dest;
      if (!dest || !dest[0]) return;
      const ref = dest[0];
      const idx = typeof ref === 'number' ? ref : await pdf.getPageIndex(ref as { num: number; gen: number });
      onGo(idx + 1);
    } catch {
      /* broken link */
    }
  };

  const nums = Array.from({ length: pdf.numPages }, (_, i) => i + 1);
  return (
    <nav className="leftbar" aria-label="Document navigation">
      <div className="lb-tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'thumbs'} className={tab === 'thumbs' ? 'on' : ''} onClick={() => setTab('thumbs')} title="Page thumbnails">
          <Icon.thumbs size={16} /> Pages
        </button>
        <button role="tab" aria-selected={tab === 'outline'} className={tab === 'outline' ? 'on' : ''} onClick={() => setTab('outline')} title="Document outline">
          <Icon.outline size={16} /> Outline
        </button>
      </div>
      {tab === 'thumbs' && (
        <div className="thumbs">
          {nums.map((n) => (
            <Thumb key={n} pdf={pdf} n={n} rotation={rotation} active={n === currentPage} onGo={onGo} />
          ))}
        </div>
      )}
      {tab === 'outline' && (
        <div className="outline-wrap">
          {outline === null && <p className="muted">Loading…</p>}
          {outline && !outline.length && <p className="muted">This document has no outline.</p>}
          {outline && outline.length > 0 && <OutlineTree items={outline} onDest={(d) => void goDest(d)} />}
        </div>
      )}
    </nav>
  );
}
