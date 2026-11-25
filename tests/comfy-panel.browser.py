"""Exercise ComfyUI discovery, start and stop actions in Edge against an in-memory API."""
import argparse
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright


DIST = Path(__file__).resolve().parents[1] / "frontend" / "dist"
ORIGIN = "http://127.0.0.1:48885"
EXTERNAL = {
    "status": "external", "installation": None, "installation_path": None, "port": 48886,
    "base_url": "http://127.0.0.1:48886", "managed": False, "pid": None,
    "can_start": False, "can_stop": False, "supports_start_options": True,
    "external_stop_target": "instance-A", "error": None,
    "queue": {"running": 0, "pending": 0}, "started_at": None,
}

def check_start(context):
    def installation(name):
        path = f"C:/comfy-panel-test/{name}"
        return {"name": name, "path": path, "python_path": path + "/python.exe",
                "comfy_path": path + "/ComfyUI", "kind": "portable"}

    first, second = installation("First"), installation("Second")
    unconfigured = {**EXTERNAL, "status": "not_configured", "queue": None, "external_stop_target": None}
    state = unconfigured.copy()
    scan = {"installations": [first], "scanned_roots": ["C:/comfy-panel-test"], "bounded": False}
    failure = None
    starts, saves = [], []

    def respond(route):
        request = route.request
        path = urlsplit(request.url).path
        if path == "/api/comfy" and request.method == "GET":
            return route.fulfill(json=state)
        if (request.method, path) == ("POST", "/api/comfy/scan"):
            return route.fulfill(json=scan)
        if (request.method, path) == ("POST", "/api/comfy/start"):
            body = request.post_data_json
            starts.append(body)
            if not state.get("supports_start_options"):
                body = {}
            if failure:
                return route.fulfill(status=failure[0], json={"detail": {**scan, **failure[1]}})
            selected = state["installation_path"] if body.get("auto_discover") else body.get("installation_path")
            selected = selected or body.get("installation_path") or state["installation_path"] or first["path"]
            state.update(status="starting", managed=True, can_stop=True, can_start=False,
                         installation_path=selected, port=body.get("port", state["port"]))
            return route.fulfill(status=202, json=state)
        if (request.method, path) == ("PUT", "/api/comfy/settings"):
            body = request.post_data_json
            saves.append(body)
            selected = next(item for item in (first, second) if item["path"] == body["installation_path"])
            state.update(**body, installation=selected, status="stopped", can_start=True)
            return route.fulfill(json=state)
        return route.fallback()

    context.route("**/api/comfy**", respond)
    page = context.new_page()
    page.goto(ORIGIN + "/#/projects")
    panel = page.get_by_role("dialog", name="ComfyUI 本地服务")
    start = panel.get_by_role("button", name="启动服务", exact=True)
    edited_start = panel.get_by_role("button", name="保存并启动", exact=True)
    path_input = panel.get_by_role("textbox", name="ComfyUI 安装目录")
    port_input = panel.get_by_role("spinbutton", name="服务端口")
    scan_button = panel.get_by_role("button", name="扫描本机", exact=True)
    rows = panel.locator(".comfy-installation")

    def open_panel(legacy=False, **settings):
        state.clear()
        state.update(unconfigured, **settings)
        if legacy:
            del state["supports_start_options"]
        page.reload()
        page.locator(".engine-pill").click()
        expect(panel.locator(".comfy-state")).to_have_text("已停止" if settings.get("can_start") else "等待配置")

    open_panel()
    start.click()
    expect(path_input).to_have_value(first["path"])
    expect(path_input).to_be_disabled()
    assert starts == [{"auto_discover": True}] and not saves

    open_panel()
    scan_button.click()
    expect(rows).to_have_count(1)
    expect(path_input).to_have_value("")
    start.click()
    expect(panel.locator(".comfy-state")).to_have_text("正在启动")
    assert starts[-1] == {"auto_discover": True, "installation_path": first["path"]} and not saves

    open_panel()
    scan.update(installations=[first, second])
    failure = (409, {"code": "comfy_installation_ambiguous", "message": "请选择一个安装。"})
    panel.get_by_role("button", name="运行日志", exact=True).click()
    start.click()
    expect(rows).to_have_count(2)
    expect(rows.first).to_be_focused()
    expect(rows.last).to_contain_text("选择并启动")
    assert starts[-1] == {"auto_discover": True} and not saves
    failure = None
    rows.last.click()
    expect(path_input).to_have_value(second["path"])
    assert starts[-1] == {"installation_path": second["path"], "port": state["port"]} and not saves

    open_panel()
    scan.update(installations=[first], bounded=True)
    scan_button.click()
    choose = panel.get_by_role("button", name="选择安装", exact=True)
    choose.click()
    expect(rows.first).to_contain_text("选择并启动")
    assert len(starts) == 4
    rows.first.click()
    expect(panel.locator(".comfy-state")).to_have_text("正在启动")
    assert starts[-1] == {"installation_path": first["path"], "port": state["port"]}

    open_panel()
    scan.update(installations=[], bounded=False)
    failure = (422, {"code": "comfy_installation_not_found", "message": "未发现 ComfyUI，请指定安装目录。"})
    start.click()
    expect(panel.get_by_role("alert")).to_contain_text("未发现 ComfyUI")
    expect(panel.get_by_text("暂未发现本机安装")).to_be_visible()
    failure = None
    port_input.fill("45")
    expect(edited_start).to_be_disabled()
    port_input.fill("48887")
    expect(edited_start).to_be_disabled()
    path_input.fill(second["path"])
    edited_start.click()
    expect(panel.locator(".comfy-state")).to_have_text("正在启动")
    assert starts[-1] == {"installation_path": second["path"], "port": 48887} and not saves

    open_panel(status="stopped", installation=second, installation_path=second["path"], can_start=True)
    scan.update(installations=[first])
    scan_button.click()
    expect(rows).to_have_count(1)
    expect(path_input).to_have_value(second["path"])
    start.click()
    expect(path_input).to_have_value(second["path"])
    expect(port_input).to_be_disabled()
    assert starts[-1] == {} and not saves

    open_panel()
    scan_button.click()
    rows.first.click()
    expect(path_input).to_have_value(first["path"])
    assert saves == [{"installation_path": first["path"], "port": state["port"]}] and len(starts) == 8
    port_input.fill("48888")
    edited_start.click()
    expect(port_input).to_be_disabled()
    assert starts[-1] == {"installation_path": first["path"], "port": 48888}

    # An older backend ignores the start body and would launch its previously saved installation.
    attempted = len(starts)
    open_panel(legacy=True, status="stopped", installation=first, installation_path=first["path"], can_start=True)
    path_input.fill(second["path"])
    edited_start.click()
    expect(panel.get_by_role("alert")).to_contain_text("先选择安装或保存配置")
    assert len(starts) == attempted and state["installation_path"] == first["path"]
    panel.get_by_role("button", name="保存配置", exact=True).click()
    expect(panel.get_by_role("alert")).to_have_count(0)
    start.click()
    expect(port_input).to_be_disabled()
    assert starts[attempted:] == [{}] and state["installation_path"] == second["path"]

    open_panel(legacy=True)
    start.click()
    expect(panel.get_by_role("alert")).to_contain_text("更新并重启工作台")
    assert starts[attempted:] == [{}]
    page.close()


