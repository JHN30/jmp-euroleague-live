import { useEffect, useState } from "react";
import { useGameFeed } from "./socket.ts";
import { BoxScoreTab } from "./components/BoxScoreTab.tsx";
import { Footer } from "./components/Footer.tsx";
import { Header, PageHeading } from "./components/Header.tsx";
import { OverviewTab } from "./components/OverviewTab.tsx";
import { PlayByPlayTab } from "./components/PlayByPlayTab.tsx";
import { ReplayLab } from "./components/ReplayLab.tsx";
import { Scoreboard } from "./components/Scoreboard.tsx";
import { SourceHealthTab } from "./components/SourceHealthTab.tsx";
import { TabPanel, Tabs, type TabName } from "./components/Tabs.tsx";
import { alertClass, selectClass } from "./lib/styles.ts";

const STALE_MS = 90_000;

export function App() {
  const { game, games, key, setKey, connected, error, received, control } = useGameFeed();
  const [tab, setTab] = useState<TabName>("Overview");
  const [team, setTeam] = useState(0);
  const [period, setPeriod] = useState("All periods");
  const [scoring, setScoring] = useState(false);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    setTeam(0);
    setPeriod("All periods");
  }, [key]);

  const replay = game?.replay;
  const reference = game?.mode === "replay" ? (replay?.position ?? now) : now;
  const headerValidAt = game?.sources.header.validAt;
  const stale = !!headerValidAt && reference - Date.parse(headerValidAt) > STALE_MS;

  return (
    <div className="app-shell">
      <Header connected={connected} received={received} now={now} />
      <main className="mx-auto flex w-full max-w-7xl min-w-0 flex-col gap-6 p-3 sm:p-5 lg:p-8">
        <PageHeading game={game} />
        {error && (
          <p role="alert" className={alertClass.warning}>
            {error}
          </p>
        )}
        {games.length > 1 && (
          <label className="flex items-center gap-3">
            <span className="micro-label">Game</span>
            <select className={selectClass} value={key} onChange={(e) => setKey(e.target.value)}>
              {games.map((g) => (
                <option value={g.key} key={g.key}>
                  {g.key}
                </option>
              ))}
            </select>
          </label>
        )}
        {!game ? (
          <section className="panel p-8 text-center text-sm text-base-content/60">Loading game state…</section>
        ) : (
          <>
            {game.halted && (
              <p className={alertClass.error} role="alert">
                Upstream access restriction detected. All live polling has stopped. Restart the server only after
                reviewing the restriction.
              </p>
            )}
            <Scoreboard game={game} reference={reference} stale={stale} />
            {replay && <ReplayLab replay={replay} connected={connected} control={control} />}
            <div className="flex min-w-0 flex-col gap-4 lg:gap-5">
              <Tabs current={tab} onChange={setTab} />
              <TabPanel current={tab}>
                {tab === "Overview" && <OverviewTab game={game} />}
                {tab === "Box score" && <BoxScoreTab game={game} team={team} onTeam={setTeam} />}
                {tab === "Play-by-play" && (
                  <PlayByPlayTab
                    game={game}
                    period={period}
                    onPeriod={setPeriod}
                    scoring={scoring}
                    onScoring={setScoring}
                  />
                )}
                {tab === "Source health" && <SourceHealthTab game={game} reference={reference} now={now} />}
              </TabPanel>
            </div>
            <Footer game={game} />
          </>
        )}
      </main>
    </div>
  );
}
