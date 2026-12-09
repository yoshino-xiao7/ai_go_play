from __future__ import annotations

import json
import base64
from contextlib import contextmanager
import errno
import os
from pathlib import Path
import socket
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import venv

import psutil
import pytest
import httpx

from manju.comfy import ComfyManager, detect_installation, identity_process, process_identity, scan_installations
from manju import comfy
from manju.store import DomainError


FAKE_MAIN = '''
import argparse, json, os, pathlib, subprocess, sys, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
parser = argparse.ArgumentParser()
parser.add_argument('--listen', default='127.0.0.1')
parser.add_argument('--port', type=int)
args, _ = parser.parse_known_args()
root = pathlib.Path(__file__).parent
print('测试服务启动', flush=True)
print('测试错误流', file=sys.stderr, flush=True)
if (root / 'exit.flag').exists():
    print('requested test exit', flush=True)
    sys.exit(7)
child = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(600)'], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0)
(root / 'child.pid').write_text(str(child.pid))
class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == '/system_stats':
            value = {'system': {'comfyui_version': 'test'}, 'devices': []}
        elif self.path == '/queue':
            file = root / 'queue.json'
            value = json.loads(file.read_text()) if file.exists() else {'queue_running': [], 'queue_pending': []}
        else:
            self.send_error(404)
            return
        body = json.dumps(value).encode()
        self.send_response(200)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)
    def log_message(self, *args):
        pass
ThreadingHTTPServer((args.listen, args.port), Handler).serve_forever()
'''


def free_port():
    with socket.socket() as connection:
        connection.bind(("127.0.0.1", 0))
        return connection.getsockname()[1]


def wait_status(manager, expected, timeout=12):
    deadline = time.monotonic() + timeout
    result = None
    while time.monotonic() < deadline:
        result = manager.status()
        if result["status"] == expected:
            return result
        time.sleep(0.05)
    pytest.fail(f"Expected {expected}, got {result}; logs={manager.logs()}")


@pytest.fixture
def installation(tmp_path):
    root = tmp_path / "二次元 工作流" / "ComfyUI"
    root.mkdir(parents=True)
    (root / "main.py").write_text(FAKE_MAIN, encoding="utf-8")
    (root / "server.py").write_text("# installation marker", encoding="utf-8")
    (root / "comfy").mkdir()
    venv.EnvBuilder(with_pip=False).create(root / ".venv")
    return root


@pytest.fixture
def manager(tmp_path, installation):
    controller = ComfyManager(tmp_path / "preferences" / "config.json")
    controller.configure(str(installation), free_port())
    yield controller
    if controller._owned_processes():
        controller._stop_worker()
    controller.close()


def unset_installation(manager):
    manager.settings = {"port": manager.port}
    comfy._write_json(manager.settings_path, manager.settings)


def test_direct_start_only_discovers_on_request_and_saves_one_installation(manager, installation, monkeypatch):
    unset_installation(manager)
    scans = []
    def roots():
        scans.append(True)
        return [installation.parent]
    monkeypatch.setattr(comfy, "common_scan_roots", roots)
    assert manager.status()["status"] == "not_configured"
    with pytest.raises(DomainError) as missing:
        manager.start()
    assert missing.value.detail["code"] == "comfy_not_configured" and not scans
    started = manager.start(auto_discover=True)
    assert started["status"] == "starting" and len(scans) == 1
    assert started["installation_path"] == str(installation)
    assert json.loads(manager.settings_path.read_text(encoding="utf-8")) == manager.settings
    running = wait_status(manager, "running")
    assert manager.start(auto_discover=True)["pid"] == running["pid"] and len(scans) == 1


@pytest.mark.parametrize(("count", "bounded", "code"), [
    (0, False, "comfy_installation_not_found"),
    (2, False, "comfy_installation_ambiguous"),
    (1, True, "comfy_installation_ambiguous"),
])
def test_start_returns_candidates_without_selecting_an_installation(manager, installation, monkeypatch, count, bounded, code):
    unset_installation(manager)
    result = {"installations": [detect_installation(installation)] * count, "scanned_roots": [str(installation.parent)], "bounded": bounded}
    monkeypatch.setattr(comfy, "scan_installations", lambda: result)
    with pytest.raises(DomainError) as choice:
        manager.start(auto_discover=True)
    assert choice.value.detail["code"] == code
    assert all(choice.value.detail[key] == value for key, value in result.items())
    assert manager.process is None and manager.settings == {"port": manager.port}


