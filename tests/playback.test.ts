import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,statSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {gzipSync} from 'node:zlib';
import {fileURLToPath} from 'node:url';
import {gameMoments,loadRecording,loadRecordings} from '../backend/src/recordings.ts';
import {buildTimeline,finishedGame} from '../backend/src/timeline.ts';
import {GameStore} from '../backend/src/state.ts';
import type {Recording} from '../shared/model.ts';
import {applyFrame,framesUntil,stateAt} from '../frontend/src/lib/playback.ts';
const path=fileURLToPath(new URL('../backend/data/E2026-66.json.gz',import.meta.url));
const recording=loadRecording(path),game=finishedGame(recording),{timeline}=game;
const observedAt=(at:number)=>{const s=new GameStore(recording.season,recording.game,'playback');for(const e of recording.events)if(e.at<=at)s.apply(e);return s.state;};
const same=(at:number)=>{const s=stateAt(timeline,at),r=observedAt(at),when=new Date(at).toISOString();assert.deepEqual(s.data,r.data,when);assert.equal(s.phase,r.phase,when);};
test('playing the timeline to the end matches applying every observation (85–82, final)',()=>{
 same(timeline.end);const s=stateAt(timeline,timeline.end);
 assert.deepEqual(s.data.header?.score,[85,82]);assert.equal(s.phase,'final');assert.equal(s.mode,'playback');
 assert.deepEqual(game.listing,{key:'E2026:66',season:'E2026',game:'66',mode:'playback',phase:'final',header:s.data.header});
});
test('the timeline matches applying the observations at the opening moment and 20 positions across the game',()=>{
 same(timeline.open);
 for(let i=0;i<=20;i++)same(timeline.start+Math.round((timeline.end-timeline.start)*i/20));
});
test('the start of the timeline is waiting with no data',()=>{
 const s=stateAt(timeline,timeline.start);assert.equal(s.phase,'waiting');assert.equal(s.data.header,undefined);
});
test('stepping frame by frame equals rebuilding from the start',()=>{
 const middle=timeline.frames[Math.floor(timeline.frames.length/2)].at;
 let s=stateAt(timeline,timeline.open);for(const f of timeline.frames.slice(framesUntil(timeline,timeline.open),framesUntil(timeline,middle)))s=applyFrame(s,f);
 assert.deepEqual(s.data,stateAt(timeline,middle).data);
});
test('the gzipped timeline is under a quarter of the recording',(t)=>{
 const recorded=statSync(path).size;
 t.diagnostic(`timeline ${timeline.frames.length} frames, ${(game.body.length/1e3).toFixed(0)} kB JSON, ${(game.gzip.length/1e3).toFixed(0)} kB gzip; recording ${(recorded/1e3).toFixed(0)} kB gzip`);
 assert.ok(game.gzip.length<recorded/4);
});
const MIN=60_000;
const ev=(at:number,endpoint:string,data?:unknown)=>({at,endpoint,httpStatus:200,...(data===undefined?{error:'Empty response body'}:{data})}) as Recording['events'][number];
const header={Live:true,TeamA:'A',TeamB:'B',CodeTeamA:'AAA',CodeTeamB:'BBB',ScoreA:0,ScoreB:0,Quarter:1,Minutes:'10:00'};
test('old recordings with reversed timestamps still play all observations in order',()=>{
 const r:Recording={season:'E2026',game:'88',events:[
  ev(2000,'header',{...header,ScoreA:2}),
  ev(1000,'header',{...header,ScoreA:3}),
  ev(1500,'header',{...header,ScoreA:4}),
 ]};
 const replay=buildTimeline(r);
 assert.equal(replay.end,2000);
 assert.equal(replay.open,2000);
 assert.deepEqual(replay.frames.map(f=>f.at),[2000,2000,2000]);
 assert.deepEqual(stateAt(replay,replay.end).data.header?.score,[4,0]);
});
test('tip-off is the first event after which the game has a play, and the page opens 20 minutes later',()=>{
 const m=gameMoments(recording);
 assert.ok(m.tipOff>timeline.start&&m.tipOff<timeline.end);
 assert.equal(m.open,m.tipOff+20*MIN);
 assert.equal(timeline.tipOff,m.tipOff);assert.equal(timeline.open,m.open);
 const store=new GameStore(recording.season,recording.game,'playback');
 for(const e of recording.events){if(e.at>=m.tipOff)break;store.apply(e);}
 assert.equal(store.state.data.playbyplay?.plays.length??0,0,'no play before tip-off');
});
test('moments fall back to the recording start without plays, and open is clamped to the end',()=>{
 const t0=Date.parse('2026-10-16T16:00:00Z');
 const none:Recording={season:'E2026',game:'90',events:[ev(t0,'header'),ev(t0+5*MIN,'header',header)]};
 assert.deepEqual(gameMoments(none),{tipOff:t0,open:t0+5*MIN});
 const play={Quarter:1,FirstQuarter:[{NUMBEROFPLAY:1,PLAYTYPE:'BP',MARKERTIME:'10:00',CODETEAM:'',PLAYER_ID:'',PLAYER:'',PLAYINFO:'Begin Period',COMMENT:'',DORSAL:'',TYPE:0,MINUTE:1,POINTS_A:0,POINTS_B:0}]};
 const short:Recording={season:'E2026',game:'91',events:[ev(t0,'header',header),ev(t0+2*MIN,'playbyplay',play),ev(t0+4*MIN,'header',header)]};
 const m=gameMoments(short);assert.equal(m.open,t0+4*MIN);assert.ok(m.tipOff>=t0);
});
test('every game file in a folder loads in order, and a bad or foreign file is skipped or ignored',()=>{
 const dir=mkdtempSync(join(tmpdir(),'games-'));
 try{
  const t0=Date.parse('2026-10-16T16:00:00Z');
  const put=(name:string,r:unknown)=>writeFileSync(join(dir,name),gzipSync(JSON.stringify(r)));
  put('E2026-60.json.gz',{season:'E2026',game:'60',events:[ev(t0,'header')]});
  put('E2026-9.json.gz',{season:'E2026',game:'9',events:[ev(t0,'header')]});
  put('E2026-61.json.gz',{season:'E2026',game:'61',events:[]});
  writeFileSync(join(dir,'E2026-62.json.gz'),'not gzip');
  writeFileSync(join(dir,'notes.txt'),'x');put('E2026-48.json.gz.bak',{});
  const r=loadRecordings(dir);
  assert.deepEqual(r.recordings.map(x=>x.game),['9','60']);
  assert.equal(r.warnings.length,2);assert.match(r.warnings.join('|'),/E2026-61.json.gz skipped: no events/);assert.match(r.warnings.join('|'),/E2026-62.json.gz skipped/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
