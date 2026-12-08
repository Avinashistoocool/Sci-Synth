import { GlobalWorkerOptions, getDocument, type PDFDocumentProxy, type PageViewport } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { cropRegion } from '../lib/crop';
import { cache } from '../lib/db';
import { DocContext, type AiState, type BriefState, type OcrState } from '../lib/docContext';
import type { Box, PageData } from '../lib/extract';
import { DoubtGraph, visibleAnswer, type ThoughtNode } from '../lib/graph';
import { isImageUnsupported, streamChat } from '../lib/llm';
import { tutorSystemPrompt, tutorUserPrompt } from '../lib/prompts';
import {
  activeConfig,
  hasAccess,
  isConfigured,
  loadSettings,
  onSettingsChanged,
  requestAccess,
  saveSettings,
  siteKey,
  type Settings,
} from '../lib/settings';
import { GRANULARITIES, KIND_LABEL, pickTarget, type Granularity, type Target, type TargetKind } from '../lib/target';
import { ConceptList, DoubtTree } from './DoubtsPanel';
import { ConceptChips, Md, ThreadView, type PendingAsk } from './Thread';
import { PageView, type PageFind } from './PageView';
import { SimulatePanel } from './SimulatePanel';
import { applyTheme, type ThemePref } from '../lib/theme';
import { Toolbar, type ZoomMode } from './Toolbar';
import { ThumbSidebar } from './ThumbSidebar';
import { FindBar } from './FindBar';
import { Icon } from './icons';
import { findAll, type FindMatch } from './find';
import { downloadPdf, pdfFileName, printPdf, saveAsPdf } from './fileActions';
import { Modal } from './Menu';
import { annotations, useAnnotationCount } from './annotations/store';
import type { ToolState } from './annotations/Overlay';
import type { AnnotationTool } from './annotations/types';
import { HIGHLIGHT_COLORS, INK_COLORS } from './annotations/types';

/** Developer-only features (the local simulator backend) are compiled out of store builds. */
const DEV_FEATURES = import.meta.env.DEV || import.meta.env.VITE_DEV_FEATURES === '1';

GlobalWorkerOptions.workerSrc = workerUrl;

interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface Explanation {
  id: number;
  target: Target;
  anchor: Rect;
  text: string;
  status: 'loading' | 'streaming' | 'done' | 'error' | 'setup';
  error?: string;
  cached?: boolean;
  usedImage?: boolean;
  ms?: number;
  /** Doubt-tree node holding this explanation (set once it has finished). */
  nodeId?: string;
  /** Deepest node of the follow-up thread opened from this popover. */
  leafId?: string;
}

type PageMeta = { kind: 'text' | 'scan' | 'ocr'; conf?: number; error?: string; ai?: boolean; aiError?: string };

const GRAN_LABEL: Record<Granularity, string> = { auto: 'Auto', word: 'Word', sentence: 'Sentence', paragraph: 'Paragraph' };
const MIN_SCALE = 0.4;
const MAX_SCALE = 4;
const clampScale = (s: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, Math.round(s * 100) / 100));
const modelId = (s: Settings) => `${s.provider}:${activeConfig(s).model}`;

function fileNameFromUrl(u: string) {
  try {
    return decodeURIComponent(new URL(u).pathname.split('/').pop() || u);
  } catch {
    return u;
  }
}