def test_explicit_start_http_validates_and_persists_selection(client, installation, monkeypatch):
    controller = client.app.state.comfy
    chosen_port = free_port()
    controller.settings = {"port": chosen_port}
    monkeypatch.setattr(comfy, "scan_installations", lambda: pytest.fail("Unexpected discovery"))
    assert client.get("/api/comfy").json()["supports_start_options"] is True
    for invalid in ({"auto_discover": "yes"}, {"installation_path":None}, {"port":chosen_port},
                    {"installation_path": str(installation), "port": True}, {"unused": "ignored"}):
        assert client.post("/api/comfy/start", json=invalid).status_code == 422
    assert client.post("/api/comfy/start").json()["detail"]["code"] == "comfy_not_configured"
    assert client.post("/api/comfy/start", json={"installation_path":str(installation / "absent")}).status_code == 422
    response = client.post("/api/comfy/start", json={"installation_path":str(installation), "port":chosen_port})
    try:
        assert response.status_code == 202 and response.json()["status"] == "starting"
        running = wait_status(controller, "running")
        assert json.loads(controller.settings_path.read_text(encoding="utf-8")) == {"installation_path":str(installation), "port":chosen_port}
        # A scan suggestion from another window never overrides an explicit current selection.
        response = client.post("/api/comfy/start", json={"auto_discover":True, "installation_path":str(installation / "stale")})
        assert response.status_code == 202 and response.json()["pid"] == running["pid"]
        response = client.post("/api/comfy/start", json={"installation_path":str(installation), "port":free_port()})
        assert response.status_code == 409 and response.json()["detail"]["code"] == "comfy_running"
    finally:
        if controller._owned_processes():
            controller.stop(force=True)
            wait_status(controller, "stopped")


def test_start_does_not_spawn_when_selection_cannot_be_saved(manager, installation, monkeypatch):
    unset_installation(manager)
    write = comfy._write_json
    def fail(path, value):
        if path == manager.settings_path:
            raise PermissionError("read-only configuration")
        write(path, value)
    monkeypatch.setattr(comfy, "_write_json", fail)
    with pytest.raises(DomainError) as error:
        manager.start(auto_discover=True, installation_path=str(installation))
    assert error.value.detail["code"] == "comfy_config_failed"
    assert manager.process is None and manager.settings == {"port":manager.port}


def test_auto_discovery_keeps_a_saved_path_that_has_moved(manager, installation, monkeypatch):
    selected = manager.settings["installation_path"] = str(installation / "moved")
    comfy._write_json(manager.settings_path, manager.settings)
    monkeypatch.setattr(comfy, "scan_installations", lambda: pytest.fail("Do not replace the saved installation"))
    with pytest.raises(DomainError) as invalid:
        manager.start(auto_discover=True, installation_path=str(installation))
    assert invalid.value.detail["code"] == "comfy_not_configured" and manager.process is None
    assert json.loads(manager.settings_path.read_text(encoding="utf-8"))["installation_path"] == selected


def test_listener_appearing_during_discovery_prevents_saving_or_starting(manager, installation, monkeypatch):
    unset_installation(manager)
    with socket.socket() as listener:
        def scan():
            listener.bind(("127.0.0.1", manager.port))
            listener.listen()
            return {"installations":[detect_installation(installation)], "scanned_roots":[], "bounded":False}
        monkeypatch.setattr(comfy, "scan_installations", scan)
        with pytest.raises(DomainError) as busy:
            manager.start(auto_discover=True)
        assert busy.value.detail["code"] == "comfy_port_conflict"
        assert manager.process is None and manager.settings == {"port":manager.port}


