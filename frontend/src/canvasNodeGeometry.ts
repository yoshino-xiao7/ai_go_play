import { applyNodeChanges, type Node, type NodeChange } from "@xyflow/react";

/** Keep each node's stacking order within its own side of the wire layer (zero).
 * Expanded containers can receive clicks in their empty areas underneath the wires. */
export function canvasNodeLayers(nodes: Node[]): Map<string, number> {
  const byId = new Map(nodes.map(node => [node.id, node]));
  const priorities = new Map<string, number>();
  function priority(node: Node): number {
    const cached = priorities.get(node.id);
    if (cached !== undefined) return cached;
    // React Flow raises a selected node by 1000 and keeps a child above its parent.
    let value = (node.zIndex ?? 0) + (node.selected ? 1000 : 0);
    priorities.set(node.id, value);
    const parent = node.parentId && byId.get(node.parentId);
    if (parent) {
      value = Math.max(value, priority(parent) + 1);
      priorities.set(node.id, value);
    }
    return value;
  }
  const values = nodes.map(node => {
    const inline = node.style?.zIndex;
    return inline != null && Number.isFinite(Number(inline)) ? Number(inline) : priority(node);
  });
  const sorted = [...new Set(values)].sort((a, b) => a - b);
  const ranks = new Map(sorted.map((value, i) => [value, i + 1]));
  return new Map(nodes.map((node, i) => {
    const backdrop = (node.type === "group" && !node.data.collapsed) || (node.type === "frame" && !node.data.shot);
    const rank = ranks.get(values[i])!;
    return [node.id, backdrop ? rank - sorted.length - 1 : rank];
  }));
}

export type CanvasNodeSet<T extends Node> = {
  nodes: T[];
  // Position, measured size and drag flags can change independently of node content.
  contentNodes: T[];
  indexById: ReadonlyMap<string, number>;
  geometry?: { before: T[]; indices: number[] };
};

export function indexCanvasNodes<T extends Node>(nodes: T[]): CanvasNodeSet<T> {
  return { nodes, contentNodes: nodes, indexById: new Map(nodes.map((node, index) => [node.id, index])) };
}

export function applyCanvasNodeChanges<T extends Node>(current: CanvasNodeSet<T>, changes: NodeChange<T>[]): CanvasNodeSet<T> {
  const affected = new Set<number>();
  for (const change of changes) {
    if (change.type !== "position" && change.type !== "dimensions") {
      return indexCanvasNodes(applyNodeChanges(changes, current.nodes));
    }
    const index = current.indexById.get(change.id);
    if (index !== undefined) affected.add(index);
  }
  if (!affected.size) return current;
  const indices = [...affected];
  const updated = applyNodeChanges(changes, indices.map(index => current.nodes[index]));
  const nodes = current.nodes.slice();
  indices.forEach((index, i) => { nodes[index] = updated[i]; });
  return { ...current, nodes, geometry: { before: current.nodes, indices } };
}

type NodeTemplates<T extends Node> = { nodes: T[]; indexById: ReadonlyMap<string, number> };
type Projection<T extends Node> = { source: T[]; templates: NodeTemplates<T>; nodes: T[] };

/** Apply live geometry to the visible, decorated nodes. A skipped render or a tool change
 * can always be reconstructed from the current snapshot without replaying pointer events. */
export function projectCanvasGeometry<T extends Node>(
  state: CanvasNodeSet<T>, templates: NodeTemplates<T>, previous?: Projection<T>,
): Projection<T> {
  if (previous?.source === state.nodes && previous.templates === templates) return previous;
  const { geometry } = state;
  if (!geometry) return { source: state.nodes, templates, nodes: templates.nodes };
  function withGeometry(template: T, node: T): T {
    const collapsed = node.type === "group" && node.data.collapsed;
    return { ...template, position: node.position, measured: node.measured,
      dragging: node.dragging, resizing: node.resizing,
      width: collapsed ? template.width : node.width, height: collapsed ? template.height : node.height };
  }
  let nodes: T[];
  if (previous && previous.source === geometry.before && previous.templates === templates) {
    nodes = previous.nodes.slice();
    for (const index of geometry.indices) {
      const node = state.nodes[index];
      const displayIndex = templates.indexById.get(node.id);
      if (displayIndex !== undefined) nodes[displayIndex] = withGeometry(templates.nodes[displayIndex], node);
    }
  } else {
    nodes = templates.nodes.map(template => {
      const index = state.indexById.get(template.id)!;
      return state.nodes[index] === state.contentNodes[index] ? template : withGeometry(template, state.nodes[index]);
    });
  }
  return { source: state.nodes, templates, nodes };
}
