"""Open and edit a saved Seedance card with optional fields omitted."""
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright


DIST = Path(__file__).resolve().parents[1] / "frontend" / "dist"
ORIGIN = "http://127.0.0.1:48891"
PROJECT = {"id": "legacy-seedance-test", "name": "Seedance legacy card test", "revision": 7}
PROJECT_PATH = f"/api/projects/{PROJECT['id']}"
CANVAS_PATH = PROJECT_PATH + "/canvas"


def main():
    legacy_package = {
        "target_model": "seedance-2.0-fast",
        "resolution": "1080p",
        "prompt_zh": "保留原提示词",
        "continuity": {"prev_observed_end_state": "承接上一镜"},
        "references": [{
            "slot": "@图片3", "media_type": "image", "version_id": "image-v1",
            "title": "旧参考图", "role": "scene_layout", "preserve": ["机位"],
            "dreamina_node_id": "external-reference",
        }],
    }
    reviewed_package = {
        "prompt_zh": "已审片的提示词",
        "acceptance_criteria": [{"id": "A2", "category": "acting", "text": "保留原验收项", "checked": True}],
        "review_verdict": "keep",
    }
    nodes = [
        {"id": node_id, "type": "seedance_prompt", "position": {"x": 140 + index * 520, "y": 40},
         "style": {"width": 430, "height": 650}, "data": {"seedance_package": package}}
        for index, (node_id, package) in enumerate([("legacy", legacy_package), ("reviewed", reviewed_package)])
    ]
    api = {
        "/api/setup": {"existing_library_installation": True}, "/api/tasks": [],
        "/api/comfy": {"status": "not_configured"}, "/api/projects": [PROJECT], PROJECT_PATH: PROJECT,
        CANVAS_PATH: {"nodes": nodes, "edges": [], "viewport": {"x": 0, "y": 0, "zoom": 1}, "revision": 7},
        "/api/share/status": {"connected": False}, "/api/assets": {"items": [], "total": 0},
        "/api/workflows": {"items": []}, "/api/generations": {"items": []},
    }
    writes = []

    def respond(route):
        url = urlsplit(route.request.url)
        if url.netloc != urlsplit(ORIGIN).netloc or url.path == "/api/events":
            return route.abort()
        if route.request.method == "PUT" and url.path == CANVAS_PATH:
            payload = route.request.post_data_json
            writes.append(payload)
            return route.fulfill(json={**payload, "revision": 8})
        if route.request.method != "GET":
            return route.fulfill(status=405)
        if url.path in api:
            return route.fulfill(json=api[url.path])
        resource = (DIST / (url.path.lstrip("/") or "index.html")).resolve()
        return route.fulfill(path=resource) if resource.is_relative_to(DIST) and resource.is_file() else route.fulfill(status=404)

    with sync_playwright() as p:
        browser = p.chromium.launch(channel="msedge")
        context = browser.new_context(viewport={"width": 1440, "height": 1000}, service_workers="block")
        context.route("**/*", respond)
        page = context.new_page()
        page.goto(ORIGIN + "/#/canvas/" + PROJECT["id"])
        legacy = page.locator('.react-flow__node[data-id="legacy"]')
        reviewed = page.locator('.react-flow__node[data-id="reviewed"]')
        expect(legacy.locator(".seedance-prompt-box")).to_have_value(legacy_package["prompt_zh"])
        expect(legacy.get_by_text("@图片3", exact=True)).to_be_visible()
        expect(legacy.get_by_text("本地质量验收（0/3）")).to_be_visible()
        expect(reviewed.get_by_text("保留原验收项")).to_be_visible()
        expect(reviewed.get_by_role("checkbox")).to_be_checked()
        expect(page.locator(".ui-error-boundary")).to_have_count(0)
        assert not writes

        with page.expect_response(lambda res: res.request.method == "PUT" and urlsplit(res.url).path == CANVAS_PATH):
            legacy.get_by_role("checkbox").first.press("Space")
        expect(legacy.get_by_text("本地质量验收（1/3）")).to_be_visible()
        packages = {node["id"]: node["data"]["seedance_package"] for node in writes[-1]["nodes"]}
        saved = packages["legacy"]
        assert saved["prompt_zh"] == legacy_package["prompt_zh"] and saved["resolution"] == "1080p"
        assert saved["references"] == [{**legacy_package["references"][0], "do_not_inherit": []}]
        assert saved["continuity"]["prev_observed_end_state"] == "承接上一镜"
        assert saved["review_verdict"] == "pending" and saved["acceptance_criteria"][0]["checked"]
        assert packages["reviewed"] == reviewed_package
        browser.close()


if __name__ == "__main__":
    main()
