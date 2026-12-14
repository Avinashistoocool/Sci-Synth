import { useSyncExternalStore } from 'react';
import { annotationDb } from '../../lib/db';
import type { AIStroke, Annotation } from './types';

type Listener = () => void;

const EMPTY: Annotation[] = [];

/**
 * In-memory, per-document annotation state backed by IndexedDB.
 * The overlay reads `forPage()`; tools and (later) AI renderers write through `add/update/remove/addAI`.
 */
export class AnnotationStore {
  private fp = '';
  private byPage = new Map<number, Annotation[]>();
  private listeners = new Set<Listener>();
  private undoStack: { added: Annotation[]; removed: Annotation[] }[] = [];
  private version = 0;

  async load(fp: string): Promise<void> {
    this.fp = fp;
    this.byPage.clear();
    this.undoStack = [];
    this.emit();
    const all = await annotationDb.load(fp);
    if (this.fp !== fp) return;
    for (const a of all.sort((x, y) => x.createdAt - y.createdAt)) this.index(a);
    this.emit();
  }

  forPage(page: number): Annotation[] {
    return this.byPage.get(page) ?? EMPTY;
  }

  all(): Annotation[] {
    return [...this.byPage.values()].flat();
  }

  get count(): number {
    let n = 0;
    for (const v of this.byPage.values()) n += v.length;
    return n;
  }

  add(a: Omit<Annotation, 'id' | 'fp' | 'createdAt'>): Annotation | null {
    if (!this.fp) return null;
    const full: Annotation = { ...a, id: crypto.randomUUID(), createdAt: Date.now(), fp: this.fp };
    this.index(full);
    this.undoStack.push({ added: [full], removed: [] });
    void annotationDb.put(full);
    this.emit();
    return full;
  }

  update(id: string, patch: Partial<Omit<Annotation, 'id' | 'fp' | 'page'>>): void {
    for (const [page, list] of this.byPage) {
      const i = list.findIndex((a) => a.id === id);
      if (i < 0) continue;
      const next = { ...list[i], ...patch };
      const copy = list.slice();
      copy[i] = next;
      this.byPage.set(page, copy);
      void annotationDb.put(next);
      this.emit();
      return;
    }
  }

  remove(ids: string[]): void {
    const removed: Annotation[] = [];
    const set = new Set(ids);
    for (const [page, list] of this.byPage) {
      const keep = list.filter((a) => {
        if (!set.has(a.id)) return true;
        removed.push(a);
        return false;
      });
      if (keep.length !== list.length) this.byPage.set(page, keep);
    }
    if (!removed.length) return;
    this.undoStack.push({ added: [], removed });
    void annotationDb.remove(removed.map((a) => a.id));
    this.emit();
  }

  clearAll(): void {
    this.remove(this.all().map((a) => a.id));
  }

  undo(): boolean {
    const op = this.undoStack.pop();
    if (!op) return false;
    for (const a of op.added) {
      const list = this.byPage.get(a.page);
      if (list) this.byPage.set(a.page, list.filter((x) => x.id !== a.id));
    }
    if (op.added.length) void annotationDb.remove(op.added.map((a) => a.id));
    for (const a of op.removed) {
      this.index(a);
      void annotationDb.put(a);
    }
    this.emit();
    return true;
  }

  /**
   * Entry point for model-drawn content (handwritten explanations, diagrams).
   * Strokes are tagged `author: 'ai'` and share a group id so they can be cleared together.
   */
  addAI(strokes: AIStroke[], group: string = crypto.randomUUID()): Annotation[] {
    if (!this.fp) return [];
    const now = Date.now();
    const out = strokes.map((s, i): Annotation => ({ ...s, id: crypto.randomUUID(), fp: this.fp, author: 'ai', group, createdAt: now + i }));
    for (const a of out) {
      this.index(a);
      void annotationDb.put(a);
    }
    this.undoStack.push({ added: out, removed: [] });
    this.emit();
    return out;
  }

  removeGroup(group: string): void {
    this.remove(this.all().filter((a) => a.group === group).map((a) => a.id));
  }

  subscribe = (l: Listener): (() => void) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };

  getVersion = (): number => this.version;

  private index(a: Annotation) {
    const list = this.byPage.get(a.page) ?? [];
    this.byPage.set(a.page, [...list.filter((x) => x.id !== a.id), a]);
  }

  private emit() {
    this.version++;
    for (const l of this.listeners) l();
  }
}

export const annotations = new AnnotationStore();

/** Re-renders when this page's annotation list changes. */
export function usePageAnnotations(page: number): Annotation[] {
  return useSyncExternalStore(annotations.subscribe, () => annotations.forPage(page));
}

export function useAnnotationCount(): number {
  useSyncExternalStore(annotations.subscribe, annotations.getVersion);
  return annotations.count;
}
