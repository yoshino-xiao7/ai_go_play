import type { ReactFlowState } from "@xyflow/react";
import { mediaUrl } from "./api.ts";

const maxPosters = 64;

export function nearbyCanvasPosters(
  state: Pick<ReactFlowState, "transform" | "width" | "height" | "nodeLookup">,
  revisions: Record<string, number>,
) {
  const [tx, ty, zoom] = state.transform;
  const { width, height } = state;
  if (!width || !height) return [];
  const nearest = new Map<string, number>();
  for (const node of state.nodeLookup.values()) {
    const { kind, asset_version_id: version } = node.data;
    if (node.hidden || node.type !== "media" || typeof version !== "string") continue;
    const left = node.internals.positionAbsolute.x * zoom + tx;
    const top = node.internals.positionAbsolute.y * zoom + ty;
    const w = node.measured.width ?? node.width ?? Number(node.style?.width ?? 0);
    const h = node.measured.height ?? node.height ?? Number(node.style?.height ?? 0);
    const dx = Math.max(0, left - width, -(left + w * zoom)) / width;
    const dy = Math.max(0, top - height, -(top + h * zoom)) / height;
    const distance = dx * dx + dy * dy;
    if (distance > 1) continue;
    const url = kind === "video" ? mediaUrl(version)
      : mediaUrl(version, kind === "audio" ? "waveform" : "thumbnail") + "&refresh=" + (revisions[version] || 0);
    if (distance < (nearest.get(url) ?? Infinity)) nearest.set(url, distance);
  }
  return [...nearest].sort((a, b) => a[1] - b[1]).slice(0, maxPosters).map(([url]) => url);
}
