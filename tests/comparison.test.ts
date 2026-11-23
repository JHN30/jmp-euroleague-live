import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {loadRecording} from '../backend/src/recordings.ts';
import {normalize} from '../backend/src/adapters.ts';
import {comparisonGroups,longestDroughts} from '../frontend/src/lib/comparison.ts';
import type {Comparison,Header,Play,Player,Shot,TeamBox} from '../shared/model.ts';
const dir=fileURLToPath(new URL('../backend/data/',import.meta.url));
const games=readdirSync(dir).filter(f=>f.endsWith('.json.gz')).map(f=>{
 const r=loadRecording(dir+f);
 const raw=(ep:string)=>r.events.filter(e=>e.endpoint===ep&&e.data).at(-1)!.data as Record<string,unknown>;
 const last=(ep:string)=>normalize(ep as never,raw(ep));
 const inputs={box:last('boxscore') as TeamBox[],header:last('header') as Header,plays:(last('playbyplay') as {plays:Play[]}).plays,points:last('points') as Shot[],feed:last('shootinggraphic') as Comparison,final:true};
 return {game:r.game,inputs,comparison:raw('comparison'),data:comparisonGroups(inputs)!};
});
const find=(d:ReturnType<typeof comparisonGroups>,label:string)=>d!.groups.flatMap(g=>g.rows).find(r=>r.label===label)!;
const made=(pair:string)=>pair.split('/').map(Number);

test('formulas from the box score totals, on game 66',()=>{
 const g=games.find(x=>x.game==='66')!;
 const t=g.inputs.box[0].totals,o=g.inputs.box[1].totals;
 const [twoM,twoA]=made(t.two),[threeM,threeA]=made(t.three),[ftM,ftA]=made(t.ft);
 const fga=twoA+threeA,fgm=twoM+threeM,poss=fga+0.44*ftA-t.offRebounds+t.turnovers;
 const r1=(x:number)=>Math.round(x*10)/10;
 assert.equal(find(g.data,'Possessions').home,r1(poss));
 assert.equal(find(g.data,'Points per 100 possessions').home,r1(100*t.points/poss));
 assert.equal(find(g.data,'Effective FG %').home,r1(100*(fgm+0.5*threeM)/fga));
 assert.equal(find(g.data,'True shooting %').home,r1(100*t.points/(2*(fga+0.44*ftA))));
 assert.equal(find(g.data,'Turnover %').home,r1(100*t.turnovers/poss));
 assert.equal(find(g.data,'Offensive rebound %').home,r1(100*t.offRebounds/(t.offRebounds+o.defRebounds)));
 assert.equal(find(g.data,'Free-throw rate').home,r1(100*ftA/fga));
 assert.equal(find(g.data,'Assisted field goals %').home,r1(100*t.assists/fgm));
 assert.equal(find(g.data,'Assists per turnover').home,r1(t.assists/t.turnovers));
 assert.equal(find(g.data,'Turnover %').better,'low');
 assert.deepEqual(g.data.split[0],{two:2*twoM,three:3*threeM,ft:ftM,total:t.points});
});

test('every recorded game: points split adds up, starters and bench add up, paint points stay within twos',()=>{
 assert.ok(games.length>=6);
 for(const g of games){
  for(const side of [0,1] as const){
   const s=g.data.split[side];
   assert.equal(s.two+s.three+s.ft,s.total,`game ${g.game} split`);
   const tot=g.inputs.box[side].totals;
   const key=side?'away':'home';
   for(const [stat,f] of [['points','points'],['assists','assists'],['steals','steals']] as const)
    assert.equal((find(g.data,`Starters' ${stat}`)[key] as number)+(find(g.data,`Bench ${stat}`)[key] as number),tot[f as keyof Player],`game ${g.game} ${stat}`);
   const units=(find(g.data,"Starters' turnovers")[key] as number)+(find(g.data,'Bench turnovers')[key] as number);
   assert.ok(units<=tot.turnovers,`game ${g.game} turnovers leave out the team's own`);
   assert.ok((find(g.data,'Points in the paint')[key] as number)<=s.two,`game ${g.game} paint`);
  }
 }
});

