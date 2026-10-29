import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {loadRecording} from '../server/recordings.ts';
import {normalize} from '../server/adapters.ts';
import {gameSpan} from '../src/lib/flow.ts';
import {rotations} from '../src/lib/rotations.ts';
import type {Header,Play,Player,TeamBox} from '../shared/model.ts';
const dir=fileURLToPath(new URL('../data/',import.meta.url));
const games=readdirSync(dir).filter(f=>f.endsWith('.json.gz')).map(f=>{
 const r=loadRecording(dir+f);
 const last=(ep:string)=>normalize(ep as never,r.events.filter(e=>e.endpoint===ep&&e.data).at(-1)!.data);
 const header=last('header') as Header;
 return {game:r.game,box:last('boxscore') as TeamBox[],plays:(last('playbyplay') as {plays:Play[]}).plays,codes:[header.homeCode,header.awayCode] as [string,string]};
});

test('rebuilt minutes match the box score for every player but one feed glitch, across all recorded games',()=>{
 assert.ok(games.length>=8);
 const differ:string[]=[];
 for(const g of games)for(const t of rotations(g.box,g.plays,g.codes,true))for(const p of t.players)if(!p.matches)differ.push(`${g.game} ${p.player.name} ${p.seconds-p.boxSeconds}`);
 // Game 56: an OUT numbered before the IN it closes leaves Faye 2:48 over the box score.
 assert.deepEqual(differ,['56 FAYE, MOUHAMED 168']);
 const paris=rotations(games.find(g=>g.game==='56')!.box,games.find(g=>g.game==='56')!.plays,games.find(g=>g.game==='56')!.codes,true);
 assert.deepEqual(paris.map(t=>t.differ).sort(),[0,1]);
});

test('players are matched by ID, so a name spelled differently in play-by-play still matches',()=>{
 const g=games.find(x=>x.game==='61')!;
 const alston=rotations(g.box,g.plays,g.codes,true)[1].players.find(p=>p.player.name.startsWith('ALSTON'))!;
 assert.ok(g.plays.some(p=>p.player==='ALSTON JR. , DERRICK'),'play-by-play spells it differently');
 assert.equal(alston.player.name,'ALSTON JR., DERRICK');
 assert.equal(alston.seconds,22*60+10);
 assert.ok(alston.matches);
});

test('lineups: every second of a clean game belongs to a five-man unit, and the top five come first',()=>{
 for(const g of games.filter(x=>x.game!=='56')){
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

test('players are sorted by minutes with DNP last; stints carry points; baskets and fouls are marked',()=>{
 const g=games.find(x=>x.game==='61')!;
 const [home]=rotations(g.box,g.plays,g.codes,true);
 assert.equal(home.players[0].player.name,'LEDAY, ZACH');
 assert.equal(home.players[0].seconds,29*60+33);
 assert.ok(home.players.every((p,i)=>i===0||p.dnp||p.seconds<=home.players[i-1].seconds));
 const scorer=home.players[0];
 const basketPoints=scorer.marks.reduce((s,m)=>s+(m.kind==='basket'?m.points:0),0);
 assert.equal(basketPoints,scorer.player.points);
 assert.equal(scorer.stints.reduce((s,x)=>s+x.points,0),scorer.player.points,'points by stint add up');
 assert.ok(scorer.stints.every(s=>/^(Q[1-4]|OT\d) \d\d:\d\d$/.test(s.from)&&/^(Q[1-4]|OT\d) \d\d:\d\d$/.test(s.to)));
 const fouls=home.players.flatMap(p=>p.marks.filter(m=>m.kind==='foul'));
 assert.ok(fouls.length>0&&fouls.every(m=>m.kind==='foul'&&m.count>=1&&m.count<=5));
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
  play('2FGM','07:00','F'),
 ];
 const [t]=rotations(box,plays,['AAA','BBB'],false);
 const a=t.players.find(p=>p.player.id==='A')!,f=t.players.find(p=>p.player.id==='F')!;
 assert.deepEqual(a.stints.map(s=>[s.start,s.end,s.from,s.to,s.open]),[[0,120,'Q1 10:00','Q1 08:00',false]]);
 assert.deepEqual(f.stints.map(s=>[s.start,s.end,s.to,s.points,s.open]),[[120,180,'Q1 07:00',2,true]]);
 assert.ok(f.onCourt&&!a.onCourt);
 assert.deepEqual(a.marks,[{seconds:60,at:'Q1 09:00',kind:'foul',count:5}]);
 assert.equal(t.differ,0,'box minutes trail play-by-play while live');
 assert.deepEqual(t.lineups.map(l=>[l.ids.join(''),l.seconds]),[['ABCDE',120],['BCDEF',60]]);
 assert.deepEqual(rotations(undefined,plays,['AAA','BBB'],false),[]);
});
