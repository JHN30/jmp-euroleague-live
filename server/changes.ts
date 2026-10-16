import {endpoints,type EndpointData,type GameState,type GameUpdate,type ListPatch,type TimelineChange} from '../shared/model.ts';
const json=(x:unknown)=>JSON.stringify(x);
const patch=<T>(previous:T[]|undefined,next:T[]):ListPatch<T>=>{
 let keep=0;const old=previous??[];
 while(keep<old.length&&keep<next.length&&json(old[keep])===json(next[keep]))keep++;
 return {keep,add:next.slice(keep)};
};
/** The endpoints whose normalized data differs, as copies; PlaybyPlay plays and Points as list patches. Undefined when equal. */
export function diffData(previous:Partial<EndpointData>,next:Partial<EndpointData>):TimelineChange|undefined{
 const changes:TimelineChange={};let changed=false;
 for(const e of endpoints){
  const value=next[e];
  if(value===undefined||json(value)===json(previous[e]))continue;
  const copy=structuredClone(value);changed=true;
  if(e==='playbyplay'){const p=copy as EndpointData['playbyplay'];changes.playbyplay={plays:patch(previous.playbyplay?.plays,p.plays),actualPeriod:p.actualPeriod,ended:p.ended};}
  else if(e==='points')changes.points=patch(previous.points,copy as EndpointData['points']);
  else (changes as Record<string,unknown>)[e]=copy;
 }
 return changed?changes:undefined;
}
/** Everything a viewer holding `previous` needs to reach `next`; null when nothing differs. */
export function diffState(previous:GameState,next:GameState):GameUpdate|null{
 const update:GameUpdate={key:next.key,from:previous.revision,revision:next.revision,sourceTime:next.sourceTime};
 let changed=previous.revision!==next.revision||previous.sourceTime!==next.sourceTime;
 const sources:NonNullable<GameUpdate['sources']>={};
 for(const e of endpoints)if(json(previous.sources[e])!==json(next.sources[e])){sources[e]=structuredClone(next.sources[e]);changed=true;}
 if(Object.keys(sources).length)update.sources=sources;
 const data=diffData(previous.data,next.data);
 if(data){update.data=data;changed=true;}
 if(previous.phase!==next.phase){update.phase=next.phase;changed=true;}
 if(previous.halted!==next.halted){update.halted=next.halted;changed=true;}
 if(json(previous.schedule)!==json(next.schedule)&&next.schedule){update.schedule=structuredClone(next.schedule);changed=true;}
 if(json(previous.replay)!==json(next.replay)){update.replay=structuredClone(next.replay);changed=true;}
 return changed?update:null;
}
