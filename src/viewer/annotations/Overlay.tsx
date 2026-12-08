import { memo, useRef, useState } from 'react';
import type { Box } from '../../lib/extract';
import { annotations, usePageAnnotations } from './store';
import type { Annotation, AnnotationTool } from './types';

type Mat = [number, number, number, number, number, number];

export interface ToolState {
  tool: AnnotationTool;
  inkColor: string;
  highlightColor: string;
  inkWidth: number;
}

interface Props {
  page: number;
  /** PDF user space -> CSS px of the rendered page (pdf.js viewport.transform). */
  transform: Mat;
  width: number;
  height: number;
  tools: ToolState;
  /** Circle-to-search finished: region in PDF space, plus its CSS-px rect inside the page element. */
  onLasso?: (page: number, box: Box, cssRect: { x: number; y: number; w: number; h: number }) => void;
}

const apply = (m: Mat, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

function invert(m: Mat): Mat {
  const det = m[0] * m[3] - m[1] * m[2];
  return [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det, (m[2] * m[5] - m[3] * m[4]) / det, (m[1] * m[4] - m[0] * m[5]) / det];
}

function pathOf(pts: [number, number][]): string {
  if (!pts.length) return '';
  if (pts.length === 1) return `M${pts[0][0]} ${pts[0][1]}l0.01 0`;
  let d = `M${pts[0][0]} ${pts[0][1]}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [x, y] = pts[i];
    const [nx, ny] = pts[i + 1];
    d += `Q${x} ${y} ${(x + nx) / 2} ${(y + ny) / 2}`;
  }
  const last = pts[pts.length - 1];
  return d + `L${last[0]} ${last[1]}`;
}

function boundsOf(pts: [number, number][]): Box {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) {
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  return { x0, y0, x1, y1 };
}

/** Renders one annotation in PDF space (the parent <g> applies the page transform). */
function Shape({ a, scale }: { a: Annotation; scale: number }) {
  if (a.type === 'note') return null;
  if (a.type === 'highlight' && a.rects && !a.points) {
    return (
      <g data-ann={a.id} className="ann-hl" style={{ fill: a.color, opacity: a.opacity ?? 0.4 }}>
        {a.rects.map((r, i) => <rect key={i} x={r.x0} y={r.y0} width={r.x1 - r.x0} height={r.y1 - r.y0} />)}
      </g>
    );
  }
  const hl = a.type === 'highlight';
  return (
    <path
      data-ann={a.id}
      className={hl ? 'ann-hl' : `ann-ink${a.author === 'ai' ? ' ai' : ''}`}
      d={pathOf(a.points ?? [])}
      fill="none"
      stroke={a.color}
      strokeOpacity={a.opacity ?? (hl ? 0.4 : 1)}
      strokeWidth={Math.max(a.width ?? (hl ? 12 : 2), 0.5 / scale)}
      strokeLinecap={hl ? 'butt' : 'round'}
      strokeLinejoin="round"
    />
  );
}

function OverlayImpl({ page, transform, width, height, tools, onLasso }: Props) {
  const list = usePageAnnotations(page);
  const svgRef = useRef<SVGSVGElement>(null);
  const [draft, setDraft] = useState<[number, number][] | null>(null);
  const draftRef = useRef<[number, number][] | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const inv = invert(transform);
  const scale = Math.hypot(transform[0], transform[1]) || 1;
  const { tool } = tools;
  const drawing = tool === 'pen' || tool === 'highlight' || tool === 'lasso';
  const active = tool !== 'select';

  const toPdf = (e: React.PointerEvent | PointerEvent): [number, number] => {
    const r = svgRef.current!.getBoundingClientRect();
    const [x, y] = apply(inv, e.clientX - r.left, e.clientY - r.top);
    return [Math.round(x * 100) / 100, Math.round(y * 100) / 100];
  };

  const eraseAt = (e: React.PointerEvent) => {
    for (const el of document.elementsFromPoint(e.clientX, e.clientY)) {
      const id = (el as HTMLElement).dataset?.ann ?? el.parentElement?.dataset.ann;
      if (id && svgRef.current?.contains(el)) {
        annotations.remove([id]);
        return;
      }
    }
  };

  const onDown = (e: React.PointerEvent) => {
    if (!active || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    if (tool === 'eraser') {
      svgRef.current!.setPointerCapture(e.pointerId);
      eraseAt(e);
      return;
    }
    if (tool === 'note') {
      const [x, y] = toPdf(e);
      const a = annotations.add({ page, type: 'note', rects: [{ x0: x, y0: y, x1: x, y1: y }], color: '#f5c518', text: '', author: 'user' });
      if (a) setEditing(a.id);
      return;
    }
    if (drawing) {
      svgRef.current!.setPointerCapture(e.pointerId);
      draftRef.current = [toPdf(e)];
      setDraft(draftRef.current);
    }
  };

  const onMove = (e: React.PointerEvent) => {
    if (tool === 'eraser' && e.buttons & 1) return eraseAt(e);
    if (!draftRef.current) return;
    const p = toPdf(e);
    const last = draftRef.current[draftRef.current.length - 1];
    if (Math.hypot(p[0] - last[0], p[1] - last[1]) * scale < 1.5) return;
    draftRef.current = [...draftRef.current, p];
    setDraft(draftRef.current);
  };

  const onUp = () => {
    const pts = draftRef.current;
    draftRef.current = null;
    setDraft(null);
    if (!pts) return;
    if (tool === 'pen') {
      annotations.add({ page, type: 'ink', points: pts, color: tools.inkColor, width: tools.inkWidth, author: 'user' });
    } else if (tool === 'highlight') {
      annotations.add({ page, type: 'highlight', points: pts, color: tools.highlightColor, width: 12, opacity: 0.4, author: 'user' });
    } else if (tool === 'lasso' && pts.length > 2) {
      const b = boundsOf(pts);
      const corners = [apply(transform, b.x0, b.y0), apply(transform, b.x1, b.y1)];
      const x = Math.min(corners[0][0], corners[1][0]);
      const y = Math.min(corners[0][1], corners[1][1]);
      const w = Math.abs(corners[0][0] - corners[1][0]);
      const h = Math.abs(corners[0][1] - corners[1][1]);
      if (w > 8 && h > 8) onLasso?.(page, b, { x, y, w, h });
    }
  };

  const notes = list.filter((a) => a.type === 'note');
  const live = draft && (tool === 'lasso' ? 'ann-lasso' : tool === 'highlight' ? 'ann-hl' : 'ann-ink');

  return (
    <>
      <svg
        ref={svgRef}
        className={`ann-layer tool-${tool}${active ? ' active' : ''}`}
        width={width}
        height={height}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
      >
        <g transform={`matrix(${transform.join(' ')})`}>
          {list.map((a) => <Shape key={a.id} a={a} scale={scale} />)}
          {draft && (
            <path
              className={live || ''}
              d={pathOf(draft) + (tool === 'lasso' ? 'Z' : '')}
              fill={tool === 'lasso' ? 'rgba(31,181,160,0.10)' : 'none'}
              stroke={tool === 'lasso' ? 'var(--accent)' : tool === 'highlight' ? tools.highlightColor : tools.inkColor}
              strokeOpacity={tool === 'highlight' ? 0.4 : 1}
              strokeWidth={tool === 'highlight' ? 12 : tool === 'lasso' ? 1.5 / scale : tools.inkWidth}
              strokeDasharray={tool === 'lasso' ? `${4 / scale} ${3 / scale}` : undefined}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
        </g>
      </svg>
      {notes.map((n) => {
        const r = n.rects?.[0];
        if (!r) return null;
        const [x, y] = apply(transform, r.x0, r.y0);
        const open = editing === n.id;
        return (
          <div key={n.id} className={`ann-note${open ? ' open' : ''}`} style={{ left: x, top: y }} data-ann={n.id}>
            <button
              className="ann-note-pin"
              title={n.text || 'Note'}
              onPointerDown={(e) => {
                e.stopPropagation();
                if (tool === 'eraser') annotations.remove([n.id]);
              }}
              onClick={() => tool !== 'eraser' && setEditing(open ? null : n.id)}
            >
              <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
                <path d="M4 4h16v12H8l-4 4z" fill="currentColor" />
              </svg>
            </button>
            {open && (
              <div className="ann-note-card" onPointerDown={(e) => e.stopPropagation()}>
                <textarea
                  autoFocus
                  placeholder="Write a note…"
                  defaultValue={n.text}
                  onBlur={(e) => annotations.update(n.id, { text: e.target.value })}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Escape') (e.target as HTMLTextAreaElement).blur(), setEditing(null);
                  }}
                />
                <div className="ann-note-actions">
                  <button onClick={() => (annotations.remove([n.id]), setEditing(null))}>Delete</button>
                  <button className="primary" onClick={() => setEditing(null)}>Done</button>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}

export const AnnotationOverlay = memo(OverlayImpl);