export function App() {
  const fileParam = useMemo(() => new URLSearchParams(location.search).get('file'), []);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [doc, setDoc] = useState<DocContext | null>(null);
  const [title, setTitle] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [needAccess, setNeedAccess] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [scale, setScale] = useState(1.25);
  const [baseSize, setBaseSize] = useState({ w: 612, h: 792 });
  const [brief, setBrief] = useState<BriefState>({ status: 'idle' });
  const [sidebar, setSidebar] = useState(true);
  const [exploreMode, setExploreMode] = useState(false);
  const [tipsSeen, setTipsSeen] = useState(() => localStorage.getItem('scisynth.tipsSeen') === '1');
  const dismissTips = () => {
    localStorage.setItem('scisynth.tipsSeen', '1');
    setTipsSeen(true);
  };
  const [highlight, setHighlight] = useState<{ rects: Rect[]; kind: TargetKind | 'selection' } | null>(null);
  const [popover, setPopover] = useState<Explanation | null>(null);
  const [graph, setGraph] = useState<DoubtGraph | null>(null);
  const [, setGraphVersion] = useState(0);
  const [pending, setPending] = useState<PendingAsk | null>(null);
  const [sideLeaf, setSideLeaf] = useState<string | null>(null);
  const [sideTab, setSideTab] = useState<'ask' | 'tree' | 'concepts' | 'page'>('ask');
  const [openConcept, setOpenConcept] = useState<string | null>(null);
  const [popPinned, setPopPinned] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [granularity, setGranularity] = useState<Granularity>('auto');
  const [granToast, setGranToast] = useState(false);
  const [keyHeldUi, setKeyHeldUi] = useState(false);
  const [pageMeta, setPageMeta] = useState<Record<number, PageMeta>>({});
  const [ocrState, setOcrState] = useState<OcrState>({ status: 'idle' });
  const [aiState, setAiState] = useState<AiState>({ busy: [], done: 0 });
  const [rotation, setRotation] = useState(0);
  const [zoomMode, setZoomMode] = useState<ZoomMode>('auto');
  const [leftbar, setLeftbar] = useState(false);
  const [tools, setTools] = useState<ToolState>({
    tool: 'select',
    inkColor: INK_COLORS[0],
    highlightColor: HIGHLIGHT_COLORS[0],
    inkWidth: 2,
  });
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [findCase, setFindCase] = useState(false);
  const [findWhole, setFindWhole] = useState(false);
  const [findMatches, setFindMatches] = useState<FindMatch[]>([]);
  const [findIndex, setFindIndex] = useState(0);
  const [findSearching, setFindSearching] = useState(false);
  const [findFocus, setFindFocus] = useState(0);
  const [printing, setPrinting] = useState<number | null>(null);
  const [dialog, setDialog] = useState<'props' | 'keys' | null>(null);
  const [docInfo, setDocInfo] = useState<Record<string, string>>({});
  const [toast, setToast] = useState<string | null>(null);
  const annCount = useAnnotationCount();

  const scrollRef = useRef<HTMLDivElement>(null);
  const pagesRef = useRef<HTMLDivElement>(null);
  const settingsRef = useRef<Settings | null>(null);
  const docRef = useRef<DocContext | null>(null);
  const pdfRef = useRef<PDFDocumentProxy | null>(null);
  const scaleRef = useRef(scale);
  const exploreRef = useRef(false);
  const granRef = useRef<Granularity>('auto');
  const currentPageRef = useRef(1);
  const keyHeldRef = useRef(false);
  const mouse = useRef({ x: -1, y: -1 });
  const hoverKey = useRef('');
  const dwellTimer = useRef<number>(0);
  const flashGran = useRef<number>(0);
  const abortRef = useRef<AbortController | null>(null);
  const explId = useRef(0);
  const rafPending = useRef(false);
  const noVisionModels = useRef(new Set<string>());
  const graphRef = useRef<DoubtGraph | null>(null);
  const askAbort = useRef<AbortController | null>(null);
  const popPinnedRef = useRef(false);
  const rotationRef = useRef(0);
  const toolRef = useRef<AnnotationTool>('select');
  const zoomModeRef = useRef<ZoomMode>('auto');
  const baseSizeRef = useRef(baseSize);
  const toastTimer = useRef(0);

  rotationRef.current = rotation;
  toolRef.current = tools.tool;
  zoomModeRef.current = zoomMode;
  baseSizeRef.current = baseSize;
  settingsRef.current = settings;
  docRef.current = doc;
  pdfRef.current = pdf;
  scaleRef.current = scale;
  exploreRef.current = exploreMode;
  graphRef.current = graph;
  popPinnedRef.current = popPinned;

  // keyHeld is read in event handlers via the ref; the state copy only drives the cursor style.
  const keyHeld = useMemo(
    () => ({
      get current() {
        return keyHeldRef.current;
      },
      set current(v: boolean) {
        if (keyHeldRef.current !== v) setKeyHeldUi(v);
        keyHeldRef.current = v;
      },
    }),
    [],
  );

  useEffect(() => {
    loadSettings().then((s) => {
      setSettings(s);
      granRef.current = s.granularity;
      setGranularity(s.granularity);
    });
    return onSettingsChanged(setSettings);
  }, []);

  const themePref: ThemePref = settings?.theme ?? 'system';
  useEffect(() => applyTheme(themePref), [themePref]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2200);
  }, []);

  /** Scale for a fit mode, given the scroll area size, page size and rotation. */
  const fitScale = useCallback((mode: ZoomMode, size = baseSizeRef.current, rot = rotationRef.current): number | null => {
    const sc = scrollRef.current;
    if (!sc || mode === 'custom') return null;
    const sideways = rot % 180 !== 0;
    const w = sideways ? size.h : size.w;
    const h = sideways ? size.w : size.h;
    const availW = sc.clientWidth - 40;
    const availH = sc.clientHeight - 24;
    const width = availW / w;
    if (mode === 'page-width') return clampScale(width);
    if (mode === 'page-fit') return clampScale(Math.min(width, availH / h));
    return clampScale(Math.min(width, 1.6));
  }, []);

  const applyZoom = useCallback(
    (mode: ZoomMode, value?: number) => {
      setZoomMode(mode);
      if (mode === 'custom') {
        if (value) setScale(clampScale(value));
      } else {
        const s = fitScale(mode);
        if (s) setScale(s);
      }
    },
    [fitScale],
  );

  // ---------- zoom anchoring ----------
  /** A point of a page that must stay under client (cx, cy) after the next scale change. */
  const zoomAnchor = useRef<{ page: number; fx: number; fy: number; cx: number; cy: number } | null>(null);

  const captureAnchor = useCallback((cx: number, cy: number) => {
    const wrap = pagesRef.current;
    if (!wrap) return null;
    let best: HTMLElement | null = null;
    let bestD = Infinity;
    for (const el of wrap.querySelectorAll<HTMLElement>('.page')) {
      const r = el.getBoundingClientRect();
      const d = cy < r.top ? r.top - cy : cy > r.bottom ? cy - r.bottom : 0;
      if (d < bestD) {
        bestD = d;
        best = el;
      }
      if (d === 0 || r.top > cy) break;
    }
    if (!best) return null;
    const r = best.getBoundingClientRect();
    return { page: Number(best.dataset.page), fx: (cx - r.left) / r.width, fy: (cy - r.top) / r.height, cx, cy };
  }, []);

  const viewCenter = () => {
    const r = scrollRef.current?.getBoundingClientRect();
    return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
  };

  const clearPreview = () => {
    const wrap = pagesRef.current;
    if (wrap) {
      wrap.style.transform = '';
      wrap.style.transformOrigin = '';
      wrap.style.willChange = '';
    }
  };

  // After a scale change, drop the pinch preview and scroll the anchored point back under the cursor.
  useLayoutEffect(() => {
    clearPreview();
    const a = zoomAnchor.current;
    zoomAnchor.current = null;
    const sc = scrollRef.current;
    const el = a && pagesRef.current?.querySelector<HTMLElement>(`.page[data-page="${a.page}"]`);
    if (!a || !sc || !el) return;
    const r = el.getBoundingClientRect();
    sc.scrollLeft += r.left + a.fx * r.width - a.cx;
    sc.scrollTop += r.top + a.fy * r.height - a.cy;
  }, [scale]);

  const zoomStep = useCallback(
    (dir: 1 | -1) => {
      const cur = scaleRef.current;
      const s = clampScale(dir > 0 ? cur * 1.15 : cur / 1.15);
      setZoomMode('custom');
      if (s === cur) return;
      const c = viewCenter();
      zoomAnchor.current = c && captureAnchor(c.x, c.y);
      setScale(s);
    },
    [captureAnchor],
  );

  // Pinch (trackpad Ctrl+wheel, Safari gestures): preview with a CSS transform, re-render crisply once it settles.
  const pinch = useRef<{ base: number; target: number; raf: number; timer: number } | null>(null);

  const commitPinch = useCallback(() => {
    const p = pinch.current;
    if (!p) return;
    pinch.current = null;
    cancelAnimationFrame(p.raf);
    clearTimeout(p.timer);
    const s = clampScale(p.target);
    setZoomMode('custom');
    if (Math.abs(s - scaleRef.current) < 0.001) {
      zoomAnchor.current = null;
      clearPreview();
    } else setScale(s);
  }, []);

  const pinchTo = useCallback(
    (next: (base: number, target: number) => number, cx: number, cy: number) => {
      const wrap = pagesRef.current;
      const sc = scrollRef.current;
      if (!wrap || !sc || !pdfRef.current) return;
      let p = pinch.current;
      if (!p) {
        const r = sc.getBoundingClientRect();
        if (cx < r.left || cx > r.right || cy < r.top || cy > r.bottom) ({ x: cx, y: cy } = viewCenter()!);
        zoomAnchor.current = captureAnchor(cx, cy);
        const wr = wrap.getBoundingClientRect();
        wrap.style.transformOrigin = `${cx - wr.left}px ${cy - wr.top}px`;
        wrap.style.willChange = 'transform';
        p = pinch.current = { base: scaleRef.current, target: scaleRef.current, raf: 0, timer: 0 };
      }
      const cur = p;
      cur.target = Math.min(MAX_SCALE, Math.max(MIN_SCALE, next(cur.base, cur.target)));
      if (!cur.raf)
        cur.raf = requestAnimationFrame(() => {
          cur.raf = 0;
          if (pinch.current === cur) wrap.style.transform = `scale(${cur.target / cur.base})`;
        });
      clearTimeout(cur.timer);
      cur.timer = window.setTimeout(commitPinch, 180);
    },
    [captureAnchor, commitPinch],
  );

  useEffect(() => {
    // Window-level and non-passive, so Ctrl+wheel anywhere never zooms the browser page.
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
      // Trackpads send small fractional deltas; a mouse notch (~100) is capped to one ~1.28x step.
      const d = Math.max(-25, Math.min(25, e.deltaY * unit));
      pinchTo((_, t) => t * Math.exp(-d * 0.01), e.clientX, e.clientY);
    };
    type GestureEv = Event & { scale: number; clientX: number; clientY: number };
    let gestureBase = 0;
    const gStart = (e: Event) => {
      e.preventDefault();
      gestureBase = pinch.current?.base ?? scaleRef.current;
    };
    const gChange = (e: Event) => {
      e.preventDefault();
      const g = e as GestureEv;
      pinchTo(() => gestureBase * g.scale, g.clientX, g.clientY);
    };
    const gEnd = (e: Event) => {
      e.preventDefault();
      commitPinch();
    };
    window.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('gesturestart', gStart);
    window.addEventListener('gesturechange', gChange);
    window.addEventListener('gestureend', gEnd);
    return () => {
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('gesturestart', gStart);
      window.removeEventListener('gesturechange', gChange);
      window.removeEventListener('gestureend', gEnd);
    };
  }, [pinchTo, commitPinch]);

  // Fit modes follow the window / sidebars.
  useEffect(() => {
    const sc = scrollRef.current;
    if (!sc) return;
    let raf = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const s = fitScale(zoomModeRef.current);
        if (s) setScale((cur) => (Math.abs(cur - s) > 0.005 ? s : cur));
      });
    });
    ro.observe(sc);
    return () => {
      ro.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [fitScale]);

  useEffect(() => {
    const s = fitScale(zoomModeRef.current, baseSize, rotation);
    if (s) setScale(s);
  }, [rotation, baseSize, fitScale]);

  // Load the document's annotations.
  useEffect(() => {
    if (doc) void annotations.load(doc.fp);
  }, [doc]);

  // ---------- loading ----------
  const openPdf = useCallback(
    async (src: { url: string } | { data: ArrayBuffer; name: string }) => {
      setError(null);
      setNeedAccess(null);
      setPdf(null);
      setDoc(null);
      setPopover(null);
      setHighlight(null);
      setGraph(null);
      setSideLeaf(null);
      setPending(null);
      setPageMeta({});
      setOcrState({ status: 'idle' });
      setAiState({ busy: [], done: 0 });
      setProgress(0);
      try {
        // With host access the viewer sends cookies (needed for signed-in PDFs).
        // Without it, a plain CORS request still works for servers such as arxiv.org.
        const granted = 'url' in src && (await hasAccess(src.url));
        const task = getDocument({
          ...('url' in src ? { url: src.url, withCredentials: granted } : { data: new Uint8Array(src.data) }),
          cMapUrl: chrome.runtime.getURL('cmaps/'),
          cMapPacked: true,
          standardFontDataUrl: chrome.runtime.getURL('standard_fonts/'),
          isEvalSupported: false,
        });
        task.onProgress = ({ loaded, total }: { loaded: number; total: number }) =>
          total && setProgress(Math.min(1, loaded / total));
        const p = await task.promise;
        const meta = await p.getMetadata().catch(() => null);
        const metaTitle = ((meta?.info as Record<string, unknown> | undefined)?.Title as string | undefined)?.trim();
        const name = 'url' in src ? fileNameFromUrl(src.url) : src.name;
        const t = metaTitle && metaTitle.length > 3 ? metaTitle : name;
        document.title = `${t} – Sci-Synth`;
        setTitle(t);

        const first = (await p.getPage(1)).getViewport({ scale: 1 });
        const size = { w: first.width, h: first.height };
        setBaseSize(size);
        setRotation(0);
        rotationRef.current = 0;
        setZoomMode('auto');
        zoomModeRef.current = 'auto';
        setScale(fitScale('auto', size, 0) ?? 1.25);
        setFindMatches([]);
        setTools((t) => ({ ...t, tool: 'select' }));
        const info = (meta?.info ?? {}) as Record<string, unknown>;
        const pick = (k: string) => (typeof info[k] === 'string' ? (info[k] as string).trim() : '');
        const pdfDate = (s: string) => {
          const m = /D:(\d{4})(\d{2})?(\d{2})?/.exec(s);
          return m ? new Date(+m[1], (+(m[2] ?? 1) || 1) - 1, +(m[3] ?? 1) || 1).toLocaleDateString() : s;
        };
        setDocInfo({
          'File name': 'url' in src ? fileNameFromUrl(src.url) : src.name,
          Title: pick('Title'),
          Author: pick('Author'),
          Subject: pick('Subject'),
          Keywords: pick('Keywords'),
          Created: pdfDate(pick('CreationDate')),
          Modified: pdfDate(pick('ModDate')),
          Creator: pick('Creator'),
          Producer: pick('Producer'),
          'PDF version': (info.PDFFormatVersion as string) ?? '',
          Pages: String(p.numPages),
          'Page size': `${Math.round((first.width / 72) * 25.4)} × ${Math.round((first.height / 72) * 25.4)} mm`,
        });

        const ctx = await DocContext.open(p, 'url' in src ? src.url : `${src.name}:${src.data.byteLength}`, t);
        currentPageRef.current = 1;
        setCurrentPage(1);
        setPdf(p);
        setDoc(ctx);
      } catch (e) {
        const msg = (e as Error).message || String(e);
        const remote = 'url' in src && /^https?:/.test(src.url);
        if (remote && !(await hasAccess(src.url))) {
          setNeedAccess(src.url);
        } else {
          setError(
            fileParam?.startsWith('file:') && /fetch|network|load/i.test(msg)
              ? `Couldn't read the local file. Enable "Allow access to file URLs" for Sci-Synth on the browser's extensions page, or use "Open PDF". (${msg})`
              : msg,
          );
        }
      } finally {
        setProgress(null);
      }
    },
    [fileParam, fitScale],
  );

  useEffect(() => {
    if (fileParam) void openPdf({ url: fileParam });
  }, [fileParam, openPdf]);

  // Load this PDF's doubt tree + concept graph.
  useEffect(() => {
    if (!doc) return;
    let off: (() => void) | undefined;
    let cancelled = false;
    void DoubtGraph.load(doc.fp).then((g) => {
      if (cancelled) return;
      setGraph(g);
      off = g.subscribe(() => setGraphVersion(g.version));
    });
    return () => {
      cancelled = true;
      off?.();
    };
  }, [doc]);

  // Track per-page status (text / scanned / OCR'd / AI-read).
  useEffect(() => {
    if (!doc) return;
    const onPage = (n: number, d: PageData) =>
      setPageMeta((m) => ({
        ...m,
        [n]: {
          kind: d.ocr ? 'ocr' : d.hasText ? 'text' : 'scan',
          conf: d.ocrConf,
          error: d.ocrError,
          ai: d.ai,
          aiError: d.aiError,
        },
      }));
    const onOcr = (s: OcrState) => setOcrState(s);
    const onAi = (s: AiState) => setAiState(s);
    doc.pageListeners.add(onPage);
    doc.ocrListeners.add(onOcr);
    doc.aiListeners.add(onAi);
    return () => {
      doc.pageListeners.delete(onPage);
      doc.ocrListeners.delete(onOcr);
      doc.aiListeners.delete(onAi);
    };
  }, [doc]);

  // AI-read the scanned page you're looking at + the next 2 (lazy, so you only pay for what you read).
  useEffect(() => {
    if (!doc || !settings || !settings.aiOcr || !isConfigured(settings)) return;
    const t = window.setTimeout(() => {
      const pages = [currentPage, currentPage + 1, currentPage + 2].filter((p) => {
        const m = pageMeta[p];
        return m && m.kind !== 'text' && !m.ai && !m.aiError;
      });
      if (pages.length) doc.requestAi(pages, settings);
    }, 400);
    return () => clearTimeout(t);
  }, [doc, settings, currentPage, pageMeta]);

  // Build page cache, OCR scanned pages, then the whole-document brief, in the background.
  const configured = !!settings && isConfigured(settings);
  useEffect(() => {
    if (!doc || !settings) return;
    let cancelled = false;
    const l = (s: BriefState) => setBrief(s);
    doc.briefListeners.add(l);
    setBrief(doc.briefState);
    void doc
      .warmAll(
        () => currentPageRef.current,
        () => cancelled,
        settings.ocr,
      )
      .then(() => {
        if (!cancelled && settings.buildBrief && isConfigured(settings)) void doc.ensureBrief(settings);
      });
    return () => {
      cancelled = true;
      doc.briefListeners.delete(l);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, settings?.buildBrief, settings?.ocr, configured]);

  // ---------- explanations ----------
  const explain = useCallback(async (target: Target, anchor: Rect) => {
    const s = settingsRef.current;
    const ctx = docRef.current;
    if (!s || !ctx) return;
    abortRef.current?.abort();
    const id = ++explId.current;
    const base: Explanation = { id, target, anchor, text: '', status: 'loading' };

    if (!isConfigured(s)) {
      setPopover({ ...base, status: 'setup' });
      return;
    }
    setPopover(base);
    setPopPinned(false);
    const t0 = performance.now();
    const ac = new AbortController();
    abortRef.current = ac;
    const g = graphRef.current;
    const finish = (raw: string, extra: Partial<Explanation>) => {
      const text = visibleAnswer(raw);
      let nodeId: string | undefined;
      // Every finished hover explanation becomes (or reuses) a root node in the doubt tree.
      if (g && text.trim()) {
        const existing = g.findHover(target.key);
        if (existing) nodeId = existing.id;
        else {
          const label = target.text.trim() ? target.text.trim().slice(0, 140) : (target.caption ?? KIND_LABEL[target.kind]);
          const node = g.createNode({
            parentId: null,
            kind: 'hover',
            question: `Explain ${KIND_LABEL[target.kind].toLowerCase()}: “${label}${target.text.length > 140 ? '…' : ''}”`,
            anchor: { page: target.page, kind: target.kind, text: target.text.slice(0, 1500) || (target.caption ?? '') },
            targetKey: target.key,
          });
          nodeId = node.id;
          void g.complete(node.id, raw);
        }
      }
      const done: Explanation = { ...base, text, status: 'done', ms: performance.now() - t0, nodeId, leafId: nodeId, ...extra };
      if (id === explId.current) setPopover(done);
    };

    const wantImage = target.vision && s.vision && !noVisionModels.current.has(modelId(s));
    // Kick off the crop and the prompt in parallel; the crop only costs ~20–60 ms.
    const imageP = wantImage
      ? ctx.pdf.getPage(target.page).then((pg) => cropRegion(pg, target.box)).catch(() => undefined)
      : Promise.resolve(undefined);

    try {
      let image = await imageP;
      if (id !== explId.current) return;
      if (target.kind === 'region' && !image) {
        setPopover({
          ...base,
          status: 'error',
          error: s.vision
            ? 'This scanned page is still being OCR’d and your model can’t read images. Wait for OCR or pick a vision model.'
            : 'This scanned page is still being OCR’d. Enable “Send images” in settings for instant answers.',
        });
        return;
      }
      let prepared = await ctx.prepare(target, s, !!image, g?.contextFor(target.text, null).knownNames ?? []);
      const hit = await cache.getAnswer(prepared.cacheKey);
      if (id !== explId.current) return;
      if (hit) return finish(hit, { cached: true, usedImage: !!image });

      let text = '';
      let pending = false;
      const run = async () => {
        for await (const delta of streamChat(s, {
          system: prepared.system,
          user: prepared.user,
          image,
          maxTokens: (s.style === 'concise' ? 260 : 600) + (target.kind === 'math' || image ? 200 : 0),
          signal: ac.signal,
        })) {
          if (id !== explId.current) return false;
          text += delta;
          if (!pending) {
            pending = true;
            requestAnimationFrame(() => {
              pending = false;
              if (id === explId.current)
                setPopover((p) =>
                  p && p.id === id && p.status !== 'done'
                    ? { ...p, text: visibleAnswer(text), status: 'streaming', usedImage: !!image }
                    : p,
                );
            });
          }
        }
        return true;
      };

      try {
        if (!(await run())) return;
      } catch (e) {
        // Text-only model: remember it and retry once without the image.
        if (!image || text || !isImageUnsupported(e)) throw e;
        noVisionModels.current.add(modelId(s));
        image = undefined;
        prepared = await ctx.prepare(target, s, false, g?.contextFor(target.text, null).knownNames ?? []);
        if (!(await run())) return;
      }
      if (id !== explId.current) return;
      finish(text, { usedImage: !!image });
      if (text.trim()) void cache.putAnswer(prepared.cacheKey, text);
    } catch (e) {
      if ((e as Error).name === 'AbortError' || id !== explId.current) return;
      setPopover({ ...base, status: 'error', error: (e as Error).message });
    }
  }, []);

  const closePopover = useCallback(() => {
    abortRef.current?.abort();
    explId.current++;
    hoverKey.current = '';
    setPopover(null);
    setPopPinned(false);
    setHighlight(null);
    setPending((p) => (p?.surface === 'popover' ? null : p));
  }, []);

  // ---------- tutor: follow-up questions that grow the doubt tree ----------
  const ask = useCallback(
    async (question: string, parentId: string | null, surface: 'popover' | 'sidebar') => {
      const s = settingsRef.current;
      const ctx = docRef.current;
      const g = graphRef.current;
      if (!s || !ctx || !g) return;
      if (!isConfigured(s)) {
        setPending({ surface, parentId, question, text: '', status: 'error', error: 'Add an API key in settings first.' });
        return;
      }
      askAbort.current?.abort();
      const ac = new AbortController();
      askAbort.current = ac;
      setPending({ surface, parentId, question, text: '', status: 'loading' });

      const path = parentId ? g.pathTo(parentId) : [];
      const rootAnchor = path[0]?.anchor;
      const anchor = rootAnchor ?? { page: currentPageRef.current, kind: 'page', text: '' };
      const mem = g.contextFor(question, parentId, anchor);
      // Fresh questions from the sidebar get the current page as light grounding.
      let passage = rootAnchor;
      if (!passage) {
        const pd = await ctx.getPage(currentPageRef.current).catch(() => undefined);
        if (pd?.text) passage = { page: pd.page, kind: 'page', text: pd.text.slice(0, 1500) };
      }
      const user = tutorUserPrompt({
        question,
        thread: mem.path.map((n) => ({ q: n.question, a: n.answer, page: n.anchor?.page })),
        related: mem.concepts.map((c) => ({
          name: c.name,
          note: c.note,
          state: c.state,
          pages: c.pages,
          links: Object.entries(c.related)
            .sort((a, b) => b[1].w - a[1].w)
            .slice(0, 3)
            .map(([id, e]) => `${e.rel ?? 'related to'} ${g.concepts.get(id)?.name ?? ''}`)
            .filter((x) => !x.endsWith(' ')),
        })),
        passage,
        known: mem.knownNames,
      });

      let raw = '';
      let rafQueued = false;
      try {
        for await (const d of streamChat(s, {
          system: tutorSystemPrompt(ctx.title, ctx.brief, s.style),
          user,
          maxTokens: s.style === 'concise' ? 700 : 1200,
          signal: ac.signal,
        })) {
          raw += d;
          if (!rafQueued) {
            rafQueued = true;
            requestAnimationFrame(() => {
              rafQueued = false;
              setPending((p) => (p && p.question === question ? { ...p, text: visibleAnswer(raw), status: 'streaming' } : p));
            });
          }
        }
        if (ac.signal.aborted) return;
        const node = g.createNode({
          parentId,
          kind: 'question',
          question,
          anchor: rootAnchor ? { ...rootAnchor } : passage ? { page: passage.page, kind: 'page', text: '' } : undefined,
        });
        await g.complete(node.id, raw);
        setPending(null);
        if (surface === 'popover') setPopover((p) => (p ? { ...p, leafId: node.id } : p));
        else setSideLeaf(node.id);
      } catch (e) {
        if ((e as Error).name === 'AbortError') return;
        setPending((p) => (p ? { ...p, status: 'error', error: (e as Error).message } : p));
      }
    },
    [],
  );

  const openNodeInSidebar = useCallback((id: string) => {
    setSidebar(true);
    setSideTab('ask');
    setSideLeaf(id);
    setPending((p) => (p?.surface === 'sidebar' ? null : p));
  }, []);

  const openConceptInSidebar = useCallback((id: string) => {
    setSidebar(true);
    setSideTab('concepts');
    setOpenConcept(id);
    requestAnimationFrame(() =>
      document.getElementById(`concept-${CSS.escape(id)}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }),
    );
  }, []);

  // ---------- hover hit-testing ----------
  /** PDF-space boxes → rects relative to the .pages wrapper. */
  const toWrapperRects = (pageEl: HTMLElement, vp: PageViewport, boxes: Box[]): Rect[] =>
    boxes.map((b) => {
      const [xa, ya, xb, yb] = vp.convertToViewportRectangle([b.x0, b.y0, b.x1, b.y1]) as number[];
      return {
        left: pageEl.offsetLeft + Math.min(xa, xb),
        top: pageEl.offsetTop + Math.min(ya, yb),
        width: Math.abs(xb - xa),
        height: Math.abs(yb - ya),
      };
    });

  const boundsOf = (rs: Rect[]): Rect => {
    const l = Math.min(...rs.map((r) => r.left));
    const t = Math.min(...rs.map((r) => r.top));
    const r = Math.max(...rs.map((x) => x.left + x.width));
    const b = Math.max(...rs.map((x) => x.top + x.height));
    return { left: l, top: t, width: r - l, height: b - t };
  };

  const explainSelection = useCallback((): boolean => {
    const sel = window.getSelection();
    const text = sel?.toString().replace(/\s+/g, ' ').trim();
    if (!sel || !text || text.length < 2 || !sel.rangeCount) return false;
    const range = sel.getRangeAt(0);
    const pageEl = (range.startContainer.parentElement ?? null)?.closest<HTMLElement>('.page');
    const wrapper = pagesRef.current;
    if (!pageEl || !wrapper) return false;
    const wr = wrapper.getBoundingClientRect();
    const rects = [...range.getClientRects()]
      .filter((r) => r.width > 1 && r.height > 1)
      .map((r) => ({ left: r.left - wr.left, top: r.top - wr.top, width: r.width, height: r.height }));
    if (!rects.length) return false;
    const page = Number(pageEl.dataset.page);
    const key = `sel:${page}:${text}`;
    if (hoverKey.current === key) return true;
    hoverKey.current = key;
    clearTimeout(dwellTimer.current);
    const anchor = boundsOf(rects);
    setHighlight({ rects, kind: 'selection' });
    const pr = pageEl.getBoundingClientRect();
    const vp = viewportFor(page);
    let box: Box = { x0: 0, y0: 0, x1: 0, y1: 0 };
    if (vp) {
      const [ax, ay] = vp.convertToPdfPoint(anchor.left + wr.left - pr.left, anchor.top + wr.top - pr.top) as number[];
      const [bx, by] = vp.convertToPdfPoint(
        anchor.left + anchor.width + wr.left - pr.left,
        anchor.top + anchor.height + wr.top - pr.top,
      ) as number[];
      box = { x0: Math.min(ax, bx), x1: Math.max(ax, bx), y0: Math.min(ay, by), y1: Math.max(ay, by) };
    }
    const kind = text.split(' ').length <= 3 && text.length < 40 ? 'word' : 'sentence';
    const mathy = /[\u0370-\u03FF\u2200-\u22FF=^_]/.test(text);
    void explain({ page, kind, text, rects: [box], box, key, vision: mathy }, anchor);
    return true;
  }, [explain]);

  const viewportCache = useRef(new Map<string, PageViewport>());
  const viewportFor = (page: number): PageViewport | undefined => {
    const p = pdfRef.current;
    if (!p) return undefined;
    const k = `${page}@${scaleRef.current}@${rotationRef.current}`;
    return viewportCache.current.get(k);
  };

  const hitTest = useCallback(async () => {
    const ctx = docRef.current;
    const p = pdf;
    const s = settingsRef.current;
    if (!ctx || !p || !s) return;
    if (!(keyHeld.current || exploreRef.current)) return;
    // Annotation tools own the pointer.
    if (toolRef.current !== 'select') return;
    // The reader is in a follow-up conversation in the popover: don't replace it.
    if (popPinnedRef.current) return;
    const { x, y } = mouse.current;
    const el = document.elementFromPoint(x, y);
    if (!el || el.closest('.popover')) return;
    const pageEl = el.closest<HTMLElement>('.page');
    if (!pageEl) return;
    const pageNum = Number(pageEl.dataset.page);
    const k = `${pageNum}@${scaleRef.current}@${rotationRef.current}`;
    let vp = viewportCache.current.get(k);
    if (!vp) {
      const pg = await p.getPage(pageNum);
      vp = pg.getViewport({ scale: scaleRef.current, rotation: (pg.rotate + rotationRef.current) % 360 });
      viewportCache.current.set(k, vp);
    }
    const data = ctx.peekPage(pageNum) ?? (await ctx.getPage(pageNum));
    const pr = pageEl.getBoundingClientRect();
    const [px, py] = vp.convertToPdfPoint(x - pr.left, y - pr.top) as number[];
    const target = pickTarget(data, px, py, granRef.current);
    if (!target) {
      if (!popover) {
        hoverKey.current = '';
        setHighlight(null);
      }
      return;
    }
    if (target.key === hoverKey.current) return;
    hoverKey.current = target.key;
    const rects = toWrapperRects(pageEl, vp, target.rects);
    setHighlight({ rects, kind: target.kind });
    clearTimeout(dwellTimer.current);
    const key = target.key;
    dwellTimer.current = window.setTimeout(() => {
      if (hoverKey.current === key) void explain(target, boundsOf(rects));
    }, s.dwellMs);
  }, [pdf, explain, popover]);

  const scheduleHitTest = useCallback(() => {
    if (rafPending.current) return;
    rafPending.current = true;
    requestAnimationFrame(() => {
      rafPending.current = false;
      void hitTest();
    });
  }, [hitTest]);

  const cycleGranularity = useCallback((dir: 1 | -1) => {
    const i = GRANULARITIES.indexOf(granRef.current);
    const next = GRANULARITIES[(i + dir + GRANULARITIES.length) % GRANULARITIES.length];
    granRef.current = next;
    setGranularity(next);
    hoverKey.current = '';
    flashGran.current = window.setTimeout(() => setGranToast(false), 900);
    setGranToast(true);
  }, []);

  useEffect(() => {
    const isTrigger = (e: KeyboardEvent) => settingsRef.current && e.key === settingsRef.current.triggerKey;
    const down = (e: KeyboardEvent) => {
      if (isTrigger(e)) {
        if (e.key === 'Alt') e.preventDefault();
        if (e.repeat) return;
        keyHeld.current = true;
        if (!explainSelection()) scheduleHitTest();
        return;
      }
      if (e.key === 'Escape') {
        closePopover();
        setTools((t) => (t.tool === 'lasso' ? { ...t, tool: 'select' } : t));
      }
      const typing = (e.target as HTMLElement)?.closest?.('input, textarea, select');
      if (!typing && (keyHeld.current || exploreRef.current) && !e.ctrlKey && !e.metaKey) {
        const n = { '1': 'auto', '2': 'word', '3': 'sentence', '4': 'paragraph' }[e.key] as Granularity | undefined;
        if (n) {
          e.preventDefault();
          granRef.current = n;
          setGranularity(n);
          hoverKey.current = '';
          setGranToast(true);
          clearTimeout(flashGran.current);
          flashGran.current = window.setTimeout(() => setGranToast(false), 900);
          scheduleHitTest();
          return;
        }
      }
      if ((e.ctrlKey || e.metaKey) && (e.key === '=' || e.key === '+')) {
        e.preventDefault();
        zoomStep(1);
      }
      if ((e.ctrlKey || e.metaKey) && e.key === '-') {
        e.preventDefault();
        zoomStep(-1);
      }
      if ((e.ctrlKey || e.metaKey) && e.key === '0') {
        e.preventDefault();
        setZoomMode('custom');
        setScale(1);
      }
    };
    const up = (e: KeyboardEvent) => {
      if (isTrigger(e)) {
        if (e.key === 'Alt') e.preventDefault();
        keyHeld.current = false;
        clearTimeout(dwellTimer.current);
        if (!exploreRef.current) {
          if (!popover) setHighlight(null);
          hoverKey.current = '';
        }
      }
    };
    const blur = () => {
      keyHeld.current = false;
      clearTimeout(dwellTimer.current);
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
    };
  }, [scheduleHitTest, explainSelection, closePopover, popover, zoomStep]);

  const onMouseMove = (e: React.MouseEvent) => {
    mouse.current = { x: e.clientX, y: e.clientY };
    keyHeld.current = e.getModifierState(settingsRef.current?.triggerKey ?? 'Alt');
    if (keyHeld.current || exploreRef.current) scheduleHitTest();
  };

  // Alt+wheel changes hover granularity (Ctrl+wheel zoom is handled at window level). Non-passive to preventDefault.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let acc = 0;
    const fn = (e: WheelEvent) => {
      if (e.ctrlKey) return;
      if (keyHeld.current) {
        e.preventDefault();
        acc += e.deltaY;
        if (Math.abs(acc) >= 60) {
          cycleGranularity(acc > 0 ? 1 : -1);
          acc = 0;
          scheduleHitTest();
        }
      }
    };
    el.addEventListener('wheel', fn, { passive: false });
    return () => el.removeEventListener('wheel', fn);
  }, [cycleGranularity, scheduleHitTest]);

  const onScroll = () => {
    const sc = scrollRef.current;
    const wrap = pagesRef.current;
    if (!sc || !wrap || !pdf) return;
    const mid = sc.scrollTop + sc.clientHeight / 3;
    const pages = wrap.querySelectorAll<HTMLElement>('.page');
    for (const el of pages) {
      if (el.offsetTop + el.offsetHeight > mid) {
        const n = Number(el.dataset.page);
        currentPageRef.current = n;
        setCurrentPage(n);
        break;
      }
    }
    if (keyHeld.current || exploreRef.current) scheduleHitTest();
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (!(e.target as HTMLElement).closest('.popover') && popover && !keyHeld.current) closePopover();
  };

  // Scale changed → positions are stale.
  useEffect(() => {
    setHighlight(null);
    setPopover(null);
    hoverKey.current = '';
    viewportCache.current.clear();
  }, [scale, rotation]);

  const scrollToPage = useCallback((n: number) => {
    const p = pdfRef.current;
    if (!p) return;
    const page = Math.min(p.numPages, Math.max(1, n));
    const el = pagesRef.current?.querySelector<HTMLElement>(`.page[data-page="${page}"]`);
    if (el && scrollRef.current) scrollRef.current.scrollTop = el.offsetTop - 12;
    currentPageRef.current = page;
    setCurrentPage(page);
  }, []);

  const rotate = useCallback((dir: 1 | -1) => {
    const cur = currentPageRef.current;
    setRotation((r) => (r + (dir > 0 ? 90 : 270)) % 360);
    requestAnimationFrame(() => requestAnimationFrame(() => scrollToPage(cur)));
  }, [scrollToPage]);

  // ---------- find ----------
  useEffect(() => {
    if (!pdf || !findOpen || !findQuery.trim()) {
      setFindMatches([]);
      setFindSearching(false);
      return;
    }
    const ac = new AbortController();
    const t = window.setTimeout(() => {
      setFindSearching(true);
      let first = true;
      void findAll(pdf, findQuery, { caseSensitive: findCase, wholeWord: findWhole }, ac.signal, (found) => {
        if (ac.signal.aborted) return;
        setFindMatches(found.slice());
        if (first && found.length) {
          first = false;
          const from = currentPageRef.current;
          const i = found.findIndex((m) => m.page >= from);
          setFindIndex(i >= 0 ? i : 0);
        }
      }).then((all) => {
        if (ac.signal.aborted) return;
        setFindMatches(all);
        setFindSearching(false);
        if (first) setFindIndex(0);
      });
    }, 180);
    return () => {
      clearTimeout(t);
      ac.abort();
    };
  }, [pdf, findOpen, findQuery, findCase, findWhole]);

  const findByPage = useMemo(() => {
    const m = new Map<number, PageFind>();
    findMatches.forEach((match, i) => {
      let f = m.get(match.page);
      if (!f) m.set(match.page, (f = { rects: [], active: -1 }));
      if (i === findIndex) f.active = f.rects.length;
      f.rects.push(match.rects);
    });
    return m;
  }, [findMatches, findIndex]);

  // Scroll the active match into view.
  useEffect(() => {
    const match = findMatches[findIndex];
    if (!match) return;
    const sc = scrollRef.current;
    const pageEl = pagesRef.current?.querySelector<HTMLElement>(`.page[data-page="${match.page}"]`);
    if (!sc || !pageEl) return;
    requestAnimationFrame(() => {
      const hit = pageEl.querySelector<SVGElement>('.find-hit.active');
      if (hit) {
        const hr = hit.getBoundingClientRect();
        const sr = sc.getBoundingClientRect();
        if (hr.top < sr.top + 40 || hr.bottom > sr.bottom - 40) sc.scrollTop += hr.top - sr.top - sc.clientHeight / 3;
        if (hr.left < sr.left || hr.right > sr.right) sc.scrollLeft += hr.left - sr.left - sc.clientWidth / 3;
      } else if (pageEl.offsetTop > sc.scrollTop + sc.clientHeight || pageEl.offsetTop + pageEl.offsetHeight < sc.scrollTop) {
        sc.scrollTop = pageEl.offsetTop - 12;
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [findIndex, findMatches.length > 0 ? findMatches[findIndex]?.page : 0]);

  const findStep = useCallback(
    (dir: 1 | -1) => {
      if (!findMatches.length) return;
      setFindIndex((i) => (i + dir + findMatches.length) % findMatches.length);
    },
    [findMatches.length],
  );

  const openFind = useCallback(() => {
    setFindOpen(true);
    setFindFocus((n) => n + 1);
  }, []);

  // ---------- file actions ----------
  const fileName = useCallback(() => pdfFileName(title, fileParam), [title, fileParam]);
  const onDownload = useCallback(async () => {
    if (!pdf) return;
    try {
      await downloadPdf(pdf, fileName());
    } catch (e) {
      showToast(`Download failed: ${(e as Error).message}`);
    }
  }, [pdf, fileName, showToast]);
  const onSaveAs = useCallback(async () => {
    if (!pdf) return;
    try {
      if (await saveAsPdf(pdf, fileName())) showToast('Saved');
    } catch (e) {
      showToast(`Save failed: ${(e as Error).message}`);
    }
  }, [pdf, fileName, showToast]);
  const onPrint = useCallback(async () => {
    if (!pdf || printing !== null) return;
    setPrinting(0);
    try {
      await printPdf(pdf, rotationRef.current, (f) => setPrinting(f));
    } catch (e) {
      showToast(`Print failed: ${(e as Error).message}`);
    } finally {
      setPrinting(null);
    }
  }, [pdf, printing, showToast]);

  const presentRef = useRef(false);
  const onPresent = useCallback(async () => {
    const sc = scrollRef.current;
    if (!sc || !pdfRef.current) return;
    const page = currentPageRef.current;
    try {
      await document.documentElement.requestFullscreen();
      presentRef.current = true;
      document.documentElement.classList.add('presenting');
      setZoomMode('page-fit');
      requestAnimationFrame(() => requestAnimationFrame(() => scrollToPage(page)));
    } catch {
      showToast('Full screen is not available here');
    }
  }, [scrollToPage, showToast]);
  useEffect(() => {
    const fn = () => {
      if (!document.fullscreenElement && presentRef.current) {
        presentRef.current = false;
        document.documentElement.classList.remove('presenting');
        const page = currentPageRef.current;
        setZoomMode('auto');
        requestAnimationFrame(() => requestAnimationFrame(() => scrollToPage(page)));
      }
    };
    document.addEventListener('fullscreenchange', fn);
    return () => document.removeEventListener('fullscreenchange', fn);
  }, [scrollToPage]);

  const setTheme = useCallback((t: ThemePref) => {
    if (settingsRef.current) void saveSettings({ ...settingsRef.current, theme: t });
    setSettings((s) => (s ? { ...s, theme: t } : s));
  }, []);

  const fileInput = useRef<HTMLInputElement>(null);

  // ---------- circle to search ----------
  const onLasso = useCallback(
    async (page: number, box: Box, css: { x: number; y: number; w: number; h: number }) => {
      const ctx = docRef.current;
      const pageEl = pagesRef.current?.querySelector<HTMLElement>(`.page[data-page="${page}"]`);
      if (!ctx || !pageEl) return;
      const anchor: Rect = { left: pageEl.offsetLeft + css.x, top: pageEl.offsetTop + css.y, width: css.w, height: css.h };
      const data = ctx.peekPage(page) ?? (await ctx.getPage(page).catch(() => undefined));
      const inside = (b: Box) => b.x0 < box.x1 && b.x1 > box.x0 && b.y0 < box.y1 && b.y1 > box.y0;
      const text = (data?.blocks ?? [])
        .filter((b) => inside(b))
        .map((b) => b.text)
        .join('\n')
        .trim()
        .slice(0, 2500);
      const r = (v: number) => Math.round(v);
      hoverKey.current = '';
      setHighlight({ rects: [anchor], kind: 'region' });
      void explain(
        {
          page,
          kind: text ? 'paragraph' : 'region',
          text,
          rects: [box],
          box,
          key: `lasso:${page}:${r(box.x0)},${r(box.y0)},${r(box.x1)},${r(box.y1)}`,
          vision: true,
          caption: 'Circled region',
        },
        anchor,
      );
    },
    [explain],
  );

  // ---------- global shortcuts (Firefox/Edge style) ----------
  useEffect(() => {
    const fn = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const typing = (e.target as HTMLElement)?.closest?.('input, textarea, select, [contenteditable]');
      const k = e.key.toLowerCase();
      if (mod && k === 's') {
        e.preventDefault();
        void onSaveAs();
      } else if (mod && k === 'p') {
        e.preventDefault();
        void onPrint();
      } else if (mod && k === 'f') {
        e.preventDefault();
        openFind();
      } else if (mod && k === 'o') {
        e.preventDefault();
        fileInput.current?.click();
      } else if (e.key === 'F3' || (mod && k === 'g')) {
        e.preventDefault();
        if (!findOpen) openFind();
        else findStep(e.shiftKey ? -1 : 1);
      } else if (e.key === 'F4') {
        e.preventDefault();
        setLeftbar((v) => !v);
      } else if (e.key === 'F5' && !mod) {
        e.preventDefault();
        void onPresent();
      } else if (mod && k === 'z' && !typing) {
        e.preventDefault();
        if (!annotations.undo()) showToast('Nothing to undo');
      } else if (!typing && !mod && !e.altKey && !keyHeld.current && !exploreRef.current) {
        const tool = ({ s: 'select', h: 'highlight', d: 'pen', n: 'note', e: 'eraser', l: 'lasso' } as const)[k];
        if (k === 'r') rotate(e.shiftKey ? -1 : 1);
        else if (e.key === 'Home') scrollToPage(1);
        else if (e.key === 'End') scrollToPage(pdfRef.current?.numPages ?? 1);
        else if (e.key === '?') setDialog('keys');
        else if (tool && pdfRef.current) setTools((t) => ({ ...t, tool }));
        else if ((e.key === 'PageDown' || e.key === 'ArrowRight') && document.fullscreenElement) scrollToPage(currentPageRef.current + 1);
        else if ((e.key === 'PageUp' || e.key === 'ArrowLeft') && document.fullscreenElement) scrollToPage(currentPageRef.current - 1);
        else return;
        e.preventDefault();
      }
    };
    window.addEventListener('keydown', fn);
    return () => window.removeEventListener('keydown', fn);
  }, [onSaveAs, onPrint, openFind, findOpen, findStep, onPresent, rotate, scrollToPage, showToast, keyHeld]);

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    await openPdf({ data: await f.arrayBuffer(), name: f.name });
  };

  const rebuildBrief = () => {
    if (doc && settings && isConfigured(settings)) void doc.ensureBrief(settings, true);
  };

  const aiReadCurrentPage = () => {
    if (!doc || !settings) return;
    void doc.aiRead(currentPageRef.current, settings);
  };

  // ---------- render ----------
  const pageNums = useMemo(() => (pdf ? Array.from({ length: pdf.numPages }, (_, i) => i + 1) : []), [pdf]);
  const triggerLabel = settings?.triggerKey ?? 'Alt';
  const ocrPages = useMemo(
    () => new Map(Object.entries(pageMeta).filter(([, m]) => m.kind === 'ocr').map(([k, m]) => [Number(k), m.ai ? 'AI' : 'OCR'] as const)),
    [pageMeta],
  );
  const curMeta = pageMeta[currentPage] as PageMeta | undefined;
  const aiBusyHere = aiState.busy.includes(currentPage);

  return (
    <div
      className="app"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        void onFile(e.dataTransfer.files[0]);
      }}
    >
      <Toolbar
        pdf={pdf}
        title={title}
        currentPage={currentPage}
        onGoPage={scrollToPage}
        scale={scale}
        zoomMode={zoomMode}
        onZoom={applyZoom}
        onZoomStep={zoomStep}
        leftbar={leftbar}
        onToggleLeftbar={() => setLeftbar((v) => !v)}
        findOpen={findOpen}
        onToggleFind={() => (findOpen ? setFindOpen(false) : openFind())}
        rightbar={sidebar}
        onToggleRightbar={() => setSidebar((v) => !v)}
        onRotate={rotate}
        onPrint={() => void onPrint()}
        printing={printing}
        onDownload={() => void onDownload()}
        onSaveAs={() => void onSaveAs()}
        onOpenFile={() => fileInput.current?.click()}
        onPresent={() => void onPresent()}
        onProperties={() => setDialog('props')}
        onShortcuts={() => setDialog('keys')}
        theme={themePref}
        onTheme={setTheme}
        exploreMode={exploreMode}
        onExplore={() => {
          setExploreMode((v) => !v);
          hoverKey.current = '';
        }}
        granularity={granularity}
        onGranularity={(g) => {
          granRef.current = g;
          setGranularity(g);
          hoverKey.current = '';
        }}
        triggerLabel={triggerLabel}
        tools={tools}
        setTools={setTools}
        annotationCount={annCount}
        onUndo={() => {
          if (!annotations.undo()) showToast('Nothing to undo');
        }}
        onClearAnnotations={() => {
          if (confirm(`Remove all ${annCount} annotation(s) from this document?`)) annotations.clearAll();
        }}
      />
      <input
        ref={fileInput}
        type="file"
        accept="application/pdf,.pdf"
        hidden
        onChange={(e) => {
          void onFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      {findOpen && pdf && (
        <FindBar
          query={findQuery}
          setQuery={setFindQuery}
          caseSensitive={findCase}
          setCaseSensitive={setFindCase}
          wholeWord={findWhole}
          setWholeWord={setFindWhole}
          total={findMatches.length}
          index={findIndex}
          searching={findSearching}
          onNext={() => findStep(1)}
          onPrev={() => findStep(-1)}
          onClose={() => setFindOpen(false)}
          focusTick={findFocus}
        />
      )}
      {pdf && settings && !isConfigured(settings) ? (
        <div className="tip-bar warn" role="status">
          <span>
            <b>Connect an AI provider</b> to use explanations and circle to search. Sci-Synth uses your own API key.
          </span>
          <span className="tip-actions">
            <button className="btn primary" onClick={() => chrome.runtime.openOptionsPage()}>
              Open Settings
            </button>
          </span>
        </div>
      ) : (
        pdf &&
        !tipsSeen && (
          <div className="tip-bar" role="status">
            <span className="tip-item">
              <Icon.sparkle size={15} /> Hold <kbd>{triggerLabel}</kbd> and hover any sentence, equation or figure to explain it
            </span>
            <span className="tip-item">
              <Icon.lasso size={15} /> Press <kbd>L</kbd> or click <b>Circle to search</b>, then circle a region
            </span>
            <span className="tip-actions">
              <button className="btn" onClick={dismissTips}>
                Got it
              </button>
            </span>
          </div>
        )
      )}
      {tools.tool === 'lasso' && pdf && <div className="lasso-hint">Draw a circle around anything to explain it · Esc to cancel</div>}

      {progress !== null && (
        <div className="progress">
          <div style={{ width: `${Math.round(progress * 100)}%` }} />
        </div>
      )}

      <div className="body">
        {leftbar && pdf && <ThumbSidebar pdf={pdf} currentPage={currentPage} rotation={rotation} onGo={scrollToPage} />}
        <div
          className={`scroll ${keyHeldUi || exploreMode ? 'exploring' : ''} tool-${tools.tool}`}
          ref={scrollRef}
          onMouseMove={onMouseMove}
          onScroll={onScroll}
          onPointerDown={onPointerDown}
          onMouseUp={() => keyHeld.current && explainSelection()}
        >
          {error && <div className="error-box">⚠ {error}</div>}
          {needAccess && (
            <div className="error-box access-box">
              <p>
                Sci-Synth cannot read this PDF from <b>{siteKey(needAccess)}</b> without your permission. The site does not
                allow cross-origin reads.
              </p>
              <div className="row-btns">
                <button
                  className="btn primary"
                  onClick={async () => {
                    if (await requestAccess([needAccess])) void openPdf({ url: needAccess });
                  }}
                >
                  Allow access to {siteKey(needAccess)?.replace(/^https?:\/\//, '')}
                </button>
                <a className="btn" href={needAccess}>
                  Open in the built-in viewer
                </a>
              </div>
              <p className="muted">Or download the PDF and use “Open PDF”. The access applies to this site only.</p>
            </div>
          )}
          {!pdf && !error && !needAccess && progress === null && (
            <div className="empty">
              <h2>Drop a PDF here</h2>
              <p>
                or use “Open PDF”. On a PDF tab, click the Sci-Synth toolbar icon, or right-click and select “Open this
                PDF in Sci-Synth”. The browser's own PDF viewer stays the default.
              </p>
              <p className="muted">
                Then hold <kbd>{triggerLabel}</kbd> and point at a word, sentence, equation or figure.
              </p>
            </div>
          )}
          {pdf && (
            <div className="pages" ref={pagesRef}>
              {pageNums.map((n) => (
                <PageView
                  key={n}
                  pdf={pdf}
                  pageNum={n}
                  scale={scale}
                  rotation={rotation}
                  baseSize={baseSize}
                  ocr={ocrPages.get(n)}
                  tools={tools}
                  find={findByPage.get(n)}
                  onLasso={onLasso}
                />
              ))}
              {highlight &&
                highlight.rects.map((r, i) => (
                  <div
                    key={i}
                    className={`hl hl-${highlight.kind}`}
                    style={{ left: r.left - 2, top: r.top - 2, width: r.width + 4, height: r.height + 4 }}
                  />
                ))}
              {highlight && highlight.kind !== 'selection' && (
                <div
                  className="hl-tag"
                  style={{
                    left: boundsOf(highlight.rects).left - 2,
                    top: boundsOf(highlight.rects).top - 20,
                  }}
                >
                  {KIND_LABEL[highlight.kind as TargetKind]}
                </div>
              )}
              {popover && (
                <Popover
                  ex={popover}
                  graph={graph}
                  pending={pending?.surface === 'popover' ? pending : null}
                  wrapperWidth={pagesRef.current?.clientWidth ?? 800}
                  onClose={closePopover}
                  onRetry={() => void explain(popover.target, popover.anchor)}
                  onAsk={(q) => {
                    setPopPinned(true);
                    void ask(q, popover.leafId ?? popover.nodeId ?? null, 'popover');
                  }}
                  onFocusAsk={() => setPopPinned(true)}
                  onConcept={openConceptInSidebar}
                  onOpenInPanel={() => {
                    const leaf = popover.leafId ?? popover.nodeId;
                    if (leaf) openNodeInSidebar(leaf);
                    closePopover();
                  }}
                />
              )}
            </div>
          )}
          {granToast && <div className="gran-toast">Target: {GRAN_LABEL[granularity]}</div>}
        </div>

        {sidebar && (
          <aside className="sidebar">
            {settings && !isConfigured(settings) && (
              <div className="card warn">
                No AI provider configured.{' '}
                <a href="#" onClick={() => chrome.runtime.openOptionsPage()}>
                  Add your API key
                </a>
                .
              </div>
            )}
            <div className="tabs">
              {(
                [
                  ['ask', 'Ask'],
                  ['tree', `Doubts${graph ? ` ${graph.nodes.size}` : ''}`],
                  ['concepts', `Concepts${graph ? ` ${graph.concepts.size}` : ''}`],
                  ['page', 'Document'],
                ] as const
              ).map(([k, label]) => (
                <button key={k} className={sideTab === k ? 'on' : ''} onClick={() => setSideTab(k)}>
                  {label}
                </button>
              ))}
            </div>

            {sideTab === 'ask' && (
              <div className="card grow">
                <div className="card-h">
                  <span>{sideLeaf ? 'Thread' : 'Ask about this PDF'}</span>
                  {sideLeaf && (
                    <button
                      className="link"
                      onClick={() => {
                        setSideLeaf(null);
                        setPending((p) => (p?.surface === 'sidebar' ? null : p));
                      }}
                    >
                      + New topic
                    </button>
                  )}
                </div>
                {!sideLeaf && !pending && (
                  <p className="muted">
                    Ask a doubt about anything — it's answered with the PDF, your earlier doubts, and related concepts in
                    mind. Each question becomes a branch you can come back to. Hold <kbd>{triggerLabel}</kbd> + hover for
                    quick explanations.
                  </p>
                )}
                {graph ? (
                  <ThreadView
                    graph={graph}
                    leafId={sideLeaf}
                    pending={pending?.surface === 'sidebar' ? pending : null}
                    onAsk={(q) => void ask(q, sideLeaf, 'sidebar')}
                    onConcept={openConceptInSidebar}
                    onJump={scrollToPage}
                    placeholder={sideLeaf ? 'Ask a follow-up…' : `Ask about p.${currentPage} or anything in this PDF…`}
                  />
                ) : (
                  <p className="muted">Open a PDF first.</p>
                )}
                {sideLeaf && graph && graph.children(sideLeaf).length > 0 && (
                  <div className="branches">
                    <span className="muted">Other branches from here:</span>
                    {graph.children(sideLeaf).map((ch) => (
                      <button key={ch.id} className="link" onClick={() => setSideLeaf(ch.id)}>
                        ↳ {ch.question.slice(0, 70)}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {sideTab === 'tree' && graph && (
              <div className="card grow">
                <div className="card-h">
                  <span>Doubt tree</span>
                  {sideLeaf && (
                    <button
                      className="link danger"
                      onClick={() => {
                        const root = graph.pathTo(sideLeaf)[0];
                        if (root && confirm('Delete this whole thread?')) {
                          void graph.deleteThread(root.id);
                          setSideLeaf(null);
                        }
                      }}
                    >
                      Delete open thread
                    </button>
                  )}
                </div>
                <DoubtTree graph={graph} activeId={sideLeaf} onOpen={openNodeInSidebar} />
              </div>
            )}

            {sideTab === 'concepts' && graph && (
              <div className="card grow">
                <div className="card-h">
                  <span>Concept map</span>
                  <span className="muted small">shaky first</span>
                </div>
                <ConceptList
                  graph={graph}
                  openId={openConcept}
                  setOpenId={setOpenConcept}
                  onOpenNode={openNodeInSidebar}
                  onJump={scrollToPage}
                />
              </div>
            )}

            {sideTab === 'page' && (
              <>
                {pdf && (
                  <div className="card">
                    <div className="card-h">
                      <span>Page {currentPage}</span>
                      {(curMeta?.kind === 'scan' || curMeta?.kind === 'ocr') && configured && !aiBusyHere && (
                        <button className="link" onClick={aiReadCurrentPage}>
                          {curMeta.ai ? 'Re-read with AI' : 'Read with AI'}
                        </button>
                      )}
                    </div>
                    <p className="muted">
                      {curMeta?.kind === 'text' && 'Text layer ✓'}
                      {curMeta?.kind === 'ocr' && curMeta.ai && (
                        <span className="ok-text">Handwritten/scanned · read by AI ✓</span>
                      )}
                      {curMeta?.kind === 'ocr' && !curMeta.ai && (
                        <>
                          Scanned page · quick OCR ✓{curMeta.conf !== undefined && ` (confidence ${curMeta.conf}%)`}
                          {aiBusyHere ? (
                            <span className="pulse"> · AI is reading this page…</span>
                          ) : curMeta.aiError ? (
                            <span className="err"> · AI read failed: {curMeta.aiError}</span>
                          ) : (
                            curMeta.conf !== undefined &&
                            curMeta.conf < 70 && (
                              <span className="warn-text"> Low confidence — the image is also sent to the AI.</span>
                            )
                          )}
                        </>
                      )}
                      {curMeta?.kind === 'scan' &&
                        (aiBusyHere ? (
                          <span className="pulse">AI is reading this page…</span>
                        ) : curMeta.error ? (
                          <span className="err">OCR failed: {curMeta.error}</span>
                        ) : (
                          'Scanned page · queued (images are sent to the AI meanwhile)'
                        ))}
                      {!curMeta && 'Indexing…'}
                    </p>
                    {aiState.unavailable && <p className="err">{aiState.unavailable}</p>}
                    {ocrState.status === 'running' && (
                      <div className="ocr-prog">
                        <span>
                          Quick OCR {ocrState.done}/{ocrState.total} pages
                          {ocrState.failed > 0 && ` · ${ocrState.failed} failed`}
                        </span>
                        <div>
                          <div style={{ width: `${(ocrState.done / Math.max(1, ocrState.total)) * 100}%` }} />
                        </div>
                      </div>
                    )}
                    {aiState.done > 0 && <p className="muted small">{aiState.done} page(s) read by AI this session</p>}
                  </div>
                )}
                <div className="card">
                  <div className="card-h">
                    <span>Document brief</span>
                    {doc && settings && isConfigured(settings) && (
                      <button className="link" onClick={rebuildBrief} disabled={brief.status === 'building'}>
                        {brief.status === 'ready' ? 'Rebuild' : 'Build'}
                      </button>
                    )}
                  </div>
                  {brief.status === 'idle' && <p className="muted">Built automatically once the PDF is indexed.</p>}
                  {brief.status === 'building' && <p className="muted pulse">Reading the document…</p>}
                  {brief.status === 'error' && <p className="err">{brief.error}</p>}
                  {brief.status === 'ready' && <pre className="brief">{brief.text}</pre>}
                </div>
                {settings && fileParam && siteKey(fileParam) && <SiteToggle settings={settings} site={siteKey(fileParam)!} />}
                {DEV_FEATURES && pdf && settings && <SimulatePanel pdf={pdf} backendUrl={settings.simBackendUrl} />}
              </>
            )}
          </aside>
        )}
      </div>
      {toast && <div className="toast" role="status">{toast}</div>}
      {printing !== null && (
        <div className="print-progress" role="status">
          Preparing document for printing… {Math.round(printing * 100)}%
        </div>
      )}
      {dialog === 'props' && (
        <Modal title="Document properties" onClose={() => setDialog(null)}>
          <dl className="props">
            {Object.entries(docInfo)
              .filter(([, v]) => v)
              .map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
          </dl>
        </Modal>
      )}
      {dialog === 'keys' && (
        <Modal title="Keyboard shortcuts" onClose={() => setDialog(null)}>
          <dl className="props keys">
            {(
              [
                [`Hold ${triggerLabel} + point`, 'Explain what is under the pointer'],
                [`${triggerLabel} + wheel / 1–4`, 'Change hover target size'],
                ['Ctrl + F, F3', 'Find in document / next match'],
                ['Ctrl + S', 'Save as'],
                ['Ctrl + P', 'Print'],
                ['Ctrl + O', 'Open a PDF'],
                ['Ctrl + + / − / 0', 'Zoom in / out / actual size'],
                ['R / Shift + R', 'Rotate clockwise / counter-clockwise'],
                ['Home / End', 'First / last page'],
                ['F4', 'Toggle page thumbnails'],
                ['F5', 'Presentation mode'],
                ['S H D N E', 'Select, highlight, draw, note, eraser'],
                ['L', 'Circle to search'],
                ['Ctrl + Z', 'Undo last annotation change'],
                ['Esc', 'Close popover / find bar'],
              ] as const
            ).map(([k, v]) => (
              <div key={k}>
                <dt>
                  <kbd>{k}</kbd>
                </dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        </Modal>
      )}
    </div>
  );
}

function Popover({
  ex,
  graph,
  pending,
  wrapperWidth,
  onClose,
  onRetry,
  onAsk,
  onFocusAsk,
  onConcept,
  onOpenInPanel,
}: {
  ex: Explanation;
  graph: DoubtGraph | null;
  pending: PendingAsk | null;
  wrapperWidth: number;
  onClose: () => void;
  onRetry: () => void;
  onAsk: (q: string) => void;
  onFocusAsk: () => void;
  onConcept: (id: string) => void;
  onOpenInPanel: () => void;
}) {
  const wide = ex.target.kind === 'math' || ex.target.kind === 'figure' || ex.target.kind === 'table';
  const W = wide ? 460 : 420;
  const left = Math.max(8, Math.min(ex.anchor.left, wrapperWidth - W - 8));
  const top = ex.anchor.top + ex.anchor.height + 8;
  const node: ThoughtNode | undefined = ex.nodeId ? graph?.nodes.get(ex.nodeId) : undefined;
  const threaded = !!graph && !!node && (ex.leafId !== ex.nodeId || !!pending);

  return (
    <div className="popover" style={{ left, top, width: W }} onPointerDown={(e) => e.stopPropagation()}>
      <div className="pop-h">
        <span>
          ✦ {KIND_LABEL[ex.target.kind]} · p{ex.target.page}
        </span>
        {ex.usedImage && (
          <span className="badge" title="The rendered region was sent to the AI">
            👁 image
          </span>
        )}
        {ex.target.ocr && <span className="badge">OCR</span>}
        <span className="pop-meta">{ex.cached ? 'cached' : ex.ms ? `${(ex.ms / 1000).toFixed(1)}s` : ''}</span>
        {node && (
          <button className="link" onClick={onOpenInPanel} title="Continue this thread in the side panel">
            ⇱ Panel
          </button>
        )}
        <button className="x" onClick={onClose} title="Close (Esc)">
          ×
        </button>
      </div>
      <div className="pop-b">
        {ex.status === 'setup' && (
          <p>
            Add an API key first —{' '}
            <a href="#" onClick={() => chrome.runtime.openOptionsPage()}>
              open settings
            </a>
            .
          </p>
        )}
        {ex.status === 'loading' && (
          <div className="dots">
            <span />
            <span />
            <span />
          </div>
        )}
        {(ex.status === 'streaming' || ex.status === 'done') && <Md text={ex.text} streaming={ex.status === 'streaming'} />}
        {node && graph && <ConceptChips graph={graph} node={node} onConcept={onConcept} />}
        {ex.status === 'error' && (
          <>
            <p className="err">{ex.error}</p>
            <button className="btn small" onClick={onRetry}>
              Retry
            </button>
          </>
        )}
        {ex.status === 'done' && graph && node && (
          <div className={threaded ? 'pop-thread' : ''}>
            <ThreadView
              graph={graph}
              leafId={ex.leafId ?? ex.nodeId!}
              pending={pending}
              skipRoot
              onAsk={onAsk}
              onConcept={onConcept}
              onFocus={onFocusAsk}
              placeholder="Still confused? Ask a follow-up…"
            />
          </div>
        )}
      </div>
    </div>
  );
}

/** Opt-in per-site rule: "Always open PDFs from this site in Sci-Synth". Off by default. */
function SiteToggle({ settings, site }: { settings: Settings; site: string }) {
  const on = settings.siteAllowlist.includes(site);
  const [msg, setMsg] = useState('');
  const toggle = async (want: boolean) => {
    if (want) {
      // Request first, while the click still counts as a user gesture.
      if (!(await requestAccess([`${site}/`], ['webRequest']))) {
        setMsg('Permission not granted. Nothing changed.');
        return;
      }
      setMsg('');
      await saveSettings({ ...settings, siteAllowlist: [...settings.siteAllowlist, site] });
    } else {
      await saveSettings({ ...settings, siteAllowlist: settings.siteAllowlist.filter((x) => x !== site) });
    }
  };
  return (
    <div className="card">
      <div className="card-h">
        <span>This site</span>
      </div>
      <label className="mini-check">
        <input type="checkbox" checked={on} onChange={(e) => void toggle(e.target.checked)} />
        Always open PDFs from {site.replace(/^https?:\/\//, '')} in Sci-Synth
      </label>
      <p className="muted small">Off by default. Other sites keep the browser's PDF viewer.</p>
      {msg && <p className="err">{msg}</p>}
    </div>
  );
}
