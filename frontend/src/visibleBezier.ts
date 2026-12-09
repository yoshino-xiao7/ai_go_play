type Cubic = [number, number, number, number, number, number, number, number];
type Segment = {
  points: Cubic;
  left: number; top: number; right: number; bottom: number;
  children?: [Segment, Segment];
};

export type PreparedBezier = { path: string; root?: Segment; prefixLengths?: Map<number, number> };
export type BezierViewport = { x: number; y: number; width: number; height: number };
export type VisibleBezierPart = { path: string; distanceFromSource: number };

// React Flow emits one absolute M and one absolute C. Preserve everything else verbatim.
const number = "([-+]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][-+]?\\d+)?)";
const pair = number + "[\\s,]+" + number;
const singleCubic = new RegExp("^\\s*M\\s*" + pair + "\\s*C\\s*" + [pair, pair, pair].join("[\\s,]+") + "\\s*$");
const minLongEdgeExtent = 2048;

function segment(points: Cubic): Segment {
  const [ax, ay, bx, by, cx, cy, dx, dy] = points;
  return { points, left: Math.min(ax, bx, cx, dx), top: Math.min(ay, by, cy, dy),
    right: Math.max(ax, bx, cx, dx), bottom: Math.max(ay, by, cy, dy) };
}

export function prepareVisibleBezier(path: string): PreparedBezier {
  const match = singleCubic.exec(path);
  if (!match) return { path };
  const values = match.slice(1).map(Number);
  if (!values.every(value => Number.isFinite(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER)) return { path };
  const root = segment(values as Cubic);
  return Math.max(root.right - root.left, root.bottom - root.top) > minLongEdgeExtent ? { path, root } : { path };
}

// De Casteljau subdivision gives two cubic paths on the original curve, including its tangents.
function split(points: Cubic, t: number): [Cubic, Cubic] {
  const [ax, ay, bx, by, cx, cy, dx, dy] = points;
  const s = 1 - t;
  const abx = s * ax + t * bx, aby = s * ay + t * by;
  const bcx = s * bx + t * cx, bcy = s * by + t * cy;
  const cdx = s * cx + t * dx, cdy = s * cy + t * dy;
  const abcx = s * abx + t * bcx, abcy = s * aby + t * bcy;
  const bcdx = s * bcx + t * cdx, bcdy = s * bcy + t * cdy;
  const mx = s * abcx + t * bcdx, my = s * abcy + t * bcdy;
  return [[ax, ay, abx, aby, abcx, abcy, mx, my], [mx, my, bcdx, bcdy, cdx, cdy, dx, dy]];
}

function pathBetween(points: Cubic, start: number, end: number) {
  const prefix = end === 1 ? points : split(points, end)[0];
  const [ax, ay, bx, by, cx, cy, dx, dy] = start === 0 ? prefix : split(prefix, start / end)[1];
  return `M${ax},${ay} C${bx},${by} ${cx},${cy} ${dx},${dy}`;
}

// Integrate |B'(t)| using five-point Gauss-Legendre quadrature. Comparing with two
// half-intervals also handles reversed controls where the derivative nearly vanishes.
function integratedSpeed(points: Cubic, start: number, end: number): number {
  const [ax, ay, bx, by, cx, cy, dx, dy] = points;
  const half = (end - start) / 2, mid = (start + end) / 2;
  function speed(t: number) {
    const s = 1 - t;
    const x = s * s * (bx - ax) + 2 * s * t * (cx - bx) + t * t * (dx - cx);
    const y = s * s * (by - ay) + 2 * s * t * (cy - by) + t * t * (dy - cy);
    return 3 * Math.hypot(x, y);
  }
  const a = half * 0.5384693101056831, b = half * 0.9061798459386640;
  return half * (0.5688888888888889 * speed(mid) +
    0.4786286704993665 * (speed(mid - a) + speed(mid + a)) +
    0.2369268850561891 * (speed(mid - b) + speed(mid + b)));
}

function prefixLength(curve: PreparedBezier, end: number): number {
  if (end === 0) return 0;
  const cache = curve.prefixLengths ??= new Map();
  const cached = cache.get(end);
  if (cached !== undefined) return cached;
  const points = curve.root!.points;
  function refine(a: number, b: number, estimate: number, tolerance: number, depth: number): number {
    const middle = (a + b) / 2;
    const left = integratedSpeed(points, a, middle), right = integratedSpeed(points, middle, b);
    if (depth >= 12 || Math.abs(left + right - estimate) <= tolerance) return left + right;
    return refine(a, middle, left, tolerance / 2, depth + 1) + refine(middle, b, right, tolerance / 2, depth + 1);
  }
  const result = refine(0, end, integratedSpeed(points, 0, end), 0.001, 0);
  if (cache.size >= 32) cache.clear();
  cache.set(end, result);
  return result;
}

/** Rect is in flow coordinates and includes the caller's overscan. Keep uncertain boundary
 * pieces: a cubic always lies within the bounds of its four control points. */
export function clipVisibleBezier(curve: PreparedBezier, rect: BezierViewport): VisibleBezierPart[] {
  const { root, path } = curve;
  if (!root || !(rect.width > 0 && rect.height > 0)) return [{ path, distanceFromSource: 0 }];
  const x2 = rect.x + rect.width, y2 = rect.y + rect.height;
  if (![rect.x, rect.y, x2, y2].every(Number.isFinite)) return [{ path, distanceFromSource: 0 }];
  const epsilon = 16 * Number.EPSILON * Math.max(1, Math.abs(root.left), Math.abs(root.top),
    Math.abs(root.right), Math.abs(root.bottom), Math.abs(rect.x), Math.abs(rect.y), Math.abs(x2), Math.abs(y2));
  const left = rect.x - epsilon, top = rect.y - epsilon, right = x2 + epsilon, bottom = y2 + epsilon;
  // A small boundary piece is cheaper to retain than to clip all the way to the pixel.
  const boundarySize = Math.max(rect.width, rect.height) / 16;
  const ranges: { start: number; end: number }[] = [];
  function visit(part: Segment, start: number, end: number, depth: number) {
    if (part.right < left || part.bottom < top || part.left > right || part.top > bottom) return;
    const inside = part.left >= left && part.right <= right && part.top >= top && part.bottom <= bottom;
    if (inside || depth === 14 || Math.max(part.right - part.left, part.bottom - part.top) <= boundarySize) {
      const previous = ranges.at(-1);
      if (previous?.end === start) previous.end = end;
      else ranges.push({ start, end });
      return;
    }
    let children = part.children;
    if (!children) {
      const [first, second] = split(part.points, 0.5);
      children = [segment(first), segment(second)];
      // Bound memory even after visiting many distant parts of the same edge.
      if (depth < 5) part.children = children;
    }
    const middle = (start + end) / 2;
    visit(children[0], start, middle, depth + 1);
    visit(children[1], middle, end, depth + 1);
  }
  visit(root, 0, 1, 0);
  if (ranges.length === 1 && ranges[0].start === 0 && ranges[0].end === 1) return [{ path, distanceFromSource: 0 }];
  return ranges.map(({start, end}) => ({ path: pathBetween(root.points, start, end), distanceFromSource: prefixLength(curve, start) }));
}
