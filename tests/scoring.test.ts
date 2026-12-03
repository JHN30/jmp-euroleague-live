import {test} from 'node:test';
import assert from 'node:assert/strict';
import {biggestLeads,currentPeriod,currentRun,currentScore,extendEvolution,extendRun,playMinute,reconcileBox,scoreGains} from '../frontend/src/lib/scoring.ts';
import type {Header,Play,TeamBox} from '../shared/model.ts';
const play=(period:string,clock:string,score:[number,number]|null):Play=>({id:`${period}:${clock}`,order:0,period,clock,team:'',player:'',playerId:'',description:'',type:score?'2FGM':'D',score});
const box=(h:number,a:number)=>[{totals:{points:h}},{totals:{points:a}}] as unknown as TeamBox[];
const header=(h:number,a:number)=>({score:[h,a]}) as unknown as Header;
const pbp=(...plays:Play[])=>({plays,actualPeriod:1,ended:false});

test('no badge without a previous score',()=>{
 assert.deepEqual(scoreGains(null,[2,0]),[null,null]);
 assert.deepEqual(scoreGains(undefined,[2,0]),[null,null]);
 assert.deepEqual(scoreGains([2,0],null),[null,null]);
});

test('one basket shows its points for the scoring team',()=>{
 assert.deepEqual(scoreGains([10,8],[11,8]),[1,null]);
 assert.deepEqual(scoreGains([10,8],[12,8]),[2,null]);
 assert.deepEqual(scoreGains([10,8],[10,11]),[null,3]);
});

test('both teams can score between two updates',()=>{
 assert.deepEqual(scoreGains([10,8],[12,11]),[2,3]);
});

test('unchanged, falling, or jumping scores show nothing',()=>{
 assert.deepEqual(scoreGains([10,8],[10,8]),[null,null]);
 assert.deepEqual(scoreGains([10,8],[8,8]),[null,null]);
 assert.deepEqual(scoreGains([10,8],[14,8]),[null,null]);
 assert.deepEqual(scoreGains([0,0],[100,82]),[null,null]);
});

test('the scoreboard shows the most advanced score any feed reports',()=>{
 assert.deepEqual(currentScore({header:header(40,38),boxscore:box(42,38)}),[42,38],'cached Header behind the box score');
 assert.deepEqual(currentScore({header:header(40,38),boxscore:box(42,38),playbyplay:pbp(play('Q2','03:10',[42,41]),play('Q2','03:00',null))}),[42,41],'play-by-play ahead of both');
 assert.deepEqual(currentScore({header:header(45,38),boxscore:box(43,38)}),[45,38],'a pending box score correction keeps the higher Header total');
 assert.deepEqual(currentScore({header:header(41,40),boxscore:box(40,41),playbyplay:pbp(play('Q2','03:00',[42,39]))}),[40,41],'equal totals: the box score split wins');
 assert.deepEqual(currentScore({header:header(41,40),playbyplay:pbp(play('Q2','03:00',[40,41]))}),[40,41],'equal totals without a box score: play-by-play beats Header');
 assert.deepEqual(currentScore({header:header(40,46),boxscore:box(43,48),evolution:{minutes:[22,23],home:[43,45],away:[46,48]}}),[45,48],'the Evolution feed can be ahead too');
 assert.deepEqual(currentScore({header:header(43,48),evolution:{minutes:[22,23],home:[45,46],away:[46,45]}}),[43,48],'equal totals: Header beats Evolution');
 assert.deepEqual(currentScore({evolution:{minutes:[],home:[],away:[]}}),undefined,'an empty Evolution feed has no score');
 assert.equal(currentScore({}),undefined);
 assert.deepEqual(currentScore({header:header(0,0),boxscore:box(0,0),playbyplay:pbp(play('Q1','10:00',null))}),[0,0],'pregame zeros as reported');
});

test('a play maps to the 0-based game minute the Evolution feed uses',()=>{
 assert.equal(playMinute(play('Q1','09:30',null)),0);
 assert.equal(playMinute(play('Q2','04:30',null)),15);
 assert.equal(playMinute(play('Q2','01:00',null)),18,'a whole-minute clock belongs to the minute it ends');
 assert.equal(playMinute(play('Q4','00:00',null)),39);
 assert.equal(playMinute(play('Q1','10:00',null)),0);
 assert.equal(playMinute(play('OT1','02:00',null)),42);
 assert.equal(playMinute(play('OT2','05:00',null)),45);
 assert.equal(playMinute(play('Q2','',null)),undefined);
});

