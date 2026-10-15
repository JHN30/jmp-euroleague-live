import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {io,type Socket} from 'socket.io-client';
const nextSocket=(socket:Socket,event:string):Promise<unknown[]>=>new Promise((resolve,reject)=>{const timer=setTimeout(()=>{socket.off(event,done);reject(Error('Socket event timeout: '+event));},3000);const done=(...args:unknown[])=>{clearTimeout(timer);resolve(args);};socket.once(event,done);});
import {fileURLToPath} from 'node:url';
import type {GameListing,GameState} from '../shared/model.ts';
test('REST, real Socket.IO updates, replay controls, and reconnect work together', {timeout:20000},async(t)=>{
 const port=32000+Math.floor(Math.random()*12000);const base=`http://127.0.0.1:${port}`;
 const processServer=spawn(process.execPath,['--import','tsx','server/index.ts','--replay','--production','--port',String(port)],{cwd:fileURLToPath(new URL('../',import.meta.url)),stdio:['ignore','pipe','pipe']});
 let output='';processServer.stdout.on('data',d=>output+=d);processServer.stderr.on('data',d=>output+=d);
 const socket=io(base,{autoConnect:false,transports:['websocket'],reconnection:false});
 try{
  for(let i=0;i<60;i++){try{if((await fetch(base+'/api/games')).ok)break;}catch{}if(processServer.exitCode!==null){if(output.includes('listen EPERM')){t.skip('Environment prohibits local listening sockets');return;}throw Error(output);}await delay(100);}
  const games=await (await fetch(base+'/api/games')).json() as GameListing[];assert.equal(games.length,1);assert.equal(games[0].mode,'replay');
  const html=await (await fetch(base)).text();assert.match(html,/JMP Live/);assert.match(html,/\/assets\//);
  const conn=nextSocket(socket,'connect');socket.connect();await conn;
  let next=nextSocket(socket,'snapshot');
  const ack=await socket.timeout(3000).emitWithAck('watch',games[0].key);assert.equal(ack.ok,true);const watched=(await next)[0] as GameState;assert.equal(watched.key,games[0].key);
  next=nextSocket(socket,'snapshot');await socket.timeout(3000).emitWithAck('replay-control',{action:'seek',position:watched.replay!.end});
  assert.deepEqual(((await next)[0] as GameState).data.header!.score,[100,82]);
  socket.disconnect();const reconnect=nextSocket(socket,'connect');socket.connect();await reconnect;
  next=nextSocket(socket,'snapshot');await socket.timeout(3000).emitWithAck('watch',games[0].key);assert.equal(((await next)[0] as GameState).phase,'final');
  const bad=await socket.timeout(3000).emitWithAck('watch','E2026:bogus');assert.equal(bad.error,'Unknown game');
  const invalid=await socket.timeout(3000).emitWithAck('replay-control',{action:'seek',position:'invalid'});assert.ok(invalid.error);
 }finally{socket.disconnect();if(processServer.exitCode===null){const exit=once(processServer,'exit');processServer.kill('SIGTERM');await exit;}}
});
