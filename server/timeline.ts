import {gzipSync} from 'node:zlib';
import {GameStore} from './state.ts';
import {openAt} from './replay.ts';
import {diffData} from './changes.ts';
import type {EndpointData,GameListing,GameState,Recording,Timeline} from '../shared/model.ts';
/** Game-data changes of a recording as frames the browser replays. Every endpoint is compared after each event because
 * derivePhase can rewrite the Header's OT period when PlaybyPlay changes. */
export function buildTimeline(recording:Recording):Timeline{
 const store=new GameStore(recording.season,recording.game,'replay');
 let emitted:Partial<EndpointData>={},phase:GameState['phase']|undefined;
 const frames:Timeline['frames']=[];
 for(const event of recording.events){
  store.apply(event);
  const changes=diffData(emitted,store.state.data);
  if(changes)emitted=structuredClone(store.state.data);
  if(changes||store.state.phase!==phase){phase=store.state.phase;frames.push({at:event.at,phase,changes:changes??{}});}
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
