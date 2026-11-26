import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {PENALTY_FOULS,periodColumns,periodFouls,periodNumber,periodPlayed,timeoutLimit,timeoutsLeft,timeoutsTaken,foulIncidents} from '../frontend/src/lib/quarters.ts';
import {loadRecordings} from '../backend/src/recordings.ts';
import {GameStore} from '../backend/src/state.ts';
import type {Play,TeamBox} from '../shared/model.ts';
import {playerName} from '../frontend/src/lib/events.ts';
const box=(quarters:Record<string,number>)=>({name:'T',players:[],totals:{} as never,quarters}) as TeamBox;

test('period columns come in game order with short labels',()=>{
 assert.deepEqual(periodColumns([box({Quarter2:20,Quarter1:18,Extra1:5,Quarter4:0,Quarter3:9})]).map(c=>c.label),['Q1','Q2','Q3','Q4','OT1']);
 assert.deepEqual(periodColumns([box({Quarter1:2}),box({Quarter1:3,Quarter2:1})]).map(c=>c.label),['Q1','Q2','Q3','Q4']);
});
test('regulation periods always show',()=>{
 assert.deepEqual(periodColumns(undefined).map(c=>c.label),['Q1','Q2','Q3','Q4']);
});
test('period numbers read from the header label',()=>{
 assert.deepEqual(['Q1','Q4','OT1','OT2','','Q'].map(periodNumber),[1,4,5,6,0,0]);
 assert.equal(periodNumber(undefined),0);
});
test('a period is played when current, earlier, or scored in',()=>{
 const b=[box({Quarter1:2,Quarter2:0,Quarter3:0,Quarter4:0})];
 assert.equal(periodPlayed(b,'Quarter1',1,1),true);
 assert.equal(periodPlayed(b,'Quarter2',2,1),false);
 assert.equal(periodPlayed(b,'Quarter2',2,3),true,'a played scoreless period shows 0');
 assert.equal(periodPlayed([box({Quarter4:9})],'Quarter4',4,0),true,'scored in');
 assert.equal(periodPlayed(b,'Quarter1',1,0),true);
});

