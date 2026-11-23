import {test} from 'node:test';
import assert from 'node:assert/strict';
import {playsBehind,shotsBehind,lagNotes} from '../frontend/src/lib/lag.ts';
import type {Header,Play,Shot,TeamBox} from '../shared/model.ts';
const header=(h:number,a:number)=>({score:[h,a],period:'Q1'}) as unknown as Header;
const basket=(team:string,type:string,score:[number,number]|null=null):Play=>({id:Math.random().toString(),order:1,period:'Q1',clock:'08:00',team,player:'',playerId:'',description:'',type,score});
const pbp=(...plays:Play[])=>({plays,actualPeriod:1,ended:false});
const team=(two:string,three:string,points=0)=>({name:'',players:[],totals:{points,two,three},quarters:{}}) as unknown as TeamBox;
const shot=(team:string,action:string):Shot=>({id:Math.random().toString(),team,player:'',action,x:0,y:0,minute:1,clock:'',points:0});

test('key plays are behind when play-by-play has logged fewer points than the score for that team',()=>{
 const plays=[basket('RED','3FGM'),basket('RED','2FGM'),basket('PRS','FTM'),basket('PRS','2FGA'),basket('RED','AS')];
 assert.equal(playsBehind({header:header(5,1),playbyplay:pbp(...plays)},'RED',0),false,'level: 3 + 2');
 assert.equal(playsBehind({header:header(5,1),playbyplay:pbp(...plays)},'PRS',1),false,'level: one free throw, misses and assists count nothing');
 const ahead={header:header(7,1),playbyplay:pbp(...plays)};
 assert.equal(playsBehind(ahead,'RED',0),true,'home basket missing');
 assert.equal(playsBehind(ahead,'PRS',1),false,'away is level');
 assert.equal(playsBehind({header:header(5,1),playbyplay:pbp(basket('RED','3FGM'),basket('RED','2FGM'),basket('PRS','FTM'))},'RED',0),false,'baskets without score fields still count');
 assert.equal(playsBehind({header:header(0,0),playbyplay:pbp()},'RED',0),false,'nothing scored');
 assert.equal(playsBehind({header:header(2,0),playbyplay:pbp()},'RED',0),true,'no plays at 2:0');
 assert.equal(playsBehind({},'RED',0),false,'no data');
});

test('shooting is behind when the shot feed has fewer field-goal attempts than the box score',()=>{
 const box=[team('2/4','1/2'),team('1/3','0/1')];
 const shots=(n:number,code='RED')=>Array.from({length:n},(_,k)=>shot(code,k%2?'2FGA':'2FGM'));
 assert.equal(shotsBehind({boxscore:box,points:shots(6)},'RED',0),false,'level: 4 + 2 attempts');
 assert.equal(shotsBehind({boxscore:box,points:shots(5)},'RED',0),true,'one attempt missing');
 assert.equal(shotsBehind({boxscore:box,points:shots(7)},'RED',0),false,'shot feed ahead is not marked');
 assert.equal(shotsBehind({boxscore:box,points:[...shots(6),shot('RED','FTM'),...shots(3,'PRS')]},'RED',0),false,'free throws and other teams are ignored');
 assert.equal(shotsBehind({boxscore:box,points:shots(3,'PRS')},'PRS',1),true,'away: 3 of 4 attempts');
 assert.equal(shotsBehind({points:shots(1)},'RED',0),false,'no box score');
});


test('one lag summary names every affected team and feed and clears when caught up',()=>{
 const h={...header(2,2),homeCode:'RED',awayCode:'PRS',tvCodes:['PAR','CZV'] as [string,string]};
 const data={header:h,boxscore:[team('1/1','0/0',2),team('1/1','0/0',2)],playbyplay:pbp(),points:[] as Shot[]};
 assert.equal(lagNotes(data).length,4);
 assert.ok(lagNotes(data).every(note=>/PAR|CZV/.test(note)));
 data.playbyplay=pbp(basket('RED','2FGM'),basket('PRS','2FGM'));
 assert.equal(lagNotes(data).length,2);
 data.points=[shot('RED','2FGM'),shot('PRS','2FGM')];
 assert.deepEqual(lagNotes(data),[]);
 assert.deepEqual(lagNotes({}),[]);
});
