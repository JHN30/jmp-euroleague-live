import {test} from 'node:test';
import assert from 'node:assert/strict';
import {addressFor,gameInAddress,gameParam,keyFromParam,resolveGame} from '../frontend/src/lib/address.ts';
import {newestOnly} from '../frontend/src/lib/latest.ts';

test('a game key and its address parameter round-trip',()=>{
 assert.equal(gameParam('E2026:54'),'E2026-54');
 assert.equal(keyFromParam('E2026-54'),'E2026:54');
 for(const key of ['E2026:1','E2026:380','U2025:7']) assert.equal(keyFromParam(gameParam(key)),key);
});

test('a missing or malformed parameter names no game',()=>{
 for(const value of [null,'','54','E2026','E2026-','-54','E2026-5a','E2026:54','E 2026-54','E2026--54','<b>-1'])
  assert.equal(keyFromParam(value),null,String(value));
});

test('the address keeps other parameters and the hash',()=>{
 assert.equal(addressFor('http://h/?x=1#top','E2026:54'),'/?x=1&game=E2026-54#top');
 assert.equal(addressFor('http://h/?game=E2026-54&x=1#top',''),'/?x=1#top');
 assert.equal(addressFor('http://h/?game=E2026-54',''),'/');
 assert.equal(addressFor('http://h/?game=E2026-54','E2026:55'),'/?game=E2026-55');
 assert.equal(addressFor('http://h/?debug&game=E2026-48',''),'/?debug','a bare parameter stays bare');
 assert.equal(addressFor('http://h/?debug','E2026:48'),'/?debug&game=E2026-48');
 // Every spelling the browser reads as the game parameter goes; others stay as written.
 assert.equal(addressFor('http://h/?%67ame=E2026-54&x=%41',''),'/?x=%41');
 assert.equal(addressFor('http://h/?%67ame=bad&game=E2026-54','E2026:48'),'/?game=E2026-48');
 assert.equal(addressFor('http://h/?game&gamer=1',''),'/?gamer=1');
});

test('the address names a game, none, or a malformed one (an empty value included)',()=>{
 assert.deepEqual(gameInAddress('http://h/?game=E2026-54'),{key:'E2026:54',malformed:false});
 assert.deepEqual(gameInAddress('http://h/?%67ame=E2026-54'),{key:'E2026:54',malformed:false},'an encoded name');
 assert.deepEqual(gameInAddress('http://h/?debug'),{key:null,malformed:false},'no parameter: the list');
 for(const query of ['?game=','?game','?game=nonsense','?%67ame=']) assert.deepEqual(gameInAddress(`http://h/${query}`),{key:null,malformed:true},query);
});

test('only the newest answer asked for is applied',()=>{
 const lists=newestOnly();
 const first=lists.ask(),second=lists.ask();
 assert.equal(lists.take(second),true,'the newer read answers first');
 assert.equal(lists.take(first),false,'the older answer is dropped');
 const event=lists.ask();
 const read=lists.ask();
 assert.equal(lists.take(event),true,'a stream event is the newest as it arrives');
 assert.equal(lists.take(read),true,'a read asked after it still applies');
 const slow=lists.ask();
 assert.equal(lists.take(lists.ask()),true);
 assert.equal(lists.take(slow),false,'a read asked before an event is dropped');
});

test('a game list shows the wanted game while listed, else the list with the note',()=>{
 const list=[{key:'E2026:48'},{key:'E2026:49'}];
 assert.deepEqual(resolveGame(list,'E2026:48',false),{key:'E2026:48',unavailable:false});
 assert.deepEqual(resolveGame(list,'',false),{key:'',unavailable:false},'no wish: the list, no note');
 assert.deepEqual(resolveGame(list,'E2026:50',false),{key:'',unavailable:true},'not listed (or no longer listed)');
 assert.deepEqual(resolveGame([],'E2026:48',false),{key:'',unavailable:true},'an empty list holds no game');
 assert.deepEqual(resolveGame(list,'',true),{key:'',unavailable:true},'a malformed address');
});
