import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {loadRecording} from '../backend/src/recordings.ts';
import {GameStore} from '../backend/src/state.ts';
import {COURT,plotPosition} from '../frontend/src/lib/court.ts';
import {areaRows,chartShots,selectShots,shooters,shootingFigures,shootingLine,shotPeriod,shotPeriods} from '../frontend/src/lib/shots.ts';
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
 assert.equal(a.label,'NOWELL, JAYLEN, 09:00, 2PT missed');assert.match(b.label,/3PT made$/);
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
 assert.deepEqual(shooters([a,b,c,d],'AAA',null),[{player:'B, Y',made:0,attempted:2},{player:'A, X',made:1,attempted:1}]);
 assert.deepEqual(shooters([a,b,c,d],'AAA','Q2').map(s=>[s.player,s.made,s.attempted]),[['B, Y',0,1],['A, X',0,0]]);
 assert.deepEqual(selectShots([a,b,c,d],'AAA','Q1','A, X'),[a]);
});
test('areas: five rows, percentage, made/attempted, the better side; an empty side reads —',()=>{
 const rows=areaRows([shot('2FGM',0,50),shot('2FGA',0,60),shot('3FGM',700,100)],[shot('2FGM',0,50,'BBB')]);
 assert.deepEqual(rows.map(r=>r.label),['At the rim','Paint','Mid-range','Corner 3','Above-the-break 3']);
 assert.deepEqual([rows[0].display,rows[0].detail,rows[0].better],[['50.0%','100.0%'],['1/2','1/1'],'high']);
 assert.deepEqual([rows[3].home,rows[3].away,rows[3].display],[100,null,['100.0%','—']]);
});
test('header figures: 2PT, 3PT, eFG%',()=>{
 const f=shootingFigures([shot('2FGM',0,50),shot('2FGA',0,50),shot('3FGM',700,100),shot('3FGA',700,100)]);
 assert.deepEqual(f,{two:{made:1,attempted:2},three:{made:1,attempted:2},efg:'62.5'});
 assert.equal(shootingLine(f.two),'1-2 (50.0%)');assert.equal(shootingLine({made:0,attempted:0}),'0-0 (—)');
 assert.equal(shootingFigures([]).efg,'—');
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
 const located=fgs.filter(hasLocation);
 const rows=areaRows(located.filter(s=>s.team===h.homeCode),located.filter(s=>s.team===h.awayCode));
 const attempts=rows.flatMap(r=>r.detail!).reduce((n,t)=>n+Number(t.split('/')[1]),0);
 assert.equal(attempts,located.length);
});
