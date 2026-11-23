import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {loadRecording} from '../backend/src/recordings.ts';
import {GameStore} from '../backend/src/state.ts';
import {COURT,CORNER_THREE_MAX_Y,DEEP_THREE_DISTANCE,FLOOR_TRANSFORM,toScreen} from '../frontend/src/lib/court.ts';
import {SHOT_ZONES,classifyShotZone as z,countWithoutLocation,hasLocation,isFieldGoal,shotZone,summarizeZones} from '../frontend/src/lib/zones.ts';
import type {Shot} from '../shared/model.ts';
const shot=(action:string,x:number|null,y:number|null):Shot=>({id:'1',team:'AAA',player:'P',action,x,y,minute:1,clock:'09:00',points:0});
const polar=(deg:number,r:number,side=1):[number,number]=>[side*r*Math.cos(deg*Math.PI/180),r*Math.sin(deg*Math.PI/180)];

test('every zone is reachable, on both sides',()=>{
 const cases:[string,number,number,boolean][]=[
  ['Restricted area',0,50,false],['Restricted area',100,-100,false],['In the paint',200,300,false],['In the paint',-240,-100,false],
  ['Right corner mid-range',...polar(20,400,-1),false],['Left corner mid-range',...polar(20,400),false],
  ['Right wing mid-range',...polar(54,480,-1),false],['Left wing mid-range',...polar(54,500),false],['Central mid-range',0,550,false],
  ['Right corner 3',-700,100,true],['Left corner 3',700,100,true],['Right wing 3',...polar(45,750,-1),true],['Left wing 3',...polar(45,750),true],
  ['Top of the key 3',0,720,true],['Deep 3',0,950,true],['Backcourt',0,1300,false],['Backcourt',100,1300,true],
 ];
 for(const [name,x,y,three] of cases)assert.equal(z(x,y,three),name,`${name} at ${x},${y}`);
 assert.deepEqual(new Set(cases.map(c=>c[0])),new Set(SHOT_ZONES));
});
test('zone boundaries',()=>{
 assert.equal(z(700,CORNER_THREE_MAX_Y,true),'Left corner 3');
 assert.equal(z(-300,CORNER_THREE_MAX_Y+1,true),'Right wing 3');
 assert.equal(z(...polar(71.9,700),true),'Left wing 3');assert.equal(z(...polar(72,700),true),'Top of the key 3');
 assert.equal(z(...polar(35.9,400),false),'Left corner mid-range');assert.equal(z(...polar(36,400),false),'Left wing mid-range');
 assert.equal(z(...polar(71.9,480),false),'Left wing mid-range');assert.equal(z(...polar(72,500),false),'Central mid-range');
 assert.equal(z(0,DEEP_THREE_DISTANCE,true),'Deep 3');assert.equal(z(0,DEEP_THREE_DISTANCE-1,true),'Top of the key 3');
 assert.equal(z(0,COURT.halfCourtY,false),'Central mid-range');assert.equal(z(0,COURT.halfCourtY+1,false),'Backcourt');
 assert.equal(z(0,COURT.restrictedRadius,false),'Restricted area');assert.equal(z(0,COURT.freeThrowY,false),'In the paint');
});
test('a shot has a location unless missing, not finite, or (-1, -1)',()=>{
 for(const [x,y] of [[null,5],[5,null],[NaN,1],[1,Infinity],[-1,-1]] as const)assert.equal(hasLocation({x,y}),false);
 assert.equal(hasLocation({x:-1,y:5}),true);assert.equal(shotZone(shot('FTM',-1,-1)),null);
 assert.equal(countWithoutLocation([shot('2FGA',null,null),shot('2FGM',0,50)]),1);
});
test('summary counts attempts and makes per zone, one row per zone',()=>{
 const rows=summarizeZones([shot('2FGM',0,50),shot('2FGA',10,60),shot('3FGM',700,100),shot('FTM',-1,-1)]);
 assert.deepEqual(rows.map(r=>r.zone),[...SHOT_ZONES]);
 assert.deepEqual(rows.find(r=>r.zone==='Restricted area'),{zone:'Restricted area',attempts:2,made:1});
 assert.deepEqual(rows.find(r=>r.zone==='Left corner 3'),{zone:'Left corner 3',attempts:1,made:1});
 assert.equal(rows.reduce((n,r)=>n+r.attempts,0),3);
});
test('the recorded game: located field goals all land in a zone, threes never in mid-range',()=>{
 const recording=loadRecording(fileURLToPath(new URL('../backend/data/E2026-66.json.gz',import.meta.url)));
 const store=new GameStore(recording.season,recording.game,'playback');for(const e of recording.events)store.apply(e);
 const fgs=store.state.data.points!.filter(isFieldGoal);
 const located=fgs.filter(hasLocation);
 assert.ok(located.length>100);
 assert.equal(summarizeZones(located).reduce((n,r)=>n+r.attempts,0),located.length);
 for(const s of located){
  const name=shotZone(s)!;
  assert.ok((SHOT_ZONES as readonly string[]).includes(name));
  if(s.action.startsWith('3'))assert.ok(!/mid-range|paint|Restricted/.test(name),`${s.action} in ${name}`);
 }
 assert.equal(countWithoutLocation(fgs)+located.length,fgs.length);
});

test('negative COORD_X is the shooter’s right: drawn in the top half and named Right, as on EuroLeague’s chart',()=>{
 assert.deepEqual(toScreen(-400,300),{x:300,y:-400},'hoop on the left, the shot above the basket line');
 assert.equal(z(-700,100,true),'Right corner 3');assert.equal(z(...polar(54,480,-1),false),'Right wing mid-range');
 // The floor and zone fills use the same mapping as the markers: (x, y) to (y, x).
 assert.equal(FLOOR_TRANSFORM,'matrix(0 1 1 0 0 0)');
});
