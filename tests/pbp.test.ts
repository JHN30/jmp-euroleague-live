import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {loadRecording} from '../backend/src/recordings.ts';
import {normalize} from '../backend/src/adapters.ts';
import {gameCounts} from '../frontend/src/lib/events.ts';
import {keyMoments} from '../frontend/src/lib/moments.ts';
import {filterPbpRows,latestPlayText,pbpRows,periodDividers,shortClock,type Part,type PbpRow} from '../frontend/src/lib/pbp.ts';
import {tvCode} from '../frontend/src/lib/teams.ts';
import type {Header,Play} from '../shared/model.ts';
const dir=fileURLToPath(new URL('../backend/data/',import.meta.url));
const games=readdirSync(dir).filter(f=>f.endsWith('.json.gz')).map(f=>{
 const r=loadRecording(dir+f);
 const last=(ep:string)=>normalize(ep as never,r.events.filter(e=>e.endpoint===ep&&e.data).at(-1)!.data);
 const header=last('header') as Header,plays=(last('playbyplay') as {plays:Play[]}).plays;
 return {game:r.game,header,plays,rows:pbpRows(plays,keyMoments(plays,false,header))};
});
const text=(parts:Part[])=>parts.map(p=>typeof p==='string'?p:p.name).join('');
const kinds=(r:PbpRow)=>r.plays.map(p=>p.type).join('+');

test('every play appears in exactly one row, in play order, across all recorded games',()=>{
 assert.ok(games.length>=6);
 for(const g of games){
  const ids=g.rows.flatMap(r=>r.plays.map(p=>p.id));
  assert.deepEqual(ids,g.plays.map(p=>p.id),`game ${g.game}`);
 }
});

test('paired plays merge at least as often as measured on the recordings',()=>{
 const all=games.flatMap(g=>g.rows);
 const merged=(f:(r:PbpRow)=>boolean)=>all.filter(f).length;
 assert.ok(merged(r=>r.plays.some(p=>p.type==='AS')&&r.plays.some(p=>p.type==='2FGM'||p.type==='3FGM'))>=170,'assists with their basket');
 assert.ok(merged(r=>r.plays.some(p=>p.type==='ST')&&r.plays.some(p=>p.type==='TO'))>=69,'steals with their turnover');
 assert.ok(merged(r=>r.plays.some(p=>p.type==='FV')&&r.plays.some(p=>p.type==='AG'))>=20,'blocks with the blocked shot');
 assert.ok(merged(r=>r.plays.some(p=>p.type==='RV')&&r.plays.length===2)>=236,'fouls with the foul drawn');
});

test('sentences read by player, on game 66',()=>{
 const g=games.find(x=>x.game==='66')!;
 const find=(f:(r:PbpRow)=>boolean)=>g.rows.find(f)!;
 const pajola=find(r=>kinds(r)==='3FGM+AS'&&text(r.parts).startsWith('A. Pajola'));
 assert.equal(text(pajola.parts),'A. Pajola hits a three · assist A. Lakic');
 assert.match(pajola.detail,/^\d+ pts · \d+\/\d+ 3PT · \d+(st|nd|rd|th) assist$/);
 assert.deepEqual([pajola.level,pajola.gained,pajola.score],['score',3,[85,82]]);
 assert.ok(pajola.parts.some(p=>typeof p!=='string'&&p.name==='A. Lakic'),'names are their own parts');
 const stevens=g.rows.filter(r=>text(r.parts)==='L. Stevens commits an offensive foul').at(-1)!;
 assert.equal(stevens.detail,'5th foul · fouled out');
 assert.ok(stevens.tags.includes('Fouled out'));
 assert.equal(stevens.level,'moment');
 assert.equal(stevens.team,g.header.homeCode,'the fouler owns the row');
 assert.match(text(find(r=>kinds(r)==='TO+ST').parts),/^[A-Z]\. .+ steals it( from [A-Z]\. .+)?$/);
 assert.match(text(find(r=>r.plays.some(p=>p.type==='FV')&&r.plays.some(p=>p.type==='AG')).parts),/ blocks /);
 assert.ok(g.rows.some(r=>/ in for /.test(text(r.parts))));
 assert.ok(g.rows.some(r=>r.level==='routine'&&/grabs (the|an offensive) rebound/.test(text(r.parts))));
 assert.equal(text(g.rows.find(r=>r.plays[0].type==='EP'&&r.period==='Q2')!.parts),'End of Q2 · Halftime');
 assert.ok(g.rows.some(r=>r.tags.includes('Lead change')));
});

