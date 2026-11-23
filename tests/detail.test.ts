import {test} from 'node:test';
import assert from 'node:assert/strict';
import {detailFromHash,detailViews,hashFor,type DetailView} from '../frontend/src/lib/detail.ts';

test('every view round-trips through its hash',()=>{
 const names=Object.keys(detailViews) as DetailView[];
 assert.deepEqual(names,['game-summary','score-evolution','players','plays','shooting']);
 for(const v of names){assert.equal(hashFor(v),`#/dashboard/${v}`);assert.equal(detailFromHash(hashFor(v)),v);}
});
test('an empty, unknown, partial, extended, or differently cased hash is not a view',()=>{
 for(const h of ['','#','#/','#/dashboard','#/dashboard/','#/dashboard/unknown','#/dashboard/Players','#/dashboard/players/','#/dashboard/players/x','#/dashboard/players?x=1','#/box-score','#players','/dashboard/players','#/dashboard/__proto__','#/dashboard/constructor','#/dashboard/toString'])
  assert.equal(detailFromHash(h),null,h);
});