def run(dist):
    assert (dist / "index.html").is_file(), "Build the frontend before running this test."
    state = EXTERNAL.copy()
    status_code = 200
    stop_error = None
    stops = []
    unexpected_writes = []
    api = {
        "/api/setup": {"existing_library_installation": True}, "/api/tasks": [], "/api/projects": [],
        "/api/share/status": {"connected": False}, "/api/generations": {"items": []},
        "/api/assets": {"items": [], "total": 0},
        "/api/comfy/logs": {"lines": [], "path": None, "truncated": False},
    }

    def respond(route):
        request = route.request
        url = urlsplit(request.url)
        if url.netloc != urlsplit(ORIGIN).netloc or url.path == "/api/events":
            return route.abort()
        if (request.method, url.path) == ("POST", "/api/comfy/stop"):
            stops.append(request.post_data_json)
            if stop_error:
                return route.fulfill(status=409, json={"detail": stop_error})
            state.update(status="stopping", external_stop_target=None, can_stop=False, queue=None, error=None)
            return route.fulfill(status=202, json=state)
        if request.method != "GET":
            unexpected_writes.append((request.method, url.path))
            return route.fulfill(status=405)
        if url.path == "/api/comfy":
            return route.fulfill(status=status_code, json=state if status_code == 200 else {"detail": "状态读取失败"})
        if url.path in api:
            return route.fulfill(json=api[url.path])
        resource = dist / (url.path.lstrip("/") or "index.html")
        return route.fulfill(path=resource) if resource.is_file() else route.fulfill(status=404)

    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="msedge")
        context = browser.new_context(viewport={"width": 1440, "height": 1000}, service_workers="block")
        context.route("**/*", respond)
        page = context.new_page()
        page_errors = []
        page.on("pageerror", lambda error: page_errors.append(str(error)))
        page.goto(ORIGIN + "/#/projects")
        page.locator(".engine-pill").click()
        panel = page.get_by_role("dialog", name="ComfyUI 本地服务")
        stop = panel.get_by_role("button", name="停止服务", exact=True)
        force = panel.get_by_role("button", name="停止并中断任务", exact=True)
        status = panel.locator(".comfy-state")
        refresh = panel.get_by_role("button", name="刷新服务状态")
        open_ui = panel.get_by_role("link", name="打开 ComfyUI")

        expect(stop).to_be_enabled()
        expect(open_ui).to_have_attribute("href", EXTERNAL["base_url"])
        stop_error = {"code": "comfy_queue_busy", "message": "队列中还有任务", "queue": {"running": 1, "pending": 2}}
        stop.click()
        expect(panel.get_by_role("alert")).to_contain_text("1 个运行中、2 个排队中")
        panel.get_by_role("button", name="继续运行").click()
        request_a = {"external_stop_target": "instance-A", "force": False}
        assert stops == [request_a]
        expect(force).to_have_count(0)

        stop.click()
        expect(force).to_be_enabled()
        state["external_stop_target"] = "instance-B"
        refresh.click()
        expect(force).to_have_count(0)
        expect(stop).to_be_enabled()
        assert stops == [request_a, request_a]

        stop_error = {"code": "comfy_external_changed", "message": "当前实例已变化，请刷新后再试。"}
        stop.click()
        request_b = {"external_stop_target": "instance-B", "force": False}
        assert stops[-1] == request_b
        expect(panel.get_by_role("alert")).to_contain_text("当前实例已变化")
        expect(force).to_have_count(0)
        stop_error = {"code": "comfy_queue_busy", "message": "无法获取队列", "queue": None}
        stop.click()
        expect(panel.get_by_role("alert")).to_contain_text("暂时无法确认 ComfyUI 队列状态")
        stop_error = None
        force.click()
        expect(status).to_have_text("正在停止")
        expect(panel.get_by_role("button", name="正在停止")).to_be_disabled()
        expect(open_ui).to_have_count(0)
        assert stops == [request_a, request_a, request_b, request_b, {**request_b, "force": True}]
        state = {**EXTERNAL, "external_stop_target": "instance-B", "error": "当前用户无权停止此 ComfyUI 进程。"}
        expect(panel.get_by_role("alert")).to_have_text(state["error"], timeout=8000)
        expect(stop).to_be_enabled()
        stop.click()
        expect(status).to_have_text("正在停止")
        assert stops[-1] == request_b
        state.update(status="not_configured")
        expect(status).to_have_text("等待配置", timeout=8000)
        expect(panel.get_by_role("button", name="启动服务")).to_be_enabled()

        state = {**EXTERNAL, "base_url": "http://remote.invalid:48886", "external_stop_target": None,
                 "error": "当前服务只能通过原启动器停止。"}
        refresh.click()
        expect(stop).to_be_disabled()
        expect(panel.get_by_text("可刷新状态", exact=False)).to_be_visible()
        expect(open_ui).to_have_attribute("href", state["base_url"])
        del state["external_stop_target"]
        refresh.click()
        expect(stop).to_be_disabled()
        expect(panel.get_by_text("更新并重启工作台", exact=False)).to_be_visible()
        expect(panel.get_by_role("alert")).to_have_count(0)

        state = EXTERNAL.copy()
        refresh.click()
        expect(stop).to_be_enabled()
        status_code = 503
        refresh.click()
        expect(status).to_have_text("状态不可用")
        expect(stop).to_be_disabled()
        expect(open_ui).to_have_count(0)

        status_code = 200
        state.update(status="running", managed=True, can_stop=True, pid=1234, external_stop_target=None)
        refresh.click()
        expect(status).to_have_text("已就绪")
        stop.click()
        expect(status).to_have_text("正在停止")
        assert stops[-1] == {"force": False} and len(stops) == 7
        assert not unexpected_writes, unexpected_writes
        assert not page_errors, page_errors
        page.close()
        check_start(context)
        assert not unexpected_writes, unexpected_writes
        browser.close()
    print("ComfyUI panel passed: automatic discovery, installation selection, edited settings, start and stop.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=DIST)
    run(parser.parse_args().dist.resolve())
