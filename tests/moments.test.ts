import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {loadRecording} from '../server/recordings.ts';
import {GameStore} from '../server/state.ts';
import {displayPeriod,gameStatus,keyMoments,momentRow,teamKeyPlays} from '../src/lib/moments.ts';
import type {Header,Play} from '../shared/model.ts';
let n=0;
const play=(type:string,o:Partial<Play>={}):Play=>({id:`Q2:${++n}`,order:n,period:'Q2',clock:'08:29',team:'BES',player:'',playerId:'',description:'x (1)',type,score:null,...o});
const score=(team:string,s:[number,number])=>play('2FGM',{team,player:'NOWELL, JAYLEN',score:s});
const header={home:'A',away:'B',homeCode:'AAA',awayCode:'BES'} as Header;
const status=(phase:Parameters<typeof gameStatus>[0],plays:Play[],h:Header|undefined=header)=>gameStatus(phase,h,plays);

test('status follows the last play',()=>{
 assert.deepEqual(status('in-progress',[play('TOUT',{team:'BES'})]),{label:'Timeout · BES',tone:'pause'});
 assert.deepEqual(status('in-progress',[play('TOUT_TV',{team:''})]),{label:'TV timeout',tone:'pause'});
 assert.deepEqual(status('in-progress',[play('CCH',{team:'AAA'})]),{label:"Coach's challenge · AAA",tone:'pause'});
 assert.deepEqual(status('in-progress',[play('EP',{period:'Q1'})]),{label:'End of Q1',tone:'pause'});
 assert.deepEqual(status('in-progress',[play('EP',{period:'Q2'})]),{label:'Halftime',tone:'pause'});
 assert.deepEqual(status('in-progress',[play('EP',{period:'Q4'})]),{label:'End of Q4',tone:'pause'});
 assert.deepEqual(status('in-progress',[play('EP',{period:'OT1'})]),{label:'End of OT1',tone:'pause'});
 assert.deepEqual(status('in-progress',[play('EG')]),{label:'End of game',tone:'end'});
 assert.deepEqual(status('in-progress',[play('BP')]),{label:'Play on',tone:'live'});
 assert.deepEqual(status('in-progress',[]),{label:'Play on',tone:'live'});
});
test('a stoppage status ends when a later real play arrives, not a substitution',()=>{
 assert.equal(status('in-progress',[play('TOUT'),play('FTA')])?.label,'Play on');
 assert.equal(status('in-progress',[play('TOUT',{team:'PRS'}),play('IN'),play('OUT'),play('IN')])?.label,'Timeout · PRS');
 assert.equal(status('in-progress',[play('TOUT_TV',{team:''}),play('OUT'),play('IN')])?.label,'TV timeout');
 assert.equal(status('in-progress',[play('IN'),play('OUT')])?.label,'Play on','only substitutions: play on');
 assert.equal(status('in-progress',[play('EP',{period:'Q2'}),play('BP',{period:'Q3'})])?.label,'Play on');
});
test('a team timeout merged with the TV timeout names the team, in either order',()=>{
 const at={period:'Q1',clock:'07:34'};
 assert.equal(status('in-progress',[play('2FGM',at),play('TOUT',{...at,team:'PRS'}),play('TOUT_TV',{...at,team:''})])?.label,'Timeout · PRS');
 assert.equal(status('in-progress',[play('TOUT_TV',{...at,team:''}),play('TOUT',{...at,team:'PRS'})])?.label,'Timeout · PRS');
 assert.equal(status('in-progress',[play('TOUT',{...at,team:'PRS'}),play('TOUT_TV',{...at,team:''}),play('IN',at),play('OUT',at)])?.label,'Timeout · PRS');
 assert.equal(status('in-progress',[play('TOUT',{period:'Q1',clock:'09:10',team:'PRS'}),play('2FGM',at),play('TOUT_TV',{...at,team:''})])?.label,'TV timeout','an earlier team timeout does not count');
});
test('the clock line takes the Header period, or during a break the period that ended',()=>{
 const h=(period:string)=>({...header,period}) as Header;
 assert.equal(displayPeriod(h('Q3'),[play('2FGM',{period:'Q2'})]),'Q3','Header period wins');
 assert.equal(displayPeriod(h(''),[play('EP',{period:'Q2'}),play('IN',{period:'Q3'})]),'Q2','substitutions are skipped');
 assert.equal(displayPeriod({...header,period:'',clock:'00:00',elapsed:'30:00'} as Header,[play('2FGM',{period:'Q2'})]),'Q3','Header names the ended period when play-by-play is behind');
 assert.equal(displayPeriod({...header,period:'',clock:'00:00',elapsed:'30:00'} as Header,[play('3FGM',{period:'Q4'})]),'Q4','play-by-play already in the next period');
 assert.equal(displayPeriod(h(''),[]),undefined);
 assert.equal(displayPeriod(undefined,[play('D',{period:'Q1'})]),'Q1');
});
test('Header confirms a break before play-by-play logs the period end',()=>{
 const brk=(elapsed:string)=>({...header,period:'',clock:'00:00',elapsed}) as Header;
 assert.deepEqual(status('in-progress',[play('D',{period:'Q1'})],brk('10:00')),{label:'End of Q1',tone:'pause'});
 assert.equal(status('in-progress',[play('2FGA',{period:'Q2'}),play('OUT',{period:'Q2'})],brk('20:00'))?.label,'Halftime');
 assert.equal(status('in-progress',[play('EP',{period:'Q3'})],brk('30:00'))?.label,'End of Q3','an EP keeps its own label');
 assert.equal(status('in-progress',[play('TOUT',{period:'Q4',team:'PRS'})],brk('40:00'))?.label,'Timeout · PRS','play-by-play stoppages win');
 assert.equal(status('in-progress',[play('EP',{period:'Q1'}),play('BP',{period:'Q2'})],brk('10:00'))?.label,'Play on','after a BP the next period has begun');
 assert.equal(status('in-progress',[play('3FGM',{period:'Q4'})],brk('30:00'))?.label,'Play on','play-by-play already in Q4 while Header shows the Q3 break');
 assert.equal(status('in-progress',[play('2FGA',{period:'Q3'})],brk('40:00'))?.label,'End of Q4','Header names the break when play-by-play is behind');
 assert.equal(status('in-progress',[play('D',{period:'OT1'})],brk('45:00'))?.label,'End of OT1');
 assert.equal(status('in-progress',[play('BP',{period:'Q1'})],brk('00:00'))?.label,'Play on','not before tip-off');
 assert.equal(status('in-progress',[play('D',{period:'Q2'})],{...header,period:'Q2',clock:'00:00',elapsed:'20:00'} as Header)?.label,'Play on','Header with a period: unchanged');
});
test('final, finalizing, and no status',()=>{
 assert.deepEqual(status('final',[play('2FGM')]),{label:'Final',tone:'end'});
 assert.deepEqual(status('finalizing',[play('2FGM')]),{label:'Finalizing',tone:'end'});
 assert.equal(status('finalizing',[play('EG')])?.label,'End of game');
 assert.equal(status('waiting',[]),null);
 assert.equal(status('pregame',[play('BP')]),null);
 assert.equal(gameStatus('in-progress',undefined,[play('BP')]),null);
});
test('key moments cover the specified codes only',()=>{
 const included=['BP','EP','EG','TOUT','TOUT_TV','CCH','CMT1','CMT2','B','C','CMU_DI','CMU_FL','2FGM','3FGM'];
 const excluded=['JB','IN','OUT','CM','RV','OF','D','O','AS','ST','TO','FV','AG','2FGA','3FGA','FTA','FTM'];
 assert.deepEqual(keyMoments(included.map(t=>play(t))).map(m=>m.play.type),included);
 assert.deepEqual(keyMoments(excluded.map(t=>play(t))),[]);
 const [bp,ep,timeout,tech]=keyMoments([play('BP',{period:'Q3'}),play('EP',{period:'Q2'}),play('TOUT',{team:'BES',description:'Time Out (2)'}),play('CMT1',{player:'NOWELL, JAYLEN',playerId:'',description:'Technical Foul 1 (1)'})]);
 assert.equal(bp.title,'Start of Q3');assert.equal(bp.kind,'period');
 assert.equal(ep.title,'End of Q2 · Halftime');
 // The team's game total from the plays given (its only timeout), not the feed's per-period counter (2).
 assert.deepEqual([timeout.kind,timeout.title,timeout.detail],['timeout','Timeout','BES · 1st']);
 assert.deepEqual([tech.kind,tech.title,tech.detail],['technical','Technical foul','J. Nowell · 1st']);
});
test('lead changes and ties come from consecutive scoring plays',()=>{
 const m=(plays:Play[])=>keyMoments(plays).filter(x=>x.kind==='lead').map(x=>`${x.title}|${x.detail}`);
 assert.deepEqual(m([score('AAA',[2,0]),score('BES',[2,2]),score('BES',[2,4]),score('AAA',[5,4]),score('AAA',[7,4])]),
  ['Tied|','Lead change|BES lead','Lead change|AAA lead']);
 // The first scoring play is neither; a lead retaken after a tie is not a change; a lead that changes twice shows twice.
 assert.deepEqual(m([score('AAA',[2,0])]),[]);
 assert.deepEqual(m([score('AAA',[2,0]),score('BES',[2,2]),score('AAA',[4,2])]),['Tied|']);
 assert.deepEqual(m([score('AAA',[3,0]),score('BES',[3,4]),score('AAA',[6,4])]),['Lead change|BES lead','Lead change|AAA lead']);
 const [basket,tie]=keyMoments([score('AAA',[2,0]),score('BES',[2,2])]).filter(x=>x.play.score?.[1]===2);
 assert.notEqual(basket.id,tie.id,'a lead moment never shares its basket row id');
});
test('a fifth personal foul is fouling out; earlier counts and other events are not',()=>{
 const foul=(type:string,count:number)=>play(type,{player:'NOWELL, JAYLEN',playerId:'',description:`Foul (${count})`});
 assert.deepEqual(keyMoments([foul('CM',4),foul('RV',5),foul('CMT1',5)]).filter(x=>x.kind==='foulout'),[]);
 const [out]=keyMoments([foul('CM',4),foul('OF',5)]);
 assert.deepEqual([out.kind,out.title,out.detail],['foulout','Fouled out','J. Nowell · BES']);
});
test('every moment carries the score at that point',()=>{
 const m=keyMoments([play('BP'),score('AAA',[2,0]),play('TOUT',{team:'BES'}),score('BES',[2,2]),play('EP',{period:'Q1'})]);
 assert.deepEqual(m.map(x=>x.score),[null,[2,0],[2,0],[2,2],[2,2],[2,2]]);
});
test('every made field goal is a key moment with its player and running score; free throws are not',()=>{
 const three=play('3FGM',{team:'AAA',player:'NOWELL, JAYLEN',playerId:'',description:'Three Pointer (1/1 -  3 pt)',score:[3,0]});
 const [m]=keyMoments([three,play('FTM',{score:[4,0]})]);
 assert.deepEqual([m.kind,m.title,m.detail,m.score,m.id],['score','Three-pointer made','J. Nowell · 1/1 3PT · 3 pts',[3,0],three.id]);
 assert.equal(keyMoments([three,play('FTM',{score:[4,0]})]).length,1);
});
test('a moment is a display row of its play',()=>{
 const p=play('TOUT_TV',{team:''});
 const row=momentRow(keyMoments([p])[0]);
 assert.deepEqual([row.id,row.plays,row.title,row.team],[p.id,[p],'TV timeout','']);
});
test('the recorded game ends Final and holds every recorded boundary and stoppage',()=>{
 const recording=loadRecording(fileURLToPath(new URL('../data/E2026-48.json.gz',import.meta.url)));
 const store=new GameStore(recording.season,recording.game,'playback');for(const e of recording.events)store.apply(e);
 const {phase,data}=store.state,plays=data.playbyplay!.plays;
 assert.deepEqual(gameStatus(phase,data.header,plays),{label:'Final',tone:'end'});
 const count=(...types:string[])=>plays.filter(p=>types.includes(p.type)).length;
 const moments=keyMoments(plays);
 for(const t of ['BP','EP','EG','TOUT','TOUT_TV','CCH'])assert.equal(moments.filter(x=>x.play.type===t).length,count(t),t);
 assert.ok(moments.filter(x=>x.kind==='lead').length>0);
 // Before the final phase the last play decides: cut the recording after the last Q2 end of period.
 const upTo=plays.slice(0,plays.findIndex(p=>p.type==='EP'&&p.period==='Q2')+1);
 assert.equal(gameStatus('in-progress',data.header,upTo)?.label,'Halftime');
});
test("team key plays are a team's baskets, free throws, own timeouts, and technical-type fouls, newest first",()=>{
 const codes=['CMT1','CMT2','B','C','CMU_DI','CMU_FL'];
 const plays=[score('BES',[0,2]),score('AAA',[2,2]),play('TOUT',{team:'BES'}),play('TOUT',{team:'AAA'}),play('TOUT_TV',{team:''}),play('CCH',{team:'BES'}),
  play('FTM',{team:'BES'}),play('FTA',{team:'BES'}),play('FTM',{team:'AAA'}),play('EP',{period:'Q1'}),play('CM',{team:'BES'}),play('2FGM',{team:''}),...codes.map(t=>play(t,{team:'BES'}))];
 const types=teamKeyPlays(plays,'BES',50).map(m=>m.play.type);
 assert.deepEqual(types,[...codes].reverse().concat(['FTA','FTM','TOUT','2FGM']),'made and missed free throws');
 assert.equal(keyMoments(plays).filter(m=>m.play.type.startsWith('FT')).length,0,'game-wide key moments leave free throws out');
 assert.deepEqual(teamKeyPlays(plays,'AAA',50).map(m=>m.play.type),['FTM','TOUT','2FGM']);
 assert.equal(teamKeyPlays(plays,'BES',3).length,3);
 assert.deepEqual(teamKeyPlays(plays,'',50),[]);
 assert.deepEqual(teamKeyPlays([],'BES',5),[]);
});
