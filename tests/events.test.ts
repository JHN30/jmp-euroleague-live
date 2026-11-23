import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {loadRecording} from '../backend/src/recordings.ts';
import {GameStore} from '../backend/src/state.ts';
import {describe,eventRows,gameCounts,knownCode,ordinal,playerName} from '../frontend/src/lib/events.ts';
import type {Play} from '../shared/model.ts';
let n=0;
const play=(type:string,description:string,o:Partial<Play>={}):Play=>({id:`Q2:${++n}`,order:n,period:'Q2',clock:'08:29',team:'BES',player:'NOWELL, JAYLEN',playerId:'',description,type,score:null,...o});
test('every code in the data inventory has its title',()=>{
 const titles:Record<string,string>={'2FGM':'Two-pointer made','2FGA':'Two-pointer missed','3FGM':'Three-pointer made','3FGA':'Three-pointer missed',FTM:'Free throw made',FTA:'Free throw missed',
  D:'Defensive rebound',O:'Offensive rebound',AS:'Assist',ST:'Steal',TO:'Turnover',FV:'Block',AG:'Shot blocked',CM:'Foul',RV:'Foul drawn',OF:'Offensive foul',
  CMT1:'Technical foul',CMT2:'Second technical foul',B:'Bench technical',C:'Coach technical',CMU_DI:'Disruptive foul',CMU_FL:'Flagrant foul',
  IN:'Substitution',OUT:'Substitution',TOUT:'Timeout',TOUT_TV:'TV timeout',CCH:"Coach's challenge",JB:'Jump ball',BP:'Start of Q2',EP:'End of Q2',EG:'End of game'};
 assert.equal(Object.keys(titles).length,31);
 for(const [code,title] of Object.entries(titles))assert.equal(describe(play(code,'x (1)')).title,title,code);
});
test('shot and event counters read plainly',()=>{
 assert.deepEqual(describe(play('2FGA','Missed Two Pointer (1/3 -  4 pt)')),{title:'Two-pointer missed',detail:'J. Nowell · 1/3 2PT · 4 pts'});
 assert.equal(describe(play('3FGM','Three Pointer (1/1 -  3 pt)')).detail,'J. Nowell · 1/1 3PT · 3 pts');
 assert.equal(describe(play('FTM','Free Throw In (2/2 -  7 pt)')).detail,'J. Nowell · 2/2 FT · 7 pts');
 assert.equal(describe(play('CM','Foul (2)')).detail,'J. Nowell · 2nd');
 assert.deepEqual([1,2,3,4,11,12,13,21,22,23,101,111].map(ordinal),['1st','2nd','3rd','4th','11th','12th','13th','21st','22nd','23rd','101st','111th']);
 assert.equal(describe(play('D','Def Rebound (1)',{player:''})).detail,'(team) · 1st');
 assert.deepEqual(describe(play('TOUT','Time Out (2)',{player:''})),{title:'Timeout',detail:'2nd'});
 assert.deepEqual(describe(play('TOUT_TV','TV Time Out (3)',{player:'',team:''})),{title:'TV timeout',detail:''});
 assert.deepEqual(describe(play('EG','End Game',{player:'',team:'',clock:''})),{title:'End of game',detail:''});
});
test('unknown codes keep the recorded text and show the code',()=>{
 assert.deepEqual(describe(play('XYZ','Something New (1)')),{title:'Something New (1)',detail:'code XYZ'});
 assert.equal(knownCode('XYZ'),false);
});
test('names read as initial and surname',()=>{
 assert.equal(playerName('SATORANSKY, TOMAS'),'T. Satoransky');
 assert.equal(playerName("O'NEAL, SHAQUILLE"),"S. O'Neal");
 assert.equal(playerName('SMITH-JONES, ANNA MARIA'),'A. Smith-Jones');
 assert.equal(playerName('DE COLO, NANDO'),'N. De Colo');
 assert.equal(playerName('UGURLU, BERK  '),'B. Ugurlu');
 assert.equal(playerName('MAGIC'),'Magic');
 assert.equal(playerName('  '),'');
});
test('substitutions group by team, period, and clock',()=>{
 const one=eventRows([play('OUT','Out',{player:'UGURLU, BERK'}),play('IN','In',{player:'DOTSON, DEVON'})]);
 assert.equal(one.length,1);assert.deepEqual([one[0].title,one[0].detail],['Substitution','D. Dotson in for B. Ugurlu']);
 const three=eventRows(['IN:DOTSON, DEVON','OUT:UGURLU, BERK','OUT:MORGAN, CONOR','IN:OMORUYI, EUGENE','IN:BROWN, ANTHONY','OUT:KORKMAZ, FURKAN'].map(s=>{const [t,p]=s.split(':');return play(t,t==='IN'?'In':'Out',{player:p});}));
 assert.equal(three.length,1);assert.equal(three[0].detail,'In: D. Dotson, E. Omoruyi, A. Brown · Out: B. Ugurlu, C. Morgan, F. Korkmaz');
 assert.equal(three[0].id,three[0].plays[0].id);assert.equal(three[0].plays.length,6);
 const split=eventRows([play('OUT','Out'),play('IN','In',{team:'HTA'}),play('IN','In',{team:'HTA',clock:'08:00'}),play('OUT','Out',{team:'HTA',clock:'08:00',period:'Q3'})]);
 assert.equal(split.length,4,'different team, clock, or period are separate substitutions');
 const interrupted=eventRows([play('OUT','Out'),play('D','Def Rebound (1)'),play('IN','In')]);
 assert.equal(interrupted.length,3);
});
test('every play of the bundled game reads with a known title',()=>{
 const recording=loadRecording(fileURLToPath(new URL('../backend/data/E2026-66.json.gz',import.meta.url)));
 const store=new GameStore(recording.season,recording.game,'playback');for(const e of recording.events)store.apply(e);
 const plays=store.state.data.playbyplay!.plays;
 assert.ok(plays.length>500);
 assert.deepEqual(plays.filter(p=>!knownCode(p.type)).map(p=>p.type),[]);
 const rows=eventRows(plays);
 assert.ok(rows.some(r=>r.title==='Substitution'&&r.plays.length>2));
 assert.ok(rows.every(r=>r.title&&!r.title.startsWith('code ')));
 assert.equal(rows.filter(r=>r.title==='Substitution').reduce((a,r)=>a+r.plays.length,0),plays.filter(p=>p.type==='IN'||p.type==='OUT').length);
});

