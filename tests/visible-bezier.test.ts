import assert from "node:assert/strict";
import test from "node:test";
import { clipVisibleBezier as visibleParts, prepareVisibleBezier } from "../frontend/src/visibleBezier.ts";

const clipVisibleBezier = (...args: Parameters<typeof visibleParts>) => visibleParts(...args).map(part => part.path).join(" ");

const straight = "M-10000,0 C-5000,0 5000,0 10000,0";
const arch = "M-12000,6000 C-4000,-2000 4000,-2000 12000,6000";
const center = { x: -50, y: -50, width: 100, height: 100 };
const numbers = (path: string) => (path.match(/[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number);

function coordinate(values: number[], axis: number, t: number) {
  const s = 1 - t;
  return s ** 3 * values[axis] + 3 * s ** 2 * t * values[axis + 2] +
    3 * s * t ** 2 * values[axis + 4] + t ** 3 * values[axis + 6];
}

test("a crossing with both endpoints outside retains one short, continuous piece", () => {
  const prepared = prepareVisibleBezier(straight);
  const clipped = clipVisibleBezier(prepared, center);
  const points = numbers(clipped);
  assert.equal(points.length, 8);
  assert.ok(points[0] <= -50 && points[0] >= -60);
  assert.ok(points[6] >= 50 && points[6] <= 60);
  assert.ok(points.filter((_, i) => i % 2 === 1).every(y => y === 0));
  assert.equal(clipVisibleBezier(prepared, { ...center, y: 20 }), "");
  assert.equal(clipVisibleBezier(prepared, center), clipped);
});

test("a tangent on the viewport boundary survives, including a reversed edge", () => {
  for (const original of [arch, "M12000,6000 C4000,-2000 -4000,-2000 -12000,6000"]) {
    const points = numbers(clipVisibleBezier(prepareVisibleBezier(original), { x: -50, y: -100, width: 100, height: 100 }));
    assert.equal(points.length, 8);
    assert.ok(Math.min(points[0], points[6]) <= 0 && Math.max(points[0], points[6]) >= 0);
    assert.equal(Math.sign(points[6] - points[0]), Math.sign(numbers(original)[6] - numbers(original)[0]));
    // x is linear in t. The clipped path must lie on the original parabola, even near tangency.
    for (const t of [0, 0.25, 0.5, 0.75, 1]) {
      const x = coordinate(points, 0, t);
      assert.ok(Math.abs(coordinate(points, 1, t) - x * x / 24000) < 1e-8);
    }
  }
  // The combined endpoints/control box overlaps this rectangle, while the actual curve misses it.
  assert.equal(clipVisibleBezier(prepareVisibleBezier(arch), { x: 10000, y: -50, width: 100, height: 100 }), "");
});

test("disjoint crossings retain their original parameter order without connecting across the gap", () => {
  const path = "M-5000,0 C50000,1000 -50000,2000 5000,3000";
  const original = numbers(path);
  const clipped = clipVisibleBezier(prepareVisibleBezier(path), { x: -50, y: -10, width: 100, height: 3020 });
  const pieces = clipped.split("M").filter(Boolean).map(numbers);
  assert.equal(pieces.length, 3);
  assert.ok(pieces[0][7] < pieces[1][1] && pieces[1][7] < pieces[2][1]);
  for (const piece of pieces) {
    for (const t of [0, 0.25, 0.5, 0.75, 1]) {
      const y = coordinate(piece, 1, t);
      assert.ok(Math.abs(coordinate(piece, 0, t) - coordinate(original, 0, y / 3000)) < 1e-8);
    }
  }
  for (let i = 0; i <= 2000; i++) {
    const t = i / 2000;
    if (Math.abs(coordinate(original, 0, t)) <= 50) {
      assert.ok(pieces.some(piece => piece[1] <= t * 3000 && piece[7] >= t * 3000));
    }
  }
});

test("dash phase advances by the original distance for each cropped subpath and after the viewport moves", () => {
  const line = prepareVisibleBezier(straight);
  for (const x of [-9500, -500, 0, 1234, 9700]) {
    const [part] = visibleParts(line, { ...center, x });
    const startX = numbers(part.path)[0];
    assert.ok(Math.abs(part.distanceFromSource - (startX + 10000)) < 1e-7);
  }

  const path = "M-5000,0 C50000,1000 -50000,2000 5000,3000";
  const original = numbers(path);
  const parts = visibleParts(prepareVisibleBezier(path), { x: -50, y: -10, width: 100, height: 3020 });
  assert.equal(parts.length, 3);
  for (const part of parts) {
    // y grows linearly with t. Compare the integral against independent fine chord sampling.
    const end = numbers(part.path)[1] / 3000;
    let previousX = original[0], previousY = original[1], length = 0;
    for (let i = 1; i <= 12000; i++) {
      const t = end * i / 12000;
      const x = coordinate(original, 0, t), y = coordinate(original, 1, t);
      length += Math.hypot(x - previousX, y - previousY);
      previousX = x;
      previousY = y;
    }
    assert.ok(Math.abs(part.distanceFromSource - length) < 0.003);
  }
});

test("short, unsupported, malformed, invalid-viewport and wholly visible paths round-trip unchanged", () => {
  for (const path of ["M1,2 C3,4 5,6 7,8", "M0,0 Q10000,10000 20000,0", "m0,0 c5000,30 5000,30 8000,10",
    straight + " M-40,0 L20,10", "M1e309,0 C0,0 5000,0 8000,0", "M1,2 C3,4", ""]) {
    assert.equal(clipVisibleBezier(prepareVisibleBezier(path), center), path);
  }
  const prepared = prepareVisibleBezier(straight);
  for (const rect of [{ ...center, width: 0 }, { ...center, height: -5 }, { ...center, x: NaN }, { ...center, width: Infinity },
    { x: -20000, y: -1000, width: 40000, height: 2000 }]) {
    assert.equal(clipVisibleBezier(prepared, rect), straight);
  }
});
