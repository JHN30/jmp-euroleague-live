import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {GameStore} from './state.ts';
import type {Recording} from '../shared/model.ts';
export const loadRecording = (path:string):Recording => JSON.parse(gunzipSync(readFileSync(path)).toString('utf8'));
// Open on a recorded in-game moment. Seeking to the beginning exercises empty pregame bodies.
export const openAt=(r:Recording)=>Math.max(r.events[0].at,Math.min(r.events.at(-1)!.at,Date.parse('2026-10-14T16:20:00Z')));
export class Replay {
 store:GameStore;position:number;start:number;end:number;index=0;playing=false;speed=60;
 constructor(public recording:Recording){
  if(!recording.events.length)throw Error('Recording has no events');
  this.store=new GameStore(recording.season,recording.game,'replay');
  this.start=recording.events[0].at;this.end=recording.events.at(-1)!.at;this.position=this.start;
  this.seek(openAt(recording));
 }
 seek(at:number){
  this.position=Math.max(this.start,Math.min(this.end,at));this.index=0;
  this.store=new GameStore(this.recording.season,this.recording.game,'replay');
  this.consume();
 }
 consume(){while(this.index<this.recording.events.length&&this.recording.events[this.index].at<=this.position)this.store.apply(this.recording.events[this.index++]);this.sync();}
 sync(){this.store.state.replay={start:this.start,end:this.end,position:this.position,playing:this.playing,speed:this.speed};}
 tick(ms:number){if(!this.playing)return false;this.position=Math.min(this.end,this.position+ms*this.speed);if(this.position===this.end)this.playing=false;this.consume();return true;}
 control(input:unknown){
  if(!input||typeof input!=='object')throw Error('Invalid replay command');
  const c=input as Record<string,unknown>;
  if(c.action==='seek'&&typeof c.position==='number'&&Number.isFinite(c.position))this.seek(c.position);
  else if(c.action==='play')this.playing=this.position<this.end;
  else if(c.action==='pause')this.playing=false;
  else if(c.action==='speed'&&[1,30,60,300].includes(Number(c.speed)))this.speed=Number(c.speed);
  else throw Error('Invalid replay command');
  this.sync();
 }
}
