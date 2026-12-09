import { createContext, memo, useContext, useMemo, type CSSProperties, type ReactNode } from "react";
import { BaseEdge, getBezierPath, useStore } from "@xyflow/react";
import type { EdgeProps, ReactFlowState, Rect } from "@xyflow/react";
import { clipVisibleBezier, prepareVisibleBezier } from "./visibleBezier";

const EdgeViewport = createContext<Rect | null>(null);
const noClip = () => null;

// Tile the viewport in flow coordinates. Small pans and zooms can share the same
// expanded rectangle, so stationary wires keep their path throughout the gesture.
function paddedViewport({ transform: [tx, ty, zoom], width, height }: ReactFlowState): Rect | null {
  if (!width || !height) return null;
  const tile = 2 ** Math.floor(Math.log2(512 / zoom));
  const x = (Math.floor(-tx / zoom / tile) - 1) * tile;
  const y = (Math.floor(-ty / zoom / tile) - 1) * tile;
  const right = (Math.ceil((width - tx) / zoom / tile) + 1) * tile;
  const bottom = (Math.ceil((height - ty) / zoom / tile) + 1) * tile;
  return { x, y, width: right - x, height: bottom - y };
}
const sameRect = (a: Rect | null, b: Rect | null) => a === b || !!(a && b &&
  a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height);

export function CanvasEdgeViewport({ moving, children }: { moving: boolean; children: ReactNode }) {
  const rect = useStore(moving ? paddedViewport : noClip, sameRect);
  return <EdgeViewport.Provider value={rect}>{children}</EdgeViewport.Provider>;
}

/** Stable 0..1 phase per edge so sparks along different wires never march in lockstep. */
function phase(id: string) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return ((h >>> 0) % 1000) / 1000;
}

function continuedDash(style: CSSProperties | undefined, distance: number): CSSProperties | undefined {
  if (!distance) return style;
  // The built-in reference and camera patterns repeat every 12 and 8 flow units.
  // Reduce large offsets before passing them to the SVG rasterizer. Custom arrays keep their own period.
  const advance = style?.strokeDasharray ? distance : distance % 24;
  const base = style?.strokeDashoffset ?? 0;
  const offset = Number.isFinite(Number(base)) ? Number(base) + advance : `calc(${base} + ${advance}px)`;
  return { ...style, strokeDashoffset: offset };
}

// A wire: a quiet stroke that takes the accent on hover/selection, a soft glow underlay, the
// active-connection flow marks, and a spark that travels selected wires (colours live in nodes.css).
export default memo(function CanvasConnectionEdge({
  id, sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition,
  label, labelStyle, labelShowBg, labelBgStyle, labelBgPadding, labelBgBorderRadius,
  data, style, interactionWidth,
}: EdgeProps) {
  const [path, labelX, labelY] = useMemo(() => getBezierPath({
    sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition,
  }), [sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition]);
  const viewport = useContext(EdgeViewport);
  const moving = !!viewport;
  const curve = useMemo(() => moving ? prepareVisibleBezier(path) : null, [moving, path]);
  const wires = useMemo(() => {
    if (!viewport || !curve) return [{ path, distanceFromSource: 0 }];
    const parts = clipVisibleBezier(curve, viewport);
    // A long label can overlap the screen even when its entire curve is outside.
    return parts.length ? parts : [{ path: "", distanceFromSource: 0 }];
  }, [curve, viewport, path]);
  return <>
    <path className="canvas-edge-glow" d={path} fill="none" aria-hidden="true" />
    {wires.map((wire, index) => <BaseEdge key={index} id={index === 0 ? id : undefined} path={wire.path}
      labelX={labelX} labelY={labelY} label={index === 0 ? label : undefined}
      labelStyle={labelStyle} labelShowBg={labelShowBg} labelBgStyle={labelBgStyle}
      labelBgPadding={labelBgPadding} labelBgBorderRadius={labelBgBorderRadius}
      style={continuedDash(style, wire.distanceFromSource)} interactionWidth={interactionWidth} />)}
    {data?.showFlow === true && <>
      <path className="canvas-edge-tail" d={path} pathLength={100} fill="none" aria-hidden="true" />
      <path className="canvas-edge-flow" d={path} pathLength={100} fill="none" aria-hidden="true" />
      <circle className="canvas-edge-spark" r="2.5" aria-hidden="true">
        <animateMotion dur="2.8s" begin={`${(-phase(id) * 2.8).toFixed(2)}s`} repeatCount="indefinite" path={path} keyPoints="0;1" keyTimes="0;1" calcMode="spline" keySplines="0.45 0 0.55 1" />
      </circle>
    </>}
  </>;
});
