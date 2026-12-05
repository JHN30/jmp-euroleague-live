import {test} from 'node:test';
import assert from 'node:assert/strict';
import {gameTiles} from '../frontend/src/lib/strip.ts';
import type {GameListing,Header} from '../shared/model.ts';
const header=(o:Partial<Header>)=>({homeCode:'HTA',awayCode:'VIR',score:[15,17],period:'Q1',clock:'03:08',elapsed:'06:52',...o}) as Header;
const g=(game:string,o:Partial<GameListing>):GameListing=>({key:`E2026:${game}`,season:'E2026',game,mode:'live',phase:'waiting',...o});
const sched=(start:string,home?:string,away?:string)=>({start,opensAt:start,...(home?{home,away}:{})});

test('live games first, then upcoming by start time, then finished; the list order breaks ties',()=>{
 const tiles=gameTiles([
  g('48',{mode:'playback',phase:'final',header:header({})}),
  g('62',{schedule:sched('2026-10-22T18:05:00Z','TEL','MAD')}),
  g('64',{schedule:sched('2026-10-22T17:30:00Z','IST','BES')}),
  g('70',{}),
  g('61',{phase:'in-progress',header:header({})}),
  g('55',{mode:'playback',phase:'final',header:header({})}),
  g('66',{phase:'finalizing',header:header({})}),
 ]);
 assert.deepEqual(tiles.map(t=>t.key.slice(6)),['61','66','64','62','70','48','55']);
});

test('each state has its line and status, and only a live-mode game in play is live',()=>{
 const [live]=gameTiles([g('61',{phase:'in-progress',header:header({})})]);
 assert.deepEqual([live.title,live.score,live.start,live.status,live.live],['HTA – VIR',[15,17],null,'Q1 · 03:08',true]);
 const [half]=gameTiles([g('61',{phase:'in-progress',header:header({period:'',clock:'00:00',elapsed:'20:00'})})]);
 assert.equal(half.status,'Halftime');
 const [q3]=gameTiles([g('61',{phase:'in-progress',header:header({period:'',clock:'00:00',elapsed:'30:00'})})]);
 assert.equal(q3.status,'End of Q3');
 assert.equal(gameTiles([g('61',{phase:'finalizing',header:header({})})])[0].status,'Finalizing');
 const [fin]=gameTiles([g('61',{phase:'final',header:header({score:[90,81]})})]);
 assert.deepEqual([fin.score,fin.status,fin.live],[[90,81],'Final',false]);
 const [played]=gameTiles([g('48',{mode:'playback',phase:'in-progress',header:header({})})]);
 assert.equal(played.live,false,'a game in playback is not live');
 const [up]=gameTiles([g('62',{schedule:sched('2026-10-22T18:05:00Z','TEL','MAD')})]);
 assert.deepEqual([up.title,up.score,up.status,up.live],['TEL – MAD',null,'Scheduled',false]);
 assert.ok(up.start?.includes('22'),'the start time is shown');
});

test('team codes come from the Header, then the schedule, else the game number',()=>{
 assert.equal(gameTiles([g('62',{phase:'pregame',header:header({homeCode:'TEL',awayCode:'MAD'}),schedule:sched('2026-10-22T18:05:00Z','XXX','YYY')})])[0].title,'TEL – MAD');
 assert.equal(gameTiles([g('62',{schedule:sched('2026-10-22T18:05:00Z')})])[0].title,'Game 62');
 const [none]=gameTiles([g('70',{})]);
 assert.deepEqual([none.title,none.codes,none.start,none.status],['Game 70',null,null,'Upcoming']);
 assert.equal(gameTiles([g('70',{phase:'pregame'})])[0].status,'Pregame');
});

test('a game waiting for a slot and a stopped game say so, keep their place, and a stopped game is not live',()=>{
 const tiles=gameTiles([
  g('61',{phase:'in-progress',header:header({}),collection:'expired'}),
  g('62',{schedule:sched('2026-10-22T18:05:00Z','TEL','MAD'),collection:'excluded'}),
  g('63',{phase:'in-progress',header:header({}),collection:'collecting'}),
 ]);
 assert.deepEqual(tiles.map(t=>t.key.slice(6)),['61','63','62'],'order follows the phase as before');
 assert.deepEqual([tiles[0].status,tiles[0].live],['Updates stopped',false]);
 assert.deepEqual([tiles[1].status,tiles[1].live],['Q1 · 03:08',true]);
 assert.equal(tiles[2].status,'Not followed live');
});

test('tiles carry their group, names from the Header then the schedule in title case, short names, and https crests',()=>{
 const tiles=gameTiles([
  g('61',{phase:'in-progress',header:header({home:'REAL MADRID',away:'FC BARCELONA'}),schedule:{...sched('2026-10-22T18:05:00Z','MAD','BAR'),names:['Real Madrid','FC Barcelona'],shortNames:['Real','Barça'],crests:['https://img/mad.png','http://img/bar.png']}}),
  g('62',{schedule:{...sched('2026-10-22T19:05:00Z','TEL','PAN'),names:['Maccabi Tel Aviv','Panathinaikos']}}),
  g('48',{mode:'playback',phase:'final',header:header({})}),
 ]);
 assert.deepEqual(tiles.map(t=>t.group),['live','upcoming','finished']);
 assert.deepEqual(tiles[0].names,['Real Madrid','FC Barcelona']);
 assert.deepEqual(tiles[0].shortNames,['Real','Barça']);
 assert.deepEqual(tiles[0].crests,['https://img/mad.png',null],'only https crests');
 assert.deepEqual(tiles[1].names,['Maccabi Tel Aviv','Panathinaikos']);
 assert.deepEqual([tiles[1].shortNames,tiles[1].crests],[[null,null],[null,null]]);
 assert.equal(tiles[2].names,null,'no names without a Header or schedule names');
});
