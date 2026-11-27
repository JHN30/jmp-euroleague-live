import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {loadRecording} from '../backend/src/recordings.ts';
import {GameStore} from '../backend/src/state.ts';
import {COURT,plotPosition} from '../frontend/src/lib/court.ts';
import {areaRows,chartShots,freeThrows,playContext,playerShooting,quarterShooting,zoneComparison,selectShots,shooters,shootingFigures,shootingLine,shotPeriod,shotPeriods} from '../frontend/src/lib/shots.ts';
import {hasLocation,isFieldGoal} from '../frontend/src/lib/zones.ts';
import type {Shot} from '../shared/model.ts';
let n=0;
const shot=(action:string,x:number|null,y:number|null,team='AAA'):Shot=>({id:String(++n),team,player:'NOWELL, JAYLEN',action,x,y,minute:1,clock:'09:00',points:0});
const header={homeCode:'AAA',awayCode:'BBB'};

test('only located field goals of the two teams become markers',()=>{
 const r=chartShots([shot('FTM',-1,-1),shot('2FGA',null,null),shot('2FGM',0,50),shot('3FGA',100,300,'ZZZ'),shot('3FGM',700,100,'BBB')],header);
 assert.deepEqual(r.map(m=>[m.side,m.made]),[['home',true],['away',true]]);
});
test('made, missed and sides, with the position and label',()=>{
 const [a,b]=chartShots([shot('2FGA',-200,400),shot('3FGM',650,500,'BBB')],header);
 assert.deepEqual([a.side,a.made,b.side,b.made],['home',false,'away',true]);
 assert.deepEqual({x:a.x,y:a.y},plotPosition(-200,400));
 assert.equal(a.label,'J. Nowell · Q1 09:00 · 2PT missed');assert.match(b.label,/· 3PT made$/);
});
test('a shot past the half-court line is drawn on the line',()=>{
 const [m]=chartShots([shot('3FGA',-652,1298)],header);
 assert.equal(m.x,COURT.halfCourtY);assert.equal(m.y,-652);
});
test('game 66 coordinates: both teams share one frame, inside the court',()=>{
 const recording=loadRecording(fileURLToPath(new URL('../backend/data/E2026-66.json.gz',import.meta.url)));
 const store=new GameStore(recording.season,recording.game,'playback');for(const e of recording.events)store.apply(e);
 const h=store.state.data.header!;
 const fgs=store.state.data.points!.filter(isFieldGoal).filter(hasLocation);
 assert.equal(chartShots(store.state.data.points!,h).length,fgs.length);
 for(const code of [h.homeCode,h.awayCode]){
  const mine=fgs.filter(s=>s.team===code);
  assert.ok(mine.length>30);
  // Both teams shoot at the same hoop: shots are on its court side and spread to both sides of it.
  assert.ok(mine.every(s=>s.y!>=-20),`${code} all shots are in front of the baseline`);
  assert.ok(mine.some(s=>s.x!<0)&&mine.some(s=>s.x!>0),`${code} shoots from both sides`);
 }
 // No attempt of this game was recorded outside the court.
 const outside=fgs.filter(s=>Math.abs(s.x!)>COURT.halfWidth||s.y!<COURT.baselineY||s.y!>COURT.halfCourtY);
 assert.deepEqual(outside.map(s=>[s.action,s.x,s.y]),[]);
 // Threes are on or beyond the three-point line (5 cm tolerance), twos are not beyond it.
 for(const s of fgs){
  const d=Math.hypot(s.x!,s.y!);
  if(s.action.startsWith('3')&&s.y!>141)assert.ok(d>=COURT.threePointRadius-5,`three at ${d}`);
  if(s.action.startsWith('3')&&s.y!<=141)assert.ok(Math.abs(s.x!)>=COURT.threePointSidelineX-5,`corner three at ${s.x}`);
  if(s.action.startsWith('2'))assert.ok(d<=COURT.threePointRadius+15,`two at ${d}`);
 }
});

