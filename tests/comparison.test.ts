import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {loadRecording} from '../backend/src/recordings.ts';
import {normalize} from '../backend/src/adapters.ts';
import {clutchPoints,comparisonGroups,quartersWon} from '../frontend/src/lib/comparison.ts';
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
 assert.equal(find(g.data,'Assisted baskets').home,r1(100*t.assists/fgm));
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
   const unit=(label:string)=>{const u=g.data.units.find(x=>x.label===label)!;return u.starters[side]+u.bench[side];};
   for(const [label,f] of [['Points','points'],['Assists','assists'],['Steals','steals']] as const)
    assert.equal(unit(label),tot[f],`game ${g.game} ${label}`);
   assert.ok(unit('Turnovers')<=tot.turnovers&&unit('Rebounds')<=tot.rebounds,`game ${g.game} turnovers and rebounds leave out the team's own`);
   // Leaders: at most two per team, each figure positive and no more than the team's.
   for(const r of g.data.groups.flatMap(x=>x.rows).filter(r=>r.leaders)){
    const figures=r.leaders![side].split(' · ').filter(Boolean).map(x=>Number(x.split(' ').at(-1)));
    assert.ok(figures.length<=2&&figures.every(v=>v>0&&v<=(r[key] as number)),`game ${g.game} ${r.label} leaders`);
   }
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

test('scoring droughts, best periods, three-point attempt rate, PIR, timeouts, units, and leaders',()=>{
 // Game 66: Partizan's best period was Q1 (31), Zvezda's Q4 (25); the droughts (Game flow's) are shown as game time with
 // where they began.
 const g=games.find(x=>x.game==='66')!,d=g.data;
 const best=find(d,'Best period');
 assert.deepEqual([best.home,best.away,best.detail],[31,25,['Q1','Q4']]);
 const drought=find(d,'Longest drought');
 assert.deepEqual([drought.home,drought.away,drought.display,drought.better],[295,270,['4:55','4:30'],'low']);
 assert.deepEqual(drought.detail,['from Q4 3:04','from Q3 3:02']);
 assert.deepEqual(d.units.map(u=>[u.label,...u.starters,...u.bench,u.better]),[
  ['Points',43,25,42,57,'high'],['Rebounds',14,11,19,20,'high'],
  ['Assists',7,6,5,7,'high'],['Steals',1,2,4,4,'high'],['Turnovers',8,3,7,8,'low']]);
 const reb=find(d,'Total rebounds');
 const top=(side:0|1)=>g.inputs.box[side].players.map(p=>p.rebounds).sort((a,b)=>b-a).slice(0,2).join(',');
 assert.deepEqual(reb.leaders!.map(l=>l.split(' · ').map(x=>x.split(' ').at(-1)).join(',')),[top(0),top(1)]);
 assert.deepEqual(reb.leaders,['K. Hayes 8 · L. Stevens 6','J. Nwora 8 · C. Jones 4']);
 assert.deepEqual(find(d,'Blocks').leaders,['K. Hayes 3',''],'zeros are left out');
 assert.match(reb.leaders![0],/^[A-Z]\. \S.* \d+ · [A-Z]\. \S.* \d+$/);
 // Team fouls repeat Fouls committed in game 66, so the row is left out; it shows when Header's figure differs.
 assert.equal(find(d,'Team fouls'),undefined);
 const odd=comparisonGroups({...g.inputs,header:{...g.inputs.header,fouls:[26,20]}})!;
 assert.deepEqual([find(odd,'Team fouls').home,find(odd,'Team fouls').away],[26,20]);
 const t=g.inputs.box[0].totals,[,threeA]=made(t.three),[,twoA]=made(t.two);
 assert.equal(find(d,'Three-point attempt rate').home,Math.round(1000*threeA/(twoA+threeA))/10);
 assert.equal(find(d,'PIR').home,t.pir);
 assert.deepEqual([find(d,'Timeouts taken').home,find(d,'Timeouts taken').away],g.inputs.header.timeouts);
 // Every figure appears once; Traditional's five panels, then Advanced's four; and the two columns carry about the same
 // number of lines (the points bars count as two, the units table as its two header lines and five rows, the extra
 // chances line as one).
 const labels=d.groups.flatMap(x=>x.rows).map(r=>r.label);
 assert.equal(new Set(labels).size,labels.length);
 assert.deepEqual(d.groups.map(x=>`${x.column} ${x.title}`),['traditional Shooting','traditional Rebounds','traditional Ball and defense','traditional Where the points came from','traditional Starters vs bench','advanced Efficiency','advanced Four factors','advanced Rates and style','advanced Game flow']);
 const lines=(column:string)=>d.groups.filter(x=>x.column===column).reduce((n,x)=>n+x.rows.filter((r,j,rows)=>!(r.shared&&rows[j-1]?.shared)).length+
  (x.title==='Where the points came from'?2:x.title==='Starters vs bench'?2+d.units.length:x.title==='Four factors'?1:0),0);
 assert.deepEqual([lines('traditional'),lines('advanced')],[28,27]);
 assert.ok(Math.abs(lines('traditional')-lines('advanced'))<=3);
});

