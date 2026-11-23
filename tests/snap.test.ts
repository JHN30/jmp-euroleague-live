import {test} from 'node:test';
import assert from 'node:assert/strict';
import {snapDelta} from '../frontend/src/lib/snap.ts';

// A 900 px window and a dashboard of 876 px (100dvh - 1.5rem) resting 12 px from the top.
test('a stopped scroll settles the dashboard back when at least 90% of it is in view',()=>{
 assert.equal(snapDelta(12,876,900),null,'in place');
 assert.equal(snapDelta(12.6,876,900),null,'within 1 px');
 assert.equal(snapDelta(-31,876,900),-43,'95% in view, scrolled down: back up');
 assert.equal(snapDelta(56,876,900),44,'95% in view, scrolled up: back down');
 assert.equal(snapDelta(-120,876,900),null,'86% in view: left alone');
 assert.equal(snapDelta(140,876,900),null,'87% in view: left alone');
 assert.equal(snapDelta(900,876,900),null,'out of view');
});

test('a dashboard taller than the window counts its share of the window',()=>{
 // A 700 px window with the 672 px minimum height plus content taller than the window.
 assert.equal(snapDelta(-40,1000,700),-52,'the window is full of dashboard');
 assert.equal(snapDelta(100,1000,700),null,'86% of the window');
 assert.equal(snapDelta(50,1000,700),38,'93% of the window');
 assert.equal(snapDelta(0,0,700),null);
});
