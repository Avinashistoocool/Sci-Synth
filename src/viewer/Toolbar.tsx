import type { PDFDocumentProxy } from 'pdfjs-dist';
import { useEffect, useState } from 'react';
import type { ThemePref } from '../lib/theme';
import type { Granularity } from '../lib/target';
import { GRANULARITIES } from '../lib/target';
import type { ToolState } from './annotations/Overlay';
import { HIGHLIGHT_COLORS, INK_COLORS, type AnnotationTool } from './annotations/types';
import { BrandMark, Icon } from './icons';
import { MenuButton, type MenuItem } from './Menu';

export type ZoomMode = 'auto' | 'page-fit' | 'page-width' | 'custom';

const ZOOM_PRESETS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];
const GRAN_SHORT: Record<Granularity, string> = { auto: 'Auto', word: 'Word', sentence: 'Sentence', paragraph: 'Para' };

interface Props {
  pdf: PDFDocumentProxy | null;
  title: string;
  currentPage: number;
  onGoPage: (n: number) => void;
  scale: number;
  zoomMode: ZoomMode;
  onZoom: (mode: ZoomMode, scale?: number) => void;
  onZoomStep: (dir: 1 | -1) => void;
  leftbar: boolean;
  onToggleLeftbar: () => void;
  findOpen: boolean;
  onToggleFind: () => void;
  rightbar: boolean;
  onToggleRightbar: () => void;
  onRotate: (dir: 1 | -1) => void;
  onPrint: () => void;
  printing: number | null;
  onDownload: () => void;
  onSaveAs: () => void;
  onOpenFile: () => void;
  onPresent: () => void;
  onProperties: () => void;
  onShortcuts: () => void;
  theme: ThemePref;
  onTheme: (t: ThemePref) => void;
  exploreMode: boolean;
  onExplore: () => void;
  granularity: Granularity;
  onGranularity: (g: Granularity) => void;
  triggerLabel: string;
  tools: ToolState;
  setTools: (t: ToolState) => void;
  annotationCount: number;
  onUndo: () => void;
  onClearAnnotations: () => void;
}

const TOOLS: { id: AnnotationTool; label: string; key: string; icon: () => JSX.Element }[] = [
  { id: 'select', label: 'Select text', key: 'S', icon: () => <Icon.select /> },
  { id: 'highlight', label: 'Highlight', key: 'H', icon: () => <Icon.highlight /> },
  { id: 'pen', label: 'Draw', key: 'D', icon: () => <Icon.pen /> },
  { id: 'note', label: 'Add note', key: 'N', icon: () => <Icon.note /> },
  { id: 'eraser', label: 'Eraser', key: 'E', icon: () => <Icon.eraser /> },
];