test('a shot period comes from its game minute',()=>{
 assert.deepEqual([1,10,11,30,31,40,41,45,46,50].map(shotPeriod),['Q1','Q1','Q2','Q3','Q4','Q4','OT1','OT1','OT2','OT2']);
 assert.deepEqual(shotPeriods([{minute:42},{minute:3},{minute:25},{minute:3}]),['Q1','Q3','OT1']);
});
test('shooters: most attempts first, a player without a shot in the period stays at 0/0',()=>{
 const a={...shot('2FGM',0,50),player:'A, X',minute:2},b={...shot('2FGA',0,50),player:'B, Y',minute:2},c={...shot('3FGA',700,100),player:'B, Y',minute:15},d={...shot('2FGM',0,50,'BBB'),player:'C, Z'};
 assert.deepEqual(shooters([a,b,c,d],'AAA',null),[{player:'B, Y',made:0,attempted:2,three:{made:0,attempted:1}},{player:'A, X',made:1,attempted:1,three:{made:0,attempted:0}}]);
 assert.deepEqual(shooters([a,b,c,d],'AAA','Q2').map(s=>[s.player,s.made,s.attempted]),[['B, Y',0,1],['A, X',0,0]]);
 assert.deepEqual(selectShots([a,b,c,d],'AAA','Q1','A, X'),[a]);
});
test('areas: five rows, percentage, made/attempted, the better side; an empty side reads -',()=>{
 const rows=areaRows([shot('2FGM',0,50),shot('2FGA',0,60),shot('3FGM',700,100)],[shot('2FGM',0,50,'BBB')]);
 assert.deepEqual(rows.map(r=>r.label),['At the rim','Paint','Mid-range','Corner 3','Above-the-break 3']);
 assert.deepEqual([rows[0].display,rows[0].detail,rows[0].better],[['50.0%','100.0%'],['1/2','1/1'],'high']);
 assert.deepEqual([rows[3].home,rows[3].away,rows[3].display],[100,null,['100.0%','-']]);
});
test('header figures: 2PT, 3PT, eFG%',()=>{
 const f=shootingFigures([shot('2FGM',0,50),shot('2FGA',0,50),shot('3FGM',700,100),shot('3FGA',700,100)]);
 assert.deepEqual(f,{two:{made:1,attempted:2},three:{made:1,attempted:2},efg:'62.5'});
 assert.equal(shootingLine(f.two),'1-2 (50.0%)');assert.equal(shootingLine({made:0,attempted:0}),'0-0 (-)');
 assert.equal(shootingFigures([]).efg,'-');
});
test('game 66: periods, shooters, areas and header figures agree with the play-by-play and the box score',()=>{
 const recording=loadRecording(fileURLToPath(new URL('../backend/data/E2026-66.json.gz',import.meta.url)));
 const store=new GameStore(recording.season,recording.game,'playback');for(const e of recording.events)store.apply(e);
 const d=store.state.data,h=d.header!;
 const fgs=d.points!.filter(isFieldGoal);
 assert.deepEqual(shotPeriods(fgs),['Q1','Q2','Q3','Q4','OT1']);
 const plays=d.playbyplay!.plays;
 for(const s of fgs)assert.ok(plays.some(p=>p.player===s.player&&p.clock===s.clock&&p.period===shotPeriod(s.minute)),`${s.player} ${s.clock} minute ${s.minute}`);
 for(const [i,code] of [h.homeCode,h.awayCode].entries()){
  const mine=fgs.filter(s=>s.team===code);
  const list=shooters(fgs,code,null);
  assert.deepEqual([list.reduce((n,s)=>n+s.made,0),list.reduce((n,s)=>n+s.attempted,0)],[mine.filter(s=>s.action.endsWith('M')).length,mine.length]);
  const box=d.boxscore![i].totals;
  const f=shootingFigures(mine);
  assert.equal(`${f.two.made}/${f.two.attempted}`,box.two);assert.equal(`${f.three.made}/${f.three.attempted}`,box.three);
 }
 // The top PAR shooter, his threes, and one shot's label as the chart shows it.
 const top=shooters(fgs,h.homeCode,null)[0];
 assert.deepEqual([top.made,top.attempted],[10,17]);
 const threes=fgs.filter(s=>s.team===h.homeCode&&s.player===top.player&&s.action.startsWith('3'));
 assert.deepEqual(top.three,{made:threes.filter(s=>s.action.endsWith('M')).length,attempted:threes.length});
 const first=fgs.filter(hasLocation)[0];
 assert.match(chartShots([first],h)[0].label,/^[A-Z]\. \S.* · (Q[1-4]|OT\d) \d\d:\d\d · [23]PT (made|missed)$/);
 // Free throws from play-by-play (the shots feed has only the made ones) match the box score, and follow the filters.
 for(const [i,code] of [h.homeCode,h.awayCode].entries()){const ft=freeThrows(plays,code,null,null);assert.equal(`${ft.made}/${ft.attempted}`,d.boxscore![i].totals.ft);}
 const q1=freeThrows(plays,h.homeCode,'Q1',null),byPeriod=['Q1','Q2','Q3','Q4','OT1'].map(p=>freeThrows(plays,h.homeCode,p,null).attempted);
 assert.equal(byPeriod.reduce((a,b)=>a+b,0),18);assert.ok(q1.made<=q1.attempted);
 const shooter=plays.find(p=>p.type==='FTA'&&p.team===h.homeCode)!.player;
 assert.ok(freeThrows(plays,h.homeCode,null,shooter).attempted>=1);
 const located=fgs.filter(hasLocation);
 const rows=areaRows(located.filter(s=>s.team===h.homeCode),located.filter(s=>s.team===h.awayCode));
 const attempts=rows.flatMap(r=>r.detail!).reduce((n,t)=>n+Number(t.split('/')[1]),0);
 assert.equal(attempts,located.length);
});

