import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {loadRecording} from '../backend/src/recordings.ts';
import {normalize} from '../backend/src/adapters.ts';
import {fetchSchedule} from '../backend/src/schedule.ts';
import {gameStatus,keyMoments,teamKeyPlays} from '../frontend/src/lib/moments.ts';
import {gameTiles} from '../frontend/src/lib/strip.ts';
import {crestUrl,shortName,sideCodes,teamName,tvCode} from '../frontend/src/lib/teams.ts';
import type {GameListing,Header,Play} from '../shared/model.ts';
const recording=loadRecording(fileURLToPath(new URL('../backend/data/E2026-66.json.gz',import.meta.url)));
const last=(ep:string)=>normalize(ep as never,recording.events.filter(e=>e.endpoint===ep&&e.data).at(-1)!.data);
const header=last('header') as Header;
const plays=(last('playbyplay') as {plays:Play[]}).plays;

test('a club code shows as its TV code; anything else is unchanged',()=>{
 assert.deepEqual([header.homeCode,header.awayCode,...header.tvCodes],['PAR','RED','PAR','CZV']);
 assert.equal(tvCode(header,'RED'),'CZV');
 assert.equal(tvCode(header,'PAR'),'PAR');
 assert.equal(tvCode(header,'MAD'),'MAD');
 assert.equal(tvCode(header,''),'');
 assert.equal(tvCode(undefined,'RED'),'RED');
 assert.deepEqual(sideCodes(header),['PAR','CZV']);
 assert.deepEqual(sideCodes(undefined),['Home','Away']);
 assert.deepEqual(sideCodes({homeCode:'ULK',awayCode:'PRS',tvCodes:['','']}),['ULK','PRS'],'empty TV codes fall back to the club codes');
});

test('play texts name teams by TV code while the plays keep club codes',()=>{
 const moments=keyMoments(plays,false,header);
 const change=moments.find(m=>m.title==='Lead change'&&m.play.team==='RED')!;
 assert.equal(change.detail,'CZV lead');
 const timeout=moments.find(m=>m.kind==='timeout'&&m.play.team==='RED')!;
 assert.match(timeout.detail,/^CZV/);
 assert.equal(timeout.play.team,'RED','matching data unchanged');
 assert.equal(keyMoments(plays).find(m=>m.title==='Lead change'&&m.play.team==='RED')!.detail,'RED lead','without a Header the club code shows');
 const upToTimeout=plays.slice(0,plays.indexOf(timeout.play)+1);
 assert.equal(gameStatus('in-progress',{...header,period:'Q1',clock:'05:00'},upToTimeout)?.label,'Timeout · CZV');
 // Key plays still match Crvena zvezda by its club code.
 const zvezda=teamKeyPlays(plays,['RED'],50,header);
 assert.ok(zvezda.length>0&&zvezda.every(m=>m.play.team==='RED'));
});

const json=(body:unknown)=>async()=>new Response(JSON.stringify(body));
test('the schedule keeps TV codes when it lists both, and the strip prefers them',async()=>{
 const result=await fetchSchedule('E2026',json({data:[
  {gameCode:62,utcDate:'2026-10-22T18:05:00Z',local:{club:{code:'ULK',tvCode:'FBT'}},road:{club:{code:'PRS',tvCode:'PBB'}}},
  {gameCode:63,utcDate:'2026-10-22T18:30:00Z',local:{club:{code:'MIL',tvCode:'EA7'}},road:{club:{code:'BAR'}}},
 ]}));
 assert.ok(result.ok);
 assert.deepEqual([...result.tvCodes],[[62,['FBT','PBB']]]);
 const listing=(o:Partial<GameListing>):GameListing=>({key:'E2026:62',season:'E2026',game:'62',mode:'live',phase:'waiting',...o});
 const sched={start:'2026-10-22T18:05:00Z',opensAt:'2026-10-22T17:55:00Z',home:'ULK',away:'PRS'};
 assert.equal(gameTiles([listing({schedule:{...sched,tvCodes:['FBT','PBB']}})])[0].title,'FBT – PBB','before Header, from the schedule');
 assert.equal(gameTiles([listing({schedule:sched})])[0].title,'ULK – PRS','no TV codes: the club codes');
 assert.equal(gameTiles([listing({phase:'final',header})])[0].title,'PAR – CZV','from Header');
});
test('a team name in capitals reads in title case with club initials kept; a mixed-case name is unchanged',()=>{
 assert.equal(teamName('PARTIZAN MOZZART BET BELGRADE'),'Partizan Mozzart Bet Belgrade');
 assert.equal(teamName('FC BAYERN MUNICH'),'FC Bayern Munich');
 assert.equal(teamName('EA7 EMPORIO ARMANI MILAN'),'EA7 Emporio Armani Milan');
 assert.equal(teamName('LDLC ASVEL VILLEURBANNE'),'LDLC ASVEL Villeurbanne');
 assert.equal(teamName('FC Bayern Munich'),'FC Bayern Munich');
 assert.equal(teamName('Home team'),'Home team');
});

test('crestUrl accepts only absolute https crests',()=>{
  const sched={crests:['https://x/h.png','https://x/a.png']} as never;
  assert.equal(crestUrl(sched,0),'https://x/h.png');
  assert.equal(crestUrl(sched,1),'https://x/a.png');
  assert.equal(crestUrl(undefined,0),null);
  assert.equal(crestUrl({} as never,0),null);
  for(const bad of ['','http://x/a.png','javascript:alert(1)','data:image/png;base64,AA','/a.png','https//x'])
    assert.equal(crestUrl({crests:[bad,bad]} as never,0),null,bad);
});

test("shortName gives a side's clubs-list short name, else null", () => {
  const schedule = { start: "2026-11-25T19:00:00Z", opensAt: "2026-11-25T18:55:00Z" };
  assert.equal(shortName({ ...schedule, shortNames: ["Crvena Zvezda", " Bayern Munich "] }, 0), "Crvena Zvezda");
  assert.equal(shortName({ ...schedule, shortNames: ["Crvena Zvezda", " Bayern Munich "] }, 1), "Bayern Munich");
  assert.equal(shortName(schedule, 0), null, "no shortNames: a game stored before them, or a failed clubs read");
  assert.equal(shortName({ ...schedule, shortNames: ["", "  "] }, 1), null);
  assert.equal(shortName(undefined, 0), null, "playback has no schedule");
});
