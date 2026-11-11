import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {loadRecording} from '../server/recordings.ts';
import {normalize} from '../server/adapters.ts';
import {GameStore} from '../server/state.ts';
import {fetchEndpoint,MAX_IN_FLIGHT,Poller,nextPollDelay} from '../server/live.ts';
import {endpoints,type Endpoint} from '../shared/model.ts';
const recording=loadRecording(fileURLToPath(new URL('../data/E2026-48.json.gz',import.meta.url)));
const header=recording.events.find(e=>e.endpoint==='header'&&e.data)!.data as Record<string,unknown>;
const state=()=>new GameStore('E2026','48','live');
const at=Date.parse('2026-10-14T15:00:00Z');
/** The recorded game as it stood at a moment: every observation up to then, applied in order. */
const stateAt=(when:number)=>{const s=new GameStore(recording.season,recording.game,'playback');for(const e of recording.events)if(e.at<=when)s.apply(e);return s.state;};
const start=recording.events[0].at,end=recording.events.at(-1)!.at;
test('every one of the 823 captured snapshots passes its adapter',()=>{
 let count=0;const seen=new Set<Endpoint>();
 for(const e of recording.events)if(e.data!==undefined){normalize(e.endpoint,e.data);seen.add(e.endpoint);count++;}
 assert.equal(count,823);assert.deepEqual([...seen].sort(),[...endpoints].sort());
});
test('all 8617 observations replay to the recorded 100–82 final',()=>{
 const s=stateAt(end);
 assert.deepEqual(s.data.header?.score,[100,82]);assert.equal(s.phase,'final');assert.equal(s.data.boxscore?.[0].totals.points,100);assert.equal(s.data.boxscore?.[1].totals.points,82);
 assert.equal(s.data.playbyplay?.ended,true);assert.ok(s.data.points!.length>100);
 assert.equal(s.data.evolution!.home.at(-1),100);
});
test('pregame empty responses show waiting without invented scores',()=>{
 const s=stateAt(start+60000);assert.equal(s.phase,'waiting');assert.equal(s.data.header,undefined);assert.equal(s.sources.header.status,'empty');
});
test('early in the game only the plays so far are known',()=>{
 const s=stateAt(Date.parse('2026-10-14T16:10:00Z'));assert.ok(s.data.playbyplay!.plays.length<100);assert.equal(s.phase,'in-progress');
});
test('game end is finalizing until Header confirms not live',()=>{
 const g=state();g.apply({at,endpoint:'header',httpStatus:200,data:{...header,Live:true,ScoreA:'100',ScoreB:'82',GameTime:'40:00',Quarter:'4'}});
 g.apply({at:at+1,endpoint:'playbyplay',httpStatus:200,data:{Live:false,ActualQuarter:4,ForthQuarter:[{NUMBEROFPLAY:623,MINUTE:41,PLAYTYPE:'EG',PLAYINFO:'End Game'}]}});
 assert.equal(g.state.phase,'finalizing');g.apply({at:at+2,endpoint:'header',httpStatus:200,data:{...header,Live:false,GameTime:'40:00'}});assert.equal(g.state.phase,'final');
});
test('an overtime closing EP and EG belong to the overtime they end, a BP to the one it begins',()=>{
 const g=state();
 const ot=(n:number,type:string)=>({NUMBEROFPLAY:n,MINUTE:46,PLAYTYPE:type,MARKERTIME:''});
 g.apply({at,endpoint:'playbyplay',httpStatus:200,data:{Live:true,ActualQuarter:5,ExtraTime:[{NUMBEROFPLAY:700,MINUTE:45,PLAYTYPE:'2FGM',MARKERTIME:'00:01'},ot(701,'EP'),ot(702,'EG'),ot(703,'BP')]}});
 assert.deepEqual(g.state.data.playbyplay?.plays.map(p=>[p.type,p.period]),[['2FGM','OT1'],['EP','OT1'],['EG','OT1'],['BP','OT2']]);
});
test('a basket the feed left without a score gets the previous score plus its points; a reported score wins',()=>{
 const play=(n:number,type:string,team:string,a:number|null=null,b:number|null=null)=>({NUMBEROFPLAY:n,MINUTE:1,PLAYTYPE:type,MARKERTIME:'09:00',CODETEAM:team,POINTS_A:a,POINTS_B:b});
 const p=normalize('playbyplay',{Live:true,ActualQuarter:1,CodeTeamA:'RED       ',CodeTeamB:'PRS       ',FirstQuarter:[
  play(1,'3FGM','RED'),play(2,'2FGM','RED'),play(3,'D','PRS'),play(4,'3FGM','PRS',5,3),play(5,'FTM','PRS'),play(6,'2FGM','RED',9,4),play(7,'2FGM','')]});
 assert.deepEqual(p.plays.map(x=>x.score),[[3,0],[5,0],null,[5,3],[5,4],[9,4],null],'counted baskets; a non-basket and a basket without a team stay empty');
});
test('overtime and second overtime normalize across Header and timeline',()=>{
 const g=state();
 g.apply({at,endpoint:'header',httpStatus:200,data:{...header,Quarter:'OT',GameTime:'45:00'}});assert.equal(g.state.data.header?.period,'OT1');
 g.apply({at:at+1,endpoint:'playbyplay',httpStatus:200,data:{Live:true,ActualQuarter:6,ExtraTime:[{NUMBEROFPLAY:800,MINUTE:46,PLAYTYPE:'2FGM',POINTS_A:110,POINTS_B:108}]}});
 assert.equal(g.state.data.header?.period,'OT2');assert.equal(g.state.data.playbyplay?.plays[0].period,'OT2');
});
test('empty, malformed, and schema-invalid responses preserve last valid data',async()=>{
 const g=state();await fetchEndpoint(g,'header',async()=>new Response(JSON.stringify(header)));
 const before=structuredClone(g.state.data.header),valid=g.state.sources.header.validAt;
 for(const body of ['', '{broken', '{}', 'null', '[]']){
  await fetchEndpoint(g,'header',async()=>new Response(body));assert.deepEqual(g.state.data.header,before);assert.equal(g.state.sources.header.validAt,valid);assert.notEqual(g.state.sources.header.status,'ok');
 }
 await fetchEndpoint(g,'header',async()=>new Response(JSON.stringify(header)));assert.equal(g.state.sources.header.status,'ok');assert.equal(g.state.sources.header.failures,0);
});
test('403 and 429 halt the store and retain data',async()=>{
 for(const status of [403,429]){const g=state();g.apply({at,endpoint:'header',httpStatus:200,data:header});await fetchEndpoint(g,'header',async()=>new Response('',{status}));assert.equal(g.state.halted,true);assert.equal(g.state.sources.header.status,'blocked');assert.ok(g.state.data.header);}
});
test('temporary network failure preserves data and reports source error',async()=>{
 const g=state();g.apply({at,endpoint:'header',httpStatus:200,data:header});await fetchEndpoint(g,'header',async()=>{throw Error('Network down');});assert.equal(g.state.sources.header.status,'error');assert.equal(g.state.sources.header.error,'Network down');assert.ok(g.state.data.header);
});
test('live fetch uses only the allowed live endpoint family',async()=>{
 const g=state();for(const endpoint of endpoints)await fetchEndpoint(g,endpoint,async input=>{const url=new URL(String(input));assert.equal(url.origin,'https://live.euroleague.net');assert.ok(url.pathname.startsWith('/api/'));assert.equal(url.searchParams.get('gamecode'),'48');assert.equal(url.searchParams.get('seasoncode'),'E2026');return new Response('');});
});
test('non-semantic Header changes do not mark normalized data changed',()=>{
 const g=state();g.apply({at,endpoint:'header',httpStatus:200,data:header});g.apply({at:at+1000,endpoint:'header',httpStatus:200,data:{...header,wid:'999'}});assert.equal(g.state.sources.header.changedAt,new Date(at).toISOString());assert.equal(g.state.sources.header.validAt,new Date(at+1000).toISOString());
});
test('timeline corrections replace old entries without duplicate events',()=>{
 const g=state();const event={NUMBEROFPLAY:10,MINUTE:1,PLAYTYPE:'2FGM',POINTS_A:2,POINTS_B:0,PLAYINFO:'Two pointer'};
 g.apply({at,endpoint:'playbyplay',httpStatus:200,data:{Live:true,ActualQuarter:1,FirstQuarter:[event,event]}});assert.equal(g.state.data.playbyplay?.plays.length,1);
 g.apply({at:at+1,endpoint:'playbyplay',httpStatus:200,data:{Live:true,ActualQuarter:1,FirstQuarter:[{...event,PLAYINFO:'Corrected'}]}});assert.equal(g.state.data.playbyplay?.plays[0].description,'Corrected');
 g.apply({at:at+2,endpoint:'playbyplay',httpStatus:200,data:{Live:true,ActualQuarter:1,FirstQuarter:[]}});assert.equal(g.state.data.playbyplay?.plays.length,0);
});

