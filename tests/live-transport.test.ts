import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import type {GameListing,GameState,ServiceStatus} from '../shared/model.ts';
import {follow,openStream,type Stream} from './support/events.ts';
import {randomPort,root,startServer} from './support/server.ts';
import {OPEN_BEFORE_MS} from '../backend/src/schedule.ts';
// Fetch log line: timestamp, game, endpoint, HTTP status, duration, bytes, outcome, next delay.
const fetchLine=/^\d{4}-\d\d-\d\dT[\d:.]+Z E2026:48\s+(\w+)\s+HTTP (\d{3}|---)\s+\d+ms\s+\d+B (baseline|changed|unchanged|empty|error|blocked)\s+next (\d+\.\d)s/gm;
const scheduleLine=/^\d{4}-\d\d-\d\dT[\d:.]+Z schedule E2026 HTTP (\d{3}|---) \d+ms/gm;
test('an unexpected recording failure stops the live server with a nonzero exit', {timeout:15000}, async()=>{
 const child=spawn(process.execPath,[
  '--import','tsx','--import','./tests/support/mock-upstream.ts','backend/src/index.ts',
  '--live','--auto','--no-log','--record-dir','../package.json','--port',String(randomPort()),
 ],{cwd:root,env:{...process.env,DB_TARGET:'neon',DB_URL:'',MOCK_SCHEDULE:'{"48":0}'},stdio:['ignore','pipe','pipe']});
 let log='';
 child.stdout.on('data',chunk=>log+=chunk);
 child.stderr.on('data',chunk=>log+=chunk);
 try{
  const [code]=await once(child,'close',{signal:AbortSignal.timeout(10000)});
  assert.equal(code,1,log);
  assert.match(log,/POLLER STOPPED/);
 }finally{
  if(child.exitCode===null&&child.signalCode===null)child.kill();
 }
});

test('a recording failure in the same burst as a 429 keeps serving the halt, then stops with a nonzero exit',{timeout:20000},async()=>{
 const port=randomPort();
 const child=spawn(process.execPath,[
  '--import','tsx','--import','./tests/support/mock-upstream.ts','backend/src/index.ts',
  '--live','--auto','--no-log','--record-dir','../package.json','--port',String(port),
 ],{cwd:root,env:{...process.env,DB_TARGET:'neon',DB_URL:'',MOCK_SCHEDULE:'{"48":0}',MOCK_UPSTREAM_PATTERN:'429'},stdio:['ignore','pipe','pipe','ipc']});
 let log='';
 child.stdout!.on('data',chunk=>log+=chunk);
 child.stderr!.on('data',chunk=>log+=chunk);
 try{
  for(let i=0;!/POLLER STOPPED/.test(log);i++){
   assert.ok(i<100&&child.exitCode===null,`the poller did not stop while the server kept running:\n${log}`);
   await delay(100);
  }
  assert.match(log,/ACCESS RESTRICTED: HTTP 429/);
  const status=await (await fetch(`http://127.0.0.1:${port}/api/status`)).json() as ServiceStatus;
  assert.equal(status.collection.state,'halted');
  const closed=once(child,'close',{signal:AbortSignal.timeout(10000)});
  child.send('shutdown');
  const [code]=await closed;
  assert.equal(code,1,log);
 }finally{
  if(child.exitCode===null&&child.signalCode===null)child.kill();
 }
});

