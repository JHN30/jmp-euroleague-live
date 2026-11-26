import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {loadRecording} from '../backend/src/recordings.ts';
import {normalize} from '../backend/src/adapters.ts';
import {elapsedSeconds,flowAxis,gameFlow,runLabelSides} from '../frontend/src/lib/flow.ts';
import {playMinute} from '../frontend/src/lib/scoring.ts';
import type {Header,Play} from '../shared/model.ts';
const dir=fileURLToPath(new URL('../backend/data/',import.meta.url));
const finals=readdirSync(dir).filter(f=>f.endsWith('.json.gz')).map(f=>{
 const r=loadRecording(dir+f);
 const last=(ep:string)=>r.events.filter(e=>e.endpoint===ep&&e.data).at(-1)!.data as Record<string,unknown>;
 return {game:r.game,header:last('header'),comparison:last('comparison'),plays:(normalize('playbyplay',last('playbyplay')) as {plays:Play[]}).plays};
});
let n=0;
const play=(period:string,clock:string,score:[number,number]|null,type='2FGM'):Play=>({id:String(++n),order:n,period,clock,team:'',player:'',playerId:'',description:'',type,score});

test('runs and peak leads from play-by-play match the Comparison feed in every recorded game',()=>{
 assert.ok(finals.length>=6);
 for(const g of finals){
  const f=gameFlow(g.plays,true),c=g.comparison;
  assert.deepEqual(f.runs.map(r=>r?.size??0),[c.maxA,c.maxB],`game ${g.game} runs`);
  assert.deepEqual(f.leads.map(l=>l?.size??0),[c.maxLeadA,c.maxLeadB],`game ${g.game} leads`);
  // Comparison counts minutes from 1; playMinute from 0, as the Evolution feed does. A largest lead reached more than
  // once may be reported at any of those moments (the feed picks the first or the last), so any one counts.
  f.leads.forEach((l,i)=>{
   if(!l)return;
   const minutes=g.plays.filter(p=>p.score&&(i?p.score[1]-p.score[0]:p.score[0]-p.score[1])===l.size).map(p=>playMinute(p)!+1);
   assert.ok(minutes.includes(c[i?'minuteMaxLeadB':'minuteMaxLeadA'] as number),`game ${g.game} lead minute ${c[i?'minuteMaxLeadB':'minuteMaxLeadA']} not in ${minutes}`);
  });
 }
});

test('game 66: lead changes, ties, leads, and longest run',()=>{
 const f=gameFlow(finals.find(g=>g.game==='66')!.plays,true);
 assert.equal(f.changes,2);
 assert.equal(f.ties,3);
 assert.deepEqual(f.leads.map(l=>l&&[l.size,l.period,l.clock,l.score.join('-')]),[[18,'Q3','08:55','56-38'],[4,'OT1','02:07','77-81']]);
 assert.deepEqual(f.longest&&[f.longest.team,f.longest.size,f.longest.period,f.longest.clock,f.longest.score.join('-')],[1,11,'Q4','05:29','68-64']);
});

test('game 66: each best run starts at its first basket, and the axis runs 20 up and 5 down',()=>{
 const f=gameFlow(finals.find(g=>g.game==='66')!.plays,true);
 // PAR's 9-0 starts with a basket 11 seconds before the end of Q1 and ends at 38-21 in Q2.
 assert.deepEqual(f.runs.map(r=>r&&[r.size,r.from,r.seconds,r.score.join('-')]),[[9,589,722,'38-21'],[11,1923,2071,'68-64']]);
 assert.deepEqual(flowAxis(f.leads),{step:5,top:20,bottom:5});
});

test('the axis keeps one gridline for a team that never led, and before tip-off; leads past 20 step by 10',()=>{
 const f=gameFlow([play('Q1','09:30',[2,0]),play('Q1','09:00',[4,0]),play('Q1','08:30',[4,1],'FTM')],false);
 assert.deepEqual(f.runs.map(r=>r&&[r.size,r.from]),[[4,30],[1,90]]);
 assert.deepEqual(flowAxis(f.leads),{step:5,top:5,bottom:5});
 assert.deepEqual(flowAxis(gameFlow([],false).leads),{step:5,top:5,bottom:5});
 const lead=(team:0|1,size:number)=>({team,size,period:'Q1',clock:'05:00',score:[0,0] as [number,number],seconds:300});
 assert.deepEqual(flowAxis([lead(0,23),lead(1,10)]),{step:10,top:30,bottom:10});
 assert.deepEqual(flowAxis([lead(0,20),null]),{step:5,top:20,bottom:5});
});

