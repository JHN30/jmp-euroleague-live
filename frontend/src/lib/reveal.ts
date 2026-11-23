import type { Play } from "../../../shared/model.ts";

/** Gap between revealed plays, the longest a burst may take, the jump size shown at once, and how long a row stays new. */
export const STEP_MS = 800,
  BURST_MS = 6000,
  INSTANT_OVER = 20,
  FRESH_MS = 5000;

export type RevealState = {
  key: string;
  shown: string[];
  queue: string[];
  freshAt: Record<string, number>;
  lastAt: number;
  /** Gap for the current queue, set when plays are queued so the whole queue finishes within BURST_MS. */
  gap: number;
  /** Size of the latest burst, for the screen-reader announcement. */
  burst: number;
};

const gapFor = (queued: number) => Math.min(STEP_MS, BURST_MS / Math.max(1, queued));

/** Reveals the next queued play when its gap has passed. */
export function step(state: RevealState, now: number): RevealState {
  if (!state.queue.length || now < state.lastAt + state.gap) return state;
  const [id, ...queue] = state.queue;
  return { ...state, shown: [...state.shown, id], queue, freshAt: { ...state.freshAt, [id]: now }, lastAt: now };
}

/**
 * Folds the current plays into the reveal state. A first state or another game shows everything; new plays queue
 * oldest first (the first appears at once); more than INSTANT_OVER new plays (joining late, reconnecting, seeking
 * forward) show at once without highlighting; plays gone upstream leave at once.
 */
export function reconcile(state: RevealState | null, key: string, plays: Play[], now: number): RevealState {
  const ids = plays.map((p) => p.id);
  if (!state || state.key !== key)
    return { key, shown: ids, queue: [], freshAt: {}, lastAt: Number.NEGATIVE_INFINITY, gap: STEP_MS, burst: 0 };
  const present = new Set(ids);
  const shown = state.shown.filter((id) => present.has(id));
  const queue = state.queue.filter((id) => present.has(id));
  const freshAt = Object.fromEntries(
    Object.entries(state.freshAt).filter(([id, at]) => present.has(id) && now - at < FRESH_MS),
  );
  const known = new Set([...shown, ...queue]);
  const added = ids.filter((id) => !known.has(id));
  if (!added.length) return { ...state, shown, queue, freshAt };
  if (added.length > INSTANT_OVER)
    return { ...state, shown: [...shown, ...queue, ...added], queue: [], freshAt: {}, burst: 0 };
  const next = [...queue, ...added];
  return step({ ...state, shown, queue: next, freshAt, gap: gapFor(next.length), burst: added.length }, now);
}

/** What to render: revealed plays in their original order, which are still new, how many wait, and when to look again. */
export function view(state: RevealState | null, key: string, plays: Play[], now: number) {
  if (!state || state.key !== key) return { plays, fresh: new Set<string>(), pending: 0, burst: 0, nextAt: null };
  const shown = new Set(state.shown);
  const fresh = new Set(Object.keys(state.freshAt).filter((id) => now - state.freshAt[id] < FRESH_MS));
  const expiries = [...fresh].map((id) => state.freshAt[id] + FRESH_MS);
  const due = state.queue.length ? [Math.max(now, state.lastAt + state.gap)] : [];
  const times = [...due, ...expiries];
  return {
    plays: plays.filter((p) => shown.has(p.id)),
    fresh,
    pending: state.queue.length,
    burst: state.burst,
    nextAt: times.length ? Math.min(...times) : null,
  };
}
