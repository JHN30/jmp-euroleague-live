import { emptySource, endpoints, type GameState, type Timeline, type TimelineFrame } from "../../../shared/model.ts";
import { applyChanges } from "./changes.ts";

/** The playback state before the first frame: no data, waiting, and no source health. */
export const initialState = (timeline: Timeline): GameState => ({
  key: timeline.key,
  season: timeline.season,
  game: timeline.game,
  mode: "playback",
  revision: 0,
  sourceTime: new Date(timeline.start).toISOString(),
  phase: "waiting",
  sources: Object.fromEntries(endpoints.map((e) => [e, emptySource()])) as GameState["sources"],
  data: {},
  halted: false,
});

/** Returns the state after one frame; the input is not modified. */
export function applyFrame(state: GameState, frame: TimelineFrame): GameState {
  return {
    ...state,
    data: applyChanges(state.data, frame.changes),
    phase: frame.phase,
    revision: state.revision + 1,
    sourceTime: new Date(frame.at).toISOString(),
  };
}

/** Number of frames at or before a position. */
export const framesUntil = (timeline: Timeline, position: number) => {
  let i = 0;
  while (i < timeline.frames.length && timeline.frames[i].at <= position) i++;
  return i;
};

/** The game as it stood at a position, rebuilt from the first frame. */
export const stateAt = (timeline: Timeline, position: number) =>
  timeline.frames.slice(0, framesUntil(timeline, position)).reduce(applyFrame, initialState(timeline));