const play=(type:string,team:string,period:string,clock='05:00'):Play=>({id:`${type}${team}${period}${clock}${Math.random()}`,order:0,period,clock,team,player:'',playerId:'',description:'',type,score:null});
test("each period's team fouls add up to Header's whole-game total in every recording",()=>{
 const {recordings}=loadRecordings(fileURLToPath(new URL('../backend/data/',import.meta.url)));
 assert.ok(recordings.length>=6);
 for(const r of recordings){
  const store=new GameStore(r.season,r.game,'playback');for(const e of r.events)store.apply(e);
  const {header,playbyplay}=store.state.data;
  const plays=playbyplay!.plays,codes:[string,string]=[header!.homeCode,header!.awayCode];
  // Q1, Q2, Q3, then Q4 with every overtime (OT1 reads the same block as Q4).
  const total=['Q1','Q2','Q3','Q4'].map(p=>periodFouls(plays,codes,p)).reduce((a,b)=>[a[0]+b[0],a[1]+b[1]]);
  assert.deepEqual(total,header!.fouls.map(f=>f??0),`game ${r.game}`);
 }
});
test('overtime fouls count with Q4; coach and bench technicals and challenges do not count; the penalty starts at 4',()=>{
 const plays=[play('CM','AAA','Q3'),play('CM','AAA','Q4'),play('OF','AAA','Q4'),play('CMT1','BBB','Q4'),play('CMU_DI','BBB','OT1'),play('CM','AAA','OT1'),
  play('C','BBB','OT1'),play('B','BBB','Q4'),play('CCH','AAA','Q4'),play('RV','BBB','Q4')];
 assert.deepEqual(periodFouls(plays,['AAA','BBB'],'OT1'),[3,2]);
 assert.deepEqual(periodFouls(plays,['AAA','BBB'],'Q4'),[3,2],'the same block from Q4');
 assert.deepEqual(periodFouls(plays,['AAA','BBB'],'Q3'),[1,0]);
 assert.deepEqual(periodFouls(plays,['AAA','BBB'],''),[0,0],'no period yet');
 assert.equal(PENALTY_FOULS,4);
});
test('timeouts left: 2 in the first half, 3 in the second with at most 2 in the last two minutes, 1 per overtime',()=>{
 assert.deepEqual(['','Q1','Q2','Q3','Q4','OT1','OT2'].map(timeoutLimit),[2,2,2,3,3,1,1]);
 const codes:[string,string]=['AAA','BBB'];
 assert.deepEqual(timeoutsLeft([],codes,'Q1','10:00'),[2,2]);
 assert.deepEqual(timeoutsLeft([play('TOUT','AAA','Q1'),play('TOUT_TV','','Q1'),play('TOUT','BBB','Q2')],codes,'Q2','01:00'),[1,1],'TV timeouts do not count');
 assert.deepEqual(timeoutsLeft([play('TOUT','AAA','Q1'),play('TOUT','AAA','Q2')],codes,'Q3','10:00'),[3,3],'unused first-half timeouts do not carry over');
 const second=[play('TOUT','AAA','Q3')];
 assert.deepEqual(timeoutsLeft(second,codes,'Q4','02:01'),[2,3]);
 assert.deepEqual(timeoutsLeft(second,codes,'Q4','02:00'),[2,2],'at most 2 in the last two minutes');
 assert.deepEqual(timeoutsLeft([...second,play('TOUT','AAA','Q4','01:30'),play('TOUT','BBB','Q4','01:50')],codes,'Q4','01:00'),[1,1]);
 assert.deepEqual(timeoutsLeft([play('TOUT','BBB','Q4','01:50'),play('TOUT','BBB','Q4','00:40')],codes,'Q4','00:30'),[2,0],'two in the last two minutes use them up');
 assert.deepEqual(timeoutsLeft([play('TOUT','AAA','Q4','01:00'),play('TOUT','AAA','OT1','03:00')],codes,'OT1','02:00'),[0,1]);
 assert.deepEqual(timeoutsLeft([play('TOUT','AAA','OT1','03:00')],codes,'OT2','05:00'),[1,1]);
});
test('timeouts taken per half, then per overtime once played',()=>{
 const codes:[string,string]=['AAA','BBB'];
 const rows=(plays:Play[])=>timeoutsTaken(plays,codes).map(b=>`${b.label} ${b.taken.join('-')}/${b.limit}`);
 assert.deepEqual(rows([]),['1st half 0-0/2','2nd half 0-0/3']);
 assert.deepEqual(rows([play('TOUT','AAA','Q1'),play('TOUT_TV','','Q2'),play('TOUT','BBB','Q2')]),['1st half 1-1/2','2nd half 0-0/3'],'TV timeouts do not count');
 assert.deepEqual(rows([play('TOUT','AAA','Q3'),play('TOUT','AAA','Q4')]),['1st half 0-0/2','2nd half 2-0/3']);
 assert.deepEqual(rows([play('TOUT','BBB','OT1')]),['1st half 0-0/2','2nd half 0-0/3','OT 0-1/1']);
 assert.deepEqual(rows([play('CM','AAA','OT1'),play('TOUT','AAA','OT2')]),['1st half 0-0/2','2nd half 0-0/3','OT1 0-0/1','OT2 1-0/1']);
});
test("timeouts taken add up to Header's whole-game count in every recording",()=>{
 const {recordings}=loadRecordings(fileURLToPath(new URL('../backend/data/',import.meta.url)));
 for(const r of recordings){
  const store=new GameStore(r.season,r.game,'playback');for(const e of r.events)store.apply(e);
  const {header,playbyplay}=store.state.data;
  const total=timeoutsTaken(playbyplay!.plays,[header!.homeCode,header!.awayCode]).reduce((a,b)=>[a[0]+b.taken[0],a[1]+b.taken[1]],[0,0]);
  assert.deepEqual(total,header!.timeouts,`game ${r.game}`);
 }
});
test('foul incidents: fifth fouls, ejections, and technical, unsportsmanlike, coach, and bench fouls',()=>{
 const codes:[string,string]=['AAA','BBB'];
 const by=(type:string,team:string,player:string,clock='05:00',description='')=>({...play(type,team,'Q2',clock),player,playerId:player,description});
 const text=(plays:Play[])=>foulIncidents(plays,codes).map(t=>t.map(x=>`${x.who} · ${x.what} · ${x.period} ${x.clock}`));
 const four=['09:00','08:00','07:00','06:00'].map(c=>by('CM','AAA','DOE, JOHN',c));
 assert.deepEqual(text(four),[[],[]],'four fouls is not out');
 assert.deepEqual(text([...four,by('OF','AAA','DOE, JOHN','04:00'),by('CM','AAA','DOE, JOHN','03:00')]),[['J. Doe · fouled out · Q2 04:00'],[]],'the fifth foul, once');
 assert.deepEqual(text([by('CMT1','BBB','ROE, AL','09:00'),by('CMT1','BBB','ROE, AL','08:00')]),[[],['A. Roe · technical · Q2 09:00','A. Roe · technical · Q2 08:00','A. Roe · ejected · Q2 08:00']]);
 assert.deepEqual(text([by('CMT1','BBB','ROE, AL','09:00'),by('CMU_DI','BBB','ROE, AL','08:00','Disruptive Foul (2)')]),[[],['A. Roe · technical · Q2 09:00','A. Roe · disruptive foul · Q2 08:00','A. Roe · ejected · Q2 08:00']],'technical plus unsportsmanlike');
 assert.deepEqual(text([by('CMD','AAA','DOE, JOHN')]),[['J. Doe · ejected · Q2 05:00'],[]],'a disqualifying foul');
 assert.deepEqual(text([by('CMU_FL','AAA','DOE, JOHN','05:00','Flagrant Foul (1)'),by('C','BBB',''),by('B','AAA','')]),[['J. Doe · flagrant foul · Q2 05:00','Bench · technical · Q2 05:00'],['Coach · technical · Q2 05:00']]);
 assert.deepEqual(text([...four,by('CMT1','AAA','DOE, JOHN','04:00')]),[['J. Doe · technical · Q2 04:00','J. Doe · fouled out · Q2 04:00'],[]],'a technical is a fifth foul too');
});
// The box score's foul count leaves technicals out (game 89: Eugene Omoruyi has 4 there, but the feed numbers his
// fifth foul, after a technical, "Foul (5)"), so the feed's own numbering is the reference.
test("fouled-out players are the ones the feed numbers a fifth foul for, including every five-foul player in the box score",()=>{
 const {recordings}=loadRecordings(fileURLToPath(new URL('../backend/data/',import.meta.url)));
 for(const r of recordings){
  const store=new GameStore(r.season,r.game,'playback');for(const e of r.events)store.apply(e);
  const {header,playbyplay,boxscore}=store.state.data;
  const found=foulIncidents(playbyplay!.plays,[header!.homeCode,header!.awayCode]);
  const listed=found.map(t=>t.filter(x=>x.what==='fouled out'||x.what==='ejected').map(x=>x.who).sort());
  const codes=[header!.homeCode,header!.awayCode];
  const numbered=codes.map(code=>[...new Set(playbyplay!.plays.filter(p=>p.team===code&&(p.type==='OF'||p.type.startsWith('CM'))&&Number(/\((\d+)\)\s*$/.exec(p.description)?.[1])>=5).map(p=>playerName(p.player)))].sort());
  assert.deepEqual(listed,numbered,`game ${r.game}: ${JSON.stringify(found)}`);
  const five=boxscore!.slice(0,2).map(t=>t.players.filter(p=>p.foulsCommitted>=5).map(p=>playerName(p.name)));
  five.forEach((names,i)=>names.forEach(n=>assert.ok(listed[i].includes(n),`game ${r.game}: ${n}`)));
  // Each fouled-out or ejected player's id is a box score player of that team.
  found.forEach((t,i)=>t.filter(x=>x.what==='fouled out'||x.what==='ejected').forEach(x=>assert.ok(boxscore![i].players.some(p=>p.id===x.playerId),`game ${r.game}: ${x.who} by id`)));
 }
});
