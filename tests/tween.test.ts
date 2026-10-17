import {test} from 'node:test';
import assert from 'node:assert/strict';
import {countUpValue} from '../src/lib/tween.ts';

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
