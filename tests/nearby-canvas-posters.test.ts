import assert from "node:assert/strict";
import test from "node:test";
import { nearbyCanvasPosters } from "../frontend/src/nearbyCanvasPosters.ts";

type InternalNode = NonNullable<ReturnType<Parameters<typeof nearbyCanvasPosters>[0]["nodeLookup"]["get"]>>;

function card(id: string, x: number, y: number, kind = "image"): InternalNode {
  const position = { x, y };
  const node = { id, type: "media", position, data: { kind, asset_version_id: id } };
  return { ...node, measured: { width: 80, height: 40 }, internals: { userNode: node, positionAbsolute: position, z: 0 } };
}

const view = (nodes: InternalNode[]) => ({
  width: 400, height: 200, transform: [0, 0, 1] as [number, number, number],
  nodeLookup: new Map(nodes.map(node => [node.id, node])),
});

test("preloads nearby preview variants with the same revision as each visible poster", () => {
  const image = card("image", 0, 0);
  const video = card("video", 180, 0, "video");
  const audio = card("audio", -140, 0, "audio");
  const far = card("far", 1600, 0);
  const hidden = { ...card("hidden", 0, 0), hidden: true };
  const duplicate = { ...image, id: "copy" };
  const state = view([far, hidden, image, video, audio, duplicate]);
  assert.deepEqual(nearbyCanvasPosters(state, { image: 3, audio: 2 }), [
    "/api/media/image?variant=thumbnail&refresh=3", "/api/media/video?variant=thumbnail",
    "/api/media/audio?variant=waveform&refresh=2",
  ]);
  assert.deepEqual(nearbyCanvasPosters({ ...state, transform: [-1600, 0, 1] }, {}), [
    "/api/media/far?variant=thumbnail&refresh=0",
  ]);
});

test("a dense canvas keeps the 64 nearest posters, with visible cards ahead of distant ones", () => {
  const near = card("visible", 15, 40);
  const others = Array.from({ length: 200 }, (_, i) => card(String(i), 402 + i, 60)).reverse();
  const urls = nearbyCanvasPosters(view([...others, near]), {});
  assert.equal(urls.length, 64);
  assert.equal(urls[0], "/api/media/visible?variant=thumbnail&refresh=0");
  assert.equal(urls.at(-1), "/api/media/62?variant=thumbnail&refresh=0");
});
