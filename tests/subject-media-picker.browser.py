"""Check the subject reference picker against a built frontend with isolated Edge fixtures."""
import argparse
import io
import re
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from PIL import Image, ImageDraw
from playwright.sync_api import expect, sync_playwright


ORIGIN = "http://127.0.0.1:48885"
PROJECT = {"id": "subject-picker", "name": "主体参考图", "revision": 1}
PROJECT_PATH = "/api/projects/" + PROJECT["id"]
LONG_NAME = "角色设定_" + "long-file-name-" * 12 + ".webp"


def asset(i, kind="image"):
    version = f"{kind}-{i}"
    title = LONG_NAME if i == 1 and kind == "image" else f"{kind} {i:02}"
    return {"id": "asset-" + version, "type": kind, "current_version_id": version, "name": title,
            "version": {"id": version, "filename": title, "missing": i == 2}}


def fixture(context, dist):
    subject = {"kind": "character", "name": "角色", "description": "", "image_version_ids": ["image-0"]}
    nodes = [{"id": "subject", "type": "subject", "position": {"x": 80, "y": 50},
              "style": {"width": 320, "height": 360}, "data": {"title": "角色", "subject": subject}}]
    for i in range(2):
        nodes.append({"id": f"picture-{i}", "type": "media", "position": {"x": 450 + i * 200, "y": 50},
                      "data": {"title": "画布图片", "kind": "image", "asset_version_id": "canvas-image"}})
    canvas = {"nodes": nodes, "edges": [], "viewport": {"x": 0, "y": 0, "zoom": 1}, "revision": 1}
    setup = {"/api/setup": {"existing_library_installation": True}, "/api/tasks": [],
             "/api/comfy": {"status": "not_configured"}, "/api/projects": [PROJECT], PROJECT_PATH: PROJECT,
             "/api/share/status": {"connected": False}, "/api/workflows": {"items": []}, "/api/generations": {"items": []}}
    images = []
    for i, size in enumerate([(480, 140), (135, 450), (240, 240)]):
        image = Image.new("RGB", size, [(126, 94, 74), (78, 91, 117), (80, 108, 97)][i])
        ImageDraw.Draw(image).ellipse((size[0] * .20, size[1] * .25, size[0] * .80, size[1] * .75), fill="#e8cca4")
        png = io.BytesIO()
        image.save(png, format="PNG")
        images.append(png.getvalue())

    def respond(route):
        url = urlsplit(route.request.url)
        if url.netloc != urlsplit(ORIGIN).netloc or url.path == "/api/events":
            return route.abort()
        if url.path == PROJECT_PATH + "/canvas":
            if route.request.method == "PUT":
                canvas.update(route.request.post_data_json, revision=canvas["revision"] + 1)
            return route.fulfill(json=canvas)
        if url.path == "/api/assets/upload" and route.request.method == "POST":
            return route.fulfill(json={**asset(22), "imported_version_id": "fixed-upload"})
        if route.request.method != "GET":
            return route.fulfill(status=405)
        if url.path in setup:
            return route.fulfill(json=setup[url.path])
        if url.path == "/api/assets":
            query = parse_qs(url.query)
            kind = query.get("type", ["image"])[0]
            term = query.get("search", [""])[0]
            if term == "error":
                return route.fulfill(status=503, json={"detail": "素材库暂不可用"})
            items = [asset(i, kind) for i in range(21 if kind == "image" else 4)]
            items = [item for item in items if term.casefold() in item["name"].casefold()]
            start = int(query.get("offset", ["0"])[0])
            return route.fulfill(json={"items": items[start:start + int(query.get("limit", ["18"])[0])], "total": len(items)})
        if url.path.startswith("/api/media/"):
            if url.path.endswith("/image-3"):
                return route.fulfill(status=404)
            suffix = url.path.rsplit("-", 1)[-1]
            return route.fulfill(content_type="image/png", body=images[int(suffix) % len(images) if suffix.isdigit() else 0])
        path = dist / (url.path.lstrip("/") or "index.html")
        return route.fulfill(path=path) if path.is_file() else route.fulfill(status=404)

    context.route("**/*", respond)
    return images[0]


def open_picker(page, kind="image"):
    page.get_by_role("button", name="添加主体参考图" if kind == "image" else "绑定主体音色", exact=True).click()
    page.get_by_role("menuitem", name="从资产库选择").click()
    return page.get_by_role("dialog", name="选择主体图片" if kind == "image" else "选择主体参考音频")


def geometry(dialog):
    return dialog.evaluate("""dialog => {
      const box = e => e.getBoundingClientRect();
      const grid = dialog.querySelector('.subject-media-results');
      const buttons = [...grid.querySelectorAll('.subject-media-image')];
      return {
        available: box(grid).width, used: grid.scrollWidth, inside: box(dialog).left >= 0 && box(dialog).right <= innerWidth,
        footerVisible: box(dialog.querySelector('.modal-footer')).bottom <= Math.min(innerHeight, box(dialog).bottom),
        outside: buttons.filter(b => {
          const img = b.querySelector('img');
          if (!img) return false;
          const photo = box(img), tile = box(b);
          return photo.right > tile.right + 1 || photo.left < tile.left - 1 || photo.bottom > tile.bottom + 1;
        }).length,
        columns: getComputedStyle(grid).gridTemplateColumns.split(' ').length,
        checkmarks: grid.querySelectorAll('svg.lucide-check').length,
      };
    }""")


