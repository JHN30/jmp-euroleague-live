import { useEffect, useMemo, useRef, useState } from "react";
import { usePlayback } from "./playback.ts";
import { useRevealedPlays } from "./reveal.ts";
import { useGameFeed } from "./feed.ts";
import { BoxScoreTab } from "./components/BoxScoreTab.tsx";
import { GameFlowTab } from "./components/GameFlowTab.tsx";
import { OverviewTab } from "./components/OverviewTab.tsx";
import { RotationsTab } from "./components/RotationsTab.tsx";
import { TeamComparisonTab } from "./components/TeamComparisonTab.tsx";
import type { BoxView } from "./lib/boxstats.ts";
import { DashboardTab } from "./components/DashboardTab.tsx";
import { Shooting, type ShootingTabView } from "./components/ShootingTab.tsx";
import { Footer } from "./components/Footer.tsx";
import { Header, PageHeading } from "./components/Header.tsx";
import { PlayByPlayTab } from "./components/PlayByPlayTab.tsx";
import { ReplayLab } from "./components/ReplayLab.tsx";
import { MiniScore, Scoreboard } from "./components/Scoreboard.tsx";
import { SourceHealthTab } from "./components/SourceHealthTab.tsx";
import { GamesHome } from "./components/GamesHome.tsx";
import { NextGameDay } from "./components/NextGameDay.tsx";
import { TabPanel, Tabs, type TabName } from "./components/Tabs.tsx";
import { dataChecks, problemCount } from "./lib/health.ts";
import { latestPlayText, NO_PBP_FILTER, type PbpFilter } from "./lib/pbp.ts";
import { alertClass, focusRing, SCOREBOARD_ID } from "./lib/styles.ts";
import { tvCode } from "./lib/teams.ts";
import { useMediaQuery } from "./media.ts";
import { pageHeading } from "./lib/heading.ts";
import { NO_GAMES, serviceMessage } from "./lib/status.ts";

