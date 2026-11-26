import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {loadRecording} from '../backend/src/recordings.ts';
import {normalize} from '../backend/src/adapters.ts';
import {advancedStats,boxOrder,columnLeaders,minutesPlayed,sortKey,sortedBy,teamAhead,teamLine} from '../frontend/src/lib/boxstats.ts';
import type {Player,TeamBox} from '../shared/model.ts';
const p=(o:Partial<Player>={}):Player=>({id:'1',name:'A',number:'1',minutes:'25:00',starter:false,playing:false,points:0,rebounds:0,offRebounds:0,defRebounds:0,assists:0,steals:0,blocks:0,blocksAgainst:0,turnovers:0,foulsCommitted:0,foulsDrawn:0,pir:0,plusMinus:null,two:'0/0',three:'0/0',ft:'0/0',...o});

test('shooting, efficiency, and usage figures for one line',()=>{
 const player=p({two:'4/8',three:'2/5',ft:'3/4',points:17,assists:5,turnovers:2});
 const team=p({minutes:'200:00',two:'20/40',three:'10/30',ft:'15/20',turnovers:12});
 // USG% = 100 · (13 + 0.44·4 + 2) · (200/5) / (25 · (70 + 0.44·20 + 12)) = 29.53
 assert.deepEqual(advancedStats(player,team),{fg:'6/13',fgPct:'46.2',efgPct:'53.8',tsPct:'57.6',usgPct:'29.5',astTo:'2.5'});
});

test('figures with nothing to divide by show a dash',()=>{
 const team=p({minutes:'200:00',two:'20/40',turnovers:12});
 assert.deepEqual(advancedStats(p({assists:3}),team),{fg:'0/0',fgPct:'-',efgPct:'-',tsPct:'-',usgPct:'0.0',astTo:'-'});
 assert.equal(advancedStats(p({minutes:'DNP'}),team).usgPct,'-','did not play');
 assert.equal(advancedStats(p({minutes:'00:00'}),team).usgPct,'-','no minutes');
 assert.equal(advancedStats(p({ft:'2/2',points:2}),team).tsPct,'113.6','free throws only');
 assert.equal(advancedStats(team).usgPct,'-','totals row');
});

test('minutes come from the feed\'s mm:ss text',()=>{
 assert.equal(minutesPlayed('18:30'),18.5);
 assert.equal(minutesPlayed('200:00'),200);
 for(const m of ['DNP','—','-',''])assert.equal(minutesPlayed(m),0);
});

test('the box score adapter keeps offensive and defensive rebounds, blocks against, and fouls',()=>{
 const recording=loadRecording(fileURLToPath(new URL('../backend/data/E2026-66.json.gz',import.meta.url)));
 const last=recording.events.filter(e=>e.endpoint==='boxscore'&&e.data).at(-1)!;
 const box=normalize('boxscore',last.data) as TeamBox[];
 for(const team of box)for(const line of [...team.players,team.totals]){
  assert.equal(line.offRebounds+line.defRebounds,line.rebounds,line.name);
  for(const k of ['blocksAgainst','foulsCommitted','foulsDrawn'] as const)assert.equal(typeof line[k],'number');
 }
 assert.ok(box.some(t=>t.totals.foulsCommitted>0&&t.totals.foulsDrawn>0&&t.totals.offRebounds>0));
});
test('the dashboard team line reads whole-number shooting, rebounds, and turnovers from the totals row',()=>{
 assert.deepEqual(teamLine(p({two:'20/40',three:'10/30',rebounds:31,assists:18,steals:7,blocks:3,turnovers:12})),
  [{label:'FG',value:'43%'},{label:'3P',value:'33%'},{label:'REB',value:'31'},{label:'AST',value:'18'},{label:'STL',value:'7'},{label:'BLK',value:'3'},{label:'TO',value:'12'}]);
 assert.deepEqual(teamLine(p()).map(x=>x.value),['-','-','0','0','0','0','0'],'no attempts yet');
 assert.deepEqual(teamLine(undefined).map(x=>x.value),['-','-','-','-','-','-','-'],'no box score yet');
});
test('column leaders: the highest value above zero, ties shared, none when everyone is at zero',()=>{
 const players=[p({id:'1',points:26,rebounds:4,pir:28}),p({id:'2',points:16,rebounds:8,pir:14}),p({id:'3',points:8,rebounds:8,pir:-2})];
 assert.deepEqual(columnLeaders(players),{points:26,rebounds:8,pir:28});
 assert.deepEqual(columnLeaders([p({pir:-1})]),{},'a negative PIR leads nothing');
 assert.deepEqual(columnLeaders([]),{});
});
test('the starters first, then the bench, each in the feed order, then who did not play',()=>{
 const order=boxOrder([p({id:'a'}),p({id:'b',minutes:'DNP'}),p({id:'c',minutes:'00:00',starter:true}),p({id:'d',minutes:'DNP'}),p({id:'e'}),p({id:'f',starter:true})]);
 assert.deepEqual(order.map(x=>x.id),['c','f','a','e','b','d']);
});
test('sort keys: counts, made/attempted by made then attempted, minutes, numbers as text, then dashes and blanks',()=>{
 assert.deepEqual([12,'5/9','5/10','4/12','36:42','9:05','54.0','-3','-','—',''].map(sortKey),[12,5009,5010,4012,2202,545,54,-3,-Infinity,-Infinity,-Infinity]);
});
test('sorted by a column: highest first, ties in box order, who did not play last',()=>{
 const players=[p({id:'a',points:8}),p({id:'b',points:26,starter:true}),p({id:'x',minutes:'DNP'}),p({id:'c',points:8,starter:true}),p({id:'d',points:13})];
 assert.deepEqual(sortedBy(players,x=>x.points).map(x=>x.id),['b','d','c','a','x'],'the tied 8s keep the starter first');
 assert.deepEqual(sortedBy(players,x=>x.plusMinus??'-').map(x=>x.id),['b','c','a','d','x'],'all dashes keep box order');
});

test('the team ahead on a totals stat: more is better, fewer turnovers are better, ties and dashes have no leader',()=>{
 assert.equal(teamAhead('FG','54%','41%'),0);
 assert.equal(teamAhead('3P','26%','33%'),1);
 assert.equal(teamAhead('REB','29','29'),null);
 assert.equal(teamAhead('TO','13','14'),0,'fewer turnovers');
 assert.equal(teamAhead('TO','15','12'),1);
 assert.equal(teamAhead('3P','—','0%'),null);
 assert.equal(teamAhead('3P','-','0%'),null,'a plain dash is no value');
});
