import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {loadRecording} from '../backend/src/recordings.ts';
import {normalize} from '../backend/src/adapters.ts';
import {gameSpan} from '../frontend/src/lib/flow.ts';
import {rotations} from '../frontend/src/lib/rotations.ts';
import type {Header,Play,Player,TeamBox} from '../shared/model.ts';
const dir=fileURLToPath(new URL('../backend/data/',import.meta.url));
const games=readdirSync(dir).filter(f=>f.endsWith('.json.gz')).map(f=>{
 const r=loadRecording(dir+f);
 const last=(ep:string)=>normalize(ep as never,r.events.filter(e=>e.endpoint===ep&&e.data).at(-1)!.data);
 const header=last('header') as Header;
 return {game:r.game,box:last('boxscore') as TeamBox[],plays:(last('playbyplay') as {plays:Play[]}).plays,codes:[header.homeCode,header.awayCode] as [string,string]};
});

test('rebuilt minutes match the box score for every player, across all recorded games',()=>{
 assert.ok(games.length>=6);
 const differ:string[]=[];
 for(const g of games)for(const t of rotations(g.box,g.plays,g.codes,true))for(const p of t.players)if(!p.matches)differ.push(`${g.game} ${p.player.name} ${p.seconds-p.boxSeconds}`);
 assert.deepEqual(differ,[]);
 for(const g of games)assert.deepEqual(rotations(g.box,g.plays,g.codes,true).map(t=>t.differ),[0,0],`game ${g.game}`);
});

test('players are matched by ID, so a name spelled differently in play-by-play still matches',()=>{
 const g=games.find(x=>x.game==='89')!;
 const alston=rotations(g.box,g.plays,g.codes,true)[0].players.find(p=>p.player.name.startsWith('ALSTON'))!;
 assert.ok(g.plays.some(p=>p.player==='ALSTON JR. , DERRICK'),'play-by-play spells it differently');
 assert.equal(alston.player.name,'ALSTON JR., DERRICK');
 assert.equal(alston.seconds,25*60);
 assert.ok(alston.matches);
});

test('lineups: every second of a clean game belongs to a five-man unit, and the top five come first',()=>{
 for(const g of games){
  const end=gameSpan(g.plays,true).end;
  for(const t of rotations(g.box,g.plays,g.codes,true)){
   assert.ok(t.lineups.length>0&&t.lineups.length<=5,`game ${g.game}`);
   assert.ok(t.lineups.every(l=>l.ids.length===5&&l.names.length===5));
   assert.ok(t.lineups.every((l,i)=>i===0||l.seconds<=t.lineups[i-1].seconds));
   // The five rebuilt minutes add up to five times the game.
   assert.equal(t.players.reduce((s,p)=>s+p.seconds,0),5*end,`game ${g.game} team minutes`);
  }
 }
});

test('players are starters then bench by minutes with DNP last; stints carry points; baskets and fouls are marked',()=>{
 const g=games.find(x=>x.game==='66')!;
 const [home]=rotations(g.box,g.plays,g.codes,true);
 assert.deepEqual(home.players.map(p=>p.player.name.split(',')[0]),['JONES','THOMPSON','PAJOLA','TANASKOVIC','LAUVERGNE','HAYES','VILDOZA','STEVENS','LAKIC','ALLMAN','NAKIC','SY']);
 assert.equal(home.players[0].seconds,36*60+42);
 assert.ok(home.players.every((p,i)=>i===0||p.dnp||p.player.starter!==home.players[i-1].player.starter||p.seconds<=home.players[i-1].seconds));
 for(const g2 of games)for(const t of rotations(g2.box,g2.plays,g2.codes,true)){
  const order=t.players.map(p=>p.dnp?2:p.player.starter?0:1);
  assert.deepEqual(order,[...order].sort(),`game ${g2.game} starters, bench, DNP`);
 }
 const scorer=home.players[0];
 const basketPoints=scorer.marks.reduce((s,m)=>s+(m.kind==='basket'?m.points:0),0);
 assert.equal(basketPoints,scorer.player.points);
 assert.equal(scorer.stints.reduce((s,x)=>s+x.points,0),scorer.player.points,'points by stint add up');
 assert.ok(scorer.stints.every(s=>/^(Q[1-4]|OT\d) \d\d:\d\d$/.test(s.from)&&/^(Q[1-4]|OT\d) \d\d:\d\d$/.test(s.to)));
 const fouls=home.players.flatMap(p=>p.marks.filter(m=>m.kind==='foul'));
 assert.ok(fouls.length>0&&fouls.every(m=>m.kind==='foul'&&m.count>=1&&m.count<=5));
});