test('run labels sit right of their bar unless that hits the next run or the edge, then left',()=>{
 // Back to back, as in game 66 mid-Q2: the first label goes left so it does not cover the second bar.
 assert.deepEqual(runLabelSides([{from:500,to:600,width:28},{from:605,to:680,width:28}],40,1000,5),['left','right']);
 // Same, listed later run first.
 assert.deepEqual(runLabelSides([{from:605,to:680,width:28},{from:500,to:600,width:28}],40,1000,5),['right','left']);
 // Far apart: both right; at the right edge: left.
 assert.deepEqual(runLabelSides([{from:100,to:200,width:28},{from:600,to:700,width:28}],40,1000,5),['right','right']);
 assert.deepEqual(runLabelSides([{from:900,to:980,width:28}],40,1000,5),['left']);
 assert.deepEqual(runLabelSides([],40,1000,5),[]);
});

test('time leading adds up to the whole game once it is final',()=>{
 for(const g of finals){
  const f=gameFlow(g.plays,true);
  assert.equal(f.leading.home+f.leading.away+f.leading.tied,f.length,`game ${g.game}`);
  assert.equal(f.end,f.length);
 }
});

test('game time counts down each period: 10-minute quarters, 5-minute overtimes',()=>{
 assert.equal(elapsedSeconds({period:'Q1',clock:'10:00'}),0);
 assert.equal(elapsedSeconds({period:'Q3',clock:'05:49'}),1200+251);
 assert.equal(elapsedSeconds({period:'OT2',clock:'00:00'}),2400+600);
 assert.equal(elapsedSeconds({period:'',clock:'05:00'}),undefined);
});

test('runs of 6+: each unanswered run that reaches 6 counts once, whoever breaks it',()=>{
 const plays=[play('Q1','09:00',[2,0]),play('Q1','08:30',[4,0]),play('Q1','08:00',[7,0]),play('Q1','07:30',[9,0]),
  play('Q1','07:00',[9,2]),play('Q1','06:30',[11,2]),play('Q1','06:00',[11,5],'3FGM'),play('Q1','05:30',[11,8],'3FGM'),
  play('Q1','05:00',[11,9],'FTM'),play('Q1','04:30',[13,9])];
 // Home: 9-0 (one run, counted once though it passes 6 twice over); away: 3 + 3 + 1 = 7 unanswered.
 assert.deepEqual(gameFlow(plays,false).bigRuns,[1,1]);
 assert.deepEqual(gameFlow([],false).bigRuns,[0,0]);
});

test('a free throw breaks a run; an equal later run keeps the first; a team that never leads has no lead',()=>{
 const plays=[
  play('Q1','09:30',[2,0]),play('Q1','09:00',[4,0]),play('Q1','08:30',[4,1],'FTM'),
  play('Q1','08:00',[6,1]),play('Q1','07:30',[8,1]),play('Q1','07:00',[8,2],'FTM'),
 ];
 const f=gameFlow(plays,false);
 assert.deepEqual(f.runs.map(r=>r&&[r.size,r.clock]),[[4,'09:00'],[1,'08:30']]);
 assert.deepEqual(f.longest&&[f.longest.team,f.longest.clock],[0,'09:00']);
 assert.equal(f.leads[1],null);
 assert.deepEqual(f.leads[0]&&[f.leads[0].size,f.leads[0].clock],[7,'07:30']);
 assert.equal(f.changes,0);assert.equal(f.ties,0);
 // Live: the flow runs to the latest play, all of it led by the home team after the first basket.
 assert.equal(f.end,180);
 assert.deepEqual(f.leading,{home:150,away:0,tied:30});
 assert.equal(f.length,2400);
});

