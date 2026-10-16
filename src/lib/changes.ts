import type { GameState, GameUpdate, ListPatch, TimelineChange } from "../../shared/model.ts";

const applyPatch = <T>(previous: T[] | undefined, patch: ListPatch<T>) =>
  (previous ?? []).slice(0, patch.keep).concat(patch.add);

/** Game data after a set of endpoint changes; the input is not modified. */
export function applyChanges(data: GameState["data"], changes: TimelineChange): GameState["data"] {
  const { playbyplay, points, ...whole } = changes;
  const next = { ...data, ...whole };
  if (playbyplay)
    next.playbyplay = {
      plays: applyPatch(data.playbyplay?.plays, playbyplay.plays),
      actualPeriod: playbyplay.actualPeriod,
      ended: playbyplay.ended,
    };
  if (points) next.points = applyPatch(data.points, points);
  return next;
}

/** The state after a live update, or null when the update was built on another revision (a missed update). */
export function applyUpdate(state: GameState | null, update: GameUpdate): GameState | null {
  if (!state || state.key !== update.key || state.revision !== update.from) return null;
  const next: GameState = {
    ...state,
    revision: update.revision,
    sourceTime: update.sourceTime,
    sources: update.sources ? { ...state.sources, ...update.sources } : state.sources,
    data: update.data ? applyChanges(state.data, update.data) : state.data,
  };
  if (update.phase !== undefined) next.phase = update.phase;
  if (update.halted !== undefined) next.halted = update.halted;
  if (update.schedule) next.schedule = update.schedule;
  if ("replay" in update) next.replay = update.replay;
  return next;
}