const STALE_MS = 90_000;
// Source health and the Replay lab are developer views: they exist only in the dev build (`import.meta.env.DEV` is the
// literal false in a production build, so the bundler drops them), never behind a runtime switch.
export function App() {
  const feed = useGameFeed();
  const { games, key, select, back, connected, link } = feed;
  const playback = usePlayback(feed.listing);
  const game = playback.active ? playback.game : feed.game;
  const error = playback.active ? playback.error || feed.error : feed.error;
  // A halt or schedule retry, shown whatever game is selected (or none).
  const service = serviceMessage(feed.status, games.length);
  // Play-by-play shows the plays as they are revealed.
  const revealed = useRevealedPlays(game);
  const [tab, setTab] = useState<TabName>("Dashboard");
  const chooseTab = (name: TabName) => setTab(name);
  // A game opens on its Dashboard however it opens (a card, a link, browser Forward); set while rendering, so the
  // previous game's tab never shows.
  const [tabGame, setTabGame] = useState(key);
  if (tabGame !== key) {
    setTabGame(key);
    if (key) setTab("Dashboard");
  }
  // A game opens at the top of the page; back on the list, the top too, with focus on the card of the game just left.
  const left = useRef("");
  useEffect(() => {
    scrollTo(0, 0);
    if (key) {
      left.current = key;
      return;
    }
    if (left.current)
      document.querySelector<HTMLElement>(`[data-testid=game-tile][data-key="${CSS.escape(left.current)}"]`)?.focus({ preventScroll: true });
  }, [key]);
  // A dashboard panel's button opens its full tab: the tab strip scrolls into view below the sticky header, and the
  // chosen tab takes focus, so keyboard and screen-reader users land on it.
  const tabs = useRef<HTMLDivElement>(null);
  const [jumps, setJumps] = useState(0);
  const openTab = (name: TabName) => {
    setTab(name);
    setJumps((n) => n + 1);
  };
  useEffect(() => {
    if (!jumps) return;
    tabs.current?.scrollIntoView({ block: "start" });
    tabs.current?.querySelector<HTMLElement>("[role=tab][aria-selected=true]")?.focus({ preventScroll: true });
  }, [jumps]);
  const [team, setTeam] = useState(0);
  const [boxView, setBoxView] = useState<BoxView>("Traditional");
  const [shooting, setShooting] = useState<ShootingTabView>("Zones");
  const [pbpFilter, setPbpFilter] = useState<PbpFilter>(NO_PBP_FILTER);
  const [now, setNow] = useState(Date.now());
  // Whether the scoreboard has scrolled away under the page header (phone and tablet only), on any tab.
  const [scoreOut, setScoreOut] = useState(false);
  const desktop = useMediaQuery("(min-width: 64rem)");

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    setTeam(0);
    setPbpFilter(NO_PBP_FILTER);
  }, [key]);

  const view = tab;
  // On desktop the dashboard's grid is one full screen; the page header, controls, and tabs sit above it.
  const dashboard = view === "Dashboard" && !!game;
  const replay = playback.active ? playback.replay : null;
  const reference = replay?.position ?? now;
  const headerValidAt = game?.sources.header.validAt;
  const stale = !!headerValidAt && reference - Date.parse(headerValidAt) > STALE_MS;
  const checks = useMemo(() => (import.meta.env.DEV && game ? dataChecks(game) : []), [game]);
  const problems = import.meta.env.DEV && game ? problemCount(game, reference, checks) : 0;
  const shown = !!game;
  // Below a desktop the page header is sticky: the scoreboard (the dashboard's, or the one above the other tabs) is out
  // once it is wholly above the header's bottom edge. The mini score sits below the header, so the header's height does
  // not change. On a desktop the bar never shows. A new tab or game renders a new scoreboard, so the watch starts again.
  useEffect(() => {
    const el = document.getElementById(SCOREBOARD_ID);
    if (desktop || !shown || !el) return;
    const top = document.querySelector("header")?.offsetHeight ?? 0;
    const observer = new IntersectionObserver(
      ([entry]) => setScoreOut(!entry.isIntersecting && entry.boundingClientRect.top < top),
      { rootMargin: `-${top}px 0px 0px 0px` },
    );
    observer.observe(el);
    return () => {
      observer.disconnect();
      setScoreOut(false);
    };
  }, [desktop, shown, view, key]);
  // On Play-by-play the pinned bar also carries the newest revealed play.
  const header = game?.data.header;
  const latest = useMemo(
    () => (view === "Play-by-play" ? latestPlayText(revealed.plays, (club) => tvCode(header, club)) : null),
    [view, revealed.plays, header],
  );

  return (
    <div className="app-shell">
      <Header
        link={link}
        ended={feed.ended}
        start={game?.schedule?.start ?? null}
        playback={playback.active}
        dashboard={dashboard}
        score={game ? <MiniScore game={game} plays={game.data.playbyplay?.plays ?? []} latest={latest} /> : null}
        scoreShown={!!game && scoreOut}
        onBack={key ? back : undefined}
      />
      <main
        className="mx-auto flex w-full min-w-0 flex-col gap-6 p-3 sm:p-5 lg:px-6 lg:py-8"
      >
        {!dashboard && (
          <PageHeading
            text={pageHeading({
              game,
              listing: feed.listing,
              games,
              next: feed.status?.next ?? null,
              noGames: service.panel === NO_GAMES,
              now,
            })}
          />
        )}
        {error && (
          <div role="alert" className={`${alertClass.warning} flex flex-wrap items-center gap-x-4 gap-y-2`}>
            {error}
            {import.meta.env.DEV && playback.active && playback.error && (
              <button
                className={`rounded-field border border-warning/50 px-3 py-1 text-xs font-bold hover:bg-warning/15 ${focusRing}`}
                onClick={playback.retry}
              >
                Try again
              </button>
            )}
          </div>
        )}
        {service.alert && (
          <p className={alertClass[service.alert.tone]} role="alert" data-testid="service-alert">
            {service.alert.text}
          </p>
        )}
        {!key ? (
          <GamesHome
            games={games}
            loading={feed.listed === null}
            notice={feed.notice}
            onOpen={select}
            empty={
              service.panel === NO_GAMES && feed.status?.next?.length ? (
                <NextGameDay games={feed.status.next} now={now} />
              ) : (
                <section className="panel p-8 text-center text-sm text-base-content/60">{service.panel ?? "Loading games…"}</section>
              )
            }
          />
        ) : !game ? (
          !(playback.active && playback.error) && (
            <section className="panel p-8 text-center text-sm text-base-content/60">
              {import.meta.env.DEV && playback.loading ? "Downloading game timeline…" : "Loading game state…"}
            </section>
          )
        ) : (
          <>
            {!dashboard && (
              <Scoreboard game={game} plays={game.data.playbyplay?.plays ?? []} reference={reference} stale={stale} />
            )}
            {import.meta.env.DEV && replay && (
              <ReplayLab replay={replay} header={game.data.header} control={playback.control} />
            )}
            <div ref={tabs} className="flex min-w-0 scroll-mt-20 flex-col gap-4 lg:scroll-mt-3">
              <Tabs current={view} onChange={chooseTab} sourceHealth={import.meta.env.DEV} problems={problems} />
              <TabPanel current={view}>
                {view === "Dashboard" && (
                  <DashboardTab
                    game={game}
                    plays={game.data.playbyplay?.plays ?? []}
                    reference={reference}
                    stale={stale}
                    onOpen={openTab}
                  />
                )}
                {view === "Overview" && (
                  <OverviewTab
                    game={game}
                    plays={game.data.playbyplay?.plays ?? []}
                    reference={reference}
                    onCompare={() => chooseTab("Team comparison")}
                  />
                )}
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
                    filter={pbpFilter}
                    onFilter={setPbpFilter}
                    pinned={scoreOut}
                  />
                )}
                {import.meta.env.DEV && view === "Source health" && (
                  <SourceHealthTab
                    game={game}
                    checks={checks}
                    reference={reference}
                    now={now}
                    status={feed.status}
                    collection={feed.listing?.collection}
                    connected={connected}
                  />
                )}
              </TabPanel>
            </div>
            <Footer />
          </>
        )}
      </main>
    </div>
  );
}
