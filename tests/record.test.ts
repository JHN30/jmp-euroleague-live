import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {loadRecording} from '../backend/src/recordings.ts';
import {GameStore} from '../backend/src/state.ts';
import {fromFolder,parseCsv,rowsToEvents,run} from '../backend/scripts/record.ts';
import {endpoints,type Endpoint} from '../shared/model.ts';
const HEAD='timestamp,endpoint,http_status,response_ms,changed,first_observation,seconds_since_change,bytes,age,etag,cache_control,error';
const row=(t:string,e:string,o:{changed?:boolean;first?:boolean;error?:string;status?:number}={})=>`"${t}","live_${e}","${o.status??200}","10","${!!o.changed}","${!!o.first}","","0","","","private","${o.error??''}"`;
const none=()=>Object.fromEntries(endpoints.map(e=>[e,[] as unknown[]])) as Record<Endpoint,unknown[]>;
const folder=(name:string,csvRows:string[]|null,snaps:Record<string,string>={})=>{
 const dir=mkdtempSync(join(tmpdir(),'record-'));const f=join(dir,name);mkdirSync(join(f,'snapshots'),{recursive:true});
 if(csvRows)writeFileSync(join(f,'observations.csv'),[HEAD,...csvRows].join('\n')+'\n');
 for(const [file,text] of Object.entries(snaps))writeFileSync(join(f,'snapshots',file),text);
 return {dir,f};
};

