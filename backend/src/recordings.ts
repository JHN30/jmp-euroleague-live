import {readdirSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {GameStore} from './state.ts';
import type {Recording} from '../../shared/model.ts';
export const loadRecording = (path:string):Recording => JSON.parse(gunzipSync(readFileSync(path)).toString('utf8'));
const OPEN_AFTER_TIP_OFF_MS=20*60_000;
/**
 * The recorded moments a viewer jumps to: tip-off is the first event after which the game has a play-by-play play (the
 * recording start when it never does), and the page opens 20 minutes later, clamped to the recording. Seeking to the
 * beginning exercises empty pregame bodies; opening in-game shows the app working.
 */
export function gameMoments(r:Recording){
 const start=r.events[0].at,end=r.events.at(-1)!.at;
 const store=new GameStore(r.season,r.game,'playback');
 let tipOff=start;
 for(const e of r.events){store.apply(e);if(store.state.data.playbyplay?.plays.length){tipOff=e.at;break;}}
 return {tipOff,open:Math.max(start,Math.min(end,tipOff+OPEN_AFTER_TIP_OFF_MS))};
}
/** The `<season>-<game>.json.gz` file names in a folder, without reading them. */
export const recordingFiles=(dir:string)=>readdirSync(dir).filter(f=>/^E\d{4}-\d{1,4}\.json\.gz$/.test(f));
/**
 * Every `<season>-<game>.json.gz` in a folder, or only the file names in `only` (others are never opened), ordered by
 * season then numeric game; a file that cannot be loaded is reported, not fatal.
 */
export function loadRecordings(dir:string,only?:string[]){
 const loaded:Recording[]=[],warnings:string[]=[];
 const names=recordingFiles(dir).filter(f=>!only||only.includes(f));
 for(const name of names){
  try{
   const r=loadRecording(join(dir,name));
   if(!r.events?.length)throw Error('no events');
   loaded.push(r);
  }catch(e){warnings.push(`${name} skipped: ${e instanceof Error?e.message:String(e)}`);}
 }
 loaded.sort((a,b)=>a.season.localeCompare(b.season)||Number(a.game)-Number(b.game));
 return {recordings:loaded,warnings};
}
