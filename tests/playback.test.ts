import {test} from 'node:test';
import assert from 'node:assert/strict';
import {statSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {loadRecording,Replay} from '../server/replay.ts';
import {finishedGame} from '../server/timeline.ts';
import {applyFrame,framesUntil,stateAt} from '../src/lib/playback.ts';
const path=fileURLToPath(new URL('../data/E2026-48.json.gz',import.meta.url));
const recording=loadRecording(path),game=finishedGame(recording),{timeline}=game;
const replayAt=(at:number)=>{const r=new Replay(recording);r.seek(at);return r.store.state;};
const same=(at:number)=>{const s=stateAt(timeline,at),r=replayAt(at),when=new Date(at).toISOString();assert.deepEqual(s.data,r.data,when);assert.equal(s.phase,r.phase,when);};
test('playing the timeline to the end matches the server replay (100–82, final)',()=>{
 same(timeline.end);const s=stateAt(timeline,timeline.end);
 assert.deepEqual(s.data.header?.score,[100,82]);assert.equal(s.phase,'final');assert.equal(s.mode,'playback');
 assert.deepEqual(game.listing,{key:'E2026:48',season:'E2026',game:'48',mode:'playback',phase:'final',header:s.data.header});
});
test('the timeline matches the server replay at the opening moment and 20 positions across the game',()=>{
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
