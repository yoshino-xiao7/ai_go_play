"""Check card/edge paint and pointer ordering in a built canvas using local Edge."""
import argparse
import io
import os
import re
import subprocess
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from PIL import Image, ImageChops
from playwright.sync_api import expect, sync_playwright


DIST = Path(__file__).resolve().parents[1] / "frontend" / "dist"
ORIGIN = "http://127.0.0.1:48884"
PROJECT = {"id": "edge-layers", "name": "Edge layers", "revision": 1}
PROJECT_PATH = "/api/projects/edge-layers"
SELECTED = re.compile(r"\bselected\b")


def node(id_, kind, x, y, width, height, data=None, **fields):
    return {"id": id_, "type": kind, "position": {"x": x, "y": y},
            "style": {"width": width, "height": height}, "data": {"title": id_, **(data or {})}, **fields}


def fixture():
    nodes = [
        node("left", "text", 85, 115, 150, 140),
        node("right", "text", 1000, 115, 150, 140),
        node("picture", "media", 395, 90, 270, 200, {"kind": "image", "asset_version_id": "image"}),
        node("note", "text", 690, 105, 215, 170, {"text": "Editable note"}, zIndex=-12),
        node("group", "group", 95, 365, 1070, 290, zIndex=-5),
        node("child-a", "text", 30, 65, 145, 130, parentId="group", zIndex=12),
        node("child-b", "text", 865, 65, 145, 130, parentId="group"),
        node("other-child", "text", 30, 0, 145, 90, parentId="group"),
        node("movie", "media", 490, 392, 290, 180, {"kind": "video", "asset_version_id": "video"}),
    ]
    edges = [
        {"id": "across-cards", "source": "left", "target": "right", "label": "Cards"},
        {"id": "inside-group", "source": "child-a", "target": "child-b"},
        {"id": "second-group-wire", "source": "other-child", "target": "child-b"},
    ]
    return {"nodes": nodes, "edges": edges, "viewport": {"x": 0, "y": 0, "zoom": 1}, "revision": 1}


def serve(context, dist, canvas):
    image = io.BytesIO()
    Image.new("RGB", (480, 320), (15, 190, 150)).save(image, format="PNG")
    movie = subprocess.run(
        [os.environ.get("MANJU_FFMPEG", "ffmpeg"), "-v", "error", "-f", "lavfi", "-i",
         "color=c=teal:s=160x100:r=4:d=2", "-c:v", "libvpx", "-f", "webm", "pipe:1"],
        check=True, capture_output=True, timeout=15,
    ).stdout
    api = {
        "/api/setup": {"existing_library_installation": True}, "/api/tasks": [],
        "/api/comfy": {"status": "not_configured"}, "/api/projects": [PROJECT], PROJECT_PATH: PROJECT,
        "/api/share/status": {"connected": False}, "/api/assets": {"items": [], "total": 0},
        "/api/generations": {"items": []}, "/api/workflows": {"items": []},
    }

    def respond(route):
        url = urlsplit(route.request.url)
        if url.netloc != urlsplit(ORIGIN).netloc or url.path == "/api/events":
            return route.abort()
        if url.path == PROJECT_PATH + "/canvas":
            if route.request.method == "PUT":
                update = route.request.post_data_json
                canvas.update(update, revision=canvas["revision"] + 1)
            return route.fulfill(json=canvas)
        if route.request.method != "GET":
            return route.fulfill(status=405)
        if url.path.startswith("/api/media/"):
            video = url.path.endswith("/video") and parse_qs(url.query).get("variant", ["thumbnail"])[0] in ("original", "preview")
            return route.fulfill(body=movie if video else image.getvalue(), content_type="video/webm" if video else "image/png")
        if url.path in api:
            return route.fulfill(json=api[url.path])
        file = dist / (url.path.lstrip("/") or "index.html")
        return route.fulfill(path=file) if file.is_file() else route.fulfill(status=404)

    context.route("**/*", respond)


