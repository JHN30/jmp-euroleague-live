import { useEffect, useRef, useState } from "react";
import { usePlayback } from "./playback.ts";
import { useDetail } from "./detail.ts";
import { useRevealedPlays } from "./reveal.ts";
import { useGameFeed } from "./socket.ts";
import { BoxScoreTab } from "./components/BoxScoreTab.tsx";
import { GameFlowTab } from "./components/GameFlowTab.tsx";
import { OverviewTab } from "./components/OverviewTab.tsx";
import { RotationsTab } from "./components/RotationsTab.tsx";
import { TeamComparisonTab } from "./components/TeamComparisonTab.tsx";
import type { BoxView } from "./lib/boxstats.ts";
import { DashboardTab } from "./components/DashboardTab.tsx";
import { DetailPage, Shooting, type ShootingTabView } from "./components/DetailPage.tsx";
import { Footer } from "./components/Footer.tsx";
import { Header, PageHeading } from "./components/Header.tsx";
import { PlayByPlayTab } from "./components/PlayByPlayTab.tsx";
import { ReplayLab } from "./components/ReplayLab.tsx";
import { Scoreboard } from "./components/Scoreboard.tsx";
import { SourceHealthTab } from "./components/SourceHealthTab.tsx";
import { GameStrip } from "./components/GameStrip.tsx";
import { TabPanel, Tabs, type TabName } from "./components/Tabs.tsx";
import type { DetailView } from "./lib/detail.ts";
import { alertClass, focusRing } from "./lib/styles.ts";

const STALE_MS = 90_000;
// A finished game's timeline carries game data only, so playback has no Source health.
const playbackTabs: TabName[] = [
  "Dashboard",
  "Overview",
  "Box score",
  "Game flow",
  "Rotations",
  "Team comparison",
  "Shooting",
  "Play-by-play",
];

export function App() {
  const feed = useGameFeed();
  const { games, key, setKey, connected, received } = feed;
  const playback = usePlayback(feed.listing);
  const game = playback.active ? playback.game : feed.game;
  const error = playback.active ? playback.error || feed.error : feed.error;
  const control = playback.active ? playback.control : feed.control;
  // The Plays detail view and Play-by-play show the same revealed plays.
  const revealed = useRevealedPlays(game);
  const [tab, setTab] = useState<TabName>("Dashboard");
  const [detail, openDetail, closeDetail] = useDetail();
  // The panel whose Details button opened the view, so focus returns to it when the dashboard comes back.
  const openedFrom = useRef<string | null>(null);
  const open = (view: DetailView, from: string) => {
    openedFrom.current = from;
    openDetail(view);
  };
  const chooseTab = (name: TabName) => {
    openedFrom.current = null;
    if (detail) closeDetail();
    setTab(name);
  };
  const [team, setTeam] = useState(0);
  const [boxView, setBoxView] = useState<BoxView>("Traditional");
  const [shooting, setShooting] = useState<ShootingTabView>("Zones");
  const [period, setPeriod] = useState("All periods");
  const [scoring, setScoring] = useState(false);
  const [moments, setMoments] = useState(false);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    setTeam(0);
    setPeriod("All periods");
    setMoments(false);
  }, [key]);

  const view: TabName = playback.active && tab === "Source health" ? "Dashboard" : tab;
  // On desktop the dashboard's grid is one full screen; the page header, controls, and tabs sit above it.
  const dashboard = view === "Dashboard" && !detail && !!game;
  const replay = playback.active ? playback.replay : game?.replay;
  const reference = game && game.mode !== "live" ? (replay?.position ?? now) : now;
  const headerValidAt = game?.sources.header.validAt;
  const stale = !!headerValidAt && reference - Date.parse(headerValidAt) > STALE_MS;

  return (
    <div className="app-shell">
      <Header connected={connected} received={received} now={now} playback={playback.active} dashboard={dashboard} />
      <main
        className="mx-auto flex w-full min-w-0 flex-col gap-6 p-3 sm:p-5 lg:px-6 lg:py-8"
      >
        {!dashboard && <PageHeading game={game} />}
        {error && (
          <div role="alert" className={`${alertClass.warning} flex flex-wrap items-center gap-x-4 gap-y-2`}>
            {error}
            {playback.active && playback.error && (
              <button
                className={`rounded-field border border-warning/50 px-3 py-1 text-xs font-bold hover:bg-warning/15 ${focusRing}`}
                onClick={playback.retry}
              >
                Try again
              </button>
            )}
          </div>
        )}
        {games.length > 1 && <GameStrip games={games} selected={key} onSelect={setKey} />}
        {!game ? (
          !(playback.active && playback.error) && (
            <section className="panel p-8 text-center text-sm text-base-content/60">
              {playback.loading ? "Downloading game timeline…" : "Loading game state…"}
            </section>
          )
        ) : (
          <>
            {game.halted && (
              <p className={alertClass.error} role="alert">
                Upstream access restriction detected. All live polling has stopped. Restart the server only after
                reviewing the restriction.
              </p>
            )}
            {!dashboard && (
              <Scoreboard game={game} plays={game.data.playbyplay?.plays ?? []} reference={reference} stale={stale} />
            )}
            {replay && (
              <ReplayLab
                replay={replay}
                header={game.data.header}
                ready={playback.active || connected}
                shared={!playback.active}
                control={control}
              />
            )}
            <div className="flex min-w-0 flex-col gap-4">
              <Tabs current={view} onChange={chooseTab} names={playback.active ? playbackTabs : undefined} />
              <TabPanel current={view}>
                {view === "Dashboard" && detail && (
                  <DetailPage
                    view={detail}
                    game={game}
                    revealed={revealed}
                    onBack={closeDetail}
                    shooting={shooting}
                    onShooting={setShooting}
                  />
                )}
                {view === "Dashboard" && !detail && (
                  <DashboardTab
                    game={game}
                    plays={game.data.playbyplay?.plays ?? []}
                    reference={reference}
                    stale={stale}
                    onOpen={open}
                    restoreFocus={openedFrom.current}
                  />
                )}
                {view === "Overview" && <OverviewTab game={game} plays={game.data.playbyplay?.plays ?? []} />}
                {view === "Box score" && (
                  <BoxScoreTab game={game} team={team} onTeam={setTeam} view={boxView} onView={setBoxView} />
                )}
                {view === "Game flow" && <GameFlowTab game={game} plays={game.data.playbyplay?.plays ?? []} />}
                {view === "Rotations" && <RotationsTab game={game} plays={game.data.playbyplay?.plays ?? []} />}
                {view === "Team comparison" && <TeamComparisonTab game={game} />}
                {view === "Shooting" && <Shooting game={game} view={shooting} onView={setShooting} />}
                {view === "Play-by-play" && (
                  <PlayByPlayTab
                    revealed={revealed}
                    game={game}
                    period={period}
                    onPeriod={setPeriod}
                    scoring={scoring}
                    onScoring={setScoring}
                    moments={moments}
                    onMoments={setMoments}
                  />
                )}
                {view === "Source health" && <SourceHealthTab game={game} reference={reference} now={now} />}
              </TabPanel>
            </div>
            <Footer game={game} />
          </>
        )}
      </main>
    </div>
  );
}
