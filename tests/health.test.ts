import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {loadRecording} from '../backend/src/recordings.ts';
import {GameStore} from '../backend/src/state.ts';
import {dataChecks} from '../frontend/src/lib/health.ts';
import type {GameState} from '../shared/model.ts';
const dir=fileURLToPath(new URL('../backend/data/',import.meta.url));
/** Each recorded game as it ended: every observation applied in order. */
const finals=readdirSync(dir).filter(f=>f.endsWith('.json.gz')).map(f=>{
 const r=loadRecording(dir+f),s=new GameStore(r.season,r.game,'playback');
 for(const e of r.events)s.apply(e);
 return s.state;
});
const result=(g:GameState,name:string)=>dataChecks(g).find(c=>c.name===name)!;

test('every check passes on the final state of every recorded game',()=>{
 assert.ok(finals.length>=6);
 const problems=finals.flatMap(g=>dataChecks(g).filter(c=>c.result!=='pass').map(c=>`${g.game} ${c.name}: ${c.result} ${c.values}`));
 assert.deepEqual(problems,[]);
});

/** A copy of game 66's final state to break by hand. */
const broken=(change:(g:GameState)=>void)=>{const g=structuredClone(finals.find(x=>x.game==='66')!);change(g);return g;};

test('each check warns on a hand-made mismatch',()=>{
 const cases:[string,(g:GameState)=>void,RegExp][]=[
  ['Score',g=>{g.data.header!.score=[83,82];},/Header 83–82 · Box score 85–82/],
  ['Plays caught up',g=>{const p=g.data.playbyplay!.plays;g.data.playbyplay!.plays=p.filter(x=>!(x.team===g.data.header!.awayCode&&x.type==='3FGM'));g.data.header!.score=[85,82];},/away behind/],
  ['Shots caught up',g=>{g.data.points=g.data.points!.slice(10);},/behind/],
  ['Player points',g=>{g.data.boxscore![1].players[0].points+=2;},/84 of 82/],
  ['Period points',g=>{g.data.boxscore![0].quarters.Quarter1-=1;},/84 of 85/],
  ['Period',g=>{g.data.header!.period='Q4';},/Header Q4 · Play-by-play OT1/],
  ['Minutes',g=>{g.data.boxscore![0].players[0].minutes='01:00';},/1 player differ/],
  ['Unknown plays',g=>{g.data.playbyplay!.plays[3].type='XYZ';g.data.playbyplay!.plays[4].type='';},/XYZ, \(blank\)/],
  ['Shots without location',g=>{const shot=g.data.points!.find(x=>x.action==='2FGA')!;shot.x=-1;shot.y=-1;},/1 of 129 field goals/],
 ];
 for(const [name,change,values] of cases){
  const c=result(broken(change),name);
  assert.equal(c.result,'warn',name);assert.match(c.values,values,name);
  assert.equal(result(finals[0],name).result,'pass',`${name} passes before the change`);
 }
});

test('feeds without data, a break, and a live game are not problems',()=>{
 const empty=broken(g=>{g.data={};g.phase='waiting';});
 assert.deepEqual(dataChecks(empty).map(c=>c.result),Array(9).fill('none'));
 assert.ok(dataChecks(empty).filter(c=>c.name!=='Minutes').every(c=>c.values==='no data'));
 const live=broken(g=>{g.phase='in-progress';g.data.header!.period='';});
 assert.deepEqual([result(live,'Period').values,result(live,'Minutes').values],['break, not checked','checked when final']);
 const shotLive=broken(g=>{g.phase='in-progress';const shot=g.data.points!.find(x=>x.action==='2FGA')!;shot.x=-1;shot.y=-1;});
 assert.deepEqual([result(shotLive,'Shots without location').result,result(shotLive,'Shots without location').values],['pass','1 of 129 field goals'],'a missing location warns only in a final game');
 const onlyHeader=broken(g=>{g.data={header:g.data.header};});
 assert.equal(result(onlyHeader,'Score').result,'none','one feed has nothing to agree with');
});
