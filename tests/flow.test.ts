import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {loadRecording} from '../server/recordings.ts';
import {normalize} from '../server/adapters.ts';
import {elapsedSeconds,gameFlow} from '../src/lib/flow.ts';
import {playMinute} from '../src/lib/scoring.ts';
import type {Header,Play} from '../shared/model.ts';
const dir=fileURLToPath(new URL('../data/',import.meta.url));
const finals=readdirSync(dir).filter(f=>f.endsWith('.json.gz')).map(f=>{
 const r=loadRecording(dir+f);
 const last=(ep:string)=>r.events.filter(e=>e.endpoint===ep&&e.data).at(-1)!.data as Record<string,unknown>;
 return {game:r.game,header:last('header'),comparison:last('comparison'),plays:(normalize('playbyplay',last('playbyplay')) as {plays:Play[]}).plays};
});
let n=0;
const play=(period:string,clock:string,score:[number,number]|null,type='2FGM'):Play=>({id:String(++n),order:n,period,clock,team:'',player:'',playerId:'',description:'',type,score});

test('runs and peak leads from play-by-play match the Comparison feed in every recorded game',()=>{
 assert.ok(finals.length>=8);
 for(const g of finals){
  const f=gameFlow(g.plays,true),c=g.comparison;
  assert.deepEqual(f.runs.map(r=>r?.size??0),[c.maxA,c.maxB],`game ${g.game} runs`);
  assert.deepEqual(f.leads.map(l=>l?.size??0),[c.maxLeadA,c.maxLeadB],`game ${g.game} leads`);
  // Comparison counts minutes from 1; playMinute from 0, as the Evolution feed does. A largest lead reached more than
  // once may be reported at any of those moments (the feed picks the first or the last; game 67), so any one counts.
  f.leads.forEach((l,i)=>{
   if(!l)return;
   const minutes=g.plays.filter(p=>p.score&&(i?p.score[1]-p.score[0]:p.score[0]-p.score[1])===l.size).map(p=>playMinute(p)!+1);
   assert.ok(minutes.includes(c[i?'minuteMaxLeadB':'minuteMaxLeadA'] as number),`game ${g.game} lead minute ${c[i?'minuteMaxLeadB':'minuteMaxLeadA']} not in ${minutes}`);
  });
 }
});

test('game 61: the production page\x27s lead changes, ties, leads, and longest run',()=>{
 const f=gameFlow(finals.find(g=>g.game==='61')!.plays,true);
 assert.equal(f.changes,8);
 assert.equal(f.ties,9);
 assert.deepEqual(f.leads.map(l=>l&&[l.size,l.period,l.clock,l.score.join('-')]),[[13,'Q4','04:49','79-66'],[13,'Q3','09:45','36-49']]);
 assert.deepEqual(f.longest&&[f.longest.team,f.longest.size,f.longest.period,f.longest.clock,f.longest.score.join('-')],[0,10,'Q3','05:49','48-51']);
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
 assert.deepEqual(f.points.at(-1),{seconds:2520,margin:-3});
 assert.deepEqual(gameFlow([],false),{changes:0,ties:0,leads:[null,null],runs:[null,null],longest:null,leading:{home:0,away:0,tied:0},points:[{seconds:0,margin:0}],end:0,length:2400});
});

test('Header keeps this season\x27s TV codes beside the club codes',()=>{
 const g=finals.find(x=>x.game==='48')!;
 const h=normalize('header',g.header) as Header;
 assert.deepEqual([h.homeCode,h.awayCode],['HTA','BES']);
 assert.deepEqual(h.tvCodes,['HTA','BJK']);
 const blank=normalize('header',{...g.header,TVCodeB:''}) as Header;
 assert.equal(blank.tvCodes[1],'BES','falls back to the club code');
});