test('plus/minus: a player\x27s stints add up to the box score\x27s figure, and a team\x27s to five times its final margin',()=>{
 for(const g of games){
  const final=[...g.plays].reverse().find(p=>p.score)!.score!,margin=final[0]-final[1];
  rotations(g.box,g.plays,g.codes,true).forEach((t,side)=>{
   const sum=(p:typeof t.players[number])=>p.stints.reduce((s,x)=>s+x.plusMinus,0);
   for(const p of t.players)if(!p.dnp)assert.equal(sum(p),p.player.plusMinus,`game ${g.game} ${p.player.name}`);
   assert.equal(t.players.reduce((s,p)=>s+sum(p),0),5*(side?-margin:margin),`game ${g.game} team ${side}`);
  });
 }
 // Game 66: Partizan won by 3; its most-used five was outscored by 2 in its 6:42.
 const g=games.find(x=>x.game==='66')!,[home,away]=rotations(g.box,g.plays,g.codes,true);
 assert.deepEqual(home.players[0].stints.map(s=>s.plusMinus),[10,8,-2,-2]);
 assert.deepEqual(home.lineups.map(l=>l.plusMinus),[-2,-4,4,3,3]);
 assert.deepEqual(away.lineups.map(l=>l.plusMinus),[-9,4,-2,2,3]);
 // ...scoring 9 and conceding 11, in two stretches, named by surname.
 assert.deepEqual(home.lineups[0],{...home.lineups[0],names:['Pajola','Lakic','Vildoza','Hayes','Jones'],pointsFor:9,pointsAgainst:11,spans:[[1605,1703],[2286,2590]]});
 assert.deepEqual(home.lineups[0].full,['A. Pajola','A. Lakic','L. Vildoza','K. Hayes','C. Jones']);
 // On/off: Carlik Jones +14 on court, Partizan -11 without him.
 assert.deepEqual(home.players.slice(0,2).map(p=>p.onOff),[25,17]);
 assert.equal(home.players.find(p=>p.dnp)!.onOff,null);
});

test('lineups: points for less against is the plus/minus, stretches add up to the time, and on/off follows the margins',()=>{
 for(const g of games){
  const final=[...g.plays].reverse().find(p=>p.score)!.score!;
  rotations(g.box,g.plays,g.codes,true).forEach((t,side)=>{
   const margin=(final[0]-final[1])*(side?-1:1);
   for(const l of t.lineups){
    assert.equal(l.pointsFor-l.pointsAgainst,l.plusMinus,`game ${g.game}`);
    assert.equal(l.spans.reduce((s,[a,b])=>s+b-a,0),l.seconds,`game ${g.game} spans`);
    assert.ok(l.spans.every(([a,b],i)=>b>a&&(i===0||a>l.spans[i-1][1])));
    assert.equal(new Set(l.names).size,5);
   }
   for(const p of t.players)if(!p.dnp){
    const on=p.stints.reduce((s,x)=>s+x.plusMinus,0);
    assert.equal(p.onOff,on-(margin-on),`game ${g.game} ${p.player.name}`);
   }
  });
 }
});

let n=0;
const play=(type:string,clock:string,playerId:string,o:Partial<Play>={}):Play=>({id:String(++n),order:n,period:'Q1',clock,team:'AAA',player:playerId,playerId,description:'',type,score:null,...o});
const player=(id:string,starter:boolean,o:Partial<Player>={}):Player=>({id,name:`${id}, X`,number:'1',minutes:'00:00',starter,playing:false,points:0,rebounds:0,offRebounds:0,defRebounds:0,assists:0,steals:0,blocks:0,blocksAgainst:0,turnovers:0,foulsCommitted:0,foulsDrawn:0,pir:0,plusMinus:null,two:'0/0',three:'0/0',ft:'0/0',...o});
const team=(players:Player[]):TeamBox=>({name:'T',players,totals:player('',false),quarters:{}});

test('live: open stints end at the latest play and count as on court; a fifth foul is marked; minutes are only checked at the end',()=>{
 const five=['A','B','C','D','E'].map(x=>player(x,true));
 const box=[team([...five,player('F',false)]),team([])];
 const plays=[
  play('CM','09:00','A',{description:'Foul (5)'}),
  play('OUT','08:00','A'),play('IN','08:00','F'),
  play('2FGM','07:00','F',{score:[2,0]}),
  play('3FGM','06:30','Z',{team:'BBB',score:[2,3]}),
 ];
 const [t]=rotations(box,plays,['AAA','BBB'],false);
 const a=t.players.find(p=>p.player.id==='A')!,f=t.players.find(p=>p.player.id==='F')!;
 assert.deepEqual(a.stints.map(s=>[s.start,s.end,s.from,s.to,s.open]),[[0,120,'Q1 10:00','Q1 08:00',false]]);
 assert.equal(a.stints[0].plusMinus,0,'no scoring while on court');
 // The open stint runs to the latest play, the other team's basket included: 2 scored, 3 conceded.
 assert.deepEqual(f.stints.map(s=>[s.start,s.end,s.to,s.points,s.plusMinus,s.open]),[[120,210,'Q1 06:30',2,-1,true]]);
 assert.ok(f.onCourt&&!a.onCourt);
 assert.deepEqual(a.marks,[{seconds:60,at:'Q1 09:00',kind:'foul',count:5}]);
 assert.equal(t.differ,0,'box minutes trail play-by-play while live');
 assert.deepEqual(t.lineups.map(l=>[l.ids.join(''),l.seconds,l.plusMinus,l.pointsFor,l.pointsAgainst,l.spans]),[['ABCDE',120,0,0,0,[[0,120]]],['BCDEF',90,-1,2,3,[[120,210]]]]);
 assert.deepEqual(t.players.map(p=>p.player.id),['B','C','D','E','A','F'],'starters first, then the bench');
 assert.deepEqual(rotations(undefined,plays,['AAA','BBB'],false),[]);
});
