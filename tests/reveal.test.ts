import {test} from 'node:test';
import assert from 'node:assert/strict';
import {BURST_MS,FRESH_MS,INSTANT_OVER,reconcile,step,view,type RevealState} from '../frontend/src/lib/reveal.ts';
import type {Play} from '../shared/model.ts';
const play=(n:number,description='Play'):Play=>({id:`Q1:${n}`,order:n,period:'Q1',clock:'10:00',team:'HTA',player:'',playerId:'',description,type:'D',score:null});
const plays=(from:number,to:number)=>Array.from({length:to-from+1},(_,i)=>play(from+i));
const ids=(s:RevealState,list:Play[],now:number)=>view(s,'G',list,now).plays.map(p=>p.order);
// Runs the reveal clock until nothing is queued; returns the reveal time of each play.
function drain(s:RevealState,now:number){
 const times:number[]=[];
 for(let guard=0;s.queue.length&&guard<1000;guard++){const t=Math.max(now,s.lastAt+s.gap);const before=s.shown.length;s=step(s,t);if(s.shown.length>before)times.push(t);now=t;}
 return {s,times};
}
test('the first state and a different game show everything at once, nothing highlighted',()=>{
 const s=reconcile(null,'G',plays(1,40),0);
 assert.deepEqual(ids(s,plays(1,40),0),plays(1,40).map(p=>p.order));assert.equal(view(s,'G',plays(1,40),0).fresh.size,0);
 const other=reconcile(s,'H',plays(1,3),100);assert.equal(other.queue.length,0);assert.equal(view(other,'H',plays(1,3),100).plays.length,3);
 assert.equal(view(s,'H',plays(1,3),100).plays.length,3,'a state for another game never hides plays');
});
test('one new play appears immediately and stays highlighted for five seconds',()=>{
 let s=reconcile(null,'G',plays(1,10),0);s=reconcile(s,'G',plays(1,11),1000);
 const v=view(s,'G',plays(1,11),1000);
 assert.equal(v.plays.length,11);assert.deepEqual([...v.fresh],['Q1:11']);assert.equal(v.pending,0);assert.equal(v.nextAt,1000+FRESH_MS);
 assert.equal(view(s,'G',plays(1,11),1000+FRESH_MS-1).fresh.size,1);assert.equal(view(s,'G',plays(1,11),1000+FRESH_MS).fresh.size,0);
});
test('five new plays reveal oldest first, 800 ms apart, with pending counting down',()=>{
 let s=reconcile(null,'G',plays(1,10),0);s=reconcile(s,'G',plays(1,15),1000);
 assert.deepEqual(ids(s,plays(1,15),1000).slice(-1),[11]);assert.equal(view(s,'G',plays(1,15),1000).pending,4);assert.equal(s.burst,5);
 assert.equal(view(s,'G',plays(1,15),1000).nextAt,1800);
 const pending:number[]=[];let now=1000;
 const {times}=drain(s,now);assert.deepEqual(times,[1800,2600,3400,4200]);
 for(const t of times){s=step(s,t);pending.push(view(s,'G',plays(1,15),t).pending);now=t;}
 assert.deepEqual(pending,[3,2,1,0]);assert.deepEqual(ids(s,plays(1,15),now),plays(1,15).map(p=>p.order));
 assert.equal(step(s,now-1),s,'nothing reveals before its gap');
});
test('a burst of fifteen finishes within six seconds',()=>{
 let s=reconcile(null,'G',plays(1,10),0);s=reconcile(s,'G',plays(1,25),1000);
 const {s:done,times}=drain(s,1000);
 assert.equal(times.length,14);assert.ok(times.at(-1)!-1000<=BURST_MS,`${times.at(-1)!-1000} ms`);assert.equal(done.shown.length,25);
});
test('more than twenty new plays show at once without highlighting',()=>{
 let s=reconcile(null,'G',plays(1,10),0);s=reconcile(s,'G',plays(1,10+INSTANT_OVER+1),1000);
 const v=view(s,'G',plays(1,31),1000);assert.equal(v.plays.length,31);assert.equal(v.fresh.size,0);assert.equal(v.pending,0);assert.equal(v.nextAt,null);
 s=reconcile(reconcile(null,'G',plays(1,10),0),'G',plays(1,10+INSTANT_OVER),1000);assert.equal(view(s,'G',plays(1,30),1000).pending,INSTANT_OVER-1,'twenty still reveal');
});
test('plays removed upstream leave the view and the queue; changed plays update in place',()=>{
 let s=reconcile(null,'G',plays(1,10),0);s=reconcile(s,'G',plays(1,15),1000);
 const corrected=[...plays(1,4),play(5,'Corrected'),...plays(6,12),...plays(14,15)];
 s=reconcile(s,'G',corrected,1100);
 assert.ok(!s.queue.includes('Q1:13'));assert.equal(view(s,'G',corrected,1100).plays.find(p=>p.order===5)!.description,'Corrected');
 const back=plays(1,6);s=reconcile(s,'G',back,1200);
 const v=view(s,'G',back,1200);assert.deepEqual(v.plays.map(p=>p.order),[1,2,3,4,5,6]);assert.equal(v.pending,0);
 assert.ok(!Object.keys(s.freshAt).includes('Q1:11'),'removed plays lose their highlight');
});
test('new plays arriving mid-burst join the queue and the whole queue still finishes within six seconds',()=>{
 let s=reconcile(null,'G',plays(1,10),0);s=reconcile(s,'G',plays(1,14),1000);
 s=step(s,1800);s=reconcile(s,'G',plays(1,24),2000);
 const {s:done,times}=drain(s,2000);
 assert.equal(done.shown.length,24);assert.ok(times.at(-1)!-2000<=BURST_MS);
});