test('live polling sends one snapshot then only changes, including health-only updates, and logs every fetch',{timeout:60000},async()=>{
 // change, same, empty per endpoint: data changes, a valid unchanged response, then an empty body that must not erase data.
 const server=await startServer(['--live','--no-log','--no-record','--games','48','--interval','3','--production'],{env:{MOCK_UPSTREAM_PATTERN:'change,same,empty'}});
 let stream:Stream|null=null,second:Stream|null=null;
 try{
  stream=await openStream(server.base,'E2026:48');assert.equal(stream.status,200);
  // `snapshots` holds the viewer's state after the open snapshot and after every applied update.
  const {states:snapshots,updates,failed}=follow(stream);
  let games:unknown[]=[];stream.on('games',(g:unknown[])=>{games=g;});
  const headers=()=>snapshots.map(s=>s.sources.header);
  for(let i=0;i<150&&new Set(headers().map(h=>h.checkedAt)).size<5;i++)await delay(100);
  const checks=[...new Map(headers().map(h=>[h.checkedAt,h])).values()];
  assert.ok(checks.length>=5,`expected five Header checks within 15s at --interval 3, saw ${checks.length}`);
  assert.deepEqual(failed,[],'every update applies to the state before it');
  // Revisions only move forward on one stream.
  for(let i=1;i<snapshots.length;i++)assert.ok(snapshots[i].revision>snapshots[i-1].revision);
  // A valid but unchanged response refreshes checkedAt and validAt and leaves changedAt alone.
  assert.ok(checks.some((h,i)=>i>0&&h.status==='ok'&&h.validAt===h.checkedAt&&h.changedAt===checks[i-1].changedAt),'no health-only Header update observed');
  assert.ok(checks.some((h,i)=>i>0&&h.changedAt===h.checkedAt&&h.changedAt!==checks[i-1].changedAt),'no Header data change observed');
  // An empty body updates checkedAt only and keeps the last valid score.
  const empty=snapshots.find(s=>s.sources.header.status==='empty')!;
  assert.ok(empty,'no empty Header observed');assert.ok(empty.data.header);assert.notEqual(empty.sources.header.validAt,empty.sources.header.checkedAt);
  assert.ok(Date.parse(empty.sources.header.nextCheckAt!)>Date.parse(empty.sources.header.checkedAt!));
  assert.ok(games.length===1);
  assert.equal(stream.events.filter(e=>e.event==='snapshot').length,1,'one full snapshot, on open');
  const healthOnly=updates.filter(u=>!u.data);
  // One update per burst: a health-only update carries every checked source of that burst, no data, and stays small;
  // each source's check history adds at most RECENT_CHECKS entries.
  const withoutHistory=(u:object)=>JSON.stringify(u,(k,v)=>k==='recent'?undefined:v).length;
  assert.ok(healthOnly.length>0&&healthOnly.every(u=>u.sources&&withoutHistory(u)<2000),'health-only updates carry sources, no data, under 2 kB besides the history');
  assert.ok(updates.every(u=>Object.values(u.sources??{}).every(s=>s!.recent.length<=30)),'the history is capped at 30 checks');
  assert.ok(healthOnly.some(u=>Object.keys(u.sources!).length>1),'a burst is pushed as one update with several sources');
  // The state rebuilt from updates equals a fresh full snapshot: a second stream opens at the last pushed revision,
  // which the first stream has already been sent.
  second=await openStream(server.base,'E2026:48');
  const state=await second.first<GameState>('snapshot');
  for(let i=0;i<30&&!snapshots.some(s=>s.revision===state.revision);i++)await delay(100);
  assert.deepEqual(snapshots.find(s=>s.revision===state.revision),state);
  const lines=[...server.output().matchAll(fetchLine)];
  assert.ok(lines.length>=14,`expected fetch log lines, got:\n${server.output()}`);
  assert.deepEqual(new Set(lines.map(l=>l[3])),new Set(['baseline','changed','unchanged','empty']));
  // Core endpoints are scheduled at the interval, supplementary at 1.5x it, and an empty body multiplies the delay by 1.5.
  assert.ok(lines.some(l=>l[1]==='header'&&l[3]!=='empty'&&l[4]==='3.0'));
  assert.ok(lines.some(l=>l[1]==='points'&&l[3]!=='empty'&&l[4]==='4.5'));
  assert.ok(lines.some(l=>l[1]==='header'&&l[3]==='empty'&&l[4]==='4.5'));
  assert.match(server.output(),/--interval 3s/);
  assert.match(server.output(),/Schedule: .*pushed as one update, at most 2 requests per game and 4 in total at once; about 1\.9 req\/s with 1 game open/);
  for(let i=0;i<30&&!/stream 2 opened/.test(server.output());i++)await delay(100);
  assert.match(server.output(),/stream 1 opened E2026:48 at revision \d+ \(1 watching\)/);
  assert.match(server.output(),/stream 2 opened E2026:48 at revision \d+ \(2 watching\)/);
  // The keep-alive ping comes every 20 s, so a game with nothing new still shows a live stream.
  await stream.first('ping',25000);
  second.close();
  for(let i=0;i<30&&!/stream 2 closed E2026:48 \(1 watching\)/.test(server.output());i++)await delay(100);
  assert.match(server.output(),/stream 2 closed E2026:48 \(1 watching\)/);
 }finally{stream?.close();second?.close();await server.stop();}
});
test('an access restriction stops all polling, is pushed to viewers, and is logged',{timeout:30000},async()=>{
 const server=await startServer(['--live','--no-log','--no-record','--games','48','--interval','3','--production'],{env:{MOCK_UPSTREAM_PATTERN:'change,429'}});
 const stream=await openStream(server.base,'E2026:48');
 try{
  // The viewer's state: the open snapshot with every update applied.
  const {states}=follow(stream);
  for(let i=0;i<100&&!states.at(-1)?.halted;i++)await delay(100);
  const state=states.at(-1)!;assert.equal(state.halted,true);
  assert.equal(state.sources.header.status,'blocked');assert.ok(state.data.header,'last valid Header retained');
  assert.ok(Object.values(state.sources).every(s=>s.nextCheckAt===null));
  for(let i=0;i<20&&!/ACCESS RESTRICTED/.test(server.output());i++)await delay(100);
  assert.match(server.output(),/HTTP 429 .* blocked\s+next —/);
  assert.match(server.output(),/ACCESS RESTRICTED: HTTP 429 from E2026:48 header\. All polling stopped/);
  const fetches=()=>server.output().match(/ HTTP (\d{3}|---) /g)?.length;
  // Requests already in flight when the 429 landed still finish and are logged; none may start after it.
  await delay(500);const before=fetches();await delay(3500);assert.equal(fetches(),before,'no requests after the restriction');
 }finally{stream.close();await server.stop();}
});
test('live mode writes the terminal log to logs/ as it runs, complete even when the process is killed',{timeout:30000},async()=>{
 const {readFileSync,rmSync}=await import('node:fs');
 const server=await startServer(['--live','--no-record','--games','48','--interval','3','--production'],{env:{MOCK_UPSTREAM_PATTERN:'change,same'}});
 let file='';
 try{
  for(let i=0;i<50&&[...server.output().matchAll(fetchLine)].length<3;i++)await delay(100);
  file=server.output().match(/^Logging to (.+\.log)$/m)?.[1]??'';
  assert.match(file,/[\\/]logs[\\/]E2026_48_\d{4}-\d\d-\d\dT[\d-]+Z\.log$/);
 }finally{await server.stop();}
 try{
  // stop() terminates the process abruptly on Windows; every line printed before that must already be on disk.
  const saved=readFileSync(file,'utf8');
  assert.ok(saved.startsWith('JMP Live · LIVE'));
  assert.ok([...saved.matchAll(fetchLine)].length>=3);
  assert.ok(server.output().replace(/\r/g,'').startsWith(saved.replace(/\r/g,'').split('\n').slice(0,4).join('\n')));
 }finally{if(file)rmSync(file,{force:true});}
});
test('live mode records observations.csv and changed raw snapshots in the research-monitor format',{timeout:30000},async()=>{
 const {mkdtempSync,readFileSync,readdirSync,rmSync}=await import('node:fs');
 const {tmpdir}=await import('node:os');const {join}=await import('node:path');
 const dir=mkdtempSync(join(tmpdir(),'jmp-record-'));
 // change, same, empty: a new raw body, an identical one, then an empty body (a CSV row, no snapshot).
 const server=await startServer(['--live','--no-log','--record-dir',dir,'--games','48','--interval','3','--production'],{env:{MOCK_UPSTREAM_PATTERN:'change,same,empty'},gracefulStop:true});
 try{
  for(let i=0;i<200&&[...server.output().matchAll(fetchLine)].filter(l=>l[1]==='header').length<4;i++)await delay(100);
 }finally{await server.stop();}
 try{
  const folder=join(dir,'monitor-E2026-48-live-only');
  assert.match(server.output(),/Recording to .*monitor-E2026-48-live-only/);
  const [head,...rows]=readFileSync(join(folder,'observations.csv'),'utf8').trim().split('\n');
  assert.equal(head,'timestamp,endpoint,http_status,response_ms,changed,first_observation,seconds_since_change,bytes,age,etag,cache_control,error');
  const cells=rows.map(r=>JSON.parse(`[${r}]`) as string[]);
  assert.equal(cells.length,[...server.output().matchAll(fetchLine)].length,'one CSV row per request');
  const header=cells.filter(c=>c[1]==='live_header');
  assert.deepEqual(header.slice(0,4).map(c=>[c[2],c[4],c[5],c[11]]),[
   ['200','false','true',''],['200','false','false',''],['200','false','false','Empty response body'],['200','true','false','']]);
  assert.ok(header.every(c=>/^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(c[0])&&Number(c[3])>=0));
  const snapshots=readdirSync(join(folder,'snapshots'));
  const expected=cells.filter(c=>c[4]==='true'||c[5]==='true');
  assert.equal(snapshots.length,expected.length,'one snapshot per first or changed observation');
  assert.equal(snapshots.filter(f=>/^live_header-\d{4}-\d\d-\d\dT[\d-]+Z\.json$/.test(f)).length,header.filter(c=>c[4]==='true'||c[5]==='true').length);
  for(const f of snapshots)JSON.parse(readFileSync(join(folder,'snapshots',f),'utf8'));
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test('live mode logs RESOURCES lines whose request counts match the fetch log, also in the log file',{timeout:30000},async()=>{
 const {mkdtempSync,readFileSync,rmSync}=await import('node:fs');const {tmpdir}=await import('node:os');const {join}=await import('node:path');
 const dir=mkdtempSync(join(tmpdir(),'jmp-resources-'));
 const resource=/^\S+Z RESOURCES rss [\d.]+[kMG]?B heap [\d.]+\/[\d.]+MB cpu [\d.]+% loop p99 \d+ms max \d+ms \| upstream (\d+) req [\d.]+[kMG]?B \| viewers (\d+) \| written log [\d.]+[kMG]?B rec [\d.]+[kMG]?B \((\d+) snapshots\)$/gm;
 const server=await startServer(['--live','--record-dir',dir,'--games','48','--interval','3','--production','--resource-interval','1'],{env:{MOCK_UPSTREAM_PATTERN:'change,same'}});
 let file='';
 try{
  for(let i=0;i<60&&[...server.output().matchAll(resource)].length<3;i++)await delay(100);
  file=server.output().match(/^Logging to (.+\.log)$/m)?.[1]??'';
 }finally{await server.stop();}
 try{
  const out=server.output().replace(/\r/g,'');
  assert.match(out,/^Resources: a RESOURCES line every 1s and a summary on shutdown$/m);
  const lines=[...out.matchAll(resource)];
  assert.ok(lines.length>=3,`expected RESOURCES lines, got:\n${out}`);
  const last=lines.at(-1)!;
  // The schedule request is upstream traffic too, so it is counted with the game endpoints.
  const fetchesBefore=[...out.slice(0,last.index).matchAll(fetchLine)].length+[...out.slice(0,last.index).matchAll(scheduleLine)].length;
  assert.equal(lines.reduce((sum,l)=>sum+Number(l[1]),0),fetchesBefore,'interval request counts add up to the logged fetches');
  assert.ok(Number(last[3])>=7,'one baseline snapshot per endpoint at least');
  const saved=readFileSync(file,'utf8').replace(/\r/g,'');
  assert.ok([...saved.matchAll(resource)].length>=lines.length-1,'RESOURCES lines are written to the log file');
 }finally{if(file)rmSync(file,{force:true});rmSync(dir,{recursive:true,force:true});}
});
test('playback prints no RESOURCES lines and an invalid --resource-interval stops startup',{timeout:30000},async()=>{
 const playback=await startServer(['--no-log','--no-record','--resource-interval','1']);
 try{await delay(1500);assert.doesNotMatch(playback.output(),/RESOURCES/);}finally{await playback.stop();}
 await assert.rejects(startServer(['--live','--no-log','--no-record','--resource-interval','0']),/--resource-interval must be a whole number of seconds from 1 to 3600/);
});
test('a game that starts in 25 minutes is not polled, its stream sends the state and ends until the opening',{timeout:30000},async()=>{
 const server=await startServer(['--live','--no-log','--no-record','--games','48','--interval','3','--production'],{env:{MOCK_SCHEDULE:'{"48":1500}',MOCK_UPSTREAM_PATTERN:'change'}});
 try{
  await delay(4000);
  const stream=await openStream(server.base,'E2026:48');const state=await stream.first<GameState>('snapshot');
  await stream.ended;
  // The service status follows the game list on every stream, then end.
  assert.deepEqual(stream.events.map(e=>e.event),['snapshot','games','status','end']);
  assert.deepEqual(stream.events[3].data,{reason:'not-open',opensAt:state.schedule!.opensAt});
  assert.deepEqual([state.schedule!.names,state.schedule!.round,state.schedule!.venue],[['Crvena Zvezda Meridianbet Belgrade','FC Bayern Munich'],9,'BELGRADE ARENA']);
  const start=Date.parse(state.schedule!.start);
  assert.ok(Math.abs(start-(Date.now()+1500_000))<10_000,'start is about 25 minutes away');
  assert.equal(Date.parse(state.schedule!.opensAt),start-OPEN_BEFORE_MS);
  assert.ok(Object.values(state.sources).every(s=>s.nextCheckAt===state.schedule!.opensAt&&s.checkedAt===null));
  assert.equal(state.phase,'waiting');
  const listed=await (await fetch(server.base+'/api/games')).json() as {key:string;schedule?:unknown}[];
  assert.deepEqual(listed[0].schedule,state.schedule);
  const out=server.output();
  assert.match(out,/schedule E2026 HTTP 200 \d+ms 2 games/,'bad entries are skipped');
  assert.match(out,/E2026:48 starts \S+, polling opens \S+/);
  assert.equal([...out.matchAll(fetchLine)].length,0,'no game request before the opening');
  assert.match(out,/Start times: the season schedule is read at startup/);
  for(let i=0;i<30&&!/stream \d+ ended E2026:48 \(not-open\)/.test(server.output());i++)await delay(100);
  assert.match(server.output(),/stream \d+ ended E2026:48 \(not-open\)/);
 }finally{await server.stop();}
});
test('crests from the season clubs list reach the game list and its stream; a failed clubs read leaves none and polling goes on',{timeout:60000},async()=>{
 const crests=['https://img.example/czv.png','https://img.example/mun.png'];
 for(const mode of ['list','404']){
  const server=await startServer(['--live','--no-log','--no-record','--games','48','--interval','3','--production'],{env:{MOCK_SCHEDULE:'{"48":-600}',MOCK_UPSTREAM_PATTERN:'change',MOCK_CLUBS:mode}});
  try{
   for(let i=0;i<50&&![...server.output().matchAll(fetchLine)].length;i++)await delay(100);
   assert.ok([...server.output().matchAll(fetchLine)].length>0,`${mode}: the game polls`);
   const listed=await (await fetch(server.base+'/api/games')).json() as GameListing[];
   const stream=await openStream(server.base,'E2026:48');
   const state=await stream.first<GameState>('snapshot');
   stream.close();
   assert.deepEqual([listed[0].schedule?.home,listed[0].schedule?.away],['CZV','MUN']);
   if(mode==='list'){
    assert.deepEqual(listed[0].schedule?.crests,crests);
    assert.deepEqual(state.schedule?.crests,crests);
    assert.match(server.output(),/clubs E2026 HTTP 200 \d+ms 2 crests, 3 short names/,'the unsafe and crest-less entries are skipped');
    // Short names (trimmed) and, since the mocked schedule has no TV codes, the clubs list's TV codes.
    assert.deepEqual(listed[0].schedule?.shortNames,['Crvena Zvezda','Bayern Munich']);
    assert.deepEqual(state.schedule?.shortNames,['Crvena Zvezda','Bayern Munich']);
    assert.deepEqual(state.schedule?.tvCodes,['CZV','BAY']);
   }else{
    assert.equal(listed[0].schedule?.crests,undefined);
    assert.equal(state.schedule?.crests,undefined);
    assert.equal(state.schedule?.shortNames,undefined);
    assert.match(server.output(),/clubs E2026 HTTP 404 \d+ms unavailable: HTTP 404; retrying with the next schedule read/);
   }
  }finally{await server.stop();}
 }
});
test('a game 2 seconds from opening starts polling then, and a stream reopened at the opening receives it',{timeout:30000},async()=>{
 const server=await startServer(['--live','--no-log','--no-record','--games','48','--interval','3','--production'],{env:{MOCK_SCHEDULE:'{"48":302}',MOCK_UPSTREAM_PATTERN:'change'}});
 let stream=await openStream(server.base,'E2026:48');
 try{
  // Opened during startup or after the schedule read, the stream ends with the opening time, as the page sees it.
  await Promise.race([stream.ended,delay(5000)]);
  const ending=stream.events.at(-1)!.data as {reason:string;opensAt:string};
  assert.equal(ending.reason,'not-open');
  assert.equal((stream.events[0].data as GameState).sources.header.checkedAt,null);
  await delay(Math.max(0,Date.parse(ending.opensAt)-Date.now())+1000);
  stream=await openStream(server.base,'E2026:48');
  const {states,failed}=follow(stream);
  await stream.first('snapshot');
  for(let i=0;i<150&&!states.at(-1)!.sources.header.checkedAt;i++)await delay(100);
  const first=states.at(-1)!;
  assert.ok(first.sources.header.checkedAt,'Header was fetched after the opening');
  assert.ok(Date.parse(first.sources.header.checkedAt!)>=Date.parse(first.schedule!.opensAt)-50,'not before the opening time');
  assert.ok(first.data.header,'game data arrived');
  assert.match(server.output(),/E2026:48 polling opens/);
  assert.equal([...server.output().matchAll(fetchLine)].filter(l=>Date.parse(l[0].slice(0,24))<Date.parse(first.schedule!.opensAt)-50).length,0);
  assert.deepEqual(failed,[]);
 }finally{stream.close();await server.stop();}
});
test('an unreadable schedule, or a game missing from it, polls immediately',{timeout:30000},async()=>{
 for(const env of [{MOCK_SCHEDULE:'fail'},{MOCK_SCHEDULE:'{"49":1500}'}]){
  const server=await startServer(['--live','--no-log','--no-record','--games','48','--interval','3','--production'],{env:{...env,MOCK_UPSTREAM_PATTERN:'change'}});
  try{
   for(let i=0;i<50&&![...server.output().matchAll(fetchLine)].length;i++)await delay(100);
   assert.ok([...server.output().matchAll(fetchLine)].length>0,server.output());
   assert.match(server.output(),env.MOCK_SCHEDULE==='fail'?/schedule E2026 HTTP 503 \d+ms unavailable: HTTP 503; games poll immediately/:/E2026:48 not in schedule: polling now/);
  }finally{await server.stop();}
 }
});
test('a 429 on the schedule stops all polling before any game request and tells viewers',{timeout:30000},async()=>{
 const server=await startServer(['--live','--no-log','--no-record','--games','48','--interval','3','--production'],{env:{MOCK_SCHEDULE:'429'}});
 try{
  for(let i=0;i<50&&!/ACCESS RESTRICTED/.test(server.output());i++)await delay(100);
  const stream=await openStream(server.base,'E2026:48');const state=await stream.first<GameState>('snapshot');stream.close();
  assert.equal(state.halted,true);
  assert.match(server.output(),/ACCESS RESTRICTED: HTTP 429 from schedule E2026\. All polling stopped for every game/);
  await delay(1500);
  assert.equal([...server.output().matchAll(fetchLine)].length,0);
 }finally{await server.stop();}
});
test('playback makes no upstream request: no schedule, no clubs list, no game endpoint, and no crests',{timeout:30000},async()=>{
 // The mock would answer the schedule and the clubs list, so any stray request shows as a traced line.
 const server=await startServer(['--no-log','--no-record'],{env:{MOCK_UPSTREAM_TRACE:'1',MOCK_SCHEDULE:'{"66":-600}',MOCK_CLUBS:'list'}});
 try{
  assert.equal((await fetch((await server.page())+'/')).status,200);
  const listed=await (await fetch(server.base+'/api/games')).json() as GameListing[];
  assert.ok(listed.some(g=>g.key==='E2026:66'),'game 66 is listed');
  assert.ok(listed.every(g=>g.mode==='playback'&&g.schedule?.crests===undefined&&g.schedule?.shortNames===undefined),'playback keeps the placeholder badges and full names');
  assert.equal((await fetch(server.base+'/api/status')).status,200);
  assert.equal((await fetch(server.base+'/api/games/E2026/66/timeline')).status,200);
  await delay(2000);
  assert.deepEqual(server.output().match(/^mock-upstream .*$/gm)??[],[],'no upstream request in playback');
 }finally{await server.stop();}
});
test('/healthz and /api/health answer from the process alone: no upstream request, and still 200 after a 429 halted polling',{timeout:30000},async()=>{
 const server=await startServer(['--live','--no-log','--no-record','--games','48','--interval','3','--production'],{env:{MOCK_SCHEDULE:'429',MOCK_UPSTREAM_TRACE:'1'}});
 try{
  for(let i=0;i<50&&!/ACCESS RESTRICTED/.test(server.output());i++)await delay(100);
  assert.match(server.output(),/ACCESS RESTRICTED: HTTP 429 from schedule E2026/);
  const upstream=()=>[...server.output().matchAll(/^mock-upstream /gm)].length;
  const before=upstream();
  assert.equal(before,1,'only the schedule read reached the upstream');
  for(let i=0;i<10;i++){
   const res=await fetch(server.base+'/healthz');
   assert.equal(res.status,200);
   assert.equal(res.headers.get('cache-control'),'no-store');
   assert.deepEqual(await res.json(),{ok:true});
   const health=await fetch(server.base+'/api/health');
   assert.equal(health.status,200);
   assert.match(health.headers.get('content-type')??'',/^application\/json/);
   assert.equal(health.headers.get('cache-control'),'no-store');
   assert.equal(await health.text(),'{"status":"ok"}');
  }
  await delay(300);
  assert.equal(upstream(),before,'/healthz and /api/health made no upstream request');
 }finally{await server.stop();}
});
test('/healthz and /api/health answer in playback mode too',{timeout:30000},async()=>{
 const server=await startServer([]);
 try{
  const res=await fetch(server.base+'/healthz');
  assert.equal(res.status,200);
  assert.deepEqual(await res.json(),{ok:true});
  const health=await fetch(server.base+'/api/health');
  assert.equal(health.status,200);
  assert.equal(await health.text(),'{"status":"ok"}');
 }finally{await server.stop();}
});
test('/api/status reports the schedule and collection in manual live mode, from memory',{timeout:30000},async()=>{
 const server=await startServer(['--live','--no-log','--no-record','--games','48','--interval','3','--production'],{env:{MOCK_SCHEDULE:'{"48":-600}'}});
 try{
  let status:ServiceStatus|null=null;
  for(let i=0;i<50;i++){status=await (await fetch(server.base+'/api/status')).json() as ServiceStatus;if(status.schedule?.state==='ok'&&status.collection.collecting.length)break;await delay(100);}
  const res=await fetch(server.base+'/api/status');
  assert.equal(res.headers.get('cache-control'),'no-store');
  assert.equal(status!.mode,'manual');
  assert.equal(status!.schedule!.state,'ok');
  assert.ok(status!.schedule!.fixtures!>0);
  assert.equal(status!.schedule!.error,null);
  assert.deepEqual(status!.collection,{state:'running',halt:null,limit:10,collecting:['E2026:48'],excluded:[]});
  assert.equal(status!.maxTrackingHours,null);
  assert.equal(status!.next,null,'the next game day is --auto only');
  // The game has opened, so manual mode plans no further read.
  assert.equal(status!.schedule!.nextAttemptAt,null);
 }finally{await server.stop();}
});
test('/api/status shows a failed schedule read as retrying, with its error',{timeout:30000},async()=>{
 const server=await startServer(['--live','--no-log','--no-record','--games','48','--interval','3','--production'],{env:{MOCK_SCHEDULE:'fail'}});
 try{
  let status:ServiceStatus|null=null;
  for(let i=0;i<50;i++){status=await (await fetch(server.base+'/api/status')).json() as ServiceStatus;if(status.schedule?.state!=='loading')break;await delay(100);}
  assert.equal(status!.schedule!.state,'retrying');
  assert.equal(status!.schedule!.error,'HTTP 503');
  assert.equal(status!.schedule!.fixtures,null);
  // Every game polls at once without a schedule, so manual mode plans no retry.
  assert.equal(status!.schedule!.nextAttemptAt,null);
  assert.equal(status!.collection.state,'running');
 }finally{await server.stop();}
});
test('/api/status shows a schedule 429 as halted, and reading it makes no upstream request',{timeout:30000},async()=>{
 const server=await startServer(['--live','--no-log','--no-record','--games','48','--interval','3','--production'],{env:{MOCK_SCHEDULE:'429',MOCK_UPSTREAM_TRACE:'1'}});
 try{
  for(let i=0;i<50&&!/ACCESS RESTRICTED/.test(server.output());i++)await delay(100);
  const upstream=()=>[...server.output().matchAll(/^mock-upstream /gm)].length;
  const before=upstream();
  let status:ServiceStatus|null=null;
  for(let i=0;i<10;i++)status=await (await fetch(server.base+'/api/status')).json() as ServiceStatus;
  assert.equal(status!.collection.state,'halted');
  assert.equal(status!.collection.halt!.httpStatus,429);
  assert.equal(status!.collection.halt!.source,'schedule E2026');
  assert.ok(Date.parse(status!.collection.halt!.at)>0);
  assert.equal(status!.schedule!.nextAttemptAt,null);
  await delay(300);
  assert.equal(upstream(),before,'/api/status made no upstream request');
 }finally{await server.stop();}
});
test('/api/status in playback reports no schedule and no collection',{timeout:30000},async()=>{
 const server=await startServer([]);
 try{
  const status=await (await fetch(server.base+'/api/status')).json() as ServiceStatus;
  assert.deepEqual(status,{mode:'playback',schedule:null,collection:{state:'running',halt:null,limit:10,collecting:[],excluded:[]},window:null,maxTrackingHours:null,next:null});
 }finally{await server.stop();}
});
test('/api/games gives each live game its collection state, and --max-tracking shows in /api/status',{timeout:30000},async()=>{
 const server=await startServer(['--live','--no-log','--no-record','--games','48,49','--interval','3','--production','--max-tracking','2'],{env:{MOCK_SCHEDULE:'{"48":-600,"49":1500}'}});
 try{
  let games:GameListing[]=[];
  for(let i=0;i<50;i++){games=await (await fetch(server.base+'/api/games')).json() as GameListing[];if(games.find(g=>g.key==='E2026:48')?.collection==='collecting')break;await delay(100);}
  assert.equal(games.find(g=>g.key==='E2026:48')!.collection,'collecting');
  assert.equal(games.find(g=>g.key==='E2026:49')!.collection,'scheduled');
  const status=await (await fetch(server.base+'/api/status')).json() as ServiceStatus;
  assert.equal(status.maxTrackingHours,2);
  assert.deepEqual(status.collection.excluded,[]);
  assert.deepEqual(status.collection.collecting,['E2026:48']);
 }finally{await server.stop();}
});