test('a run tag appears where unanswered points reach five, and the other team scoring resets it',()=>{
 let n=0;
 const shot=(team:string,score:[number,number]):Play=>({id:String(++n),order:n,period:'Q1',clock:`0${9-n}:00`.slice(-5),team,player:'A, B',playerId:'1',description:'Three Pointer (1/1 - 3 pt)',type:'3FGM',score});
 const rows=pbpRows([shot('H',[3,0]),shot('H',[6,0]),shot('A',[6,3]),shot('H',[9,3]),shot('H',[12,3]),shot('H',[15,3])],[]);
 assert.deepEqual(rows.map(r=>r.tags),[[],['6–0 run'],[],[],['6–0 run'],[]]);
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
 const g=games.find(x=>x.game==='66')!;
 const ot=g.plays.filter(p=>p.period==='OT1');
 const row=pbpRows(ot,[],gameCounts(g.plays)).find(r=>r.plays[0].type==='TOUT'&&r.team==='RED')!;
 assert.equal(row.detail,'3rd timeout');
 assert.equal(pbpRows(ot,[]).find(r=>r.plays[0].type==='TOUT'&&r.team==='RED')!.detail,'1st timeout','counted from the list it gets when no counts are passed');
});

test('play-by-play filters keep rows by kind, team, and search, on game 66',()=>{
 const g=games.find(x=>x.game==='66')!;
 assert.deepEqual(filterPbpRows(g.rows,{}),g.rows,'no choice keeps every row');
 const types=(rows:PbpRow[])=>new Set(rows.flatMap(r=>r.plays.map(p=>p.type)));
 const shots=filterPbpRows(g.rows,{show:'Shots'}),fouls=filterPbpRows(g.rows,{show:'Fouls'}),tos=filterPbpRows(g.rows,{show:'Turnovers'});
 for(const [rows,allowed] of [[shots,['2FGM','2FGA','3FGM','3FGA','FTM','FTA','AG','FV','AS']],[fouls,['CM','OF','CMU_DI','CMU_FL','CMT1','CMT2','RV','B','C']],[tos,['TO','ST']]] as const){
  assert.ok(rows.length>0);
  for(const t of types(rows))assert.ok((allowed as readonly string[]).includes(t),`unexpected ${t}`);
 }
 assert.ok(types(shots).has('FTM')&&types(shots).has('FV'),'free throws and blocks are shots');
 assert.ok(types(fouls).has('C')||g.rows.every(r=>r.plays.every(p=>p.type!=='C')),'coach fouls are fouls');
 // The three kinds and every other row partition the game: no play lost, none twice.
 const picked=new Set([...shots,...fouls,...tos]);
 assert.equal(picked.size,shots.length+fouls.length+tos.length,'no row in two kinds');
 const rest=g.rows.filter(r=>!picked.has(r));
 assert.equal([...picked,...rest].flatMap(r=>r.plays).length,g.plays.length);
 assert.ok(rest.every(r=>!r.plays.some(p=>['2FGM','3FGM','FTM','CM','TO','ST'].includes(p.type))));
 assert.deepEqual(filterPbpRows(g.rows,{show:'Scoring'}),g.rows.filter(r=>r.level==='score'));
 // A team keeps its rows and the game events.
 const home=filterPbpRows(g.rows,{team:g.header.homeCode});
 assert.ok(home.every(r=>r.team===g.header.homeCode||r.team===''));
 assert.ok(home.some(r=>r.level==='game')&&home.some(r=>r.team===g.header.homeCode));
 assert.equal(home.length+filterPbpRows(g.rows,{team:g.header.awayCode}).length-g.rows.filter(r=>r.team==='').length,g.rows.length);
 // Search ignores case and reads the detail too.
 const lakic=filterPbpRows(g.rows,{search:'  lAkIc '});
 assert.ok(lakic.length>0&&lakic.every(r=>/lakic/i.test(text(r.parts))));
 const out=filterPbpRows(g.rows,{search:'Fouled Out'});
 assert.ok(out.length>0&&out.every(r=>r.detail.includes('fouled out')&&!/fouled out/i.test(text(r.parts))),'found by detail alone');
 assert.ok(filterPbpRows(g.rows,{search:'TIMEOUT'}).some(r=>r.plays[0].type==='TOUT'));
 // Choices combine.
 const both=filterPbpRows(g.rows,{show:'Scoring',team:g.header.homeCode,search:'three'});
 assert.ok(both.length>0&&both.every(r=>r.level==='score'&&r.team===g.header.homeCode&&/three/.test(text(r.parts))));
});

test('the latest play line reads the newest row with period, clock, team TV code, sentence, and detail',()=>{
 const g=games.find(x=>x.game==='87')!;
 const code=(c:string)=>tvCode(g.header,c);
 assert.equal(latestPlayText(g.plays,code),'Q4 · End of game','a game event has no clock or team');
 assert.equal(latestPlayText(g.plays.slice(0,40),code),'Q1 · 6:19 · BAR · J. Parra hits a three · assist K. Punter · 3 pts · 1/1 3PT · 1st assist');
 assert.equal(latestPlayText([],code),null,'nothing before the first play');
});
