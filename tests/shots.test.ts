import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {loadRecording} from '../server/recordings.ts';
import {GameStore} from '../server/state.ts';
import {COURT,plotPosition} from '../src/lib/court.ts';
import {chartShots} from '../src/lib/shots.ts';
import {hasLocation,isFieldGoal} from '../src/lib/zones.ts';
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
test('game 48 coordinates: both teams share one frame, inside the court',()=>{
 const recording=loadRecording(fileURLToPath(new URL('../data/E2026-48.json.gz',import.meta.url)));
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
 // Outside the court: only the one recorded backcourt attempt (past the half-court line).
 const outside=fgs.filter(s=>Math.abs(s.x!)>COURT.halfWidth||s.y!<COURT.baselineY||s.y!>COURT.halfCourtY);
 assert.deepEqual(outside.map(s=>[s.action,s.x,s.y]),[['3FGA',-652,1298]]);
 // Threes are on or beyond the three-point line (5 cm tolerance), twos are not beyond it.
 for(const s of fgs){
  const d=Math.hypot(s.x!,s.y!);
  if(s.action.startsWith('3')&&s.y!>141)assert.ok(d>=COURT.threePointRadius-5,`three at ${d}`);
  if(s.action.startsWith('3')&&s.y!<=141)assert.ok(Math.abs(s.x!)>=COURT.threePointSidelineX-5,`corner three at ${s.x}`);
  if(s.action.startsWith('2'))assert.ok(d<=COURT.threePointRadius+15,`two at ${d}`);
 }
});
