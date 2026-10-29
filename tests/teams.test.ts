import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {loadRecording} from '../server/recordings.ts';
import {normalize} from '../server/adapters.ts';
import {fetchSchedule} from '../server/schedule.ts';
import {gameStatus,keyMoments,teamKeyPlays} from '../src/lib/moments.ts';
import {gameTiles} from '../src/lib/strip.ts';
import {sideCodes,tvCode} from '../src/lib/teams.ts';
import type {GameListing,Header,Play} from '../shared/model.ts';
const recording=loadRecording(fileURLToPath(new URL('../data/E2026-48.json.gz',import.meta.url)));
const last=(ep:string)=>normalize(ep as never,recording.events.filter(e=>e.endpoint===ep&&e.data).at(-1)!.data);
const header=last('header') as Header;
const plays=(last('playbyplay') as {plays:Play[]}).plays;

test('a club code shows as its TV code; anything else is unchanged',()=>{
 assert.deepEqual([header.homeCode,header.awayCode,...header.tvCodes],['HTA','BES','HTA','BJK']);
 assert.equal(tvCode(header,'BES'),'BJK');
 assert.equal(tvCode(header,'HTA'),'HTA');
 assert.equal(tvCode(header,'MAD'),'MAD');
 assert.equal(tvCode(header,''),'');
 assert.equal(tvCode(undefined,'BES'),'BES');
 assert.deepEqual(sideCodes(header),['HTA','BJK']);
 assert.deepEqual(sideCodes(undefined),['Home','Away']);
 assert.deepEqual(sideCodes({homeCode:'ULK',awayCode:'PRS',tvCodes:['','']}),['ULK','PRS'],'empty TV codes fall back to the club codes');
});

test('play texts name teams by TV code while the plays keep club codes',()=>{
 const moments=keyMoments(plays,false,header);
 const change=moments.find(m=>m.title==='Lead change'&&m.play.team==='BES')!;
 assert.equal(change.detail,'BJK lead');
 const timeout=moments.find(m=>m.kind==='timeout'&&m.play.team==='BES')!;
 assert.match(timeout.detail,/^BJK/);
 assert.equal(timeout.play.team,'BES','matching data unchanged');
 assert.equal(keyMoments(plays).find(m=>m.title==='Lead change'&&m.play.team==='BES')!.detail,'BES lead','without a Header the club code shows');
 const upToTimeout=plays.slice(0,plays.indexOf(timeout.play)+1);
 assert.equal(gameStatus('in-progress',{...header,period:'Q1',clock:'05:00'},upToTimeout)?.label,'Timeout · BJK');
 // Key plays still match Besiktas by its club code.
 const besiktas=teamKeyPlays(plays,'BES',50,header);
 assert.ok(besiktas.length>0&&besiktas.every(m=>m.play.team==='BES'));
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
 assert.equal(gameTiles([listing({phase:'final',header})])[0].title,'HTA – BJK','from Header');
});