def test_scan_portable_and_venv_in_unicode_paths(tmp_path, installation):
    portable = tmp_path / "便携 服务" / "ComfyUI_windows_portable"
    comfy = portable / "ComfyUI"
    comfy.mkdir(parents=True)
    (comfy / "main.py").touch()
    (comfy / "server.py").touch()
    (comfy / "comfy").mkdir()
    (portable / "python_embeded").mkdir()
    (portable / "python_embeded" / "python.exe").touch()
    result = scan_installations(str(tmp_path))
    assert {item["kind"] for item in result["installations"]} == {"portable", "venv"}
    assert len(result["installations"]) == 2
    assert detect_installation(comfy)["path"] == str(portable)
    assert detect_installation(installation)["comfy_path"] == str(installation)
    with pytest.raises(DomainError, match="不存在"):
        scan_installations(str(tmp_path / "missing"))


def test_managed_lifecycle_idempotence_logs_and_restart(manager, installation):
    started = manager.start()
    assert started["status"] == "starting"
    assert started["can_stop"] is True
    assert manager.start()["pid"] == started["pid"]
    running = wait_status(manager, "running")
    assert running["managed"] and running["queue"] == {"running": 0, "pending": 0}
    command = manager.record["identity"]["cmdline"]
    assert "--disable-auto-launch" in command
    assert command[command.index("--listen") + 1] == "127.0.0.1"
    if os.name == "nt":
        assert Path(command[0]).name.casefold() == "pythonw.exe"
    assert any("测试服务启动" in line for line in manager.logs()["lines"])
    owned = [process_identity(process) for process in manager._owned_processes()]
    assert len(owned) >= 2
    bootstrap = manager.directory.parent / "config.json"
    manager.close()
    reconnected = ComfyManager(bootstrap)
    try:
        state = reconnected.status()
        assert state["status"] == "running" and state["managed"]
        assert reconnected.stop()["status"] == "stopping"
        wait_status(reconnected, "stopped")
        assert all(identity_process(identity) is None for identity in owned)
        assert not reconnected._port_open(state["port"])
    finally:
        reconnected.close()


@pytest.mark.skipif(os.name != "nt", reason="Windows venv console regression")
def test_windows_venv_keeps_process_tree_windowless_and_logs_both_streams(manager):
    manager.start()
    names = set()
    deadline = time.monotonic() + 12
    state = None
    while time.monotonic() < deadline:
        for process in manager._owned_processes():
            try:
                names.add(process.name().casefold())
            except psutil.NoSuchProcess:
                continue
        state = manager.status()
        if state["status"] == "running":
            break
        time.sleep(0.01)
    assert state["status"] == "running", manager.logs()
    assert "pythonw.exe" in names
    assert not names.intersection({"conhost.exe", "windowsterminal.exe", "openconsole.exe"})
    assert all(process.name().casefold() == "pythonw.exe" for process in manager._owned_processes())
    lines = manager.logs()["lines"]
    assert "测试服务启动" in lines
    assert "测试错误流" in lines
    manager.stop()
    wait_status(manager, "stopped")


def test_busy_queue_requires_force(manager, installation):
    manager.start()
    wait_status(manager, "running")
    (installation / "queue.json").write_text(json.dumps({"queue_running": [[1]], "queue_pending": [[2]]}))
    with pytest.raises(DomainError) as failed:
        manager.stop()
    assert failed.value.detail["code"] == "comfy_queue_busy"
    assert manager.status()["status"] == "running"
    manager.stop(force=True)
    wait_status(manager, "stopped")


def test_reused_pid_identity_is_never_stopped(manager):
    manager.start()
    wait_status(manager, "running")
    original = json.loads(json.dumps(manager.record))
    manager.record["identity"]["created"] -= 100
    manager.record["descendants"] = []
    try:
        with pytest.raises(DomainError) as failed:
            manager.stop(force=True)
        assert failed.value.detail["code"] == "comfy_external"
        assert identity_process(original["identity"], original["token"]) is not None
    finally:
        manager.record = original


def test_unrelated_process_record_is_rejected(manager):
    current = psutil.Process()
    manager.record = {"status": "running", "identity": process_identity(current), "token": "not-the-process-token", "descendants": [], "started_epoch": time.time()}
    with pytest.raises(DomainError) as failed:
        manager.stop(force=True)
    assert failed.value.detail["code"] == "comfy_ownership_lost"
    assert current.is_running()
    manager.record = {}


