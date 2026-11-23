import {test} from 'node:test';
import assert from 'node:assert/strict';
import {blendSeries,canAnimateSeries,countUpValue} from '../frontend/src/lib/tween.ts';

test('a count-up starts at the old value and ends exactly on the new one',()=>{
 assert.equal(countUpValue(3,10,0),3);
 assert.equal(countUpValue(3,10,1),10);
 assert.equal(countUpValue(0,1,0.5)>=0,true);
});
test('progress outside 0 to 1 is clamped',()=>{
 assert.equal(countUpValue(2,8,-1),2);
 assert.equal(countUpValue(2,8,5),8);
});
test('the value rises monotonically in whole numbers',()=>{
 let last=4;
 for(let i=0;i<=20;i++){const v=countUpValue(4,40,i/20);assert.ok(Number.isInteger(v)&&v>=last&&v<=40);last=v;}
 assert.ok(countUpValue(4,40,0.5)>22,'easing out is past the linear midpoint');
});
test('equal or falling targets show the target at once',()=>{
 assert.equal(countUpValue(5,5,0.3),5);
 assert.equal(countUpValue(9,4,0),4);
});
const S=(minutes:number[],home:number[],away:number[])=>({minutes,home,away});
const base=S([0,1,2],[0,3,7],[0,2,5]);
test('only a normal advance can animate',()=>{
 assert.equal(canAnimateSeries(base,S([0,1,2],[0,3,7],[0,2,5])),false,'identical');
 assert.equal(canAnimateSeries(base,S([0,1,2],[0,3,9],[0,2,5])),true,'last point rises');
 assert.equal(canAnimateSeries(base,S([0,1,2,3],[0,3,7,10],[0,2,5,6])),true,'one new point');
 assert.equal(canAnimateSeries(base,S([0,1,2,3,4,5],[0,3,7,10,12,15],[0,2,5,6,8,9])),true,'three new points');
 assert.equal(canAnimateSeries(base,S([0,1,2,3,4,5,6],[0,3,7,10,12,15,17],[0,2,5,6,8,9,11])),false,'four new points');
 assert.equal(canAnimateSeries(base,S([0,1],[0,3],[0,2])),false,'shorter');
 assert.equal(canAnimateSeries(base,S([0,1,2],[0,4,7],[0,2,5])),false,'an earlier point changed');
 assert.equal(canAnimateSeries(S([],[],[]),S([0,1],[0,2],[0,3])),true,'first points');
});
test('a blend starts on the old line, grows new points out of its end, and finishes exactly on the target',()=>{
 const to=S([0,1,2,3],[0,3,9,12],[0,2,5,8]);
 const start=blendSeries(base,to,0);
 assert.deepEqual(start,S([0,1,2,2],[0,3,7,7],[0,2,5,5]));
 assert.deepEqual(blendSeries(base,to,1),to);
 assert.deepEqual(blendSeries(base,to,7),to,'clamped above');
 assert.deepEqual(blendSeries(base,to,-1),start,'clamped below');
});
test('midway values lie between the start and the target and rise with progress',()=>{
 const to=S([0,1,2,3],[0,3,9,12],[0,2,5,8]);
 let last=blendSeries(base,to,0);
 for(let i=1;i<=10;i++){
  const now=blendSeries(base,to,i/10);
  for(const k of ['minutes','home','away'] as const)now[k].forEach((v,j)=>{assert.ok(v>=last[k][j]&&v<=to[k][j],`${k}[${j}] at ${i}/10`);});
  last=now;
 }
});
test('blending does not change its inputs and returns new arrays',()=>{
 const from=S([0,1],[0,3],[0,2]),to=S([0,1,2],[0,5,8],[0,2,4]);
 const copyFrom=structuredClone(from),copyTo=structuredClone(to);
 const out=blendSeries(from,to,1);
 assert.deepEqual(from,copyFrom);assert.deepEqual(to,copyTo);assert.notEqual(out.home,to.home);
});
