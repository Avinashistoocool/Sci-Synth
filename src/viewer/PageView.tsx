import { RenderingCancelledException, TextLayer, type PDFDocumentProxy, type PDFPageProxy } from 'pdfjs-dist';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { Box } from '../lib/extract';
import { AnnotationOverlay, type ToolState } from './annotations/Overlay';

export interface PageFind {
  rects: Box[][];
  /** Index into rects of the current match, or -1. */
  active: number;
}

interface Props {
  pdf: PDFDocumentProxy;
  pageNum: number;
  scale: number;
  /** Extra clockwise rotation applied by the user (0/90/180/270). */
  rotation: number;
  baseSize: { w: number; h: number };
  ocr?: 'AI' | 'OCR';
  tools: ToolState;
  find?: PageFind;
  onLasso?: (page: number, box: Box, cssRect: { x: number; y: number; w: number; h: number }) => void;
}

type Mat = [number, number, number, number, number, number];

function PageViewImpl({ pdf, pageNum, scale, rotation, baseSize, ocr, tools, find, onLasso }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasHost = useRef<HTMLDivElement>(null);
  const textHost = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [page, setPage] = useState<PDFPageProxy | null>(null);

  useEffect(() => {
    const el = rootRef.current!;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), {
      root: el.closest('.scroll'),
      rootMargin: '1200px 0px',
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!visible || page) return;
    let off = false;
    pdf.getPage(pageNum).then((p) => !off && setPage(p), () => {});
    return () => {
      off = true;
    };
  }, [visible, page, pdf, pageNum]);

  const vp = useMemo(
    () => page?.getViewport({ scale, rotation: (page.rotate + rotation) % 360 }) ?? null,
    [page, scale, rotation],
  );

  useEffect(() => {
    if (!visible || !page || !vp) {
      if (!visible) {
        canvasHost.current?.replaceChildren();
        textHost.current?.replaceChildren();
      }
      return;
    }
    let cancelled = false;
    let renderTask: ReturnType<PDFPageProxy['render']> | null = null;
    let textLayer: TextLayer | null = null;

    (async () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(vp.width * dpr);
      canvas.height = Math.floor(vp.height * dpr);
      canvas.style.width = `${vp.width}px`;
      canvas.style.height = `${vp.height}px`;
      renderTask = page.render({
        canvasContext: canvas.getContext('2d', { alpha: false })!,
        viewport: vp,
        transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
      });
      await renderTask.promise;
      if (cancelled) return;
      canvasHost.current!.replaceChildren(canvas);

      const tl = document.createElement('div');
      tl.className = 'textLayer';
      textLayer = new TextLayer({ textContentSource: page.streamTextContent(), container: tl, viewport: vp });
      await textLayer.render();
      if (cancelled) return;
      textHost.current!.replaceChildren(tl);
    })().catch((e) => {
      if (!(e instanceof RenderingCancelledException) && !cancelled) console.warn(`page ${pageNum}:`, e);
    });

    return () => {
      cancelled = true;
      renderTask?.cancel();
      textLayer?.cancel();
    };
  }, [visible, vp, page, pageNum]);

  const swap = rotation % 180 !== 0;
  const w = vp ? vp.width : (swap ? baseSize.h : baseSize.w) * scale;
  const h = vp ? vp.height : (swap ? baseSize.w : baseSize.h) * scale;
  const m = vp?.transform as Mat | undefined;

  return (
    <div
      ref={rootRef}
      className="page"
      data-page={pageNum}
      style={{ width: w, height: h, '--scale-factor': scale } as React.CSSProperties}
    >
      <div ref={canvasHost} className="canvas-host" />
      <div ref={textHost} className="text-host" />
      {m && find && find.rects.length > 0 && (
        <svg className="find-layer" width={w} height={h} aria-hidden="true">
          <g transform={`matrix(${m.join(' ')})`}>
            {find.rects.map((rs, i) =>
              rs.map((r, j) => (
                <rect
                  key={`${i}-${j}`}
                  className={i === find.active ? 'find-hit active' : 'find-hit'}
                  x={r.x0}
                  y={r.y0}
                  width={r.x1 - r.x0}
                  height={r.y1 - r.y0}
                />
              )),
            )}
          </g>
        </svg>
      )}
      {m && <AnnotationOverlay page={pageNum} transform={m} width={w} height={h} tools={tools} onLasso={onLasso} />}
      {!visible && <div className="page-num-placeholder">{pageNum}</div>}
      {ocr && (
        <div className={`ocr-badge ${ocr === 'AI' ? 'ai' : ''}`} title={ocr === 'AI' ? 'Transcribed by your AI model' : 'Quick OCR text'}>
          {ocr}
        </div>
      )}
    </div>
  );
}

export const PageView = memo(PageViewImpl);