test('CSV fields may be quoted, hold commas and doubled quotes, and rows may end with a line break or not',()=>{
 assert.deepEqual(parseCsv('a,b\n"x,1","he said ""hi"""\r\n"",z'),[['a','b'],['x,1','he said "hi"'],['','z']]);
 assert.deepEqual(parseCsv('a\n1\n'),[['a'],['1']]);
});
test('a changed or first observation takes the next snapshot of its endpoint; other rows carry no body',()=>{
 const snaps=none();snaps.header=[{n:1},{n:2}];snaps.points=[{p:1}];
 const csv=[HEAD,row('2026-10-16T16:50:00.000Z','header',{error:'Empty response body'}),row('2026-10-16T16:50:01.000Z','header',{first:true,changed:true}),
  row('2026-10-16T16:50:02.000Z','points',{first:true}),row('2026-10-16T16:50:03.000Z','header'),row('2026-10-16T16:50:04.000Z','header',{changed:true})].join('\n');
 const events=rowsToEvents(csv,snaps);
 assert.deepEqual(events.map(e=>[e.endpoint,e.data,e.error]),[['header',undefined,'Empty response body'],['header',{n:1},undefined],['points',{p:1},undefined],['header',undefined,undefined],['header',{n:2},undefined]]);
 assert.equal(events[1].at,Date.parse('2026-10-16T16:50:01.000Z'));assert.equal(events[0].httpStatus,200);
});
test('a count mismatch, unknown endpoint, bad row, or empty file stops with a message',()=>{
 const r=(t:string,e:string,o={})=>row(t,e,o);
 const csv=(...rows:string[])=>[HEAD,...rows].join('\n');
 const snaps=none();snaps.header=[{}];
 assert.throws(()=>rowsToEvents(csv(r('2026-10-16T16:50:00Z','header',{changed:true}),r('2026-10-16T16:50:01Z','header',{changed:true})),snaps),/header has 1 snapshots but row 3 needs another/);
 assert.throws(()=>rowsToEvents(csv(r('2026-10-16T16:50:00Z','header')),snaps),/header has 1 snapshots but only 0 rows need one/);
 assert.throws(()=>rowsToEvents(csv(r('2026-10-16T16:50:00Z','v2_games',{changed:true})),snaps),/unknown endpoint "live_v2_games"/);
 assert.throws(()=>rowsToEvents(csv(r('not a time','header')),snaps),/invalid timestamp/);
 assert.throws(()=>rowsToEvents(HEAD+'\n',snaps),/no rows/);
 assert.throws(()=>rowsToEvents('a,b\n1,2\n',snaps),/no timestamp column/);
});
test('a folder converts, and the result loads and plays through the game store',()=>{
 const {dir,f}=folder('monitor-E2026-77-live-only',[row('2026-10-16T16:50:00Z','header',{error:'Empty response body'}),row('2026-10-16T16:50:05Z','header',{first:true,changed:true})],
  {'live_header-2026-10-16T16-50-05-000Z.json':JSON.stringify({Live:true,TeamA:'Alpha',TeamB:'Beta',CodeTeamA:'ALP',CodeTeamB:'BET',ScoreA:2,ScoreB:0,Quarter:1,Minutes:'09:00'})});
 try{
  const out=join(dir,'data');const r=run([f],out);
  assert.deepEqual(r.failed,[]);assert.equal(r.done.length,1);assert.match(r.done[0],/^E2026-77: 2 events, 1 snapshots/);
  const rec=loadRecording(join(out,'E2026-77.json.gz'));assert.deepEqual([rec.season,rec.game,rec.events.length],['E2026','77',2]);
  const store=new GameStore(rec.season,rec.game,'playback');for(const e of rec.events)store.apply(e);
  assert.equal(store.state.data.header?.homeCode,'ALP');
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test('a bad folder is reported and skipped while the others still convert; game 66 is never overwritten',()=>{
 const good=folder('monitor-E2026-78-live-only',[row('2026-10-16T16:50:00Z','header',{error:'Empty response body'})]);
 const bad=folder('monitor-E2026-79-live-only',null);const named=folder('somewhere',[row('2026-10-16T16:50:00Z','header')]);
 const fixture=folder('monitor-E2026-66-live-only',[row('2026-10-16T16:50:00Z','header',{error:'Empty response body'})]);
 try{
  const out=join(good.dir,'data');
  const r=run([bad.f,named.f,fixture.f,good.f],out);
  assert.equal(r.done.length,1);assert.match(r.done[0],/^E2026-78/);
  assert.equal(r.failed.length,3);
  assert.match(r.failed[0],/79-live-only: no observations\.csv/);assert.match(r.failed[1],/folder name must look like/);assert.match(r.failed[2],/E2026-66 is the bundled fixture/);
  assert.equal(existsSync(join(out,'E2026-66.json.gz')),false);
  assert.throws(()=>run([]),/Usage/);
 }finally{for(const x of [good,bad,named,fixture])rmSync(x.dir,{recursive:true,force:true});}
});
test('a snapshot that is not JSON, or a missing snapshots folder, is named',()=>{
 const a=folder('monitor-E2026-80-live-only',[row('2026-10-16T16:50:00Z','header',{first:true})],{'live_header-2026-10-16T16-50-00-000Z.json':'not json'});
 const b=folder('monitor-E2026-81-live-only',[row('2026-10-16T16:50:00Z','header')],{'live_other-2026-10-16T16-50-00-000Z.json':'{}'});
 try{
  assert.throws(()=>fromFolder(a.f),/snapshot live_header-.* is not valid JSON/);
  assert.throws(()=>fromFolder(b.f),/not one of the seven endpoints/);
 }finally{rmSync(a.dir,{recursive:true,force:true});rmSync(b.dir,{recursive:true,force:true});}
});
const real=fileURLToPath(new URL('../backend/recordings/monitor-E2026-66-live-only',import.meta.url));
test('the recorded game 66 converts to a finished game with both teams',{skip:!existsSync(join(real,'observations.csv'))},()=>{
 const rec=fromFolder(real);const store=new GameStore(rec.season,rec.game,'playback');for(const e of rec.events)store.apply(e);
 assert.equal(rec.game,'66');assert.ok(store.state.data.header?.homeCode&&store.state.data.header?.awayCode);
 assert.equal(store.state.phase,'final');assert.ok(readFileSync(join(real,'observations.csv'),'utf8').length>0);
});
