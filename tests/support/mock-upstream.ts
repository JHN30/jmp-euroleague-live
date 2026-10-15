// Test-only preload (`node --import tsx --import ./tests/support/mock-upstream.ts server/index.ts --live ...`).
// Replaces fetch for live.euroleague.net with the recorded E2026/48 bodies so a real server process polls
// deterministically without contacting EuroLeague. Every other URL is passed through untouched.
//  MOCK_UPSTREAM_START    ISO time in the recording to start from (default: an in-game moment).
//  MOCK_UPSTREAM_PATTERN  comma list cycled per endpoint request: change (next distinct stored body),
//                         same (repeat the last body), empty (200 with no body), 503, 429.
//                         Unset: replay the recorded observation sequence as it happened.
//  MOCK_UPSTREAM_DELAY_MS artificial response latency.
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {loadRecording} from '../../server/replay.ts';
import {endpoints,paths,type Endpoint,type RecordingEvent} from '../../shared/model.ts';
const recording=loadRecording(fileURLToPath(new URL('../../data/E2026-48.json.gz',import.meta.url)));
const start=Date.parse(process.env.MOCK_UPSTREAM_START??'2026-10-14T16:20:00Z');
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
globalThis.fetch=async(input,init)=>{
 const url=new URL(input instanceof Request?input.url:String(input));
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
