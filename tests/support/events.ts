// Reads a Server-Sent Events stream with fetch, as the page's EventSource does (Node 22 has no stable EventSource).
import type {GameState,GameUpdate} from '../../shared/model.ts';
import {applyUpdate} from '../../frontend/src/lib/changes.ts';
export type SseEvent={event:string;data:unknown};
export type Stream={status:number;events:SseEvent[];on:<T>(event:string,fn:(data:T)=>void)=>void;next:<T>(event:string,ms?:number)=>Promise<T>;first:<T>(event:string,ms?:number)=>Promise<T>;ended:Promise<void>;close:()=>void};
const parse=(block:string):SseEvent|null=>{
 let event='message';const data:string[]=[];
 for(const line of block.split('\n')){if(line.startsWith('event: '))event=line.slice(7);else if(line.startsWith('data: '))data.push(line.slice(6));}
 return data.length?{event,data:JSON.parse(data.join('\n'))}:null;
};
/** Opens `/api/games/<season>/<game>/events`. Listeners also receive events that arrived before they were added. */
export async function openStream(base:string,key:string,headers:Record<string,string>={}):Promise<Stream>{
 const [season,game]=key.split(':');const abort=new AbortController();
 const res=await fetch(`${base}/api/games/${season}/${game}/events`,{headers,signal:abort.signal});
 const events:SseEvent[]=[],listeners:{event:string;fn:(data:unknown)=>void}[]=[];
 const ended=(async()=>{
  if(!res.ok||!res.body)return;
  const decoder=new TextDecoder(),reader=res.body.getReader();let buffer='';
  try{
   for(let chunk=await reader.read();!chunk.done;chunk=await reader.read()){
    buffer+=decoder.decode(chunk.value,{stream:true});
    for(let i=buffer.indexOf('\n\n');i>=0;i=buffer.indexOf('\n\n')){
     const e=parse(buffer.slice(0,i));buffer=buffer.slice(i+2);
     if(e){events.push(e);for(const l of listeners)if(l.event===e.event)l.fn(e.data);}
    }
   }
  }catch{}
 })();
 const on=<T>(event:string,fn:(data:T)=>void)=>{const add=(data:unknown)=>fn(data as T);for(const e of events)if(e.event===event)add(e.data);listeners.push({event,fn:add});};
 const next=<T>(event:string,ms=3000)=>new Promise<T>((resolve,reject)=>{
  const timer=setTimeout(()=>reject(Error('Stream event timeout: '+event)),ms);
  listeners.push({event,fn:(data)=>{clearTimeout(timer);resolve(data as T);}});
 });
 const first=<T>(event:string,ms=3000)=>{const e=events.find(x=>x.event===event);return e?Promise.resolve(e.data as T):next<T>(event,ms);};
 return {status:res.status,events,on,next,first,ended,close:()=>abort.abort()};
}
/** The viewer's state after the open snapshot and after every applied update, as the page rebuilds it; `failed` lists updates that did not apply. */
export function follow(stream:Stream){
 const states:GameState[]=[],updates:GameUpdate[]=[],failed:number[]=[];
 stream.on('snapshot',(s:GameState)=>states.push(s));
 stream.on('update',(u:GameUpdate)=>{updates.push(u);const next=applyUpdate(states.at(-1)??null,u);if(next)states.push(next);else failed.push(u.revision);});
 return {states,updates,failed};
}
