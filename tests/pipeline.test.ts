import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {loadRecording} from '../backend/src/recordings.ts';
import {normalize} from '../backend/src/adapters.ts';
import {GameStore} from '../backend/src/state.ts';
import {fetchEndpoint,MAX_IN_FLIGHT,Poller,nextPollDelay} from '../backend/src/live.ts';
import {endpoints,type Endpoint} from '../shared/model.ts';
const recording=loadRecording(fileURLToPath(new URL('../backend/data/E2026-66.json.gz',import.meta.url)));
const header=recording.events.find(e=>e.endpoint==='header'&&e.data)!.data as Record<string,unknown>;
const state=()=>new GameStore('E2026','66','live');
const at=Date.parse('2026-10-14T15:00:00Z');
/** The recorded game as it stood at a moment: every observation up to then, applied in order. */
const stateAt=(when:number)=>{const s=new GameStore(recording.season,recording.game,'playback');for(const e of recording.events)if(e.at<=when)s.apply(e);return s.state;};
const start=recording.events[0].at,end=recording.events.at(-1)!.at;
test('every one of the 852 captured snapshots passes its adapter',()=>{
 let count=0;const seen=new Set<Endpoint>();
 for(const e of recording.events)if(e.data!==undefined){normalize(e.endpoint,e.data);seen.add(e.endpoint);count++;}
 assert.equal(count,852);assert.deepEqual([...seen].sort(),[...endpoints].sort());
});
test('all 4308 observations replay to the recorded 85–82 final',()=>{
 const s=stateAt(end);
 assert.deepEqual(s.data.header?.score,[85,82]);assert.equal(s.phase,'final');assert.equal(s.data.boxscore?.[0].totals.points,85);assert.equal(s.data.boxscore?.[1].totals.points,82);
 assert.equal(s.data.playbyplay?.ended,true);assert.ok(s.data.points!.length>100);
 assert.equal(s.data.evolution!.home.at(-1),85);
});
test('pregame empty responses show waiting without invented scores',()=>{
 const s=stateAt(start+60000);assert.equal(s.phase,'waiting');assert.equal(s.data.header,undefined);assert.equal(s.sources.header.status,'empty');
});
test('early in the game only the plays so far are known',()=>{
 const s=stateAt(Date.parse('2026-10-22T18:56:00Z'));assert.ok(s.data.playbyplay!.plays.length<100);assert.equal(s.phase,'in-progress');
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

test('a play-by-play response missing the active quarter retains the accepted plays',async()=>{
 const g=state();
 const apply=(payload:unknown)=>fetchEndpoint(g,'playbyplay',async()=>Response.json(payload));
 await apply({Live:false,ActualQuarter:0});
 assert.deepEqual(g.state.data.playbyplay?.plays,[]);
 await apply({Live:true,ActualQuarter:1,FirstQuarter:[{NUMBEROFPLAY:1,PLAYTYPE:'BP'}]});
 const before=g.state.data.playbyplay;
 assert.equal(before?.plays.length,1);
 await apply({Live:true,ActualQuarter:1});
 assert.equal(g.state.sources.playbyplay.status,'error');
 assert.equal(g.state.data.playbyplay,before);
 await apply({Live:true,ActualQuarter:2,SecondQuarter:[]});
 assert.equal(g.state.sources.playbyplay.status,'error');
 assert.equal(g.state.data.playbyplay,before);
 await apply({Live:false,ActualQuarter:0});
 assert.equal(g.state.sources.playbyplay.status,'error');
 assert.equal(g.state.data.playbyplay,before);
});

test('scheduler backs off independently and slows supplementary/final feeds',()=>{
 const g=state();const source=g.state.sources.header;source.status='ok';
 assert.equal(nextPollDelay(source,'header',30000),30000);
 assert.equal(nextPollDelay(source,'points',30000),45000);
 assert.equal(nextPollDelay(source,'header',30000,true),120000);
 assert.equal(nextPollDelay(source,'header',10000,true),120000,'a final game is checked every 2 minutes');
 source.status='empty';source.failures=1;assert.equal(nextPollDelay(source,'header',30000),45000);
 source.failures=9;assert.equal(nextPollDelay(source,'header',30000),60000);
});
test('failures back off by 1.5x per consecutive failure, capped at 60 s core and 90 s supplementary, never below the normal wait',()=>{
 const s=state().state.sources.header;
 const waits=(endpoint:'header'|'points',interval:number,final=false)=>[1,2,3,4,5,6,20,200].map(failures=>{s.status='error';s.failures=failures;return nextPollDelay(s,endpoint,interval,final);});
 assert.deepEqual(waits('header',10000),[15000,22500,33750,50625,60000,60000,60000,60000]);
 assert.deepEqual(waits('points',10000),[22500,33750,50625,75938,90000,90000,90000,90000]);
 // Interval 20: core 20 s, supplementary 30 s.
 assert.deepEqual(waits('header',20000).slice(0,3),[30000,45000,60000]);
 assert.deepEqual(waits('points',20000).slice(0,3),[45000,67500,90000]);
 // Interval 50: the first failure already reaches the cap.
 assert.deepEqual(waits('header',50000).slice(0,2),[60000,60000]);
 assert.deepEqual(waits('points',50000).slice(0,2),[90000,90000]);
 // A normal wait above the cap: a failing endpoint is never polled faster than a healthy one.
 assert.deepEqual(waits('header',100000).slice(0,2),[100000,100000]);
 assert.deepEqual(waits('points',100000).slice(0,2),[150000,150000]);
 assert.deepEqual(waits('header',10000,true).slice(0,3),[120000,120000,120000],'a failing final game stays at 2 minutes');
 // A valid response resets the wait.
 s.status='ok';s.failures=0;assert.equal(nextPollDelay(s,'header',10000),10000);assert.equal(nextPollDelay(s,'points',10000),15000);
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
test('3-second minimum interval and multipliers: core at the interval, supplementary at 1.5x, backoff capped',()=>{
 const g=state();const s=g.state.sources.header;s.status='ok';
 assert.equal(nextPollDelay(s,'header',3000),3000);assert.equal(nextPollDelay(s,'shootinggraphic',3000),4500);
 assert.equal(nextPollDelay(s,'header',10000),10000);assert.equal(nextPollDelay(s,'comparison',10000),15000);
 s.status='empty';s.failures=4;assert.equal(nextPollDelay(s,'header',10000),50625);assert.equal(nextPollDelay(s,'points',10000),75938);
});
test('apply keeps each endpoint\'s check history: totals, failed checks, response time, and the latest 30 outcomes',async()=>{
 const g=state(),s=g.state.sources.header;
 g.apply({at,endpoint:'header',httpStatus:200,data:header},120);
 g.apply({at:at+1,endpoint:'header',httpStatus:200,data:{...header,ScoreA:'101'}},80);
 g.apply({at:at+2,endpoint:'header',httpStatus:200,data:{...header,ScoreA:'101'}},90);
 g.apply({at:at+3,endpoint:'header',httpStatus:200,error:'Empty response body'},40);
 g.apply({at:at+4,endpoint:'header',httpStatus:503,error:'HTTP 503'});
 assert.equal(s.ms,null,'no measured time, none shown');
 assert.deepEqual([s.total,s.failed,s.failures],[5,2,2]);
 await fetchEndpoint(g,'header',async()=>new Response('',{status:403}));
 assert.equal(typeof s.ms,'number');
 assert.deepEqual([s.total,s.failed,s.failures],[6,3,3]);
 assert.deepEqual(s.recent.map(r=>r.outcome),['changed','changed','unchanged','empty','error','blocked'],'the first valid data counts as changed');
 assert.equal(s.recent[0].at,new Date(at).toISOString());
 assert.deepEqual([g.state.sources.points.total,g.state.sources.points.recent.length],[0,0],'other endpoints untouched');
 for(let i=0;i<40;i++)g.apply({at:at+10+i,endpoint:'header',httpStatus:200,data:header});
 assert.equal(s.recent.length,30);assert.equal(s.total,46);assert.equal(s.failed,3);assert.equal(s.failures,0);
 assert.equal(s.recent.at(-1)!.at,new Date(at+49).toISOString(),'newest last');
});
