import {test} from 'node:test';
import assert from 'node:assert/strict';
import {scoreGains} from '../src/lib/scoring.ts';

test('no badge without a previous score',()=>{
 assert.deepEqual(scoreGains(null,[2,0]),[null,null]);
 assert.deepEqual(scoreGains(undefined,[2,0]),[null,null]);
 assert.deepEqual(scoreGains([2,0],null),[null,null]);
});

test('one basket shows its points for the scoring team',()=>{
 assert.deepEqual(scoreGains([10,8],[11,8]),[1,null]);
 assert.deepEqual(scoreGains([10,8],[12,8]),[2,null]);
 assert.deepEqual(scoreGains([10,8],[10,11]),[null,3]);
});

test('both teams can score between two updates',()=>{
 assert.deepEqual(scoreGains([10,8],[12,11]),[2,3]);
});

test('unchanged, falling, or jumping scores show nothing',()=>{
 assert.deepEqual(scoreGains([10,8],[10,8]),[null,null]);
 assert.deepEqual(scoreGains([10,8],[8,8]),[null,null]);
 assert.deepEqual(scoreGains([10,8],[14,8]),[null,null]);
 assert.deepEqual(scoreGains([0,0],[100,82]),[null,null]);
});
