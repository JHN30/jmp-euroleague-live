import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {loadRecording} from '../backend/src/recordings.ts';
import {GameStore} from '../backend/src/state.ts';
import {topPerformers} from '../frontend/src/lib/performers.ts';
import type {Player,TeamBox} from '../shared/model.ts';
const p=(name:string,o:Partial<Player>={}):Player=>({id:name,name,number:'1',minutes:'10:00',starter:false,playing:false,points:0,rebounds:0,offRebounds:0,defRebounds:0,assists:0,steals:0,blocks:0,blocksAgainst:0,turnovers:0,foulsCommitted:0,foulsDrawn:0,pir:0,plusMinus:null,two:'0/0',three:'0/0',ft:'0/0',...o});
const team=(players:Player[],totals:Partial<Player>={}):TeamBox=>({name:'T',players,totals:p('Team total',totals),quarters:{}});

test('categories come in a fixed order',()=>{
 assert.deepEqual(topPerformers(undefined).map(c=>c.label),['Points','Rebounds','Assists','Steals','Blocks','PIR']);
});
test('one leader per team, and ties keep every tied player in box-score order',()=>{
 const r=topPerformers([team([p('A',{points:10}),p('B',{points:12}),p('C',{points:12})]),team([p('D',{points:7})])]);
 assert.equal(r[0].teams[0]!.value,12);assert.deepEqual(r[0].teams[0]!.players.map(x=>x.name),['B','C']);
 assert.deepEqual(r[0].teams[1]!.players.map(x=>x.name),['D']);
});
test('a zero maximum has no leader, except PIR where zero and negative values are kept',()=>{
 const r=topPerformers([team([p('A',{pir:-2}),p('B',{pir:-5})]),team([p('C')])]);
 assert.equal(r[3].teams[0],null);assert.equal(r[0].teams[1],null);
 assert.equal(r[5].teams[0]!.value,-2);assert.equal(r[5].teams[1]!.value,0);
});
test('team totals are never candidates',()=>{
 const r=topPerformers([team([p('A',{rebounds:3})],{rebounds:40}),team([p('B',{rebounds:1})])]);
 assert.equal(r[1].teams[0]!.value,3);
});
test('missing box score or players does not throw',()=>{
 for(const box of [undefined,[],[team([])]])for(const c of topPerformers(box as TeamBox[]|undefined))assert.deepEqual(c.teams,[null,null]);
});
test('the recorded game leaders equal the maximum of the final box score',()=>{
 const recording=loadRecording(fileURLToPath(new URL('../backend/data/E2026-66.json.gz',import.meta.url)));
 const store=new GameStore(recording.season,recording.game,'playback');for(const e of recording.events)store.apply(e);
 const box=store.state.data.boxscore!;
 const r=topPerformers(box);
 const keys=['points','rebounds','assists','steals','blocks','pir'] as const;
 keys.forEach((k,i)=>[0,1].forEach(t=>{
  const max=Math.max(...box[t].players.map(x=>x[k]));
  const l=r[i].teams[t];
  if(l)assert.equal(l.value,max,`${k} team ${t}`);else assert.ok(max<=0&&k!=='pir');
  if(l)assert.ok(l.players.every(x=>x[k]===max));
 }));
 assert.ok(r[0].teams[0]!.value>0);
});