test('scheduler backs off independently and slows supplementary/final feeds',()=>{
 const g=state();const source=g.state.sources.header;source.status='ok';
 assert.equal(nextPollDelay(source,'header',30000),30000);
 assert.equal(nextPollDelay(source,'points',30000),60000);
 assert.equal(nextPollDelay(source,'header',30000,true),120000);
 assert.equal(nextPollDelay(source,'header',10000,true),120000,'a final game is checked every 2 minutes');
 source.status='empty';source.failures=1;assert.equal(nextPollDelay(source,'header',30000),60000);
 source.failures=9;assert.equal(nextPollDelay(source,'header',30000),300000);
});
test('a restriction stops every game: no request starts once the first 429 is applied',async()=>{
 const original=globalThis.fetch;let calls=0,late=0;const a=state(),b=new GameStore('E2026','49','live');const lines:string[]=[];
 globalThis.fetch=async()=>{calls++;if(a.state.halted||b.state.halted)late++;await new Promise(r=>setTimeout(r,5));return new Response('',{status:429});};
 try{
  const poller=new Poller([a,b],30000,()=>{},l=>lines.push(l));await poller.run();
  assert.ok(calls<=MAX_IN_FLIGHT,`only requests already in flight complete, saw ${calls}`);assert.equal(late,0);
  assert.equal(a.state.halted,true);assert.equal(b.state.halted,true);
  assert.equal(lines.filter(l=>l.includes('ACCESS RESTRICTED')).length,1);
 }
 finally{globalThis.fetch=original;}
});
test('apply classifies each observation for the terminal log',()=>{
 const g=state();
 assert.equal(g.apply({at,endpoint:'header',httpStatus:200,error:'Empty response body'}),'empty');
 assert.equal(g.apply({at,endpoint:'header',httpStatus:200,data:header}),'baseline');
 assert.equal(g.apply({at,endpoint:'header',httpStatus:200,data:{...header,wid:'999'}}),'unchanged');
 assert.equal(g.apply({at,endpoint:'header',httpStatus:200,data:{...header,ScoreA:'101'}}),'changed');
 assert.equal(g.apply({at,endpoint:'header',httpStatus:200,data:{}}),'error');
 assert.equal(g.apply({at,endpoint:'header',httpStatus:503,error:'HTTP 503'}),'error');
 assert.equal(g.apply({at,endpoint:'header',httpStatus:429,error:'HTTP 429'}),'blocked');
 assert.equal(g.state.data.header?.score[0],101);
});
test('3-second minimum interval and multipliers: core at the interval, supplementary at twice, backoff capped',()=>{
 const g=state();const s=g.state.sources.header;s.status='ok';
 assert.equal(nextPollDelay(s,'header',3000),3000);assert.equal(nextPollDelay(s,'shootinggraphic',3000),6000);
 assert.equal(nextPollDelay(s,'header',10000),10000);assert.equal(nextPollDelay(s,'comparison',10000),20000);
 s.status='empty';s.failures=4;assert.equal(nextPollDelay(s,'header',10000),160000);assert.equal(nextPollDelay(s,'points',10000),300000);
});
