import { vi } from 'vitest';
import type { Practice, PracticeSnapshot } from '../../src/practice/practice.ts';

/** A practice that does nothing but record what it is asked, and report whatever `emit` says. */
export function fakePractice(initial: PracticeSnapshot = { playing: false, completed: false }) {
  let snapshot = initial;
  const listeners = new Set<(snapshot: PracticeSnapshot) => void>();

  const practice = {
    get snapshot() {
      return snapshot;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start: vi.fn(),
    cancel: vi.fn(),
  } satisfies Practice;

  /** Changes the snapshot and tells the subscribers, as the real practice would. */
  const emit = (next: PracticeSnapshot) => {
    snapshot = next;
    for (const listener of listeners) listener(snapshot);
  };

  return { practice, emit };
}
