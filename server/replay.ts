import {readdirSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {GameStore} from './state.ts';
import type {Recording} from '../shared/model.ts';
export const loadRecording = (path:string):Recording => JSON.parse(gunzipSync(readFileSync(path)).toString('utf8'));
const OPEN_AFTER_TIP_OFF_MS=20*60_000;
/**
 * The recorded moments a viewer jumps to: tip-off is the first event after which the game has a play-by-play play (the
 * recording start when it never does), and the page opens 20 minutes later, clamped to the recording. Seeking to the
 * beginning exercises empty pregame bodies; opening in-game shows the app working.
 */
export function gameMoments(r:Recording){
 const start=r.events[0].at,end=r.events.at(-1)!.at;
 const store=new GameStore(r.season,r.game,'replay');
 let tipOff=start;
 for(const e of r.events){store.apply(e);if(store.state.data.playbyplay?.plays.length){tipOff=e.at;break;}}
 return {tipOff,open:Math.max(start,Math.min(end,tipOff+OPEN_AFTER_TIP_OFF_MS))};
}
/** Every `<season>-<game>.json.gz` in a folder, ordered by season then numeric game; a file that cannot be loaded is reported, not fatal. */
export function loadRecordings(dir:string){
 const loaded:Recording[]=[],warnings:string[]=[];
 const names=readdirSync(dir).filter(f=>/^E\d{4}-\d{1,4}\.json\.gz$/.test(f));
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
export class Replay {
 moments:{tipOff:number;open:number};store:GameStore;position:number;start:number;end:number;index=0;playing=false;speed=10;
 constructor(public recording:Recording){
  if(!recording.events.length)throw Error('Recording has no events');
  this.store=new GameStore(recording.season,recording.game,'replay');
  this.start=recording.events[0].at;this.end=recording.events.at(-1)!.at;this.position=this.start;
  this.moments=gameMoments(recording);
  this.seek(this.moments.open);
 }
 seek(at:number){
  this.position=Math.max(this.start,Math.min(this.end,at));this.index=0;
  this.store=new GameStore(this.recording.season,this.recording.game,'replay');
  this.consume();
 }
 consume(){while(this.index<this.recording.events.length&&this.recording.events[this.index].at<=this.position)this.store.apply(this.recording.events[this.index++]);this.sync();}
 sync(){this.store.state.replay={start:this.start,end:this.end,tipOff:this.moments.tipOff,position:this.position,playing:this.playing,speed:this.speed};}
 tick(ms:number){if(!this.playing)return false;this.position=Math.min(this.end,this.position+ms*this.speed);if(this.position===this.end)this.playing=false;this.consume();return true;}
 control(input:unknown){
  if(!input||typeof input!=='object')throw Error('Invalid replay command');
  const c=input as Record<string,unknown>;
  if(c.action==='seek'&&typeof c.position==='number'&&Number.isFinite(c.position))this.seek(c.position);
  else if(c.action==='play')this.playing=this.position<this.end;
  else if(c.action==='pause')this.playing=false;
  else if(c.action==='speed'&&[1,2,5,10,30,50].includes(Number(c.speed)))this.speed=Number(c.speed);
  else throw Error('Invalid replay command');
  this.sync();
 }
}