def at_path(wire, x):
    """Find a real stroke at this screen x on the fixture's left-to-right curves."""
    return wire.evaluate("""(p,x) => {
        const m=p.getScreenCTM(), point=s=>p.getPointAtLength(s).matrixTransform(m);
        let lo=0, hi=p.getTotalLength();
        if(x<point(lo).x || x>point(hi).x) throw Error('Point lies outside the wire');
        while(hi-lo>0.1) {
            const middle=(lo+hi)/2;
            if(point(middle).x<x) lo=middle; else hi=middle;
        }
        return [x,point((lo+hi)/2).y];
    }""", x)


def at_wire(page, edge_id, x):
    return at_path(page.get_by_test_id("rf__edge-" + edge_id).locator(".react-flow__edge-path").first, x)


def center(locator):
    b = locator.bounding_box()
    assert b is not None
    return b["x"] + b["width"] / 2, b["y"] + b["height"] / 2


def node_at(page, point):
    return page.evaluate("([x,y]) => document.elementFromPoint(x,y)?.closest('.react-flow__node')?.dataset.id", point)


def wire_pixels(page, edge, point, evidence, name):
    """Compare a small patch to the same rendering with just this wire invisible."""
    x, y = point
    clip = {"x": round(x) - 22, "y": round(y) - 5, "width": 44, "height": 10}
    before = page.screenshot(clip=clip)
    edge.evaluate("g => g.style.opacity='0'")
    try:
        hidden = page.screenshot(clip=clip)
    finally:
        edge.evaluate("g => g.style.removeProperty('opacity')")
    if evidence:
        (evidence / (name + ".png")).write_bytes(before)
        (evidence / (name + "-without-wire.png")).write_bytes(hidden)
    diff = ImageChops.difference(Image.open(io.BytesIO(before)).convert("RGB"), Image.open(io.BytesIO(hidden)).convert("RGB"))
    red, green, blue = diff.split()
    return sum(ImageChops.lighter(ImageChops.lighter(red, green), blue).histogram()[9:])


