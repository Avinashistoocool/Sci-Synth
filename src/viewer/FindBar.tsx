import { useEffect, useRef } from 'react';
import { Icon } from './icons';

interface Props {
  query: string;
  setQuery: (q: string) => void;
  caseSensitive: boolean;
  setCaseSensitive: (v: boolean) => void;
  wholeWord: boolean;
  setWholeWord: (v: boolean) => void;
  total: number;
  index: number;
  searching: boolean;
  onNext: () => void;
  onPrev: () => void;
  onClose: () => void;
  focusTick: number;
}

export function FindBar(p: Props) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, [p.focusTick]);

  const status = !p.query.trim()
    ? ''
    : p.total
      ? `${p.index + 1} of ${p.total}${p.searching ? '+' : ''}`
      : p.searching
        ? 'Searching…'
        : 'No matches';

  return (
    <div className="findbar" role="search" onKeyDown={(e) => e.stopPropagation()}>
      <div className={`find-input${p.query && !p.total && !p.searching ? ' miss' : ''}`}>
        <Icon.search />
        <input
          ref={input}
          value={p.query}
          placeholder="Find in document"
          aria-label="Find in document"
          onChange={(e) => p.setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              if (e.shiftKey) p.onPrev();
              else p.onNext();
            } else if (e.key === 'Escape') p.onClose();
            else if (e.key === 'F3') {
              e.preventDefault();
              if (e.shiftKey) p.onPrev();
              else p.onNext();
            }
          }}
        />
        <span className="find-count">{status}</span>
      </div>
      <button className="tb-btn" title="Previous match (Shift+Enter)" onClick={p.onPrev} disabled={!p.total}>
        <Icon.up />
      </button>
      <button className="tb-btn" title="Next match (Enter)" onClick={p.onNext} disabled={!p.total}>
        <Icon.down />
      </button>
      <label className="find-opt">
        <input type="checkbox" checked={p.caseSensitive} onChange={(e) => p.setCaseSensitive(e.target.checked)} />
        Match case
      </label>
      <label className="find-opt">
        <input type="checkbox" checked={p.wholeWord} onChange={(e) => p.setWholeWord(e.target.checked)} />
        Whole words
      </label>
      <span className="spacer" />
      <button className="tb-btn" title="Close (Esc)" onClick={p.onClose}>
        <Icon.close />
      </button>
    </div>
  );
}
