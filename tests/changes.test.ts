import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {loadRecording} from '../server/replay.ts';
import {GameStore} from '../server/state.ts';
import {diffState} from '../server/changes.ts';
import {applyUpdate} from '../src/lib/changes.ts';
import type {GameState} from '../shared/model.ts';
const recording=loadRecording(fileURLToPath(new URL('../data/E2026-48.json.gz',import.meta.url)));
// A viewer's copy goes through JSON, as it does over Socket.IO.
const wire=<T>(x:T):T=>JSON.parse(JSON.stringify(x));
test('updates rebuild the server state exactly across the whole recording, at a fraction of full snapshots',(t)=>{
 const store=new GameStore(recording.season,recording.game,'live');
 let sent=wire(store.state),viewer:GameState|null=wire(store.state),updateBytes=0,snapshotBytes=0,updates=0;
 recording.events.forEach((event,i)=>{
  store.apply(event);
  const update=diffState(sent,store.state);
  sent=structuredClone(store.state);snapshotBytes+=JSON.stringify(store.state).length;
  if(!update)return;
  updates++;updateBytes+=JSON.stringify(update).length;
  viewer=applyUpdate(viewer,wire(update));
  assert.ok(viewer,`update ${i} did not apply`);
  if(i%100===0||i===recording.events.length-1)assert.deepEqual(viewer,wire(store.state),`event ${i}`);
 });
 assert.deepEqual(viewer!.data.header!.score,[100,82]);
 t.diagnostic(`${updates} updates ${(updateBytes/1e6).toFixed(2)} MB vs full snapshots ${(snapshotBytes/1e6).toFixed(1)} MB (${(100*updateBytes/snapshotBytes).toFixed(2)}%)`);
 assert.ok(updateBytes<snapshotBytes*0.05);
});
test('an unchanged-data check sends only that endpoint\'s source status',()=>{
 const store=new GameStore(recording.season,recording.game,'live');
 const first=recording.events.find(e=>e.endpoint==='header'&&e.data)!;
 store.apply(first);const before=structuredClone(store.state);
 store.apply({...first,at:first.at+3000});
 const update=diffState(before,store.state)!;
 assert.equal(update.data,undefined);assert.deepEqual(Object.keys(update.sources!),['header']);
 assert.equal(update.from,before.revision);assert.equal(update.revision,store.state.revision);
 assert.ok(JSON.stringify(update).length<1000,`${JSON.stringify(update).length} bytes`);
 assert.deepEqual(applyUpdate(wire(before),wire(update)),wire(store.state));
});
test('an update built on another revision does not apply, and identical states produce no update',()=>{
 const store=new GameStore(recording.season,recording.game,'live');
 store.apply(recording.events.find(e=>e.data)!);const before=structuredClone(store.state);
 store.apply(recording.events.find(e=>e.endpoint==='boxscore'&&e.data)!);
 const update=diffState(before,store.state)!;
 assert.equal(applyUpdate({...before,revision:before.revision-1},update),null);
 assert.equal(applyUpdate(null,update),null);
 assert.equal(applyUpdate({...before,key:'E2026:49'},update),null);
 assert.equal(diffState(store.state,structuredClone(store.state)),null);
});