@pytest.mark.parametrize("external_comfy", [False, True])
def test_foreign_service_port_is_not_started_or_stopped(manager, external_comfy):
    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            value = {"system": {}, "devices": []} if external_comfy else {"different": "service"}
            if self.path == "/queue":
                value = {"queue_running": [], "queue_pending": []}
            payload = json.dumps(value).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
        def log_message(self, *args):
            pass
    server = ThreadingHTTPServer(("127.0.0.1", manager.port), Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        state = manager.status()
        assert state["status"] == ("external" if external_comfy else "port_conflict")
        assert not state["managed"] and not state["can_stop"]
        assert state["external_stop_target"] is None
        with pytest.raises(DomainError):
            manager.start()
        with pytest.raises(DomainError) as failed:
            manager.stop(force=True)
        assert failed.value.detail["code"] == "comfy_external"
        assert thread.is_alive()
    finally:
        server.shutdown()
        server.server_close()
        thread.join()


@contextmanager
def external_launcher(directory, port):
    # A separate supervisor stays alive after its ComfyUI child exits.
    launcher = subprocess.Popen([
        sys.executable, "-c",
        "import subprocess,sys,time; subprocess.run([sys.executable,'-s','main.py','--port',sys.argv[1]]); time.sleep(120)",
        str(port),
    ], cwd=directory, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        env=dict(os.environ, PYTHONIOENCODING="utf-8"),
        creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0)
    root = psutil.Process(launcher.pid)
    try:
        yield launcher
    finally:
        if root.is_running():
            descendants = root.children(recursive=True)
            for process in reversed([root, *descendants]):
                try:
                    process.kill()
                except psutil.NoSuchProcess:
                    pass
            psutil.wait_procs([root, *descendants], timeout=5)
        launcher.wait(timeout=5)


@pytest.mark.parametrize("has_other_config", [False, True])
def test_external_listener_requires_its_own_confirmation_and_stops_only_its_tree(manager, tmp_path, has_other_config):
    external = tmp_path / "独立启动器" / "ComfyUI"
    external.mkdir(parents=True)
    (external / "main.py").write_text(FAKE_MAIN, encoding="utf-8")
    (external / "server.py").touch()
    (external / "comfy").mkdir()
    if not has_other_config:
        manager.settings.pop("installation_path")
    with external_launcher(external, manager.port) as launcher:
        state = wait_status(manager, "external")
        target = state["external_stop_target"]
        assert target and not state["managed"] and not state["can_stop"]
        assert manager.status()["external_stop_target"] == target
        child = process_identity(psutil.Process(int((external / "child.pid").read_text())))
        with pytest.raises(DomainError) as refused:
            manager.stop(force=True)
        assert refused.value.detail["code"] == "comfy_external"
        queue_file = external / "queue.json"
        for queue in ({"queue_running":[], "queue_pending":[[1]]}, {"unavailable":True}):
            queue_file.write_text(json.dumps(queue))
            with pytest.raises(DomainError) as busy:
                manager.stop(external_stop_target=target)
            assert busy.value.detail["code"] == "comfy_queue_busy"
        assert manager.stop(force=True, external_stop_target=target)["status"] == "stopping"
        wait_status(manager, "stopped" if has_other_config else "not_configured")
        assert identity_process(child) is None and not manager._port_open(manager.port)
        assert launcher.poll() is None


def test_stale_external_confirmation_cannot_stop_a_replacement_even_with_force(manager, installation):
    with external_launcher(installation, manager.port):
        first = wait_status(manager, "external")["external_stop_target"]
        assert first
    with external_launcher(installation, manager.port):
        replacement = wait_status(manager, "external")["external_stop_target"]
        assert replacement and replacement != first
        with pytest.raises(DomainError) as refused:
            manager.stop(force=True, external_stop_target=first)
        assert refused.value.detail["code"] == "comfy_external_changed"
        assert manager.status()["external_stop_target"] == replacement
    manager.start()
    wait_status(manager, "running")
    with pytest.raises(DomainError) as refused:
        manager.stop(force=True, external_stop_target=replacement)
    assert refused.value.detail["code"] == "comfy_external_changed"
    assert manager.status()["managed"]


def test_external_stop_worker_rechecks_identity_before_signalling(manager, installation, monkeypatch):
    with external_launcher(installation, manager.port):
        target = wait_status(manager, "external")["external_stop_target"]
        assert target
        verify = comfy._external_listener
        observed = []
        def changed_in_worker(port, expected=None, **options):
            if threading.current_thread() is manager.operation_thread:
                observed.append(expected)
                return None
            return verify(port, expected, **options)
        monkeypatch.setattr(comfy, "_external_listener", changed_in_worker)
        assert manager.stop(external_stop_target=target)["status"] == "stopping"
        manager.operation_thread.join(5)
        after = manager.status()
        assert observed == [manager.external_identity]
        assert after["status"] == "external" and after["external_stop_target"] == target and after["error"]
    with external_launcher(installation, manager.port):
        replacement = wait_status(manager, "external")
        assert replacement["external_stop_target"] != target
        assert replacement["error"] is None


def test_external_stop_http_contract(client, installation):
    manager = client.app.state.comfy
    manager.configure(str(installation), free_port())
    with external_launcher(installation, manager.port):
        wait_status(manager, "external")
        target = client.get("/api/comfy").json()["external_stop_target"]
        assert target
        for bad in (None, True, "", "unbound"):
            assert client.post("/api/comfy/stop", json={"external_stop_target": bad}).status_code == 422
        assert client.post("/api/comfy/stop", json={"force": True}).status_code == 409
        assert client.post("/api/comfy/stop", json={"external_stop_target": target}).status_code == 202
        wait_status(manager, "stopped")


@pytest.mark.parametrize("persist_hint", [True, False])
def test_start_after_external_stop_reuses_verified_installation(manager, installation, monkeypatch, persist_hint):
    unset_installation(manager)
    monkeypatch.setattr(comfy, "scan_installations", lambda: pytest.fail("The confirmed external installation was lost"))
    with external_launcher(installation, manager.port), monkeypatch.context() as saving:
        target = wait_status(manager, "external")["external_stop_target"]
        if not persist_hint:
            write = comfy._write_json
            def readonly(path, value):
                if path == manager.process_path and value.get("last_external_installation"):
                    raise PermissionError("cannot persist optional hint")
                write(path, value)
            saving.setattr(comfy, "_write_json", readonly)
        manager.stop(external_stop_target=target)
        wait_status(manager, "not_configured")
    assert "installation_path" not in manager.settings
    record = json.loads(manager.process_path.read_text(encoding="utf-8"))
    if persist_hint:
        assert record["last_external_installation"] == {"path": str(installation), "port": manager.port}
    else:
        assert "last_external_installation" not in record
    restarted = ComfyManager(manager.directory.parent / "config.json") if persist_hint else manager
    try:
        assert restarted.start(auto_discover=True)["status"] == "starting"
        state = wait_status(restarted, "running")
        assert state["managed"] and state["installation_path"] == str(installation)
        assert "--disable-auto-launch" in restarted.record["identity"]["cmdline"]
    finally:
        if restarted._owned_processes():
            restarted.stop(force=True)
            wait_status(restarted, "stopped")
        if persist_hint:
            restarted.close()


def test_external_stop_preserves_work_queued_after_confirmation(manager, installation, monkeypatch):
    with external_launcher(installation, manager.port):
        target = wait_status(manager, "external")["external_stop_target"]
        verify = comfy._external_listener
        def queued_in_worker(port, expected=None, **options):
            if threading.current_thread() is manager.operation_thread:
                (installation / "queue.json").write_text(json.dumps({"queue_running":[[1]], "queue_pending":[]}))
            return verify(port, expected, **options)
        monkeypatch.setattr(comfy, "_external_listener", queued_in_worker)
        assert manager.stop(external_stop_target=target)["status"] == "stopping"
        manager.operation_thread.join(5)
        after = manager.status()
        assert after["external_stop_target"] == target and "队列" in after["error"]


def test_health_timeout_only_preserves_the_verified_external_listener(manager, installation, monkeypatch):
    with external_launcher(installation, manager.port):
        target = wait_status(manager, "external")["external_stop_target"]
        assert target
        def timeout(*args, **kwargs):
            raise httpx.ReadTimeout("Generating on isolated fixture")
        monkeypatch.setattr(manager.client, "get", timeout)
        slow = manager.status()
        assert slow["status"] == "external" and slow["external_stop_target"] == target
        assert slow["queue"] is None and not slow["can_start"]
        with pytest.raises(DomainError) as busy:
            manager.stop(external_stop_target=target)
        assert busy.value.detail["code"] == "comfy_queue_busy"
    with external_launcher(installation, manager.port):
        state = wait_status(manager, "port_conflict")
        assert state["external_stop_target"] is None
        with pytest.raises(DomainError) as changed:
            manager.stop(force=True, external_stop_target=target)
        assert changed.value.detail["code"] == "comfy_external_changed"
        next_port = free_port()
        with external_launcher(installation, next_port):
            manager.configure(str(installation), next_port)
            other = wait_status(manager, "port_conflict")
            assert other["external_stop_target"] is None and not manager.external_identity


@pytest.mark.parametrize(("args", "valid"), [
    (["-s", "-u", "main.py", "--port", "9999"], True),
    (["-X", "dev", "main.py"], True),
    (["-c", "pass", "main.py"], False),
    (["-m", "some_proxy", "main.py"], False),
    (["proxy.py", "main.py"], False),
])
def test_external_match_checks_the_executed_python_entrypoint(installation, args, valid):
    class Python:
        def exe(self):
            return sys.executable
        def cmdline(self):
            return [sys.executable, *args]
        def cwd(self):
            return str(installation)
    assert bool(comfy._comfy_main_directory(Python())) is valid


def test_stop_resumes_after_controller_restart(manager):
    manager.start()
    wait_status(manager, "running")
    manager.record["status"] = "stopping"
    manager._save_record()
    bootstrap = manager.directory.parent / "config.json"
    manager.close()
    restarted = ComfyManager(bootstrap)
    try:
        restarted.start_monitor()
        wait_status(restarted, "stopped")
        assert restarted.record["identity"] is None
    finally:
        restarted.close()


def test_failed_start_keeps_logs_and_can_retry(manager, installation):
    (installation / "exit.flag").touch()
    manager.start()
    failed = wait_status(manager, "error")
    assert failed["can_start"] and not failed["managed"]
    assert any("requested test exit" in line for line in manager.logs()["lines"])
    (installation / "exit.flag").unlink()
    manager.start()
    wait_status(manager, "running")


def test_settings_reject_invalid_port_and_active_change(manager, installation):
    with pytest.raises(DomainError):
        manager.configure(str(installation), 80)
    manager.start()
    wait_status(manager, "running")
    with pytest.raises(DomainError) as failed:
        manager.configure(str(installation), free_port())
    assert failed.value.detail["code"] == "comfy_running"


def test_log_tail_strips_ansi_without_changing_disk(manager):
    path = manager.directory / "logs" / "test.log"
    path.parent.mkdir(parents=True)
    original = "first\n\x1b[32m[INFO]\x1b[0m 中文日志\nlast\n"
    path.write_text(original, encoding="utf-8")
    manager.record["log_path"] = str(path)
    result = manager.logs(limit=2)
    assert result["lines"] == ["[INFO] 中文日志", "last"]
    assert result["truncated"]
    assert path.read_text(encoding="utf-8") == original


@pytest.mark.skipif(os.name != "nt", reason="Windows WpSystem isolation")
def test_managed_comfy_logs_are_written_outside_wpsystem(tmp_path, installation, monkeypatch):
    local_appdata = tmp_path / "LocalAppData"
    monkeypatch.setenv("LOCALAPPDATA", str(local_appdata))
    config = tmp_path / "WpSystem" / "Manju" / "config.json"
    legacy = config.with_suffix(".comfy")
    settings = {"installation_path": str(installation.resolve()), "port": free_port()}
    comfy._write_json(legacy / "settings.json", settings)
    controller = ComfyManager(config)
    try:
        assert controller.settings == settings
        assert json.loads(controller.settings_path.read_text(encoding="utf-8")) == settings
        controller.start()
        wait_status(controller, "running")
        logs = controller.logs()
        path = Path(logs["path"])
        assert path.is_relative_to(local_appdata / "Manju" / "run" / "comfy")
        assert path.parent == controller.directory / "logs"
        assert path == Path(controller.record["log_path"])
        assert "测试服务启动" in logs["lines"]
        assert controller.process_path.is_file()
        assert not controller.legacy_log_directory.exists()
    finally:
        if controller._owned_processes():
            controller._stop_worker()
        controller.close()


def test_inaccessible_legacy_log_uses_owned_engine_and_retains_last_snapshot(manager, tmp_path, monkeypatch):
    manager.log_directory = tmp_path / "plain-logs"
    legacy = manager.legacy_log_directory / "comfy-old.log"
    legacy.parent.mkdir()
    legacy.write_text("original\n", encoding="utf-8")
    manager.record["log_path"] = str(legacy)
    open_path = Path.open

    def open_log(path, mode="r", *args, **kwargs):
        if path == legacy and mode == "rb":
            raise OSError(errno.EINVAL, "APPX log cannot be opened", str(path))
        return open_path(path, mode, *args, **kwargs)

    owned = True
    requested = []
    text = "start\n\x1b[32m测试日志\x1b[0m\n"

    def read_engine_log(url):
        requested.append(url)
        return httpx.Response(200, json=text, request=httpx.Request("GET", url))

    monkeypatch.setattr(Path, "open", open_log)
    monkeypatch.setattr(manager, "_owns_listener", lambda processes, port: owned)
    monkeypatch.setattr(manager.client, "get", read_engine_log)
    snapshot = manager.log_directory / legacy.name
    logs = manager.logs(limit=1)
    assert logs == {"lines": ["测试日志"], "path": str(snapshot), "truncated": True}
    assert snapshot.read_bytes().decode("utf-8") == text
    assert legacy.read_text(encoding="utf-8") == "original\n"

    owned = False
    assert manager.logs(limit=1) == logs
    assert requested == [f"http://127.0.0.1:{manager.port}/internal/logs"]


@pytest.mark.parametrize("redirect", ["parent", "runtime"])
def test_configuration_resolves_redirected_directories(tmp_path, redirect):
    physical = tmp_path / "物理配置目录"
    physical.mkdir()
    logical = tmp_path / "逻辑配置目录"
    if redirect == "parent":
        link, target = logical, physical
        expected = physical / "config.comfy"
    else:
        logical.mkdir()
        link, target = logical / "config.comfy", physical
        expected = physical
    try:
        link.symlink_to(target, target_is_directory=True)
    except OSError as error:
        if os.name != "nt":
            pytest.skip(f"Directory symbolic links are unavailable: {error}")
        quoted_link = "'" + str(link).replace("'", "''") + "'"
        quoted_target = "'" + str(target).replace("'", "''") + "'"
        command = f"New-Item -ItemType Junction -Path {quoted_link} -Target {quoted_target} -ErrorAction Stop | Out-Null"
        encoded = base64.b64encode(command.encode("utf-16le")).decode("ascii")
        result = subprocess.run(["powershell.exe", "-NoProfile", "-NonInteractive", "-EncodedCommand", encoded], capture_output=True, creationflags=subprocess.CREATE_NO_WINDOW)
        if result.returncode:
            pytest.skip("Directory symbolic links and junctions are unavailable")
    bootstrap = logical / "config.json"
    assert not bootstrap.exists()
    controller = ComfyManager(bootstrap)
    try:
        assert controller.directory == expected.resolve()
        assert controller.settings_path.parent == expected.resolve()
        comfy._write_json(controller.settings_path, {"port": 8199})
        assert json.loads((expected / "settings.json").read_text(encoding="utf-8")) == {"port": 8199}
        assert not (expected / "settings.json.tmp").exists()
        assert not bootstrap.exists()
    finally:
        controller.close()


def test_failed_settings_write_preserves_in_memory_configuration(manager, installation, monkeypatch):
    original = dict(manager.settings)
    write = comfy._write_json
    def fail_settings(path, value):
        if path == manager.settings_path:
            raise OSError("simulated atomic replace failure")
        write(path, value)
    monkeypatch.setattr(comfy, "_write_json", fail_settings)
    with pytest.raises(OSError, match="atomic replace"):
        manager.configure(str(installation), free_port())
    assert manager.settings == original
    assert json.loads(manager.settings_path.read_text(encoding="utf-8")) == original
