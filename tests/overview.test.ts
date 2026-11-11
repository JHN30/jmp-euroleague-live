import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {loadRecording} from '../server/recordings.ts';
import {normalize} from '../server/adapters.ts';
import {teamStatGroups} from '../src/lib/boxstats.ts';
import {fullName} from '../src/lib/events.ts';
import {crowd,headerDate,readable} from '../src/lib/overview.ts';
import {periodColumns,periodRows,runningScores} from '../src/lib/quarters.ts';
import type {Header,Player,TeamBox} from '../shared/model.ts';
const p=(o:Partial<Player>={}):Player=>({id:'',name:'Team total',number:'',minutes:'200:00',starter:false,playing:false,points:0,rebounds:0,offRebounds:0,defRebounds:0,assists:0,steals:0,blocks:0,blocksAgainst:0,turnovers:0,foulsCommitted:0,foulsDrawn:0,pir:0,plusMinus:null,two:'0/0',three:'0/0',ft:'0/0',...o});
const team=(quarters:Record<string,number>,totals:Partial<Player>={}):TeamBox=>({name:'T',players:[],totals:p(totals),quarters});

test('Header keeps competition, coaches, referees, attendance once announced, fouls, and timeouts',()=>{
 const recording=loadRecording(fileURLToPath(new URL('../data/E2026-66.json.gz',import.meta.url)));
 const headers=recording.events.filter(e=>e.endpoint==='header'&&e.data).map(e=>normalize('header',e.data) as Header);
 const first=headers[0],last=headers.at(-1)!;
 assert.equal(first.attendance,null,'not announced before tip-off');
 assert.ok(last.attendance!>0,'announced by the end');
 assert.match(last.competition,/^EUROLEAGUE/);
 assert.ok(last.phase.length>0&&last.hour.length>0);
 assert.ok(last.coaches.every(c=>c.length>0));
 assert.equal(last.referees.length,3);
 assert.ok(last.fouls.every(f=>typeof f==='number'&&f>0));
 assert.ok(last.timeouts.every(t=>t>0));
});

test('empty feed values become null or are dropped',()=>{
 const h=normalize('header',{Live:false,TeamA:'A',TeamB:'B',ScoreA:'0',ScoreB:'0',Capacity:'0',FoultsA:'',FoultsB:'',TimeoutsA:'0',TimeoutsB:'0',Referee1:'X, Y',Referee2:'',Referee3:'  '}) as Header;
 assert.equal(h.attendance,null);
 assert.deepEqual(h.fouls,[null,null]);
 assert.deepEqual(h.timeouts,[0,0]);
 assert.deepEqual(h.referees,['X, Y']);
});

test('the running score adds up period by period, overtime included, and stops at an unplayed period',()=>{
 const box=[team({Quarter1:23,Quarter2:13,Quarter3:28,Quarter4:26,Extra1:9}),team({Quarter1:25,Quarter2:23,Quarter3:14,Quarter4:28,Extra1:4})];
 assert.deepEqual(runningScores(box,periodColumns(box).map(c=>c.key)),[[23,25],[36,48],[64,62],[90,90],[99,94]]);
 const early=[team({Quarter1:23,Quarter2:5}),team({Quarter1:25,Quarter2:7})];
 assert.deepEqual(runningScores(early,periodColumns(early).map(c=>c.key)),[[23,25],[28,32],null,null]);
});

test('team stats come in groups; percentages to one decimal with made/attempted, a dash for no attempts, team fouls only once reported',()=>{
 const box=[team({},{points:90,two:'23/46',three:'9/25',ft:'17/21',offRebounds:14,defRebounds:28,rebounds:42}),team({},{points:81,two:'20/40',three:'0/0',ft:'0/0'})];
 const groups=teamStatGroups(box,{fouls:[null,null]} as unknown as Header);
 assert.deepEqual(groups.map(g=>[g.title,g.rows.map(r=>r.label)]),[
  ['Shooting',['Points','Field goals %','Two-pointers %','Three-pointers %','Free throws %']],
  ['Rebounds',['Offensive','Defensive','Total']],
  ['Playmaking and defense',['Assists','Steals','Blocks','Turnovers']],
  ['Fouls and PIR',['PIR']],
 ]);
 const row=(label:string)=>groups.flatMap(g=>g.rows).find(r=>r.label===label);
 assert.deepEqual(row('Field goals %'),{label:'Field goals %',home:45.1,away:50,decimals:1,detail:['32/71','20/40']});
 assert.deepEqual(row('Three-pointers %'),{label:'Three-pointers %',home:36,away:null,decimals:1,detail:['9/25','0/0']});
 assert.deepEqual(row('Total'),{label:'Total',home:42,away:0});
 const fouled=teamStatGroups(box,{fouls:[26,null]} as unknown as Header).at(-1)!.rows;
 assert.deepEqual(fouled[0],{label:'Team fouls*',home:26,away:null});
 assert.deepEqual(teamStatGroups(undefined,undefined),[]);
});

test('period rows: points per period with the score after it, then the total',()=>{
 const box=[team({Quarter1:23,Quarter2:13,Quarter3:28,Quarter4:26,Extra1:9},{points:99}),team({Quarter1:25,Quarter2:23,Quarter3:14,Quarter4:28,Extra1:4},{points:94})];
 assert.deepEqual(periodRows(box).map(r=>[r.label,r.home,r.away,r.note]),[
  ['Q1',23,25,'23–25 after Q1'],['Q2',13,23,'36–48 after Q2'],['Q3',28,14,'64–62 after Q3'],['Q4',26,28,'90–90 after Q4'],['OT1',9,4,'99–94 after OT1'],['Total',99,94,undefined],
 ]);
 assert.deepEqual(periodRows([team({Quarter1:20}),team({Quarter1:18})])[1],{label:'Q2',home:null,away:null,note:undefined});
 assert.deepEqual(periodRows(undefined),[]);
});

test('feed capitals become readable names, dates, and crowd text',()=>{
 assert.equal(fullName('ITOUDIS, DIMITRIS'),'Dimitris Itoudis');
 assert.equal(fullName('MUMBRU, ALEX'),'Alex Mumbru');
 assert.equal(fullName('JUAN CARLOS'),'Juan Carlos');
 assert.equal(fullName(''),'');
 assert.equal(readable('EUROLEAGUE 2026-27'),'EuroLeague 2026-27');
 assert.equal(readable('REGULAR SEASON'),'Regular Season');
 assert.equal(readable('ARENA 8888 SOFIA'),'Arena 8888 Sofia');
 assert.equal(headerDate('14/10/2026'),'Wed 14 Oct 2026');
 assert.equal(headerDate('soon'),'soon');
 assert.deepEqual(crowd(432,12373),{text:'432 of 12,373',share:432/12373});
 assert.deepEqual(crowd(17015,undefined),{text:'17,015',share:null});
 assert.deepEqual(crowd(null,12373),{text:'Capacity 12,373 · attendance announced during the game',share:null});
 assert.deepEqual(crowd(null,undefined),{text:'Announced during the game',share:null});
 assert.equal(crowd(20000,18000).share,1,'never more than full');
});