export function Toolbar(p: Props) {
  const { pdf } = p;
  const [pageText, setPageText] = useState(String(p.currentPage));
  useEffect(() => setPageText(String(p.currentPage)), [p.currentPage]);

  const zoomValue = p.zoomMode === 'custom' ? String(p.scale) : p.zoomMode;
  const customInList = ZOOM_PRESETS.some((z) => Math.abs(z - p.scale) < 0.005);
  const setTool = (tool: AnnotationTool) => p.setTools({ ...p.tools, tool: p.tools.tool === tool && tool !== 'select' ? 'select' : tool });
  const tool = p.tools.tool;

  const more: MenuItem[] = [
    { label: 'Open file…', icon: <Icon.open />, shortcut: 'Ctrl+O', onClick: p.onOpenFile },
    { label: 'Save as…', icon: <Icon.saveAs />, shortcut: 'Ctrl+S', onClick: p.onSaveAs, disabled: !pdf },
    { label: 'Download', icon: <Icon.download />, onClick: p.onDownload, disabled: !pdf },
    { label: 'Print…', icon: <Icon.print />, shortcut: 'Ctrl+P', onClick: p.onPrint, disabled: !pdf },
    { separator: true, label: '' },
    { label: 'Presentation mode', icon: <Icon.present />, shortcut: 'F5', onClick: p.onPresent, disabled: !pdf },
    { label: 'First page', icon: <Icon.first />, shortcut: 'Home', onClick: () => p.onGoPage(1), disabled: !pdf },
    { label: 'Last page', icon: <Icon.last />, shortcut: 'End', onClick: () => pdf && p.onGoPage(pdf.numPages), disabled: !pdf },
    { label: 'Rotate clockwise', icon: <Icon.rotateCw />, shortcut: 'R', onClick: () => p.onRotate(1), disabled: !pdf },
    { label: 'Rotate counter-clockwise', icon: <Icon.rotateCcw />, shortcut: 'Shift+R', onClick: () => p.onRotate(-1), disabled: !pdf },
    { separator: true, label: '' },
    { label: 'Undo annotation', icon: <Icon.rotateCcw />, shortcut: 'Ctrl+Z', onClick: p.onUndo, disabled: !pdf },
    { label: 'Remove all annotations…', icon: <Icon.trash />, onClick: p.onClearAnnotations, disabled: !p.annotationCount },
    { separator: true, label: '' },
    { label: 'Theme: system', icon: <Icon.props />, checked: p.theme === 'system', onClick: () => p.onTheme('system') },
    { label: 'Theme: light', icon: <Icon.sun />, checked: p.theme === 'light', onClick: () => p.onTheme('light') },
    { label: 'Theme: dark', icon: <Icon.moon />, checked: p.theme === 'dark', onClick: () => p.onTheme('dark') },
    { separator: true, label: '' },
    { label: 'Document properties…', icon: <Icon.info />, onClick: p.onProperties, disabled: !pdf },
    { label: 'Keyboard shortcuts', icon: <Icon.keyboard />, shortcut: '?', onClick: p.onShortcuts },
    { label: 'Settings', icon: <Icon.settings />, onClick: () => chrome.runtime.openOptionsPage() },
  ];

  return (
    <header className="toolbar">
      <div className="tb-group">
        <button className={`tb-btn${p.leftbar ? ' on' : ''}`} title="Toggle sidebar (F4)" onClick={p.onToggleLeftbar} disabled={!pdf}>
          <Icon.sidebar />
        </button>
        <button className={`tb-btn${p.findOpen ? ' on' : ''}`} title="Find in document (Ctrl+F)" onClick={p.onToggleFind} disabled={!pdf}>
          <Icon.search />
        </button>
        <span className="tb-sep" />
        <button className="tb-btn" title="Previous page" onClick={() => p.onGoPage(p.currentPage - 1)} disabled={!pdf || p.currentPage <= 1}>
          <Icon.up />
        </button>
        <button className="tb-btn" title="Next page" onClick={() => p.onGoPage(p.currentPage + 1)} disabled={!pdf || p.currentPage >= (pdf?.numPages ?? 0)}>
          <Icon.down />
        </button>
        <div className="pager">
          <input
            aria-label="Page number"
            inputMode="numeric"
            value={pdf ? pageText : ''}
            disabled={!pdf}
            onChange={(e) => setPageText(e.target.value.replace(/\D/g, ''))}
            onFocus={(e) => e.target.select()}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
              e.stopPropagation();
            }}
            onBlur={() => {
              const n = Number(pageText);
              if (pdf && n >= 1 && n <= pdf.numPages) p.onGoPage(n);
              else setPageText(String(p.currentPage));
            }}
          />
          <span className="pager-total">of {pdf?.numPages ?? '–'}</span>
        </div>
      </div>

      <div className="tb-group tb-center">
        <button className="tb-btn" title="Zoom out (Ctrl −)" onClick={() => p.onZoomStep(-1)} disabled={!pdf}>
          <Icon.minus />
        </button>
        <select
          className="zoom-select"
          aria-label="Zoom"
          value={zoomValue}
          disabled={!pdf}
          onChange={(e) => {
            const v = e.target.value;
            if (v === 'auto' || v === 'page-fit' || v === 'page-width') p.onZoom(v);
            else p.onZoom('custom', Number(v));
          }}
        >
          <option value="auto">Automatic zoom</option>
          <option value="page-fit">Page fit</option>
          <option value="page-width">Page width</option>
          <option disabled>──────</option>
          {!customInList && p.zoomMode === 'custom' && <option value={String(p.scale)}>{Math.round(p.scale * 100)}%</option>}
          {ZOOM_PRESETS.map((z) => (
            <option key={z} value={String(z)}>
              {z === 1 ? 'Actual size (100%)' : `${Math.round(z * 100)}%`}
            </option>
          ))}
        </select>
        <button className="tb-btn" title="Zoom in (Ctrl +)" onClick={() => p.onZoomStep(1)} disabled={!pdf}>
          <Icon.plus />
        </button>
        <span className="tb-sep" />
        <div className="tool-group" role="toolbar" aria-label="Annotation tools">
          {TOOLS.map((t) => (
            <button
              key={t.id}
              className={`tb-btn${tool === t.id ? ' on' : ''}`}
              title={`${t.label} (${t.key})`}
              aria-pressed={tool === t.id}
              onClick={() => setTool(t.id)}
              disabled={!pdf}
            >
              {t.icon()}
            </button>
          ))}
        </div>
        {(tool === 'pen' || tool === 'highlight') && (
          <div className="swatches" aria-label="Color">
            {(tool === 'pen' ? INK_COLORS : HIGHLIGHT_COLORS).map((c) => {
              const cur = tool === 'pen' ? p.tools.inkColor : p.tools.highlightColor;
              return (
                <button
                  key={c}
                  className={`swatch${cur === c ? ' on' : ''}`}
                  style={{ background: c }}
                  title={c}
                  onClick={() => p.setTools(tool === 'pen' ? { ...p.tools, inkColor: c } : { ...p.tools, highlightColor: c })}
                />
              );
            })}
            {tool === 'pen' && (
              <select
                className="width-select"
                aria-label="Pen width"
                value={p.tools.inkWidth}
                onChange={(e) => p.setTools({ ...p.tools, inkWidth: Number(e.target.value) })}
              >
                <option value={1}>Thin</option>
                <option value={2}>Medium</option>
                <option value={4}>Thick</option>
              </select>
            )}
          </div>
        )}
      </div>

      <div className="tb-group tb-right">
        <button
          className={`explore-toggle lasso-toggle${tool === 'lasso' ? ' on' : ''}`}
          onClick={() => setTool('lasso')}
          disabled={!pdf}
          aria-pressed={tool === 'lasso'}
          title="Circle to search: draw a circle around anything (text, figure, equation) to explain it (L)"
        >
          <Icon.lasso size={16} /> Circle to search
        </button>
        <button
          className={`explore-toggle${p.exploreMode ? ' on' : ''}`}
          onClick={p.onExplore}
          disabled={!pdf}
          title={`Explore mode: explain on hover without holding ${p.triggerLabel}`}
        >
          <Icon.sparkle size={16} /> Explore
        </button>
        <MenuButton
          className="tb-btn gran-btn"
          title={`Hover target size. While holding ${p.triggerLabel}: scroll wheel or keys 1–4.`}
          button={<span className="gran-label">{GRAN_SHORT[p.granularity]}</span>}
          items={GRANULARITIES.map((g, i) => ({
            label: `${GRAN_SHORT[g] === 'Para' ? 'Paragraph' : GRAN_SHORT[g]}`,
            shortcut: String(i + 1),
            checked: p.granularity === g,
            onClick: () => p.onGranularity(g),
          }))}
        />
        <span className="tb-sep" />
        <button className="tb-btn" title="Rotate clockwise (R)" onClick={() => p.onRotate(1)} disabled={!pdf}>
          <Icon.rotateCw />
        </button>
        <button className="tb-btn" title={p.printing !== null ? `Preparing… ${Math.round(p.printing * 100)}%` : 'Print (Ctrl+P)'} onClick={p.onPrint} disabled={!pdf || p.printing !== null}>
          <Icon.print />
        </button>
        <button className="tb-btn" title="Download" onClick={p.onDownload} disabled={!pdf}>
          <Icon.download />
        </button>
        <button className="tb-btn" title="Save as… (Ctrl+S)" onClick={p.onSaveAs} disabled={!pdf}>
          <Icon.saveAs />
        </button>
        <MenuButton button={<Icon.more />} title="More tools" items={more} />
        <span className="tb-sep" />
        <button className={`tb-btn${p.rightbar ? ' on' : ''}`} title="Sci-Synth panel" onClick={p.onToggleRightbar}>
          <Icon.panelRight />
        </button>
        <span className="tb-brand" title={p.title ? `${p.title} – Sci-Synth` : 'Sci-Synth'}>
          <BrandMark size={22} />
        </span>
      </div>
    </header>
  );
}
