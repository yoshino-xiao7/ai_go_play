import assert from "node:assert/strict";
import test from "node:test";
import { applyCanvasNodeChanges, canvasNodeLayers, indexCanvasNodes, projectCanvasGeometry } from "../frontend/src/canvasNodeGeometry.ts";

type Node = Parameters<typeof indexCanvasNodes>[0][number];
const makeNode = (id: string): Node => ({ id, position: { x: 0, y: 0 }, data: {} });
const templatesOf = (nodes: Node[]) => ({ nodes, indexById: new Map(nodes.map((node, index) => [node.id, index])) });

test("wires stay between open containers and cards at every saved layer", () => {
  const nodes: Node[] = [
    { ...makeNode("group"), type: "group", zIndex: 100000, selected: true },
    { ...makeNode("frame"), type: "frame", parentId: "group" },
    { ...makeNode("back"), type: "text", zIndex: -900000 },
    { ...makeNode("front"), type: "media" },
    { ...makeNode("collapsed"), type: "group", data: { collapsed: true }, selected: true },
    { ...makeNode("shot"), type: "frame", parentId: "group", data: { shot: {} } },
    { ...makeNode("inline"), type: "media", style: { zIndex: -2000000 } },
  ];
  const layers = canvasNodeLayers(nodes);
  const ordered = ["group", "frame", "inline", "back", "front", "collapsed", "shot"].map(id => layers.get(id)!);
  assert.deepEqual(ordered, [...ordered].sort((a, b) => a - b));
  assert.ok(ordered[1] < 0 && ordered[2] > 0);
  assert.equal(new Set(ordered).size, nodes.length);
  assert.equal(nodes[0].zIndex, 100000);
  assert.equal(nodes[6].style?.zIndex, -2000000);
});

test("moving and resizing multiple nodes preserves content, decoration and unrelated node identities", () => {
  const nodes = [makeNode("first"), makeNode("hidden-audition"), makeNode("group"), makeNode("still")];
  nodes[2] = { ...nodes[2], type: "group", data: { collapsed: true } };
  const state = indexCanvasNodes(nodes);
  const templates = templatesOf([
    { ...nodes[0], className: "canvas-pick-compatible", draggable: false },
    { ...nodes[2], width: 260, height: 54 }, nodes[3],
  ]);
  const first = projectCanvasGeometry(state, templates);
  const next = applyCanvasNodeChanges(state, [
    { type: "position", id: "first", position: { x: 34, y: 12 }, dragging: true },
    { type: "dimensions", id: "first", dimensions: { width: 200, height: 100 }, setAttributes: "width" },
    { type: "position", id: "hidden-audition", position: { x: 50, y: 80 } },
    { type: "dimensions", id: "group", dimensions: { width: 450, height: 180 }, setAttributes: true, resizing: true },
  ]);
  assert.equal(next.contentNodes, state.contentNodes);
  assert.equal(next.indexById, state.indexById);
  assert.equal(next.nodes[3], nodes[3]);
  assert.deepEqual(state.nodes[0].position, { x: 0, y: 0 });
  const view = projectCanvasGeometry(next, templates, first);
  assert.equal(view.nodes.length, 3);
  assert.equal(view.nodes[2], first.nodes[2]);
  assert.deepEqual(view.nodes[0].position, { x: 34, y: 12 });
  assert.equal(view.nodes[0].className, "canvas-pick-compatible");
  assert.equal(view.nodes[0].draggable, false);
  assert.equal(view.nodes[0].dragging, true);
  assert.equal(view.nodes[0].width, 200);
  assert.equal(view.nodes[0].height, undefined);
  assert.equal(view.nodes[1].height, 54);
  assert.equal(next.nodes[2].height, 180);
});

test("batched geometry, changed tools and mixed selection/geometry use the latest positions", () => {
  const start = indexCanvasNodes([makeNode("a"), makeNode("b"), makeNode("c")]);
  const templates = templatesOf(start.nodes);
  const first = projectCanvasGeometry(start, templates);
  const step = applyCanvasNodeChanges(start, [{ type: "position", id: "a", position: { x: 18, y: 10 } }]);
  const next = applyCanvasNodeChanges(step, [{ type: "position", id: "b", position: { x: 90, y: 15 } }]);
  const skippedFrame = projectCanvasGeometry(next, templates, first);
  assert.deepEqual(skippedFrame.nodes.map(node => node.position), next.nodes.map(node => node.position));
  assert.equal(skippedFrame.nodes[2], first.nodes[2]);
  const pan = templatesOf(start.nodes.map(node => ({ ...node, draggable: false })));
  const panned = projectCanvasGeometry(next, pan, skippedFrame);
  assert.deepEqual(panned.nodes.map(node => node.position), next.nodes.map(node => node.position));
  assert.ok(panned.nodes.every(node => node.draggable === false));
  const selected = applyCanvasNodeChanges(next, [
    { type: "select", id: "b", selected: true },
    { type: "position", id: "a", dragging: false },
  ]);
  assert.equal(selected.nodes, selected.contentNodes);
  assert.equal(selected.nodes[1].selected, true);
  assert.deepEqual(selected.nodes[1].position, { x: 90, y: 15 });
  const reordered = applyCanvasNodeChanges(selected, [
    { type: "remove", id: "a" }, { type: "add", item: makeNode("new"), index: 1 },
  ]);
  assert.deepEqual([...reordered.indexById], [["b", 0], ["new", 1], ["c", 2]]);
  assert.equal(applyCanvasNodeChanges(reordered, [{ type: "position", id: "a", dragging: false }]), reordered);
});