def check(page, canvas, evidence):
    page.goto(ORIGIN + "/#/canvas/edge-layers")
    picture = page.get_by_test_id("rf__node-picture")
    note = page.get_by_test_id("rf__node-note")
    movie = page.get_by_test_id("rf__node-movie")
    group_edge = page.get_by_test_id("rf__edge-inside-group")
    top_edge = page.get_by_test_id("rf__edge-across-cards")
    play = movie.get_by_role("button", name="播放视频", exact=True)
    expect(group_edge.locator(".react-flow__edge-path")).to_be_attached()
    # Place the second link through the real playback control, even if the toolbar size changes.
    play_x, play_y = center(play)
    offset = play_y - at_wire(page, "inside-group", play_x)[1]
    for card in canvas["nodes"]:
        if card.get("parentId") == "group":
            card["position"]["y"] += offset
    page.reload()
    expect(group_edge.locator(".react-flow__edge-path")).to_be_attached()
    page.wait_for_function("document.querySelector('[data-id=picture] .media-node-poster img')?.naturalWidth > 0")
    left = page.get_by_test_id("rf__node-left").bounding_box()
    assert left
    gap_point = at_wire(page, "across-cards", left["x"] + left["width"] + 46)
    group_gap = at_wire(page, "inside-group", gap_point[0] + 92)
    failures = []
    for state in ("rest", "selected"):
        if state == "selected":
            page.mouse.click(*gap_point)
            expect(top_edge).to_have_class(SELECTED)
            page.mouse.move(12, 12)
        for card in (picture, note):
            x, _ = center(card)
            point = at_wire(page, "across-cards", x - 30)
            card_id = card.get_attribute("data-id")
            pixels = wire_pixels(page, top_edge, point, evidence, f"{state}-{card_id}")
            hit = node_at(page, point)
            if pixels or hit != card_id:
                failures.append((state, card_id, "visible wire pixels", pixels, "hit node", hit))
        label_center = center(top_edge.locator(".react-flow__edge-text"))
        if node_at(page, label_center) != "picture":
            failures.append((state, "label over picture"))
    for state in ("rest", "selected"):
        if state == "selected":
            page.mouse.click(*group_gap)
            expect(group_edge).to_have_class(SELECTED)
            page.mouse.move(12, 12)
        for wire_id in ("inside-group", "second-group-wire"):
            point = at_wire(page, wire_id, center(movie)[0])
            layer = page.get_by_test_id("rf__edge-" + wire_id)
            pixels = wire_pixels(page, layer, point, evidence, f"{wire_id}-{state}-movie")
            hit = node_at(page, point)
            if pixels or hit != "movie":
                failures.append((state, wire_id, "visible wire pixels on movie", pixels, "hit node", hit))
    assert not failures, failures
    # An exposed part of the group wire must paint and remain clickable, even over the group fill.
    assert wire_pixels(page, group_edge, group_gap, evidence, "group-gap") > 4
    page.mouse.click(*group_gap)
    expect(group_edge).to_have_class(SELECTED)
    x, _ = center(note)
    page.mouse.click(*at_wire(page, "across-cards", x - 30))
    expect(note.locator("textarea")).to_be_focused()

    # Drag from the media surface on a selected edge and verify it was the card that moved.
    page.mouse.click(*gap_point)
    expect(top_edge).to_have_class(SELECTED)
    x, _ = center(picture)
    point = at_wire(page, "across-cards", x - 30)
    page.mouse.move(*point)
    page.mouse.down()
    page.mouse.move(point[0] + 8, point[1] + 4)
    expect(picture).to_have_class(re.compile(r"\bdragging\b"))
    before = picture.bounding_box()
    page.mouse.move(point[0] + 48, point[1] + 24, steps=6)
    page.mouse.up()
    after = picture.bounding_box()
    assert before and after and abs(after["x"] - before["x"] - 40) < 2
    assert abs(after["y"] - before["y"] - 20) < 2

    page.mouse.click(*group_gap)
    expect(group_edge).to_have_class(SELECTED)
    x, y = center(play)
    point = at_wire(page, "inside-group", x)
    assert abs(point[1] - y) < 2 and node_at(page, point) == "movie"
    video = movie.locator("video")
    video.evaluate("v => v.addEventListener('playing', () => v.dataset.playbackStarted='yes', {once:true})")
    page.mouse.click(*point)
    expect(video).to_have_attribute("data-playback-started", "yes")
    # The output port stays above the meeting point of the wire and its card.
    port = page.get_by_test_id("rf__node-left").locator(".react-flow__handle.source")
    x, y = center(port)
    assert page.evaluate("([x,y]) => !!document.elementFromPoint(x,y)?.closest('.react-flow__handle.source')", [x, y])
    target = note.locator(".react-flow__handle.target")
    initial_edges = page.locator(".react-flow__edge").count()
    page.mouse.move(x, y)
    page.mouse.down()
    tx, ty = center(target)
    page.mouse.move(tx - 40, ty + 45, steps=6)
    pending = page.locator(".react-flow__connectionline")
    path = pending.locator(".react-flow__connection-path")
    expect(path).to_be_attached()
    crossing = at_path(path, center(picture)[0])
    assert node_at(page, crossing) == "picture"
    assert wire_pixels(page, pending, crossing, evidence, "new-wire-behind-picture") == 0
    assert wire_pixels(page, pending, at_path(path, gap_point[0]), evidence, "new-wire-in-gap") > 4
    page.mouse.move(tx, ty, steps=3)
    page.mouse.up()
    expect(page.locator(".react-flow__edge")).to_have_count(initial_edges + 1)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=DIST)
    parser.add_argument("--evidence", type=Path)
    args = parser.parse_args()
    assert (args.dist / "index.html").is_file(), "Build the frontend first."
    if args.evidence:
        args.evidence.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="msedge")
        ctx = browser.new_context(viewport={"width": 1440, "height": 1000}, reduced_motion="reduce", service_workers="block")
        canvas = fixture()
        serve(ctx, args.dist, canvas)
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        check(page, canvas, args.evidence)
        assert not errors, errors
        browser.close()
    print("Cards occlude wires, card interactions work, and group links and connection handles are reachable.")


if __name__ == "__main__":
    main()
