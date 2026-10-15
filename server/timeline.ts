import {gzipSync} from 'node:zlib';
import {GameStore} from './state.ts';
import {openAt} from './replay.ts';
import {endpoints,type EndpointData,type GameListing,type GameState,type ListPatch,type Recording,type Timeline,type TimelineChange} from '../shared/model.ts';
const json=(x:unknown)=>JSON.stringify(x);
const patch=<T>(previous:T[]|undefined,next:T[]):ListPatch<T>=>{
 let keep=0;const old=previous??[];
 while(keep<old.length&&keep<next.length&&json(old[keep])===json(next[keep]))keep++;
 return {keep,add:next.slice(keep)};
};
/** Game-data changes of a recording as frames the browser replays. Every endpoint is compared after each event because
 * derivePhase can rewrite the Header's OT period when PlaybyPlay changes. */
export function buildTimeline(recording:Recording):Timeline{
 const store=new GameStore(recording.season,recording.game,'replay');
 const emitted:Partial<EndpointData>={};let phase:GameState['phase']|undefined;
 const frames:Timeline['frames']=[];
 for(const event of recording.events){
  store.apply(event);
  const changes:TimelineChange={};let changed=false;
  for(const e of endpoints){
   const value=store.state.data[e];
   if(value===undefined||json(value)===json(emitted[e]))continue;
   const copy=structuredClone(value);changed=true;
   if(e==='playbyplay'){const p=copy as EndpointData['playbyplay'];changes.playbyplay={plays:patch(emitted.playbyplay?.plays,p.plays),actualPeriod:p.actualPeriod,ended:p.ended};}
   else if(e==='points')changes.points=patch(emitted.points,copy as EndpointData['points']);
   else (changes as Record<string,unknown>)[e]=copy;
   (emitted as Record<string,unknown>)[e]=copy;
  }
  if(changed||store.state.phase!==phase){phase=store.state.phase;frames.push({at:event.at,phase,changes});}
 }
 return {key:store.state.key,season:recording.season,game:recording.game,start:recording.events[0].at,end:recording.events.at(-1)!.at,open:openAt(recording),frames};
}
/** A finished game ready to serve: its listing and the timeline body, encoded once. */
export function finishedGame(recording:Recording){
 const timeline=buildTimeline(recording),body=Buffer.from(JSON.stringify(timeline));
 const final=new GameStore(recording.season,recording.game,'replay');for(const e of recording.events)final.apply(e);
 const listing:GameListing={key:timeline.key,season:timeline.season,game:timeline.game,mode:'playback',phase:final.state.phase,header:final.state.data.header};
 return {listing,timeline,body,gzip:gzipSync(body)};
}
