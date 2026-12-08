import { test } from 'node:test';
import assert from 'node:assert/strict';
import { edgeBounds, edgePath, intersects, rowWindow, visibleWorldRect } from '../src/models/geometry.js';

test('the visible world rectangle follows pan and zoom, widened by a margin', () => {
  assert.deepEqual(visibleWorldRect({ x: 0, y: 0, scale: 1 }, { width: 800, height: 600 }), { x: 0, y: 0, width: 800, height: 600 });
  assert.deepEqual(visibleWorldRect({ x: -400, y: -200, scale: 0.5 }, { width: 800, height: 600 }), { x: 800, y: 400, width: 1600, height: 1200 });
  assert.deepEqual(visibleWorldRect({ x: 0, y: 0, scale: 2 }, { width: 800, height: 600 }, 100), { x: -50, y: -50, width: 500, height: 400 });
});

test('boxes intersect only when they overlap, not when they merely touch', () => {
  const view = { x: 0, y: 0, width: 100, height: 100 };
  assert.equal(intersects({ x: 90, y: 90, width: 50, height: 50 }, view), true);
  assert.equal(intersects({ x: 100, y: 0, width: 50, height: 50 }, view), false);
  assert.equal(intersects({ x: -60, y: 20, width: 50, height: 10 }, view), false);
});

test('the bounds of an edge contain every point of its drawn curve', () => {
  for (const [start, end] of [[{ x: 0, y: 0 }, { x: 300, y: 120 }], [{ x: 400, y: 50 }, { x: 100, y: 300 }], [{ x: 0, y: 10 }, { x: 20, y: 10 }]]) {
    const box = edgeBounds(start, end);
    const [, sx, sy, c1x, c1y, c2x, c2y, ex, ey] = edgePath(start, end).match(/M([-\d.]+),([-\d.]+) C([-\d.]+),([-\d.]+) ([-\d.]+),([-\d.]+) ([-\d.]+),([-\d.]+)/).map(Number);
    for (let i = 0; i <= 20; i += 1) {
      const t = i / 20; const u = 1 - t;
      const x = u ** 3 * sx + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t ** 3 * ex;
      const y = u ** 3 * sy + 3 * u * u * t * c1y + 3 * u * t * t * c2y + t ** 3 * ey;
      assert.ok(x >= box.x - 1e-9 && x <= box.x + box.width + 1e-9, `x ${x} outside ${JSON.stringify(box)}`);
      assert.ok(y >= box.y - 1e-9 && y <= box.y + box.height + 1e-9, `y ${y} outside ${JSON.stringify(box)}`);
    }
  }
});

test('the row window covers the viewport plus overscan, clamped to the list', () => {
  assert.deepEqual(rowWindow(0, 360, 36, 1000), { first: 0, last: 18 });
  assert.deepEqual(rowWindow(3600, 360, 36, 1000), { first: 92, last: 118 });
  assert.deepEqual(rowWindow(35_640, 360, 36, 1000), { first: 982, last: 1000 }, 'scrolled to the end');
  assert.deepEqual(rowWindow(0, 360, 36, 5), { first: 0, last: 5 });
});