test('an overtime game is longer, and a tie at the end of regulation counts',()=>{
 const plays=[play('Q4','00:05',[80,78]),play('Q4','00:00',[80,80]),play('OT1','03:00',[80,83],'3FGM')];
 const f=gameFlow(plays,true);
 assert.equal(f.length,2700);
 assert.equal(f.ties,1);
 assert.equal(f.changes,1);
 assert.deepEqual(f.points.at(-1),{seconds:2520,margin:-3,score:[80,83],period:'OT1',clock:'03:00'});
 assert.deepEqual(gameFlow([],false),{changes:0,ties:0,leads:[null,null],runs:[null,null],bigRuns:[0,0],longest:null,leading:{home:0,away:0,tied:0},points:[{seconds:0,margin:0,score:[0,0],period:'Q1',clock:'10:00'}],droughts:[null,null],marks:[],end:0,length:2400});
});

test('Header keeps this season\x27s TV codes beside the club codes',()=>{
 const g=finals.find(x=>x.game==='66')!;
 const h=normalize('header',g.header) as Header;
 assert.deepEqual([h.homeCode,h.awayCode],['PAR','RED']);
 assert.deepEqual(h.tvCodes,['PAR','CZV']);
 const blank=normalize('header',{...g.header,TVCodeB:''}) as Header;
 assert.equal(blank.tvCodes[1],'RED','falls back to the club code');
});
test('game 66: each best run and longest drought with where they started and ended and the score then, and the lead changes and ties',()=>{
 const f=gameFlow(finals.find(g=>g.game==='66')!.plays,true);
 const spot=(x:{period:string,clock:string,score:[number,number]})=>`${x.period} ${x.clock} ${x.score.join('-')}`;
 assert.deepEqual(f.runs.map(r=>r&&`${r.size}: ${spot(r.start!)} -> ${r.period} ${r.clock} ${r.score.join('-')}`),['9: Q1 00:11 29-21 -> Q2 07:58 38-21','11: Q4 07:57 68-53 -> Q4 05:29 68-64']);
 assert.deepEqual(f.droughts.map(d=>d&&`${d.seconds} ${d.end-d.start}: ${spot(d.from)} -> ${spot(d.to)}`),['295 295: Q4 03:04 75-69 -> OT1 03:09 77-77','270 270: Q3 03:02 58-50 -> Q4 08:32 65-52']);
 assert.deepEqual(f.marks.map(m=>m.kind),['tie','change','tie','tie','change']);
 assert.equal(f.marks.filter(m=>m.kind==='change').length,f.changes);
 assert.equal(f.marks.filter(m=>m.kind==='tie').length,f.ties);
 assert.deepEqual(f.marks.filter(m=>m.kind==='change').map(m=>m.leader),[1,0]);
 assert.deepEqual(f.points[0],{seconds:0,margin:0,score:[0,0],period:'Q1',clock:'10:00'});
 assert.deepEqual(f.points.at(-1),{seconds:f.points.at(-1)!.seconds,margin:3,score:[85,82],period:'OT1',clock:f.points.at(-1)!.clock});
});
test('every recording: droughts fit inside the game and each run starts from the score before its first basket',()=>{
 for(const g of finals){
  const f=gameFlow(g.plays,true);
  for(const team of [0,1] as const){
   const d=f.droughts[team];
   assert.ok(d&&d.seconds>0&&d.seconds===d.end-d.start&&d.end<=f.end,`game ${g.game} drought ${team}`);
   const r=f.runs[team];
   if(r)assert.equal(r.score[team]-r.start!.score[team]>=r.size&&r.score[1-team]===r.start!.score[1-team],true,`game ${g.game} run ${team}`);
  }
 }
});
test('before tip-off: no runs, droughts, or marks; a team that never scores is dry from tip-off',()=>{
 const empty=gameFlow([],false);
 assert.deepEqual([empty.runs,empty.droughts,empty.marks],[[null,null],[null,null],[]]);
 const one=gameFlow([play('Q1','08:00',[2,0]),play('Q1','06:00',[4,0])],false);
 assert.deepEqual(one.droughts.map(d=>d&&`${d.seconds} ${d.from.clock}-${d.to.clock}`),['120 10:00-08:00','240 10:00-06:00'],'equal stretches: the first keeps it');
});