test('the final Header can lower the score even when another source still shows a different winner',()=>{
 const evolution={minutes:[38,39],home:[78,81],away:[79,80]};
 const data={header:header(79,80),boxscore:box(81,80),evolution};
 assert.deepEqual(currentScore(data,'in-progress'),[81,80]);
 const final=currentScore(data,'final');
 assert.deepEqual(final,[79,80]);
 assert.deepEqual(extendEvolution(evolution,final,39,true),{minutes:[38,39],home:[78,79],away:[79,80]});
 assert.deepEqual(currentScore({evolution},'final'),[81,80]);
});

test('the evolution line is carried to a score the feed has not reported yet',()=>{
 const e={minutes:[0,1,2],home:[2,4,6],away:[0,3,3]};
 assert.equal(extendEvolution(e,[6,3],2),e,'level: unchanged');
 assert.equal(extendEvolution(e,[5,3],5),e,'feed ahead: unchanged');
 assert.deepEqual(extendEvolution(e,[6,5],4),{minutes:[0,1,2,4],home:[2,4,6,6],away:[0,3,3,5]},'a new point at a later minute');
 assert.deepEqual(extendEvolution(e,[8,3],2),{minutes:[0,1,2],home:[2,4,8],away:[0,3,3]},'same minute: the last point is raised');
 assert.deepEqual(extendEvolution(e,[8,3],undefined),{minutes:[0,1,2],home:[2,4,8],away:[0,3,3]},'no scoring play: the last point is raised');
 assert.deepEqual(e,{minutes:[0,1,2],home:[2,4,6],away:[0,3,3]},'the feed data is not mutated');
 const empty={minutes:[],home:[],away:[]};
 assert.equal(extendEvolution(empty,[2,0],0),empty,'an empty feed keeps the waiting state');
 assert.equal(extendEvolution(undefined,[2,0],0),undefined);
});

test('period tables add up to the reconciled score',()=>{
 const team=(points:number,quarters:Record<string,number>)=>({name:'',players:[],totals:{points},quarters}) as unknown as TeamBox;
 const box=[team(57,{Quarter1:12,Quarter2:24,Quarter3:20,Quarter4:1}),team(70,{Quarter1:21,Quarter2:21,Quarter3:25,Quarter4:3})];
 const r=reconcileBox(box,[57,72],'Q4')!;
 assert.deepEqual(r.map(t=>t.totals.points),[57,72]);
 assert.deepEqual(r.map(t=>t.quarters.Quarter4),[1,5],'the difference goes to the current period');
 assert.equal(box[1].totals.points,70,'the feed data is not mutated');
 assert.equal(reconcileBox(box,[57,70],'Q4'),box,'already level: unchanged');
 assert.equal(reconcileBox(undefined,[2,0],'Q1'),undefined);
 const ot=reconcileBox([team(80,{Quarter1:20,Quarter2:20,Quarter3:20,Quarter4:20}),team(80,{Quarter1:18,Quarter2:22,Quarter3:20,Quarter4:20})],[82,80],'OT1')!;
 assert.equal(ot[0].quarters.Extra1,2,'an overtime basket opens its column');
 const lagging=reconcileBox([team(7,{Quarter1:5}),team(14,{Quarter1:14})],[7,14],'Q1')!;
 assert.deepEqual(lagging.map(t=>t.quarters.Quarter1),[7,14],'box score periods trailing its own total are filled in');
 const boundary=reconcileBox([team(30,{Quarter1:12,Quarter2:18}),team(30,{Quarter1:21,Quarter2:9})],[30,30],'Q1')!;
 assert.deepEqual(boundary.map(t=>t.quarters.Quarter1),[12,21],'a lagging Header period does not move points already in a later period');
 const late=reconcileBox(box,[57,72],undefined)!;
 assert.deepEqual([late[1].totals.points,late[1].quarters.Quarter4],[72,5],'a break (no Header period): the latest period with points takes the difference');
 const pregame=reconcileBox([team(0,{}),team(0,{})],[0,0],undefined)!;
 assert.deepEqual(pregame.map(t=>t.quarters),[{},{}],'nothing scored and no period: periods untouched');
 const tipoff=reconcileBox([team(0,{Quarter1:0}),team(0,{Quarter1:0})],[2,0],'')!;
 assert.deepEqual(tipoff.map(t=>t.quarters.Quarter1),[2,0],'a first basket before Header has a period goes to Q1');
});