test("game 66: zone comparison, shooting by quarter, play context, and each player's shooting",()=>{
 const recording=loadRecording(fileURLToPath(new URL('../backend/data/E2026-66.json.gz',import.meta.url)));
 const store=new GameStore(recording.season,recording.game,'playback');for(const e of recording.events)store.apply(e);
 const d=store.state.data,h=d.header!,codes=[h.homeCode,h.awayCode] as const;
 const fgs=d.points!.filter(isFieldGoal),located=fgs.filter(hasLocation);
 const mine=(i:number)=>located.filter(s=>s.team===codes[i]);
 // Zones: three groups; the group totals add up to each team's located shots, and the shares to 100.
 const zones=zoneComparison(mine(0),mine(1));
 assert.deepEqual(zones.map(g=>g.group),['Paint','Mid-range','Threes']);
 for(const i of [0,1]){
  const totals=zones.map(g=>g.rows.find(r=>r.total)!.teams[i]!);
  assert.equal(totals.reduce((n,t)=>n+t.attempted,0),mine(i).length);
  assert.ok(Math.abs(totals.reduce((n,t)=>n+t.share!,0)-100)<0.2);
 }
 const rim=zones[0]!.rows[0]!;
 assert.deepEqual([rim.label,rim.teams.map(t=>`${t.made}/${t.attempted} ${t.share}`),rim.better],['Restricted area',['10/12 18.5','8/11 17.2'],0]);
 assert.equal(zones[1]!.rows.find(r=>r.label==='Central mid-range')!.better,null,'under 3 shots for a team: no shading');
 // By quarter: each team's periods add up to its box score field goals.
 const quarters=quarterShooting(fgs,codes);
 assert.deepEqual(quarters.map(q=>q.period),['Q1','Q2','Q3','Q4','OT1']);
 for(const i of [0,1]){
  const t=d.boxscore![i]!.totals,[tm,ta]=t.two.split('/').map(Number),[hm,ha]=t.three.split('/').map(Number);
  assert.deepEqual([quarters.reduce((n,q)=>n+q.teams[i]!.fg.made,0),quarters.reduce((n,q)=>n+q.teams[i]!.fg.attempted,0)],[tm!+hm!,ta!+ha!]);
 }
 assert.deepEqual([quarters[3]!.teams.map(t=>`${t.fg.made}/${t.fg.attempted}`),quarters[3]!.better],[['4/13','8/13'],1]);
 // Play context: made field goals with each flag.
 const context=playContext(fgs,codes);
 assert.deepEqual(context.map(c=>[c.label,...c.teams.map(t=>`${t.baskets} ${t.points}`),c.better]),[['Fast breaks','2 4','2 4',null],['Second chances','6 14','3 7',0],['Off turnovers','6 14','7 15',1]]);
 // Players: the top shooter's eFG% and the zone he made the most from.
 const top=playerShooting(fgs,codes[0],null)[0]!;
 assert.deepEqual([top.made,top.attempted,top.efg,top.best],[10,17,64.7,{zone:'In the paint',made:5,attempted:6}]);
});
test("every recording: play context points from made field goals stay within the Comparison feed's (which adds free throws)",()=>{
 const dir=fileURLToPath(new URL('../backend/data/',import.meta.url));
 for(const f of readdirSync(dir).filter(f=>f.endsWith('.json.gz'))){
  const recording=loadRecording(dir+f);
  const store=new GameStore(recording.season,recording.game,'playback');for(const e of recording.events)store.apply(e);
  const d=store.state.data,h=d.header!;
  const context=playContext(d.points!.filter(isFieldGoal),[h.homeCode,h.awayCode]);
  const feed=(label:string)=>d.shootinggraphic!.find(r=>r.label===label)!;
  for(const [i,label] of ['Fast-break points','Second-chance points','Points off turnovers'].entries()){
   const row=feed(label);
   assert.ok(context[i]!.teams[0].points<=row.home&&context[i]!.teams[1].points<=row.away,`${f} ${label}`);
  }
  assert.ok(context.some(c=>c.teams.some(t=>t.baskets>0)),`${f} has flagged baskets`);
 }
});
