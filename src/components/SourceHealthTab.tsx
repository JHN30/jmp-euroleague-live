import { endpoints, type GameState, type SourceState } from "../../shared/model.ts";
import { relative, stamp } from "../lib/format.ts";
import { tableClass, tdClass, thClass } from "../lib/styles.ts";
import { Panel, PanelTitle } from "./ui.tsx";

const STALE_MS = 90_000;

const statusTone: Record<SourceState["status"], string> = {
  ok: "bg-success/15 text-success",
  empty: "bg-warning/15 text-warning",
  error: "bg-error/15 text-error",
  blocked: "bg-error/25 text-error",
  waiting: "bg-base-300 text-base-content/70",
};

function Age({ time, now }: { time: string; now: number }) {
  return <small className="mt-0.5 block text-[0.65rem] text-base-content/60">{relative(time, now)}</small>;
}

export function SourceHealthTab({ game, reference, now }: { game: GameState; reference: number; now: number }) {
  if (game.mode === "playback") {
    return (
      <Panel>
        <PanelTitle title="Recording metadata" note="Endpoint health history is unavailable in playback." />
        <p className="text-sm text-base-content/70">Recorded clock</p>
        <p className="mt-2 text-sm text-base-content/70">
          Recorded at <b className="font-semibold text-base-content" data-testid="recorded-at">{stamp(game.sourceTime)}</b>
        </p>
      </Panel>
    );
  }
  const headings = ["Endpoint", "Status", "HTTP", "Last checked", "Last valid", "Data changed", "Next check", "Details"];
  return (
    <div className="grid gap-2">
      <Panel>
        <p className="mb-2 text-xs text-base-content/65">Clock as reported</p>
        <PanelTitle
          title="Live source health"
          note="Checked: last request, any result · Valid: last usable response, changed or not · Changed: last time the normalized data differed"
        />
        <div className="overflow-x-auto">
          <table className={`${tableClass} data-table-sticky`} data-testid="sources-table">
            <thead>
              <tr>
                {headings.map((c) => (
                  <th key={c} className={c === "Details" ? thClass.replace("text-right", "text-left") : thClass}>
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {endpoints.map((ep) => {
                const s = game.sources[ep];
                const delayed = !!s.validAt && reference - Date.parse(s.validAt) > STALE_MS;
                return (
                  <tr key={ep}>
                    <td className={`${tdClass} font-semibold`}>{ep}</td>
                    <td className={tdClass}>
                      <span
                        className={`inline-block rounded-full px-2 py-0.5 text-[0.65rem] font-extrabold uppercase tracking-wide ${statusTone[s.status]}`}
                      >
                        {s.status}
                        {delayed ? " · stale" : ""}
                      </span>
                    </td>
                    <td className={tdClass}>{s.httpStatus ?? "—"}</td>
                    <td className={tdClass}>
                      {stamp(s.checkedAt)}
                      {game.mode === "live" && s.checkedAt ? <Age time={s.checkedAt} now={now} /> : null}
                    </td>
                    <td className={tdClass}>{stamp(s.validAt)}</td>
                    <td className={tdClass}>{stamp(s.changedAt)}</td>
                    <td className={tdClass}>
                      {game.halted ? (
                        "stopped"
                      ) : s.nextCheckAt ? (
                        <>
                          {stamp(s.nextCheckAt)}
                          <Age time={s.nextCheckAt} now={now} />
                        </>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className={`${tdClass.replace("text-right", "text-left")} min-w-48 whitespace-normal text-base-content/70`}>
                      {s.error || (s.status === "ok" ? "Valid response" : "Waiting for first response")}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>
      <Panel>
        <h3 className="text-base font-bold tracking-tight">Feed notes</h3>
        <div className="mt-3 max-w-3xl space-y-3 text-sm leading-relaxed text-base-content/70">
          <p>
            200 with an empty body is a source condition, not a zero score. The interface keeps the previous valid
            response. A game-end event enters “Finalizing”; Header confirms the completed state.
          </p>
          <p>
            Points currently contains {game.data.points?.length ?? 0} recorded attempts, including free throws.
            Coordinate plotting is deferred until the court transform is verified. ShootingGraphic supplies scoring
            breakdowns.
          </p>
          <p>
            {"Core feeds poll at the configured interval; supplementary feeds at twice that interval. Empty bodies and failures back off per endpoint (doubling, up to 16× or five minutes), so pregame checks are sparse; Next check shows when each endpoint is due. 403/429 stops all polling. Final games continue for a ten-minute correction window. Games with a known start time are not polled until five minutes before it; their Next check shows that opening time."}
          </p>
        </div>
      </Panel>
    </div>
  );
}
