export const endpoints = ['header','boxscore','playbyplay','points','evolution','comparison','shootinggraphic'] as const;
export type Endpoint = typeof endpoints[number];
export const paths: Record<Endpoint,string> = {header:'Header',boxscore:'BoxScore',playbyplay:'PlaybyPlay',points:'Points',evolution:'Evolution',comparison:'Comparison',shootinggraphic:'ShootingGraphic'};
export type Player = {id:string;name:string;number:string;minutes:string;starter:boolean;playing:boolean;points:number;rebounds:number;offRebounds:number;defRebounds:number;assists:number;steals:number;blocks:number;blocksAgainst:number;turnovers:number;foulsCommitted:number;foulsDrawn:number;pir:number;plusMinus:number|null;two:string;three:string;ft:string};
export type TeamBox = {name:string;players:Player[];totals:Player;quarters:Record<string,number>};
export type Play = {id:string;order:number;period:string;clock:string;team:string;player:string;playerId:string;description:string;type:string;score:[number,number]|null};
export type Header = {home:string;away:string;homeCode:string;awayCode:string;tvCodes:[string,string];score:[number,number];period:string;clock:string;elapsed:string;live:boolean;venue:string;round:string;date:string;competition:string;phase:string;hour:string;coaches:[string,string];referees:string[];attendance:number|null;fouls:[number|null,number|null];timeouts:[number,number]};
export type Shot = {id:string;team:string;player:string;action:string;x:number|null;y:number|null;minute:number;clock:string;points:number;fastBreak?:boolean;secondChance?:boolean;offTurnover?:boolean};
export type Comparison = {label:string;home:number;away:number}[];
export type EndpointData = {header:Header;boxscore:TeamBox[];playbyplay:{plays:Play[];actualPeriod:number;ended:boolean};points:Shot[];evolution:{minutes:number[];home:number[];away:number[]};comparison:Comparison;shootinggraphic:Comparison};
/** One check of an endpoint, for the Source health history: what it found and when (ISO). */
export type SourceCheck = {outcome:'changed'|'unchanged'|'empty'|'error'|'blocked';at:string};
/** The latest RECENT_CHECKS checks are kept per endpoint, so an update stays bounded. */
export const RECENT_CHECKS = 30;
/** failures: failed checks in a row; ms: the latest response time (live only); total and failed: checks since the server started, failed being empty, error, or blocked; recent: the latest checks, oldest first. */
export type SourceState = {status:'waiting'|'ok'|'empty'|'error'|'blocked';checkedAt:string|null;validAt:string|null;changedAt:string|null;error:string|null;httpStatus:number|null;failures:number;nextCheckAt:string|null;ms:number|null;total:number;failed:number;recent:SourceCheck[]};
/** Scheduled start and the time polling opens (ISO, UTC); `opensAt` is the start minus the opening lead. */
/** home/away: club codes from the season schedule, when it lists both; tvCodes and names: the season's display codes and team names likewise; capacity: the venue's seats, when listed; round and venue: the round number and venue name, when listed; crests: home then away crest image URLs from the season's clubs list (absolute https, or "" for a side without one), only when at least one side has one. */
export type GameSchedule = {start:string;opensAt:string;home?:string;away?:string;tvCodes?:[string,string];names?:[string,string];capacity?:number;round?:number;venue?:string;crests?:[string,string];shortNames?:[string,string]};
export type GameState = {schedule?:GameSchedule;key:string;season:string;game:string;mode:GameMode;revision:number;sourceTime:string;phase:'waiting'|'pregame'|'in-progress'|'finalizing'|'final';sources:Record<Endpoint,SourceState>;data:Partial<EndpointData>;halted:boolean};
export type GameMode = 'live'|'playback';
/** Why the server ended an event stream: the game finished polling, or polling has not opened yet. */
export type StreamEnd = {reason:'final'}|{reason:'expired'}|{reason:'not-open';opensAt:string};
/** Where a live game is in collection, separate from its feed phase: not open yet, polled, due without a slot, done after its correction window, or stopped at its maximum tracking time. */
export type CollectionState = 'scheduled'|'collecting'|'excluded'|'finished'|'expired';
export type GameListing = {schedule?:GameSchedule;key:string;season:string;game:string;mode:GameMode;phase:GameState['phase'];header?:Header;collection?:CollectionState};
/** The season schedule read: loading until the first attempt finishes, retrying after a failed one. Times are ISO. */
export type ScheduleStatus = {state:'loading'|'ok'|'retrying';fixtures:number|null;lastAttemptAt:string|null;lastSuccessAt:string|null;nextAttemptAt:string|null;error:string|null};
export type Halt = {httpStatus:403|429;source:string;at:string};
/** A game of the next round, with the schedule an opened game gets. */
export type NextGame = {game:string;schedule:GameSchedule};
/** Service state built from memory, no upstream call: the schedule read, and whether collection runs or a 403/429 halted it. */
export type ServiceStatus = {mode:'auto'|'manual'|'playback';schedule:ScheduleStatus|null;collection:{state:'running'|'halted'|'standby';halt:Halt|null;limit:number;collecting:string[];excluded:string[]};/** --auto only: the listing window when the status was built, ISO. */window:{from:string;to:string}|null;maxTrackingHours:number|null;/** --auto only: the games of the next round after the window (the first game's day when it has no round), from the cached schedule; null before a read, in other modes, on standby, or after the season's last game. */next:NextGame[]|null};
/** The next list is previous.slice(0, keep).concat(add); keep is the common prefix, so upstream corrections are covered. */
export type ListPatch<T> = {keep:number;add:T[]};
export type TimelineChange = {header?:Header;boxscore?:TeamBox[];evolution?:EndpointData['evolution'];comparison?:Comparison;shootinggraphic?:Comparison;playbyplay?:{plays:ListPatch<Play>;actualPeriod:number;ended:boolean};points?:ListPatch<Shot>};
/** at: epoch ms, ascending. Only game data changes; source health is not part of a timeline. */
export type TimelineFrame = {at:number;phase:GameState['phase'];changes:TimelineChange};
/** What changed since revision `from`; a viewer holding another revision reopens its stream for a full snapshot. */
export type GameUpdate = {key:string;from:number;revision:number;sourceTime:string;sources?:Partial<Record<Endpoint,SourceState>>;data?:TimelineChange;phase?:GameState['phase'];halted?:boolean;schedule?:GameSchedule};
export type Timeline ={key:string;season:string;game:string;start:number;end:number;tipOff:number;open:number;frames:TimelineFrame[]};
export type RecordingEvent = {at:number;endpoint:Endpoint;httpStatus:number;error?:string;data?:unknown};
export type Recording = {season:string;game:string;events:RecordingEvent[]};
export const emptySource = ():SourceState => ({status:'waiting',checkedAt:null,validAt:null,changedAt:null,error:null,httpStatus:null,failures:0,nextCheckAt:null,ms:null,total:0,failed:0,recent:[]});
export const periodLabel = (n:number) => n <= 4 ? `Q${n}` : `OT${n-4}`;
