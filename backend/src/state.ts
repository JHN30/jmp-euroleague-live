import {endpoints,emptySource,RECENT_CHECKS,type Endpoint,type EndpointData,type GameMode,type GameSchedule,type GameState,type RecordingEvent,periodLabel} from '../../shared/model.ts';
import {normalize} from './adapters.ts';
// What one observation did to an endpoint: first valid data, a meaningful change, a valid repeat, or a failure.
export type Outcome='baseline'|'changed'|'unchanged'|'empty'|'error'|'blocked';
export class GameStore {
 state:GameState;
 constructor(season:string,game:string,mode:GameMode){
  this.state={key:`${season}:${game}`,season,game,mode,revision:0,sourceTime:new Date().toISOString(),phase:'waiting',sources:Object.fromEntries(endpoints.map(e=>[e,emptySource()])) as GameState['sources'],data:{},halted:false};
 }
 /** Applies one observation; `ms` is its response time, when the live poller measured one. */
 apply(event:RecordingEvent,ms?:number):Outcome{
  const s=this.state.sources[event.endpoint],at=new Date(event.at).toISOString();let outcome:Outcome='unchanged';
  s.checkedAt=at;s.httpStatus=event.httpStatus;this.state.sourceTime=at;
  if(event.httpStatus===403||event.httpStatus===429){s.status='blocked';s.error=`HTTP ${event.httpStatus}: polling stopped`;this.state.halted=true;s.failures++;outcome='blocked';}
  else if(event.error){s.status=event.error==='Empty response body'?'empty':'error';s.error=event.error;s.failures++;outcome=s.status;}
  else {
   try {
    if(event.data!==undefined){
     const previous=this.state.data[event.endpoint];
     const normalized=normalize(event.endpoint,event.data,previous);
     if(JSON.stringify(previous)!==JSON.stringify(normalized)){
      // The endpoint and normalized value are coupled by normalize().
      (this.state.data as Record<Endpoint,EndpointData[Endpoint]>)[event.endpoint]=normalized;s.changedAt=at;outcome=previous===undefined?'baseline':'changed';
     }
    }
    if(this.state.data[event.endpoint]!==undefined){s.status='ok';s.error=null;s.validAt=at;s.failures=0;}
   }catch(e){s.status='error';s.error=e instanceof Error?e.message:String(e);s.failures++;outcome='error';}
  }
  s.ms=ms??null;s.total++;if(outcome==='empty'||outcome==='error'||outcome==='blocked')s.failed++;
  s.recent=[...s.recent,{outcome:outcome==='baseline'?'changed':outcome,at}].slice(-RECENT_CHECKS);
  this.derivePhase();this.state.revision++;
  return outcome;
 }
 /** Records a scheduled start; the revision moves only when it changed, so viewers get exactly one update. */
 setSchedule(schedule:GameSchedule){
  if(JSON.stringify(this.state.schedule)===JSON.stringify(schedule))return;
  this.state.schedule=schedule;this.state.revision++;
 }
 derivePhase(){
  const h=this.state.data.header,p=this.state.data.playbyplay;
  if(!h){this.state.phase='waiting';return;}
  if(h.period.startsWith('OT')&&p&&p.actualPeriod>=5)h.period=periodLabel(Math.max(p.actualPeriod,4+Number(h.period.slice(2))));
  const elapsed=Number(h.elapsed.split(':')[0]);
  const ended=p?.ended===true;
  if(!h.live&&(ended||elapsed>=40))this.state.phase='final';
  else if(ended)this.state.phase='finalizing';
  else if(elapsed===0&&!h.period&&h.score.every(n=>n===0)&&!p?.plays.some(x=>x.type!=='BP'))this.state.phase='pregame';
  else this.state.phase='in-progress';
 }
}
