// Test-only preload (`node --import tsx --import ./tests/support/mock-upstream.ts backend/src/index.ts --live ...`).
// Replaces fetch for live.euroleague.net with the recorded E2026/66 bodies so a real server process polls
// deterministically without contacting EuroLeague. Every other URL is passed through untouched.
//  MOCK_UPSTREAM_START    ISO time in the recording to start from (default: an in-game moment).
//  MOCK_UPSTREAM_PATTERN  comma list cycled per endpoint request: change (next distinct stored body),
//                         same (repeat the last body), empty (200 with no body), 503, 429.
//                         Unset: replay the recorded observation sequence as it happened.
//  MOCK_UPSTREAM_DELAY_MS artificial response latency.
//  MOCK_SCHEDULE          the v2 season schedule: unset or `fail` answers 503, `429` answers 429, otherwise a JSON map
//                         of game code to seconds from the request until its start, e.g. {"48":1500}. The body also
//                         holds entries with bad dates and other codes, which the server must skip.
//  MOCK_UPSTREAM_TRACE    set to 1 to print `mock-upstream <host><path>` (plus ` gamecode=<n>` for game requests) on stderr
//                         for every upstream request.
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {loadRecording} from '../../backend/src/recordings.ts';
import {endpoints,paths,type Endpoint,type RecordingEvent} from '../../shared/model.ts';
// IPC lets recording tests finish synchronous writes before shutdown, including on Windows.
if(process.send)process.on('message',message=>{
 if(message==='shutdown'){process.disconnect();process.emit('SIGTERM');}
});
const recording=loadRecording(fileURLToPath(new URL('../../backend/data/E2026-66.json.gz',import.meta.url)));
const start=Date.parse(process.env.MOCK_UPSTREAM_START??'2026-10-22T19:06:00Z');
const pattern=process.env.MOCK_UPSTREAM_PATTERN?.split(',').map(s=>s.trim()).filter(Boolean);
const latency=Number(process.env.MOCK_UPSTREAM_DELAY_MS??0);
type Feed={endpoint:Endpoint;events:RecordingEvent[];bodies:unknown[];index:number;step:number;last:unknown};
const feeds=new Map<string,Feed>();
for(const endpoint of endpoints){
 const all=recording.events.filter(e=>e.endpoint===endpoint);
 const before=all.filter(e=>e.at<start&&e.data!==undefined).at(-1);
 const bodies=all.filter(e=>e.at>=start&&e.data!==undefined).map(e=>e.data);
 feeds.set(`/api/${paths[endpoint]}`,{endpoint,events:all.filter(e=>e.at>=start),bodies,index:0,step:0,last:before?.data??bodies[0]});
}
const respond=(body:string,status=200)=>new Response(body,{status,headers:{'content-type':'application/json'}});
const original=globalThis.fetch;
const schedule=process.env.MOCK_SCHEDULE;
const scheduleBody=()=>{
 const starts=JSON.parse(schedule!) as Record<string,number>;
 const data:unknown[]=[{gameCode:1,utcDate:'not a date'},{gameCode:'2',utcDate:'2026-10-01T18:00:00Z'},{gameCode:3},{gameCode:380,utcDate:'2027-05-01T18:00:00Z'}];
 // Names, round, and venue as the real schedule gives them; no club codes, so the recorded game keeps its own teams.
 for(const [code,seconds] of Object.entries(starts))data.push({gameCode:Number(code),utcDate:new Date(Date.now()+seconds*1000).toISOString(),round:9,local:{club:{name:'Crvena Zvezda Meridianbet Belgrade'}},road:{club:{name:'FC Bayern Munich'}},venue:{name:'BELGRADE ARENA'}});
 return JSON.stringify({data,total:data.length});
};
globalThis.fetch=async(input,init)=>{
 const url=new URL(input instanceof Request?input.url:String(input));
 if(process.env.MOCK_UPSTREAM_TRACE==='1'&&url.hostname.endsWith('euroleague.net'))process.stderr.write(`mock-upstream ${url.hostname}${url.pathname}${url.searchParams.has('gamecode')?` gamecode=${url.searchParams.get('gamecode')}`:''}\n`);
 if(url.hostname==='api-live.euroleague.net'){
  if(latency)await delay(latency);
  if(!url.pathname.endsWith('/games'))return respond('',404);
  if(!schedule||schedule==='fail')return respond('',503);
  return schedule==='429'?respond('',429):respond(scheduleBody());
 }
 if(url.hostname!=='live.euroleague.net')return original(input,init);
 if(latency)await delay(latency);
 const feed=feeds.get(url.pathname);
 if(!feed)return respond('',404);
 if(pattern){
  const action=pattern[feed.step++%pattern.length];
  if(action==='change'){feed.last=feed.bodies[Math.min(feed.index++,feed.bodies.length-1)];return respond(JSON.stringify(feed.last));}
  if(action==='same')return respond(feed.last===undefined?'':JSON.stringify(feed.last));
  if(action==='empty')return respond('');
  return respond('',Number(action));
 }
 const event=feed.events[Math.min(feed.index++,feed.events.length-1)];
 if(event?.data!==undefined)feed.last=event.data;
 const body=!event||event.error==='Empty response body'||feed.last===undefined?'':JSON.stringify(feed.last);
 return respond(body,event?.httpStatus??200);
};