def check_layout(page, palette, evidence):
    dialog = open_picker(page)
    expect(dialog.locator(".subject-media-item")).to_have_count(18)
    expect(dialog.get_by_role("tab", name="素材库")).to_have_attribute("aria-selected", "true")
    for width, height in [(1440, 900), (768, 640), (375, 667), (667, 375), (320, 480)]:
        page.set_viewport_size({"width": width, "height": height})
        layout = geometry(dialog)
        assert layout["inside"] and layout["footerVisible"] and layout["used"] <= layout["available"] + 1, layout
        assert layout["outside"] == 0 and layout["checkmarks"] == 1 and layout["columns"] >= 2, layout
        if evidence and width in (1440, 375):
            page.screenshot(path=evidence / f"picker-{palette}-{width}.png")
    page.set_viewport_size({"width": 1440, "height": 900})
    label = dialog.locator('[data-version-id="image-1"] .subject-media-name')
    assert label.evaluate("e => e.scrollWidth > e.clientWidth && getComputedStyle(e).textOverflow === 'ellipsis'")
    expect(dialog.get_by_title(LONG_NAME, exact=True)).to_be_enabled()
    expect(dialog.get_by_role("button", name="image 00，已添加")).to_be_disabled()
    expect(dialog.get_by_role("button", name="image 02，原件缺失")).to_be_disabled()
    expect(dialog.get_by_text("暂无预览")).to_be_visible()
    return dialog


def check_actions(page, dialog, upload):
    next_page = dialog.get_by_title("下一页素材")
    next_page.click()
    expect(dialog.locator(".subject-media-item")).to_have_count(3)
    expect(next_page).to_be_disabled()
    dialog.get_by_role("tab", name="素材库").click()
    expect(dialog.locator(".subject-media-item")).to_have_count(3)
    query = dialog.get_by_role("textbox", name="搜索素材库图片")
    query.fill("long-file")
    expect(dialog.locator(".subject-media-item")).to_have_count(1)
    expect(dialog.get_by_title("上一页素材")).to_be_disabled()
    query.fill("no-match")
    expect(dialog.get_by_text("没有匹配的图片")).to_be_visible()
    query.fill("error")
    expect(dialog.get_by_role("alert")).to_contain_text("素材库暂不可用")
    query.fill("")
    tab = dialog.get_by_role("tab", name="素材库")
    tab.focus()
    tab.press("ArrowRight")
    expect(dialog.get_by_role("tab", name="当前画布")).to_be_focused()
    expect(dialog.get_by_role("button", name="选择图片 画布图片")).to_have_count(1)
    dialog.get_by_role("tab", name="素材库").click()
    dialog.get_by_title("下一页素材").click()
    dialog.get_by_role("button", name="选择图片 image 20").press("Enter")
    expect(dialog).to_have_count(0)
    expect(page.locator(".subject-image-strip img")).to_have_count(2)
    dialog = open_picker(page)
    dialog.get_by_title("下一页素材").click()
    expect(dialog.get_by_role("button", name="image 20，已添加")).to_be_disabled()
    dialog.get_by_role("tab", name="本地文件").click()
    input_file = dialog.locator('input[type=file]')
    input_file.set_input_files({"name": "wrong.mp3", "mimeType": "audio/mpeg", "buffer": b"fixture"})
    expect(dialog.get_by_role("alert")).to_contain_text("请选择图片文件")
    input_file.set_input_files({"name": "upload.png", "mimeType": "image/png", "buffer": upload})
    expect(dialog).to_have_count(0)
    expect(page.locator('.subject-image-strip img[src*="/fixed-upload?"]')).to_have_count(1)
    page.get_by_title("管理主体参考图").click()
    editor = page.get_by_role("dialog").filter(has=page.locator(".subject-editor"))
    library = editor.locator('[data-subject-section="images"]').get_by_role("button", name="素材库")
    library.click()
    dialog = page.get_by_role("dialog", name="选择主体图片")
    dialog.press("Escape")
    expect(dialog).to_have_count(0)
    expect(editor).to_be_visible()
    library.click()
    expect(dialog.get_by_role("button", name="image 00，已添加")).to_be_disabled()
    dialog.get_by_role("button", name="选择图片 image 04").click()
    expect(editor.locator('[data-version-id="image-4"]')).to_be_visible()
    editor.get_by_role("button", name="取消").click()
    expect(page.locator(".subject-image-strip img")).to_have_count(3)
    audio = open_picker(page, "audio")
    expect(audio.locator("audio[controls]")).to_have_count(3)
    audio.get_by_role("button", name="选择音频 audio 01").click()
    expect(page.get_by_role("button", name="管理主体音色")).to_be_visible()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--dist", type=Path, default=Path(__file__).resolve().parents[1] / "frontend" / "dist")
    parser.add_argument("--evidence", type=Path)
    args = parser.parse_args()
    assert (args.dist / "index.html").is_file()
    if args.evidence:
        args.evidence.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="msedge")
        for palette in ("nocturne", "pearl"):
            context = browser.new_context(viewport={"width": 1440, "height": 900}, locale="zh-CN", service_workers="block")
            upload = fixture(context, args.dist.resolve())
            context.add_init_script(f"localStorage.setItem('manju:appearance:palette', '{palette}')")
            page = context.new_page()
            page.set_default_timeout(6000)
            page.goto(ORIGIN + "/#/canvas/subject-picker", wait_until="networkidle")
            card = page.get_by_test_id("rf__node-subject")
            card.click(position={"x": 18, "y": 12})
            expect(card).to_have_class(re.compile(r"\bselected\b"))
            dialog = check_layout(page, palette, args.evidence)
            check_actions(page, dialog, upload)
            context.close()
            print(f"{palette}: five viewport sizes, image selection, page/search, states, upload, editor and audio passed")
        browser.close()


if __name__ == "__main__":
    main()