test('game 66: the new rows, team turnovers, and extra chances',()=>{
 const g=games.find(x=>x.game==='66')!,d=g.data;
 const pair=(label:string)=>{const r=find(d,label);return [r.home,r.away];};
 const t=g.inputs.box.map(b=>b.totals);
 assert.deepEqual(pair('Fouls drawn'),[t[0].foulsDrawn,t[1].foulsDrawn]);
 assert.deepEqual(pair('Blocks against'),[0,3]);
 assert.deepEqual(find(d,'Turnovers').detail,['','3 team'],'team turnovers belong to no player');
 assert.deepEqual(pair('Bench points'),[42,57]);
 assert.deepEqual([...pair('Net rating'),...find(d,'Net rating').display!],[5.4,-5.4,'+5.4','-5.4']);
 assert.deepEqual(pair('Points per shot'),[1.12,0.97]);
 assert.deepEqual(pair('Steal %'),[6.6,8]);
 assert.deepEqual(pair('Block %'),[7.5,0]);
 assert.deepEqual(pair('Defensive rebound %'),[64.1,61.8]);
 assert.deepEqual([...pair('Assisted baskets'),...find(d,'Assisted baskets').detail!],[36.4,48.1,'12/33','13/27']);
 assert.deepEqual(pair('Runs of 6+'),[6,4]);
 assert.deepEqual([...pair('Quarters won'),...find(d,'Quarters won').display!],[4,1,'4 of 5','1 of 5']);
 assert.deepEqual(pair('Clutch points'),[14,12]);
 // Extra chances: offensive rebounds + opponent turnovers - own turnovers; PAR 13 + 14 - 15 = 12, CZV 14 + 15 - 14 = 15.
 assert.deepEqual(d.chances,{team:1,size:3});
 // Phones use short labels for the long names; short ones keep theirs.
 assert.deepEqual(['Field goals %','Points per 100 possessions','Assists','Three-point attempt rate'].map(l=>find(d,l).short),['FG %','Pts per 100',undefined,'3PA rate']);
 assert.deepEqual(find(d,'Fouls drawn').leaders!.map(l=>l.split(' · ').length<=2),[true,true]);
});

test('clutch points: the last 5:00 of Q4 and overtime, with the score within 5 before the play',()=>{
 let n=0;
 const play=(period:string,clock:string,score:[number,number]|null):Play=>({id:String(++n),order:n,period,clock,team:'',player:'',playerId:'',description:'',type:'',score});
 const plays=[
  play('Q3','02:00',[60,58]),// Q3: not clutch
  play('Q4','05:01',[62,58]),// before the last 5:00
  play('Q4','05:00',[62,61]),// 4 behind before it: counts 3 for away
  play('Q4','03:00',null),// no score
  play('Q4','02:00',[64,61]),// 3 apart before it: counts 2 for home
  play('Q4','01:00',[67,61]),// 3 apart: counts 3 for home, now 6 apart
  play('Q4','00:30',[69,61]),// 6 apart before it: not clutch
  play('OT1','04:00',[71,61]),// 8 apart: not clutch
 ];
 assert.deepEqual(clutchPoints(plays),[5,3]);
 assert.deepEqual(clutchPoints([play('OT2','04:59',[2,0])]),[2,0],'overtime counts from its start when level');
 assert.deepEqual(clutchPoints([]),[0,0]);
});

test('quarters won: a tied period counts for neither, and periods without points are left out',()=>{
 const g=games.find(x=>x.game==='66')!.inputs.box;
 const box=structuredClone(g).slice(0,2);
 box[0].quarters={Quarter1:20,Quarter2:18,Quarter3:15,Quarter4:0};
 box[1].quarters={Quarter1:18,Quarter2:18,Quarter3:17,Quarter4:0};
 assert.deepEqual(quartersWon(box),{won:[1,1],played:3});
});

test('no data, and zero denominators, give nothing to show',()=>{
 const g=games[0].inputs;
 assert.equal(comparisonGroups({...g,box:undefined}),null);
 assert.equal(comparisonGroups({...g,header:undefined}),null);
 const empty=structuredClone(g.box);
 for(const t of empty)t.totals={...t.totals,two:'0/0',three:'0/0',ft:'0/0',points:0,offRebounds:0,defRebounds:0,turnovers:0,assists:0};
 const d=comparisonGroups({...g,box:empty,feed:undefined})!;
 for(const label of ['Effective FG %','Turnover %','Offensive rebound %','Free-throw rate','Points per 100 possessions','True shooting %','Assists per turnover','Assisted baskets','Field goals %','Net rating','Points per shot','Steal %','Defensive rebound %'])
  assert.equal(find(d,label).home,null,label);
 assert.deepEqual([find(d,'Fast-break points').home,find(d,'Fast-break points').away],[null,null]);
});
