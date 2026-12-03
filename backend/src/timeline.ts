import {gzipSync} from 'node:zlib';
import {GameStore} from './state.ts';
import {gameMoments,timedEvents} from './recordings.ts';
import {diffData} from './changes.ts';
import type {EndpointData,GameListing,GameState,Recording,Timeline} from '../../shared/model.ts';
/** Game-data changes of a recording as frames the browser replays. Every endpoint is compared after each event because
 * derivePhase can rewrite the Header's OT period when PlaybyPlay changes. */
export function buildTimeline(recording:Recording):Timeline{
 const store=new GameStore(recording.season,recording.game,'playback');
 let emitted:Partial<EndpointData>={},phase:GameState['phase']|undefined;
 const start=recording.events[0].at;
 let end=start;
 const frames:Timeline['frames']=[];
 for(const event of timedEvents(recording)){
  end=event.at;
  store.apply(event);
  const changes=diffData(emitted,store.state.data);
  if(changes)emitted=structuredClone(store.state.data);
  if(changes||store.state.phase!==phase){phase=store.state.phase;frames.push({at:event.at,phase,changes:changes??{}});}
 }
 return {key:store.state.key,season:recording.season,game:recording.game,start,end,...gameMoments(recording),frames};
}
/**
 * A finished game ready to serve: its listing now, and the timeline body, encoded once on first use. Building a timeline
 * takes about two seconds, so a server holding many games starts at once and pays for a game when it is first requested.
 */
export function finishedGame(recording:Recording){
 const final=new GameStore(recording.season,recording.game,'playback');for(const e of recording.events)final.apply(e);
 const listing:GameListing={key:final.state.key,season:recording.season,game:recording.game,mode:'playback',phase:final.state.phase,header:final.state.data.header};
 let built:{timeline:Timeline;body:Buffer;gzip:Buffer}|undefined;
 const build=()=>built??=(()=>{const timeline=buildTimeline(recording),body=Buffer.from(JSON.stringify(timeline));return {timeline,body,gzip:gzipSync(body)};})();
 return {listing,get timeline(){return build().timeline;},get body(){return build().body;},get gzip(){return build().gzip;}};
}
