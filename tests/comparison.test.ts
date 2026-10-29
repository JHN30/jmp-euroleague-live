import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {loadRecording} from '../server/recordings.ts';
import {normalize} from '../server/adapters.ts';
import {comparisonGroups} from '../src/lib/comparison.ts';
import type {Comparison,Header,Play,Player,Shot,TeamBox} from '../shared/model.ts';
const dir=fileURLToPath(new URL('../data/',import.meta.url));
const games=readdirSync(dir).filter(f=>f.endsWith('.json.gz')).map(f=>{
 const r=loadRecording(dir+f);
 const raw=(ep:string)=>r.events.filter(e=>e.endpoint===ep&&e.data).at(-1)!.data as Record<string,unknown>;
 const last=(ep:string)=>normalize(ep as never,raw(ep));
 const inputs={box:last('boxscore') as TeamBox[],header:last('header') as Header,plays:(last('playbyplay') as {plays:Play[]}).plays,points:last('points') as Shot[],feed:last('shootinggraphic') as Comparison,final:true};
 return {game:r.game,inputs,comparison:raw('comparison'),data:comparisonGroups(inputs)!};
});
const find=(d:ReturnType<typeof comparisonGroups>,label:string)=>d!.groups.flatMap(g=>g.rows).find(r=>r.label===label)!;
const made=(pair:string)=>pair.split('/').map(Number);

test('formulas from the box score totals, on game 48',()=>{
 const g=games.find(x=>x.game==='48')!;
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
 assert.ok(games.length>=8);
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
