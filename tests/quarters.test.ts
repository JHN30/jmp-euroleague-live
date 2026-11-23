import {test} from 'node:test';
import assert from 'node:assert/strict';
import {periodColumns,periodNumber,periodPlayed} from '../frontend/src/lib/quarters.ts';
import type {TeamBox} from '../shared/model.ts';
const box=(quarters:Record<string,number>)=>({name:'T',players:[],totals:{} as never,quarters}) as TeamBox;

test('period columns come in game order with short labels',()=>{
 assert.deepEqual(periodColumns([box({Quarter2:20,Quarter1:18,Extra1:5,Quarter4:0,Quarter3:9})]).map(c=>c.label),['Q1','Q2','Q3','Q4','OT1']);
 assert.deepEqual(periodColumns([box({Quarter1:2}),box({Quarter1:3,Quarter2:1})]).map(c=>c.label),['Q1','Q2','Q3','Q4']);
});
test('regulation periods always show',()=>{
 assert.deepEqual(periodColumns(undefined).map(c=>c.label),['Q1','Q2','Q3','Q4']);
});
test('period numbers read from the header label',()=>{
 assert.deepEqual(['Q1','Q4','OT1','OT2','','Q'].map(periodNumber),[1,4,5,6,0,0]);
 assert.equal(periodNumber(undefined),0);
});
test('a period is played when current, earlier, or scored in',()=>{
 const b=[box({Quarter1:2,Quarter2:0,Quarter3:0,Quarter4:0})];
 assert.equal(periodPlayed(b,'Quarter1',1,1),true);
 assert.equal(periodPlayed(b,'Quarter2',2,1),false);
 assert.equal(periodPlayed(b,'Quarter2',2,3),true,'a played scoreless period shows 0');
 assert.equal(periodPlayed([box({Quarter4:9})],'Quarter4',4,0),true,'scored in');
 assert.equal(periodPlayed(b,'Quarter1',1,0),true);
});