test('timeouts and challenges read the team\'s game total, not the feed\'s per-period or game-wide counter',()=>{
 const dir=fileURLToPath(new URL('../backend/data/',import.meta.url));
 for(const game of ['66','86','87','88','89','90']){
  const r=loadRecording(`${dir}E2026-${game}.json.gz`);
  const store=new GameStore(r.season,r.game,'playback');for(const e of r.events)store.apply(e);
  const plays=store.state.data.playbyplay!.plays,h=store.state.data.header!;
  const counts=gameCounts(plays);
  // Each team's last timeout reads Header's total for that team.
  [h.homeCode,h.awayCode].forEach((code,side)=>{
   const last=plays.filter(p=>p.type==='TOUT'&&p.team===code).at(-1);
   if(last)assert.equal(describe(last,counts).detail,ordinal(h.timeouts[side]),`game ${game} ${code}`);
  });
  if(game==='66'){
   const ot=plays.find(p=>p.type==='TOUT'&&p.period==='OT1')!;
   assert.deepEqual([ot.team,describe(ot).detail,describe(ot,counts).detail],['RED','1st','3rd']);
  }
  if(game==='89'){
   const second=plays.filter(p=>p.type==='CCH'&&p.team==='BES')[1]!;
   assert.deepEqual([describe(second).detail,describe(second,counts).detail],['3rd','2nd']);
  }
 }
 // A play without a team keeps the feed's counter.
 assert.equal(describe(play('TOUT','Time Out (2)',{team:''}),gameCounts([])).detail,'2nd');
});
