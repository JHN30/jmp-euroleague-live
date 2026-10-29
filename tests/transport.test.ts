import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import type {GameListing,GameState} from '../shared/model.ts';
import {openStream} from './support/events.ts';
import {startServer} from './support/server.ts';
test('REST, the event stream, and its refusals work together, and open streams end on shutdown',{timeout:30000},async()=>{
 const server=await startServer(['--live','--no-log','--no-record','--games','48','--interval','3','--production'],{env:{MOCK_UPSTREAM_PATTERN:'change,same'}});
 let stopped=false;
 try{
  const games=await (await fetch(server.base+'/api/games')).json() as GameListing[];
  assert.deepEqual(games.map(g=>[g.key,g.mode]),[['E2026:48','live']]);
  const html=await (await fetch(server.base)).text();assert.match(html,/JMP Live/);assert.match(html,/\/assets\//);
  const res=await fetch(server.base+'/api/games/E2026/48/events');
  assert.equal(res.status,200);assert.match(String(res.headers.get('content-type')),/^text\/event-stream/);assert.equal(res.headers.get('cache-control'),'no-store');
  await res.body?.cancel();
  const bad=await fetch(server.base+'/api/games/2026/48/events');assert.equal(bad.status,400);
  const unknown=await fetch(server.base+'/api/games/E2026/99/events');assert.equal(unknown.status,404);
  const body=await unknown.json() as {error:string;games:GameListing[]};assert.equal(body.error,'Unknown game');assert.deepEqual(body.games.map(g=>g.key),['E2026:48']);
  const foreign=await openStream(server.base,'E2026:48',{Origin:'http://evil.example'});assert.equal(foreign.status,403);
  const local=await openStream(server.base,'E2026:48',{Origin:`http://localhost:${server.port}`});assert.equal(local.status,200);
  assert.equal((await local.first<GameState>('snapshot')).key,'E2026:48');
  assert.match(server.output(),/stream rejected: unknown game E2026:99/);
  assert.match(server.output(),/stream rejected: origin http:\/\/evil\.example/);
  await server.stop();stopped=true;
  await Promise.race([local.ended,delay(3000).then(()=>{throw Error('the stream did not end on shutdown');})]);
 }finally{if(!stopped)await server.stop();}
});
test('playback offers no event stream and --replay is gone',{timeout:30000},async()=>{
 const server=await startServer(['--no-log','--no-record','--production']);
 try{
  const games=await (await fetch(server.base+'/api/games')).json() as GameListing[];
  assert.ok(games.length>0&&games.every(g=>g.mode==='playback'));
  assert.equal((await fetch(server.base+'/api/games/E2026/48/events')).status,404);
 }finally{await server.stop();}
 await assert.rejects(startServer(['--replay','--no-log','--no-record']),/Unknown argument --replay/);
});