test('biggest run and its score span match the Comparison feed in every recorded game',()=>{
 const dash=(s:unknown)=>String(s).replace('-','–');
 for(const g of games){
  const run=find(g.data,'Biggest run');
  assert.deepEqual([run.home,run.away],[g.comparison.maxA,g.comparison.maxB],`game ${g.game}`);
  assert.equal(run.detail![0],`${dash(g.comparison.prevA)} → ${dash(g.comparison.strA)}`,`game ${g.game} home span`);
  assert.equal(run.detail![1],`${dash(g.comparison.prevB)} → ${dash(g.comparison.strB)}`,`game ${g.game} away span`);
  const lead=find(g.data,'Largest lead');
  assert.deepEqual([lead.home,lead.away],[g.comparison.maxLeadA,g.comparison.maxLeadB],`game ${g.game} lead`);
  assert.ok(find(g.data,'Lead changes').shared&&find(g.data,'Lead changes').away===null);
 }
});

test('scoring droughts, best periods, three-point attempt rate, PIR, and timeouts',()=>{
 let n=0;
 const play=(period:string,clock:string,score:[number,number]|null):Play=>({id:String(++n),order:n,period,clock,team:'',player:'',playerId:'',description:'',type:'',score});
 // Home scores at 1:00 and 9:00 (an 8:00 wait); away only at 2:00, then nothing to the 10:00 mark (8:00 as well).
 const plays=[play('Q1','09:00',[2,0]),play('Q1','08:00',[2,3]),play('Q1','07:00',null),play('Q1','01:00',[4,3])];
 assert.deepEqual(longestDroughts(plays,600),[480,480]);
 assert.deepEqual(longestDroughts(plays,540),[480,420],'live: the wait runs to the latest play');
 assert.deepEqual(longestDroughts([],0),[0,0]);
 // Game 66: Partizan's best period was Q1 (31), Zvezda's Q4 (25); the droughts are shown as game time.
 const g=games.find(x=>x.game==='66')!,d=g.data;
 const best=find(d,'Best period');
 assert.deepEqual([best.home,best.away,best.detail],[31,25,['Q1','Q4']]);
 const drought=find(d,'Longest scoring drought');
 assert.deepEqual([drought.home,drought.away,drought.display,drought.better],[295,270,['4:55','4:30'],'low']);
 const t=g.inputs.box[0].totals,[,threeA]=made(t.three),[,twoA]=made(t.two);
 assert.equal(find(d,'Three-point attempt rate').home,Math.round(1000*threeA/(twoA+threeA))/10);
 assert.equal(find(d,'PIR').home,t.pir);
 assert.deepEqual([find(d,'Timeouts taken').home,find(d,'Timeouts taken').away],g.inputs.header.timeouts);
 // Every figure appears once, and the three columns carry the same number of lines (the points bars count as two).
 const labels=d.groups.flatMap(x=>x.rows).map(r=>r.label);
 assert.equal(new Set(labels).size,labels.length);
 const lines=(i:number)=>d.groups[i].rows.filter((r,j,rows)=>!(r.shared&&rows[j-1]?.shared)).length;
 assert.deepEqual([2+lines(0)+lines(2),lines(1)+lines(3),lines(4)+lines(5)],[15,15,15]);
});

test('no data, and zero denominators, give nothing to show',()=>{
 const g=games[0].inputs;
 assert.equal(comparisonGroups({...g,box:undefined}),null);
 assert.equal(comparisonGroups({...g,header:undefined}),null);
 const empty=structuredClone(g.box);
 for(const t of empty)t.totals={...t.totals,two:'0/0',three:'0/0',ft:'0/0',points:0,offRebounds:0,defRebounds:0,turnovers:0,assists:0};
 const d=comparisonGroups({...g,box:empty,feed:undefined})!;
 for(const label of ['Effective FG %','Turnover %','Offensive rebound %','Free-throw rate','Points per 100 possessions','True shooting %','Assists per turnover','Assisted field goals %','Field goals %'])
  assert.equal(find(d,label).home,null,label);
 assert.deepEqual([find(d,'Fast-break points').home,find(d,'Fast-break points').away],[null,null]);
});
