import {setTimeout as delay} from 'node:timers/promises';
import {endpoints,paths,type Endpoint,type SourceState} from '../shared/model.ts';
import {GameStore,type Outcome} from './state.ts';
// body is the raw text only when it parsed as JSON; error covers HTTP, network, empty, JSON, and schema failures.
export type FetchResult={outcome:Outcome;httpStatus:number;durationMs:number;bytes:number;startedAt:number;body:string|null;error:string|null;age:string;etag:string;cacheControl:string};
export const REQUEST_GAP_MS=400,LOOP_TICK_MS=250,MAX_BACKOFF_MS=5*60_000,FINAL_MIN_MS=60_000,FINAL_WINDOW_MS=10*60_000;
export const coreEndpoints:readonly Endpoint[]=['header','boxscore','playbyplay'];
export async function fetchEndpoint(store:GameStore,endpoint:Endpoint,fetcher:typeof fetch=fetch,signal?:AbortSignal):Promise<FetchResult>{
 const url=new URL(`https://live.euroleague.net/api/${paths[endpoint]}`);
 url.search=new URLSearchParams({gamecode:store.state.game,seasoncode:store.state.season}).toString();
 let httpStatus=0,bytes=0,outcome:Outcome,json:string|null=null,error:string|null=null,age='',etag='',cacheControl='';
 const startedAt=Date.now(),started=performance.now();
 try{
  // Same request headers as the research monitor, so recordings are comparable with earlier runs.
  const response=await fetcher(url,{headers:{'Cache-Control':'no-cache',Pragma:'no-cache'},signal:signal?AbortSignal.any([signal,AbortSignal.timeout(10000)]):AbortSignal.timeout(10000)});httpStatus=response.status;
  age=response.headers.get('age')??'';etag=response.headers.get('etag')??'';cacheControl=response.headers.get('cache-control')??'';
  const body=await response.text();bytes=Buffer.byteLength(body);
  if(!response.ok)throw Error(`HTTP ${httpStatus}`);
  if(!body.trim())throw Error('Empty response body');
  const data:unknown=JSON.parse(body);json=body;
  outcome=store.apply({at:Date.now(),endpoint,httpStatus,data});
  if(outcome==='error')error=store.state.sources[endpoint].error;
 }catch(e){error=e instanceof Error?e.message:String(e);outcome=store.apply({at:Date.now(),endpoint,httpStatus,error});}
 return {outcome,httpStatus,durationMs:Math.round(performance.now()-started),bytes,startedAt,body:json,error,age,etag,cacheControl};
}
export function nextPollDelay(source:SourceState,endpoint:Endpoint,interval:number,final=false){
 const base=coreEndpoints.includes(endpoint)?interval:interval*2;
 const slow=final?Math.max(base,FINAL_MIN_MS):base;
 return source.status==='ok'?slow:Math.min(MAX_BACKOFF_MS,slow*2**Math.min(source.failures,4));
}
// One-line description of the cadence an interval produces, printed at startup.
export function describeSchedule(interval:number){
 const s=(ms:number)=>`${+(ms/1000).toFixed(1)}s`;
 return `core ${coreEndpoints.join('/')} every ${s(interval)}, supplementary every ${s(interval*2)}; failures/empty bodies back off ×2 per consecutive failure (max ×16, cap ${s(MAX_BACKOFF_MS)}); final games ≥${s(FINAL_MIN_MS)} for ${s(FINAL_WINDOW_MS)}; ${REQUEST_GAP_MS}ms between requests`;
}
export const timestamp=()=>new Date().toISOString();
const pad=(v:string|number,n:number)=>String(v).padEnd(n);
// One sequential scheduler for every configured game and endpoint. Visitors never add upstream requests.
export class Poller {
 stop=new AbortController(); blocked=false;next=new Map<string,number>();finalSince=new Map<string,number>();finished=new Set<string>();
 constructor(public stores:GameStore[],public interval:number,public changed:(s:GameStore)=>void,public log:(line:string)=>void=console.log,public observe?:(store:GameStore,endpoint:Endpoint,result:FetchResult)=>void){}
 async run(){
  while(!this.stop.signal.aborted&&!this.blocked){
   for(const store of this.stores){
    if(this.stop.signal.aborted||this.blocked)break;
    if(store.state.phase==='final'){
     if(!this.finalSince.has(store.state.key))this.finalSince.set(store.state.key,Date.now());
     if(Date.now()-this.finalSince.get(store.state.key)!>FINAL_WINDOW_MS){
      if(!this.finished.has(store.state.key)){
       this.finished.add(store.state.key);for(const s of Object.values(store.state.sources))s.nextCheckAt=null;
       this.log(`${timestamp()} ${store.state.key} final for ${FINAL_WINDOW_MS/60_000} min: polling finished for this game`);this.changed(store);
      }
      continue;
     }
    }else{this.finalSince.delete(store.state.key);this.finished.delete(store.state.key);}
    for(const endpoint of endpoints){
     if(this.stop.signal.aborted||this.blocked)break;
     const key=`${store.state.key}:${endpoint}`;
     if((this.next.get(key)??0)>Date.now())continue;
     const result=await fetchEndpoint(store,endpoint,fetch,this.stop.signal);
     if(this.stop.signal.aborted)break;
     this.observe?.(store,endpoint,result);
     const s=store.state.sources[endpoint];
     const backoff=nextPollDelay(s,endpoint,this.interval,store.state.phase==='final');
     this.next.set(key,Date.now()+backoff);
     if(store.state.halted){this.blocked=true;for(const game of this.stores){game.state.halted=true;for(const src of Object.values(game.state.sources))src.nextCheckAt=null;}}
     else s.nextCheckAt=new Date(Date.now()+backoff).toISOString();
     this.log(`${timestamp()} ${pad(store.state.key,10)} ${pad(endpoint,15)} HTTP ${pad(result.httpStatus||'---',3)} ${String(result.durationMs).padStart(5)}ms ${String(result.bytes).padStart(8)}B ${pad(result.outcome,9)} ${this.blocked?'next —':`next ${(backoff/1000).toFixed(1)}s`}${s.failures?` (failures ${s.failures})`:''}${s.error&&result.outcome!=='empty'?` ${s.error}`:''}`);
     if(this.blocked)this.log(`${timestamp()} ACCESS RESTRICTED: HTTP ${result.httpStatus} from ${store.state.key} ${endpoint}. All polling stopped for every game; review before restarting.`);
     this.changed(store);
     if(this.blocked){for(const game of this.stores)if(game!==store)this.changed(game);break;}
     await delay(REQUEST_GAP_MS,undefined,{signal:this.stop.signal}).catch(()=>{});
    }
   }
   await delay(LOOP_TICK_MS,undefined,{signal:this.stop.signal}).catch(()=>{});
  }
 }
}
