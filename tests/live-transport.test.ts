import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {io} from 'socket.io-client';
import type {GameState,GameUpdate} from '../shared/model.ts';
import {applyUpdate} from '../src/lib/changes.ts';
import {startServer} from './support/server.ts';
// Fetch log line: timestamp, game, endpoint, HTTP status, duration, bytes, outcome, next delay.
const fetchLine=/^\d{4}-\d\d-\d\dT[\d:.]+Z E2026:48\s+(\w+)\s+HTTP (\d{3}|---)\s+\d+ms\s+\d+B (baseline|changed|unchanged|empty|error|blocked)\s+next (\d+\.\d)s/gm;
const scheduleLine=/^\d{4}-\d\d-\d\dT[\d:.]+Z schedule E2026 HTTP (\d{3}|---) \d+ms/gm;
test('live polling sends one snapshot then only changes, including health-only updates, and logs every fetch',{timeout:60000},async()=>{
 // change, same, empty per endpoint: data changes, a valid unchanged response, then an empty body that must not erase data.
 const server=await startServer(['--live','--no-log','--no-record','--games','48','--interval','3','--production'],{env:{MOCK_UPSTREAM_PATTERN:'change,same,empty'}});
 // Default transports (HTTP long-polling, then WebSocket upgrade), as in the browser.
 const socket=io(server.base,{reconnection:false});
 try{
  // `snapshots` holds the viewer's state after the join snapshot and after every applied update.
  const snapshots:GameState[]=[],updates:GameUpdate[]=[];let full=0;
  socket.on('snapshot',(s:GameState)=>{full++;snapshots.push(s);});
  socket.on('update',(u:GameUpdate)=>{updates.push(u);const next=applyUpdate(snapshots.at(-1)??null,u);assert.ok(next,`update ${u.revision} did not apply`);snapshots.push(next);});
  let games:unknown[]=[];socket.on('games',(g:unknown[])=>{games=g;});
  await new Promise<void>((resolve,reject)=>{socket.once('connect',()=>resolve());socket.once('connect_error',reject);});
  const ack=await socket.timeout(3000).emitWithAck('watch','E2026:48');assert.equal(ack.ok,true);
  const headers=()=>snapshots.map(s=>s.sources.header);
  for(let i=0;i<150&&new Set(headers().map(h=>h.checkedAt)).size<5;i++)await delay(100);
  const checks=[...new Map(headers().map(h=>[h.checkedAt,h])).values()];
  assert.ok(checks.length>=5,`expected five Header checks within 15s at --interval 3, saw ${checks.length}`);
  // Revisions only move forward on one connection.
  for(let i=1;i<snapshots.length;i++)assert.ok(snapshots[i].revision>snapshots[i-1].revision);
  // A valid but unchanged response refreshes checkedAt and validAt and leaves changedAt alone.
  assert.ok(checks.some((h,i)=>i>0&&h.status==='ok'&&h.validAt===h.checkedAt&&h.changedAt===checks[i-1].changedAt),'no health-only Header update observed');
  assert.ok(checks.some((h,i)=>i>0&&h.changedAt===h.checkedAt&&h.changedAt!==checks[i-1].changedAt),'no Header data change observed');
  // An empty body updates checkedAt only and keeps the last valid score.
  const empty=snapshots.find(s=>s.sources.header.status==='empty')!;
  assert.ok(empty,'no empty Header observed');assert.ok(empty.data.header);assert.notEqual(empty.sources.header.validAt,empty.sources.header.checkedAt);
  assert.ok(Date.parse(empty.sources.header.nextCheckAt!)>Date.parse(empty.sources.header.checkedAt!));
  assert.ok(games.length===1);
  assert.equal(full,1,'one full snapshot, on watch');
  const healthOnly=updates.filter(u=>!u.data);
  // One update per burst: a health-only update carries every checked source of that burst, no data, and stays small.
  assert.ok(healthOnly.length>0&&healthOnly.every(u=>u.sources&&JSON.stringify(u).length<2000),'health-only updates carry sources, no data, under 2 kB');
  assert.ok(healthOnly.some(u=>Object.keys(u.sources!).length>1),'a burst is pushed as one update with several sources');
  // The state rebuilt from updates equals a fresh full snapshot. Socket.IO keeps order, so every update sent before the
  // re-watch snapshot has been applied when it arrives; the listener above has just pushed it, so the rebuilt state is at(-2).
  const fresh=new Promise<[GameState,GameState]>(resolve=>socket.once('snapshot',(s:GameState)=>resolve([snapshots.at(-2)!,s])));
  const [[rebuilt,state]]=await Promise.all([fresh,socket.timeout(3000).emitWithAck('watch','E2026:48')]);
  assert.equal(rebuilt.revision,state.revision,'viewer was not at the revision the server reports');
  assert.deepEqual(rebuilt,state);
  const lines=[...server.output().matchAll(fetchLine)];
  assert.ok(lines.length>=14,`expected fetch log lines, got:\n${server.output()}`);
  assert.deepEqual(new Set(lines.map(l=>l[3])),new Set(['baseline','changed','unchanged','empty']));
  // Core endpoints are scheduled at the interval, supplementary at twice it, and an empty body doubles the delay.
  assert.ok(lines.some(l=>l[1]==='header'&&l[3]!=='empty'&&l[4]==='3.0'));
  assert.ok(lines.some(l=>l[1]==='points'&&l[3]!=='empty'&&l[4]==='6.0'));
  assert.ok(lines.some(l=>l[1]==='header'&&l[3]==='empty'&&l[4]==='6.0'));
  assert.match(server.output(),/--interval 3s/);
  assert.match(server.output(),/Schedule: .*pushed as one update, at most 2 requests per game and 4 in total at once; about 1\.7 req\/s with 1 game open/);
  assert.match(server.output(),/socket \S+ connected via polling/);
  assert.match(server.output(),/socket \S+ watching E2026:48 at revision \d+/);
  socket.disconnect();
  for(let i=0;i<30&&!/disconnected: client namespace disconnect/.test(server.output());i++)await delay(100);
  assert.match(server.output(),/socket \S+ disconnected: client namespace disconnect/);
 }finally{socket.disconnect();await server.stop();}
});
test('an access restriction stops all polling, is pushed to viewers, and is logged',{timeout:30000},async()=>{
 const server=await startServer(['--live','--no-log','--no-record','--games','48','--interval','3','--production'],{env:{MOCK_UPSTREAM_PATTERN:'change,429'}});
 const socket=io(server.base,{reconnection:false});
 try{
  // The viewer's state: the watch snapshot with every update applied.
  let viewer:GameState|null=null;
  const halted=new Promise<GameState>(resolve=>{
   const seen=(s:GameState|null)=>{viewer=s;if(s?.halted)resolve(s);};
   socket.on('snapshot',seen);socket.on('update',(u:GameUpdate)=>seen(applyUpdate(viewer,u)));
  });
  await new Promise<void>(resolve=>socket.once('connect',()=>resolve()));
  await socket.timeout(3000).emitWithAck('watch','E2026:48');
  const state=await halted;
  assert.equal(state.sources.header.status,'blocked');assert.ok(state.data.header,'last valid Header retained');
  assert.ok(Object.values(state.sources).every(s=>s.nextCheckAt===null));
  for(let i=0;i<20&&!/ACCESS RESTRICTED/.test(server.output());i++)await delay(100);
  assert.match(server.output(),/HTTP 429 .* blocked\s+next —/);
  assert.match(server.output(),/ACCESS RESTRICTED: HTTP 429 from E2026:48 header\. All polling stopped/);
  const fetches=()=>server.output().match(/ HTTP (\d{3}|---) /g)?.length;
  // Requests already in flight when the 429 landed still finish and are logged; none may start after it.
  await delay(500);const before=fetches();await delay(3500);assert.equal(fetches(),before,'no requests after the restriction');
 }finally{socket.disconnect();await server.stop();}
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
 const server=await startServer(['--live','--no-log','--record-dir',dir,'--games','48','--interval','3','--production'],{env:{MOCK_UPSTREAM_PATTERN:'change,same,empty'}});
 try{
  for(let i=0;i<120&&[...server.output().matchAll(fetchLine)].filter(l=>l[1]==='header').length<4;i++)await delay(100);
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
test('replay prints no RESOURCES lines and an invalid --resource-interval stops startup',{timeout:30000},async()=>{
 const replay=await startServer(['--no-log','--no-record','--production','--resource-interval','1']);
 try{await delay(1500);assert.doesNotMatch(replay.output(),/RESOURCES/);}finally{await replay.stop();}
 await assert.rejects(startServer(['--live','--no-log','--no-record','--resource-interval','0']),/--resource-interval must be a whole number of seconds from 1 to 3600/);
});
test('a game that starts in 25 minutes is not polled, is shown with its start, and the page is told',{timeout:30000},async()=>{
 const server=await startServer(['--live','--no-log','--no-record','--games','48','--interval','3','--production'],{env:{MOCK_SCHEDULE:'{"48":1500}',MOCK_UPSTREAM_PATTERN:'change'}});
 const socket=io(server.base,{reconnection:false});
 try{
  await new Promise<void>((resolve,reject)=>{socket.once('connect',()=>resolve());socket.once('connect_error',reject);});
  await socket.timeout(3000).emitWithAck('watch','E2026:48');
  await delay(4000);
  const state=await new Promise<GameState>(resolve=>{socket.once('snapshot',resolve);void socket.timeout(3000).emitWithAck('watch','E2026:48');});
  const start=Date.parse(state.schedule!.start);
  assert.ok(Math.abs(start-(Date.now()+1500_000))<10_000,'start is about 25 minutes away');
  assert.equal(Date.parse(state.schedule!.opensAt),start-600_000);
  assert.ok(Object.values(state.sources).every(s=>s.nextCheckAt===state.schedule!.opensAt&&s.checkedAt===null));
  assert.equal(state.phase,'waiting');
  const listed=await (await fetch(server.base+'/api/games')).json() as {key:string;schedule?:unknown}[];
  assert.deepEqual(listed[0].schedule,state.schedule);
  const out=server.output();
  assert.match(out,/schedule E2026 HTTP 200 \d+ms 2 games/,'bad entries are skipped');
  assert.match(out,/E2026:48 starts \S+, polling opens \S+/);
  assert.equal([...out.matchAll(fetchLine)].length,0,'no game request before the opening');
  assert.match(out,/Start times: the season schedule is read at startup/);
 }finally{socket.disconnect();await server.stop();}
});
test('a game 2 seconds from opening starts polling then, and viewers receive it as updates',{timeout:30000},async()=>{
 const server=await startServer(['--live','--no-log','--no-record','--games','48','--interval','3','--production'],{env:{MOCK_SCHEDULE:'{"48":602}',MOCK_UPSTREAM_PATTERN:'change'}});
 const socket=io(server.base,{reconnection:false});
 try{
  const states:GameState[]=[];
  socket.on('snapshot',(s:GameState)=>states.push(s));
  socket.on('update',(u:GameUpdate)=>{const next=applyUpdate(states.at(-1)??null,u);assert.ok(next,`update ${u.revision} did not apply`);states.push(next);});
  await new Promise<void>((resolve,reject)=>{socket.once('connect',()=>resolve());socket.once('connect_error',reject);});
  await socket.timeout(3000).emitWithAck('watch','E2026:48');
  assert.equal(states.at(-1)!.sources.header.checkedAt,null);
  for(let i=0;i<150&&!states.at(-1)!.sources.header.checkedAt;i++)await delay(100);
  const first=states.at(-1)!;
  assert.ok(first.sources.header.checkedAt,'Header was fetched after the opening');
  assert.ok(Date.parse(first.sources.header.checkedAt!)>=Date.parse(first.schedule!.opensAt)-50,'not before the opening time');
  assert.ok(first.data.header,'game data arrived');
  assert.match(server.output(),/E2026:48 polling opens/);
  assert.equal([...server.output().matchAll(fetchLine)].filter(l=>Date.parse(l[0].slice(0,24))<Date.parse(first.schedule!.opensAt)-50).length,0);
 }finally{socket.disconnect();await server.stop();}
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
 const socket=io(server.base,{reconnection:false});
 try{
  await new Promise<void>((resolve,reject)=>{socket.once('connect',()=>resolve());socket.once('connect_error',reject);});
  for(let i=0;i<50&&!/ACCESS RESTRICTED/.test(server.output());i++)await delay(100);
  const state=await new Promise<GameState>(resolve=>{socket.once('snapshot',resolve);void socket.timeout(3000).emitWithAck('watch','E2026:48');});
  assert.equal(state.halted,true);
  assert.match(server.output(),/ACCESS RESTRICTED: HTTP 429 from schedule E2026\. All polling stopped for every game/);
  await delay(1500);
  assert.equal([...server.output().matchAll(fetchLine)].length,0);
 }finally{socket.disconnect();await server.stop();}
});