test('the current period falls back to play-by-play while Header reports a break',()=>{
 const brk=(period:string)=>({period}) as unknown as Header;
 assert.equal(currentPeriod({header:brk('Q2'),playbyplay:{...pbp(),actualPeriod:3}}),'Q2','Header with a period wins');
 assert.equal(currentPeriod({header:brk(''),playbyplay:{...pbp(),actualPeriod:3}}),'Q3');
 assert.equal(currentPeriod({header:brk(''),playbyplay:{...pbp(),actualPeriod:5}}),'OT1');
 assert.equal(currentPeriod({header:brk(''),playbyplay:{...pbp(),actualPeriod:0}}),undefined);
 assert.equal(currentPeriod({}),undefined);
 const team=(points:number,quarters:Record<string,number>)=>({name:'',players:[],totals:{points},quarters}) as unknown as TeamBox;
 // The box score total already counts Q3's first basket, its period points not yet; Header still reports half-time.
 const box=[team(40,{Quarter1:20,Quarter2:18}),team(38,{Quarter1:19,Quarter2:19})];
 const data={header:brk(''),boxscore:box,playbyplay:{...pbp(),actualPeriod:3}};
 const r=reconcileBox(box,currentScore(data),currentPeriod(data))!;
 assert.deepEqual(r.map(t=>[t.quarters.Quarter2,t.quarters.Quarter3??0]),[[18,2],[19,0]],'the new basket goes to Q3 and Q2 keeps its final value');
});

test('each team’s biggest lead comes from every scored play, at the first play that reached it',()=>{
 assert.deepEqual(biggestLeads([play('Q1','09:00',[2,2]),play('Q1','08:00',null)],undefined),[null,null],'never apart: no lead');
 // Game 56: 9–0 and then 9–3 in the same minute; the per-minute series only keeps 9–3, the plays keep +9.
 const g56=[play('Q1','08:50',[3,0]),play('Q1','07:34',[9,0]),play('Q1','07:16',[9,3])];
 assert.deepEqual(biggestLeads(g56,{minutes:[1,2],home:[3,9],away:[0,3]}),[{margin:9,minute:2,points:9},null]);
 assert.deepEqual(biggestLeads([play('Q1','09:00',[5,0]),play('Q1','08:00',[7,2])],undefined),[{margin:5,minute:0,points:5},null],'an equal later lead keeps the first');
 assert.deepEqual(biggestLeads([play('Q1','09:00',[3,0]),play('Q2','05:00',[20,28])],{minutes:[0,14],home:[3,21],away:[0,30]}),[{margin:3,minute:0,points:3},{margin:8,minute:14,points:30}],'both teams; the marker sits on the line at that minute');
 assert.deepEqual(biggestLeads(undefined,undefined),[null,null]);
});
test('a run is one side\'s unanswered points and restarts when the other side scores',()=>{
 const shot=(n:number,score:[number,number])=>play('Q1',`0${n}:00`,score);
 assert.equal(currentRun([]),null);
 assert.equal(currentRun([play('Q1','09:00',null)]),null,'no basket yet');
 assert.deepEqual(currentRun([shot(9,[3,0]),shot(8,[5,0]),play('Q1','07:30',null),shot(7,[8,0])]),{side:0,points:8});
 assert.deepEqual(currentRun([shot(9,[3,0]),shot(8,[5,0]),shot(7,[5,1])]),{side:1,points:1});
 const run={side:0 as const,points:6};
 assert.equal(extendRun(run,[6,0],[6,0]),run,'an unchanged score keeps the run');
 assert.deepEqual(extendRun(run,[6,0],[9,0]),{side:0,points:9});
 assert.deepEqual(extendRun(run,[6,0],[6,2]),{side:1,points:2});
});
