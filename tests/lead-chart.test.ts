import { test } from "node:test";
import assert from "node:assert/strict";
import { leadPoints, leadScale, roundStep } from "../frontend/src/lib/lead-chart.ts";

test("lead values preserve reported scores, ties and changes of leader", () => {
  const points = leadPoints({ minutes: [0, 1, 2, 3], home: [2, 2, 4, 4], away: [0, 3, 4, 6] });
  assert.deepEqual(points.map(p => p.lead), [2, -1, 0, -2]);
  assert.deepEqual(points[1], { minute: 1, home: 2, away: 3, lead: -1 });
});

test("lead scales handle empty, tied, single point and overtime data", () => {
  for (const minutes of [[], [0], [0, 7], [0, 40], [0, 44]]) {
    const scale = leadScale({ minutes, home: minutes.map(() => 2), away: minutes.map(() => 2) });
    assert.equal(scale.last, Math.max(1, ...minutes));
    assert.ok(scale.bound > 0 && scale.step >= 1 && scale.minuteStep >= 1);
  }
  const scale = leadScale({ minutes: [0, 8], home: [0, 27], away: [0, 0] });
  assert.equal(scale.bound, 30);
  assert.equal(scale.step, 10);
  assert.deepEqual([1, 1.1, 2.1, 7, 11].map(roundStep), [1, 2, 5, 10, 20]);
});
