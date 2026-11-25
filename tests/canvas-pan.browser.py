"""Exercise held mouse pans against the production build with an in-memory canvas."""
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright


DIST = Path(__file__).resolve().parents[1] / "frontend" / "dist"
ORIGIN = "http://127.0.0.1:48883"
PROJECT = {"id": "pan-test", "name": "Pan test", "revision": 1}
PROJECT_PATH = "/api/projects/pan-test"
NODES = [
    {"id": str(i), "type": "text", "position": {"x": i * 380, "y": 50},
     "style": {"width": 160, "height": 100}, "data": {"text": str(i)}}
    for i in range(201)
]


def main():
    assert (DIST / "index.html").is_file(), "Build the frontend before running this test."
    canvas = {"nodes": NODES, "edges": [], "viewport": {"x": 0, "y": 0, "zoom": 1}, "revision": 1}
    api = {
        "/api/setup": {"existing_library_installation": True}, "/api/tasks": [],
        "/api/comfy": {"status": "not_configured"}, "/api/projects": [PROJECT],
        PROJECT_PATH: PROJECT, PROJECT_PATH + "/canvas": canvas,
        "/api/share/status": {"connected": False}, "/api/assets": {"items": [], "total": 0},
        "/api/workflows": {"items": []}, "/api/generations": {"items": []},
    }
    writes = []

    def respond(route):
        url = urlsplit(route.request.url)
        if url.netloc != urlsplit(ORIGIN).netloc or url.path == "/api/events":
            return route.abort()
        if route.request.method != "GET":
            writes.append((route.request.method, url.path))
            return route.fulfill(status=405)
        if url.path in api:
            return route.fulfill(json=api[url.path])
        resource = DIST / (url.path.lstrip("/") or "index.html")
        return route.fulfill(path=resource) if resource.is_file() else route.fulfill(status=404)

    with sync_playwright() as p:
        browser = p.chromium.launch(channel="msedge")
        ctx = browser.new_context(viewport={"width": 1440, "height": 1000}, service_workers="block")
        ctx.route("**/*", respond)
        for mode, button in [("right", "right"), ("middle", "middle"), ("space", "left"), ("pan tool", "left")]:
            page = ctx.new_page()
            page.goto(ORIGIN + "/#/canvas/pan-test")
            stage = page.locator(".canvas-stage[data-large-canvas]")
            expect(stage).to_be_visible()
            expect(page.locator(".react-flow__node").first).to_be_visible()
            moving = page.locator(".canvas-stage.canvas-navigating")
            expect(moving).to_have_count(0)
            x, y = stage.evaluate("""s => {
                const r = s.getBoundingClientRect();
                for (let y = r.top + 350; y < r.bottom - 130; y += 25)
                  for (let x = r.left + 600; x < r.right - 180; x += 25)
                    if (document.elementFromPoint(x,y)?.matches('.react-flow__pane')) return [x,y];
                throw Error('No draggable pane');
            }""")
            view = page.locator(".react-flow__viewport")
            transform = "e => getComputedStyle(e).transform"
            start = view.evaluate(transform)
            if mode == "pan tool":
                page.get_by_role("button", name="平移", exact=True).click()
            page.mouse.move(x, y)
            if mode == "space":
                page.keyboard.down("Space")
            page.mouse.down(button=button)
            for dx in [240, -180, 0]:
                page.mouse.move(x + dx, y, steps=3)
                # Exceed the 100 ms idle timer with the physical button still held.
                page.wait_for_timeout(260)
                expect(moving).to_have_count(1, timeout=500)
                assert (view.evaluate(transform) == start) == (dx == 0), mode
            page.mouse.up(button=button)
            if mode == "space":
                page.keyboard.up("Space")
            expect(moving).to_have_count(0)
            assert view.evaluate(transform) == start, mode
            if mode in ("right", "middle", "pan tool"):
                page.mouse.down(button=button)
                page.mouse.move(x + 80, y, steps=3)
                expect(moving).to_have_count(1)
                page.evaluate("() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))")
                held = view.evaluate(transform)
                if mode == "middle":
                    page.evaluate("""() => window.dispatchEvent(new PointerEvent('pointercancel',
                        {pointerType: 'mouse', pointerId: 1}))""")
                # The next input after a release outside the window may be a buttonless move.
                session = ctx.new_cdp_session(page)
                session.send("Input.dispatchMouseEvent", {"type": "mouseMoved", "x": x + 160, "y": y, "buttons": 0})
                expect(moving).to_have_count(0)
                assert view.evaluate(transform) == held, mode
                page.mouse.up(button=button)
                session.detach()
            page.close()
            print(f"{mode}: held through pauses and reversals, settled on release")
        browser.close()
    assert not writes, writes


if __name__ == "__main__":
    main()
