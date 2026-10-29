import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {loadRecording} from '../server/recordings.ts';
import {normalize} from '../server/adapters.ts';
import {gameCounts} from '../src/lib/events.ts';
import {keyMoments} from '../src/lib/moments.ts';
import {pbpRows,periodDividers,shortClock,type Part,type PbpRow} from '../src/lib/pbp.ts';
import type {Header,Play} from '../shared/model.ts';
const dir=fileURLToPath(new URL('../data/',import.meta.url));
const games=readdirSync(dir).filter(f=>f.endsWith('.json.gz')).map(f=>{
 const r=loadRecording(dir+f);
 const last=(ep:string)=>normalize(ep as never,r.events.filter(e=>e.endpoint===ep&&e.data).at(-1)!.data);
 const header=last('header') as Header,plays=(last('playbyplay') as {plays:Play[]}).plays;
 return {game:r.game,header,plays,rows:pbpRows(plays,keyMoments(plays,false,header))};
});
const text=(parts:Part[])=>parts.map(p=>typeof p==='string'?p:p.name).join('');
const kinds=(r:PbpRow)=>r.plays.map(p=>p.type).join('+');

test('every play appears in exactly one row, in play order, across all recorded games',()=>{
 assert.ok(games.length>=8);
 for(const g of games){
  const ids=g.rows.flatMap(r=>r.plays.map(p=>p.id));
  assert.deepEqual(ids,g.plays.map(p=>p.id),`game ${g.game}`);
 }
});

test('paired plays merge at least as often as measured on the recordings',()=>{
 const all=games.flatMap(g=>g.rows);
 const merged=(f:(r:PbpRow)=>boolean)=>all.filter(f).length;
 assert.ok(merged(r=>r.plays.some(p=>p.type==='AS')&&r.plays.some(p=>p.type==='2FGM'||p.type==='3FGM'))>=267,'assists with their basket (one more is 24 s away and stays apart)');
 assert.ok(merged(r=>r.plays.some(p=>p.type==='ST')&&r.plays.some(p=>p.type==='TO'))>=100,'steals with their turnover');
 assert.ok(merged(r=>r.plays.some(p=>p.type==='FV')&&r.plays.some(p=>p.type==='AG'))>=37,'blocks with the blocked shot');
 assert.ok(merged(r=>r.plays.some(p=>p.type==='RV')&&r.plays.length===2)>=200,'fouls with the foul drawn');
});

test('sentences read by player, on game 48',()=>{
 const g=games.find(x=>x.game==='48')!;
 const find=(f:(r:PbpRow)=>boolean)=>g.rows.find(f)!;
 const coffey=find(r=>kinds(r)==='3FGM+AS'&&text(r.parts).startsWith('A. Coffey'));
 assert.equal(text(coffey.parts),'A. Coffey hits a three · assist T. Satoransky');
 assert.match(coffey.detail,/^\d+ pts · \d+\/\d+ 3PT · \d+(st|nd|rd|th) assist$/);
 assert.deepEqual([coffey.level,coffey.gained,coffey.score],['score',3,[100,82]]);
 assert.ok(coffey.parts.some(p=>typeof p!=='string'&&p.name==='T. Satoransky'),'names are their own parts');
 const micic=g.rows.filter(r=>text(r.parts)==='V. Micic fouls A. Zizic').at(-1)!;
 assert.equal(micic.detail,'5th foul · fouled out');
 assert.ok(micic.tags.includes('Fouled out'));
 assert.equal(micic.level,'moment');
 assert.equal(micic.team,g.header.homeCode,'the fouler owns the row, whichever play came first');
 assert.match(text(find(r=>kinds(r)==='TO+ST').parts),/^[A-Z]\. .+ steals it( from [A-Z]\. .+)?$/);
 assert.match(text(find(r=>r.plays.some(p=>p.type==='FV')&&r.plays.some(p=>p.type==='AG')).parts),/ blocks /);
 assert.ok(g.rows.some(r=>/ in for /.test(text(r.parts))));
 assert.ok(g.rows.some(r=>r.level==='routine'&&/grabs (the|an offensive) rebound/.test(text(r.parts))));
 assert.equal(text(g.rows.find(r=>r.plays[0].type==='EP'&&r.period==='Q2')!.parts),'End of Q2 · Halftime');
 assert.ok(g.rows.some(r=>r.tags.includes('Lead change')));
});

test('a run tag appears where unanswered points reach eight, and the other team scoring resets it',()=>{
 let n=0;
 const shot=(team:string,score:[number,number]):Play=>({id:String(++n),order:n,period:'Q1',clock:`0${9-n}:00`.slice(-5),team,player:'A, B',playerId:'1',description:'Three Pointer (1/1 - 3 pt)',type:'3FGM',score});
 const rows=pbpRows([shot('H',[3,0]),shot('H',[6,0]),shot('A',[6,3]),shot('H',[9,3]),shot('H',[12,3]),shot('H',[15,3])],[]);
 assert.deepEqual(rows.map(r=>r.tags),[[],[],[],[],[],['9–0 run']]);
 assert.deepEqual(rows.map(r=>r.gained),[3,3,3,3,3,3]);
});

test('clock reads m:ss, and period points add up to the final score',()=>{
 assert.deepEqual(['04:42','00:05','10:00',''].map(shortClock),['4:42','0:05','10:00','']);
 for(const g of games){
  const d=periodDividers(g.plays);
  const total=d.reduce((s,x)=>[s[0]+x.points[0],s[1]+x.points[1]],[0,0]);
  assert.deepEqual(total,g.header.score,`game ${g.game}`);
  assert.deepEqual(d.at(-1)!.end,g.header.score);
  assert.ok(d.every(x=>x.ended),`game ${g.game} periods ended`);
 }
});

test('a one-period list still numbers timeouts by the game total',()=>{
 const g=games.find(x=>x.game==='58')!;
 const ot=g.plays.filter(p=>p.period==='OT1');
 const row=pbpRows(ot,[],gameCounts(g.plays)).find(r=>r.plays[0].type==='TOUT'&&r.team==='BAR')!;
 assert.equal(row.detail,'5th timeout');
 assert.equal(pbpRows(ot,[]).find(r=>r.plays[0].type==='TOUT'&&r.team==='BAR')!.detail,'1st timeout','counted from the list it gets when no counts are passed');
});
