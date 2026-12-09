"""Discover, start and stop local ComfyUI instances."""
from __future__ import annotations

from collections import deque
import hashlib
from http.client import HTTPException, HTTPResponse
import ipaddress
import json
import os
from pathlib import Path
import re
import socket
import subprocess
import threading
import time
import uuid

import httpx
import psutil

from .store import DomainError, now


INSTANCE_VARIABLE = "MANJU_COMFY_INSTANCE"
ANSI_ESCAPE = re.compile(r"\x1b\[[0-?]*[ -/]*[@-~]")
LOG_TAIL_BYTES = 256 * 1024
LOOPBACK_PEERS = {ipaddress.ip_address("127.0.0.1"), ipaddress.ip_address("::ffff:127.0.0.1")}
SKIP_SCAN_DIRECTORIES = {"models", "node_modules", ".git", ".venv", "venv", "python_embeded", "python_embedded", "site-packages", "windows", "program files", "program files (x86)", "$recycle.bin", "system volume information"}


def _comfy_directory(directory: Path) -> bool:
    return (directory / "main.py").is_file() and (directory / "server.py").is_file() and (directory / "comfy").is_dir()


def detect_installation(path: str | Path) -> dict | None:
    try:
        candidate = Path(path).expanduser().resolve()
    except (OSError, RuntimeError, ValueError):
        return None
    for comfy in (candidate, candidate / "ComfyUI"):
        if not _comfy_directory(comfy):
            continue
        for container in (comfy.parent, comfy):
            for embedded in ("python_embeded", "python_embedded"):
                python = container / embedded / "python.exe"
                if python.is_file():
                    return {"path": str(container), "comfy_path": str(comfy), "python_path": str(python), "kind": "portable", "name": container.name}
        for container in (comfy, comfy.parent):
            for environment in (".venv", "venv"):
                for executable in (Path("Scripts/python.exe"), Path("bin/python")):
                    python = container / environment / executable
                    if python.is_file():
                        windowless = python.with_name("pythonw.exe")
                        if os.name == "nt" and windowless.is_file():
                            # A venv console redirector can give its base-Python
                            # child a new console despite CREATE_NO_WINDOW.
                            python = windowless
                        return {"path": str(comfy), "comfy_path": str(comfy), "python_path": str(python), "kind": "venv", "name": comfy.name}
    return None


def common_scan_roots() -> list[Path]:
    roots = [Path.cwd().parent, Path.home() / "Desktop", Path.home() / "Downloads", Path.home() / "Documents", Path.home() / "ComfyUI"]
    if os.name == "nt":
        roots.extend(Path(path) for path in ("D:/github", "C:/github", "C:/AI", "D:/AI", "E:/AI", "F:/AI", "C:/ComfyUI", "D:/ComfyUI"))
    return list(dict.fromkeys(root.resolve() for root in roots if root.is_dir()))


def scan_installations(path: str | None = None) -> dict:
    roots = [Path(path).expanduser().resolve()] if path else common_scan_roots()
    if path and not roots[0].is_dir():
        raise DomainError(404, "扫描目录不存在，请选择本机 ComfyUI 目录或其父目录。", "comfy_scan_path_missing")
    pending = deque((root, 0) for root in roots)
    visited, installations = set(), {}
    truncated = False
    deadline = time.monotonic() + 4
    while pending and len(visited) < 2500 and time.monotonic() < deadline:
        current, depth = pending.popleft()
        if current in visited:
            continue
        visited.add(current)
        try:
            installation = detect_installation(current)
            if installation:
                installations[installation["comfy_path"]] = installation
                continue
            if depth >= 3:
                continue
            with os.scandir(current) as entries:
                children = [Path(entry.path) for entry in entries if entry.is_dir(follow_symlinks=False) and entry.name.casefold() not in SKIP_SCAN_DIRECTORIES and not entry.name.startswith(".")]
            truncated |= len(children) > 300
            pending.extend((child, depth + 1) for child in sorted(children)[:300])
        except (OSError, ValueError):
            continue
    return {"installations": sorted(installations.values(), key=lambda item: item["path"].casefold()), "scanned_roots": [str(root) for root in roots], "bounded": bool(pending) or truncated}


def _validate_port(port: int) -> None:
    if isinstance(port, bool) or not isinstance(port, int) or not 1024 <= port <= 65535:
        raise DomainError(422, "端口须为 1024 至 65535 的整数。", "comfy_invalid_port")


def _read_json(path: Path) -> dict:
    if not path.is_file():
        return {}
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as error:
        raise DomainError(409, f"无法读取 ComfyUI 配置 {path.name}，请检查文件内容。", "comfy_config_invalid") from error
    if not isinstance(value, dict):
        raise DomainError(409, "ComfyUI 配置格式不正确。", "comfy_config_invalid")
    return value


def _write_json(path: Path, value: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(path.name + ".tmp")
    with temporary.open("w", encoding="utf-8") as stream:
        json.dump(value, stream, ensure_ascii=False, indent=2)
        stream.flush()
        os.fsync(stream.fileno())
    temporary.replace(path)


def process_identity(process: psutil.Process) -> dict:
    return {"pid": process.pid, "created": process.create_time(), "exe": process.exe(), "cmdline": process.cmdline()}


def identity_process(identity: dict, token: str | None = None) -> psutil.Process | None:
    try:
        process = psutil.Process(identity["pid"])
        if not process.is_running() or process.status() == psutil.STATUS_ZOMBIE:
            return None
        if abs(process.create_time() - identity["created"]) > 0.001:
            return None
        if os.path.normcase(process.exe()) != os.path.normcase(identity["exe"]) or process.cmdline() != identity["cmdline"]:
            return None
        if token is not None and process.environ().get(INSTANCE_VARIABLE) != token:
            return None
        return process
    except (psutil.Error, KeyError, TypeError, ValueError, OSError):
        return None


def _comfy_main_directory(process: psutil.Process) -> Path | None:
    if not re.fullmatch(r"(?:pythonw?|pypy)(?:\d+(?:\.\d+)*)?[td]?", Path(process.exe()).name.casefold().removesuffix(".exe")):
        return None
    arguments = iter(process.cmdline()[1:])
    for arg in arguments:
        if arg == "--":
            arg = next(arguments, "")
        elif arg in ("-X", "-W", "--check-hash-based-pycs"):
            next(arguments, None)
            continue
        elif arg.startswith(("-X", "-W")) or re.fullmatch(r"-[bBdEhiIOPqsSuvVx]+", arg):
            continue
        entry = Path(arg)
        if os.path.normcase(entry.name) != "main.py" or arg.startswith("-"):
            return None
        if not entry.is_absolute():
            entry = Path(process.cwd()) / entry
        directory = entry.resolve().parent
        return directory if _comfy_directory(directory) else None
    return None


def _serves_probe(process: psutil.Process, port: int, client_port: int) -> bool:
    # A bound port alone can name a proxy, a different local address, or several
    # reuse-port listeners. Match our actual loopback connection to the server PID.
    for attempt in range(3):
        connections = process.net_connections(kind="tcp")
        if not any(c.status == psutil.CONN_LISTEN and c.laddr.port == port for c in connections):
            return False
        for conn in connections:
            if conn.status == psutil.CONN_ESTABLISHED and conn.laddr.port == port and conn.raddr and conn.raddr.port == client_port:
                if all(ipaddress.ip_address(addr.ip) in LOOPBACK_PEERS for addr in (conn.laddr, conn.raddr)):
                    return True
        if attempt < 2:
            time.sleep(0.015)
    return False


def _queue_counts(data: object) -> dict | None:
    if isinstance(data, dict) and isinstance(data.get("queue_running"), list) and isinstance(data.get("queue_pending"), list):
        return {"running": len(data["queue_running"]), "pending": len(data["queue_pending"])}
    return None


def _check_external_queue(probe: socket.socket, port: int) -> None:
    # Use the exact connection whose peer we verified, including if an older
    # instance is still answering keep-alive requests on a released port.
    try:
        probe.settimeout(0.7)
        probe.sendall(f"GET /queue HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n".encode("ascii"))
        with HTTPResponse(probe) as response:
            response.begin()
            counts = _queue_counts(json.loads(response.read())) if response.status == 200 else None
    except (OSError, HTTPException, ValueError):
        counts = None
    if counts is None or any(counts.values()):
        raise RuntimeError("ComfyUI 队列已变化或暂时无法确认，请重新检查后停止。")


def _external_listener(port: int, expected: dict | None = None, *, require_idle: bool = False) -> dict | None:
    try:
        with socket.create_connection(("127.0.0.1", port), timeout=0.3) as probe:
            if expected is not None:
                known = identity_process(expected)
                candidates = [known.pid] if known else []
            else:
                try:
                    candidates = {c.pid for c in psutil.net_connections(kind="tcp")
                                  if c.pid and c.status == psutil.CONN_LISTEN and c.laddr.port == port}
                except psutil.AccessDenied:
                    # macOS restricts the system-wide table. Same-user process
                    # connections can still establish an exact peer match.
                    candidates = psutil.pids()
            for pid in candidates:
                if pid == os.getpid():
                    continue
                try:
                    process = psutil.Process(pid)
                    if not _comfy_main_directory(process) or not _serves_probe(process, port, probe.getsockname()[1]):
                        continue
                    identity = process_identity(process)
                    if expected is None or identity == expected:
                        if require_idle:
                            _check_external_queue(probe, port)
                        return identity
                except (psutil.Error, OSError, ValueError):
                    continue
    except (OSError, psutil.Error):
        pass
    return None


def _external_token(identity: dict, port: int) -> str:
    return hashlib.sha256(json.dumps([port, identity], sort_keys=True).encode()).hexdigest()


class ComfyManager:
    def __init__(self, bootstrap_config: Path):
        parent = bootstrap_config.parent.expanduser()
        self.legacy_directory = (parent.resolve() / (bootstrap_config.stem + ".comfy")).resolve()
        self.directory = self.legacy_directory
        if os.name == "nt" and any(part.casefold() == "wpsystem" for part in self.legacy_directory.parts):
            local = Path(os.environ.get("LOCALAPPDATA") or Path.home() / "AppData" / "Local")
            config_key = hashlib.sha256(os.fsencode(os.path.normcase(self.legacy_directory))).hexdigest()[:16]
            self.directory = (local / "Manju" / "run" / "comfy" / config_key).resolve()
        self.directory.mkdir(parents=True, exist_ok=True)
        self.legacy_log_directory = self.legacy_directory / "logs"
        self.log_directory = self.directory / "logs"
        self.settings_path = self.directory / "settings.json"
        self.process_path = self.directory / "process.json"
        self.lock = threading.RLock()
        self.stop_event = threading.Event()
        self.monitor_thread = None
        self.operation_thread = None
        self.process = None
        self.startup_timeout = 180
        self.config_error = None
        self.external_identity = None
        self.external_stopping = None
        self.external_stop_error = None
        try:
            self.settings = self._read_runtime_json(self.settings_path)
            self.record = self._read_runtime_json(self.process_path)
        except DomainError as error:
            self.settings, self.record = {}, {}
            self.config_error = str(error)
        self.client = httpx.Client(timeout=httpx.Timeout(0.7), trust_env=False, follow_redirects=False)

    def _read_runtime_json(self, path: Path) -> dict:
        if self.directory != self.legacy_directory and not path.exists():
            legacy_path = self.legacy_directory / path.name
            if legacy_path.is_file():
                value = _read_json(legacy_path)
                _write_json(path, value)
                return value
        return _read_json(path)

    def start_monitor(self) -> None:
        with self.lock:
            if self.record.get("status") == "stopping":
                if self._owned_processes():
                    self.operation_thread = threading.Thread(target=self._stop_worker, name="manju-comfy-stop-recovery", daemon=True)
                    self.operation_thread.start()
                else:
                    self.record.update(status="stopped", identity=None, descendants=[], error=None)
                    self._save_record()
        self.monitor_thread = threading.Thread(target=self._monitor, name="manju-comfy-monitor", daemon=True)
        self.monitor_thread.start()

    def close(self) -> None:
        self.stop_event.set()
        if self.monitor_thread:
            self.monitor_thread.join(timeout=3)
        if self.operation_thread:
            self.operation_thread.join(timeout=10)
        self.client.close()

    def _monitor(self) -> None:
        while not self.stop_event.wait(1):
            try:
                with self.lock:
                    if self.record and self.record.get("status") in ("starting", "running", "error", "stopping"):
                        self._status_locked()
            except (OSError, DomainError, httpx.HTTPError, psutil.Error):
                continue

    def _owned_processes(self) -> list[psutil.Process]:
        token = self.record.get("token")
        if not token or not self.record.get("identity"):
            return []
        identities = [self.record["identity"], *self.record.get("descendants", [])]
        owned = {}
        for identity in identities:
            process = identity_process(identity, token)
            if process:
                owned[process.pid] = process
        for process in list(owned.values()):
            try:
                for child in process.children(recursive=True):
                    if child.create_time() >= process.create_time():
                        owned[child.pid] = child
            except psutil.Error:
                continue
        return list(owned.values())

    def _remember_descendants(self, processes: list[psutil.Process]) -> None:
        descendants = []
        root_pid = self.record.get("identity", {}).get("pid")
        for process in processes:
            if process.pid == root_pid:
                continue
            try:
                descendants.append(process_identity(process))
            except psutil.Error:
                continue
        descendants.sort(key=lambda item: item["pid"])
        if descendants != self.record.get("descendants", []):
            self.record["descendants"] = descendants
            self._save_record()

    def _save_record(self) -> None:
        _write_json(self.process_path, self.record)

    @property
    def port(self) -> int:
        value = self.settings.get("port", 8188)
        return value if isinstance(value, int) and 1024 <= value <= 65535 else 8188

    def _healthy(self, port: int) -> tuple[bool | None, dict | None]:
        try:
            response = self.client.get(f"http://127.0.0.1:{port}/system_stats")
            response.raise_for_status()
            data = response.json()
            if not isinstance(data, dict) or not isinstance(data.get("system"), dict) or not isinstance(data.get("devices"), list):
                return False, None
        except httpx.TimeoutException:
            return None, None
        except (httpx.HTTPError, ValueError):
            return False, None
        queue = None
        try:
            response = self.client.get(f"http://127.0.0.1:{port}/queue")
            response.raise_for_status()
            queue = _queue_counts(response.json())
        except (httpx.HTTPError, ValueError):
            pass
        return True, queue

    @staticmethod
    def _port_open(port: int) -> bool:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as connection:
            connection.settimeout(0.15)
            return connection.connect_ex(("127.0.0.1", port)) == 0

    @staticmethod
    def _owns_listener(processes: list[psutil.Process], port: int) -> bool:
        for process in processes:
            try:
                if any(connection.status == psutil.CONN_LISTEN and connection.laddr.port == port for connection in process.net_connections(kind="tcp")):
                    return True
            except psutil.Error:
                continue
        return False

    def status(self) -> dict:
        with self.lock:
            return self._status_locked()

    def _status_locked(self) -> dict:
        path = self.settings.get("installation_path")
        installation = detect_installation(path) if path else None
        processes = self._owned_processes()
        healthy, queue = self._healthy(self.port)
        managed = bool(processes)
        error = self.config_error
        external_target = None
        status = "stopped" if installation else "not_configured"
        if not managed and not self.external_stopping and self.record.get("status") != "stopping" and not self.config_error:
            verified = None
            if healthy is not False and self.external_identity:
                verified = _external_listener(self.port, self.external_identity)
            if healthy and not verified:
                verified = _external_listener(self.port)
            if healthy is not None or verified:
                self.external_identity = verified
            if verified:
                external_target = _external_token(verified, self.port)
        if managed:
            self._remember_descendants(processes)
            if self.record.get("status") == "stopping":
                status = "stopping"
            elif healthy and self._owns_listener(processes, self.port):
                status = "running"
                self.record["was_ready"] = True
            elif healthy:
                status, error = "port_conflict", "配置端口上的 ComfyUI 属于其他进程。请查看托管启动日志。"
            elif time.time() - self.record.get("started_epoch", 0) > self.startup_timeout:
                status, error = "error", "ComfyUI 尚未通过健康检查，请查看启动日志。可以继续等待或停止后重试。"
            else:
                status = "starting"
            if status != self.record.get("status") or error != self.record.get("error"):
                self.record.update(status=status, error=error)
                self._save_record()
        elif self.external_stopping or self.record.get("status") == "stopping":
            status = "stopping"
        elif healthy or external_target:
            status = "external"
            if self.external_stop_error and self.external_stop_error[0] == external_target:
                error = self.external_stop_error[1]
            elif not external_target:
                error = "服务可以使用，当前无法核实本机 ComfyUI 监听进程，请通过原启动器停止。"
        elif self._port_open(self.port):
            status, error = "port_conflict", f"端口 {self.port} 已被其他服务占用，请更换端口。"
        elif self.record.get("status") in ("starting", "running", "error", "port_conflict"):
            status = "error"
            code = self.process.poll() if self.process is not None else None
            error = f"托管 ComfyUI 已退出{f'（代码 {code}）' if code is not None else ''}，请查看日志后重试。"
            if error != self.record.get("error") or self.record.get("status") != "error":
                self.record.update(status="error", error=error)
                self._save_record()
        if path and not installation and not managed and not healthy and not external_target and not self.external_stopping:
            status, error = "error", "保存的安装目录或配套 Python 已不存在，请重新扫描并选择。"
        if self.config_error:
            status = "error"
        return {
            "status": status, "installation": installation, "installation_path": path, "port": self.port,
            "base_url": f"http://127.0.0.1:{self.port}", "managed": managed, "pid": processes[0].pid if processes else None,
            "can_start": bool(installation and not managed and not healthy and status not in ("external", "port_conflict", "stopping") and not self.config_error),
            "supports_start_options": True, "can_stop": bool(managed and status != "stopping"), "external_stop_target": external_target,
            "error": error, "queue": queue if healthy else None, "started_at": self.record.get("started_at") if managed else None,
        }

    def configure(self, installation_path: str, port: int) -> dict:
        if not isinstance(installation_path, str) or not installation_path.strip():
            raise DomainError(422, "请选择 ComfyUI 安装目录。", "comfy_installation_required")
        _validate_port(port)
        installation = detect_installation(installation_path)
        if not installation:
            raise DomainError(422, "目录中未找到完整 ComfyUI 和 portable / .venv Python 环境。", "comfy_installation_invalid")
        with self.lock:
            if self._owned_processes() or self.external_stopping or self.record.get("status") == "stopping":
                if self.settings.get("installation_path") == installation["path"] and self.port == port:
                    return self._status_locked()
                raise DomainError(409, "请先停止托管服务，再修改安装目录或端口。", "comfy_running")
            settings = {"installation_path": installation["path"], "port": port}
            _write_json(self.settings_path, settings)
            self.settings = settings
            self.config_error = None
            self.external_identity = None
            self.external_stop_error = None
            record = {"status": "stopped", "log_path": self.record.get("log_path")}
            _write_json(self.process_path, record)
            self.record = record
            return self._status_locked()

    def _start_state(self, auto_discover: bool, installation_path: str | None, port: int | None) -> dict:
        if installation_path is not None and not auto_discover:
            target_port = self.port if port is None else port
            if target_port == self.port:
                current = self._status_locked()
                if current["status"] in ("external", "port_conflict", "stopping"):
                    return current
            elif self._port_open(target_port):
                raise DomainError(409, f"端口 {target_port} 已被占用，请选择其他端口。", "comfy_port_conflict")
            return self.configure(installation_path, target_port)

        state = self._status_locked()
        if (not auto_discover or state["installation_path"] or state["managed"] or self.config_error
                or state["status"] in ("external", "port_conflict", "stopping")):
            return state
        if installation_path is None:
            recent = self.record.get("last_external_installation")
            if isinstance(recent, dict) and recent.get("port") == self.port and isinstance(recent.get("path"), str):
                if detect_installation(recent["path"]):
                    installation_path = recent["path"]
        if installation_path is None:
            scan = scan_installations()
            if not scan["installations"]:
                raise DomainError(422, "未找到可启动的 ComfyUI，请选择安装目录后再启动。", "comfy_installation_not_found", **scan)
            if len(scan["installations"]) != 1 or scan["bounded"]:
                raise DomainError(409, "请选择要启动的本机 ComfyUI 安装。", "comfy_installation_ambiguous", **scan)
            installation_path = scan["installations"][0]["path"]
        if self._port_open(self.port):
            return self._status_locked()
        return self.configure(installation_path, self.port)

    def start(self, *, auto_discover: bool = False, installation_path: str | None = None, port: int | None = None) -> dict:
        if not isinstance(auto_discover, bool):
            raise DomainError(422, "auto_discover 参数须为布尔值。", "invalid_request")
        if installation_path is not None and (not isinstance(installation_path, str) or not installation_path.strip()):
            raise DomainError(422, "请选择 ComfyUI 安装目录。", "comfy_installation_required")
        if port is not None:
            if auto_discover or installation_path is None:
                raise DomainError(422, "请在手动选择安装时设置启动端口。", "invalid_request")
            _validate_port(port)
        with self.lock:
            try:
                state = self._start_state(auto_discover, installation_path, port)
            except OSError as error:
                raise DomainError(500, "无法读取或保存 ComfyUI 启动配置，请检查目录权限后重试。", "comfy_config_failed") from error
            if state["managed"]:
                return state
            if state["status"] == "external":
                raise DomainError(409, "该端口已有外部 ComfyUI，请直接打开或选择其他端口。", "comfy_external")
            if state["status"] == "port_conflict":
                raise DomainError(409, state["error"], "comfy_port_conflict")
            if not state["can_start"]:
                raise DomainError(422, state["error"] or "请先扫描并保存 ComfyUI 安装目录。", "comfy_not_configured")
            with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
                if os.name == "nt":
                    probe.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
                try:
                    probe.bind(("127.0.0.1", self.port))
                except OSError as error:
                    raise DomainError(409, f"端口 {self.port} 无法使用，请选择其他端口。", "comfy_port_conflict") from error
            installation = state["installation"]
            token = uuid.uuid4().hex
            self.log_directory.mkdir(parents=True, exist_ok=True)
            log_path = self.log_directory / f"comfy-{time.strftime('%Y%m%d-%H%M%S')}-{token[:8]}.log"
            command = [installation["python_path"], "-s", "-u", str(Path(installation["comfy_path"]) / "main.py")]
            if installation["kind"] == "portable":
                command.append("--windows-standalone-build")
            command.extend(["--listen", "127.0.0.1", "--port", str(self.port), "--disable-auto-launch"])
            model_paths = self.directory / 'ai-go-play-model-paths.yaml'
            if not model_paths.is_file():
                model_paths = self.legacy_directory / model_paths.name
            if model_paths.is_file():
                command.extend(['--extra-model-paths-config', str(model_paths)])
            environment = os.environ.copy()
            environment.pop("PYTHONHOME", None)
            environment.pop("PYTHONPATH", None)
            environment[INSTANCE_VARIABLE] = token
            environment["PYTHONIOENCODING"] = "utf-8"
            options = {"cwd": installation["path"], "stdin": subprocess.DEVNULL, "stderr": subprocess.STDOUT, "close_fds": True, "env": environment}
            if os.name == "nt":
                options["creationflags"] = subprocess.CREATE_NO_WINDOW | subprocess.CREATE_NEW_PROCESS_GROUP
            else:
                options["start_new_session"] = True
            try:
                with log_path.open("ab", buffering=0) as output:
                    self.process = subprocess.Popen(command, stdout=output, **options)
                identity = process_identity(psutil.Process(self.process.pid))
                self.record = {"status": "starting", "error": None, "token": token, "identity": identity, "descendants": [], "started_at": now(), "started_epoch": time.time(), "log_path": str(log_path), "was_ready": False}
                self._save_record()
            except (OSError, psutil.Error) as error:
                if self.process is not None and self.process.poll() is None:
                    self.process.terminate()
                self.record = {"status": "error", "error": str(error), "log_path": str(log_path)}
                self._save_record()
                raise DomainError(500, f"无法启动 ComfyUI，请检查 Python 与安装路径。{error}", "comfy_start_failed") from error
            return {**state, "status": "starting", "managed": True, "pid": identity["pid"], "can_start": False, "can_stop": True, "error": None, "started_at": self.record["started_at"]}

    def stop(self, force: bool = False, *, external_stop_target: str | None = None) -> dict:
        with self.lock:
            state = self._status_locked()
            if external_stop_target is not None and external_stop_target not in (self.external_stopping, state["external_stop_target"]):
                raise DomainError(409, "ComfyUI 监听实例已变化或无法核实，请刷新状态后重新选择。", "comfy_external_changed")
            if state["status"] == "stopping":
                return state
            if not state["managed"] and external_stop_target is None:
                if state["status"] in ("external", "port_conflict"):
                    raise DomainError(409, "此服务由其他进程启动，请在工作台中确认当前实例再停止。", "comfy_external")
                recorded_pid = self.record.get("identity", {}).get("pid") if self.record.get("identity") else None
                if recorded_pid and psutil.pid_exists(recorded_pid):
                    raise DomainError(409, "进程身份与托管记录不符，停止操作已拒绝。", "comfy_ownership_lost")
                return state
            queue = state["queue"]
            busy = queue and (queue["running"] > 0 or queue["pending"] > 0)
            unknown_queue = queue is None and (external_stop_target is not None or self.record.get("was_ready"))
            if not force and (busy or unknown_queue):
                raise DomainError(409, "ComfyUI 仍有排队或运行任务，或暂时无法确认队列。强制停止会中断这些任务。", "comfy_queue_busy", queue=queue, requires_confirmation=True)
            if external_stop_target is not None:
                self.external_stopping = external_stop_target
                self.external_stop_error = None
                external_identity = self.external_identity
            else:
                self.record["status"] = "stopping"
                self._save_record()
                external_identity = None
            self.operation_thread = threading.Thread(target=self._stop_worker, args=(external_identity, force), name="manju-comfy-stop", daemon=True)
            try:
                self.operation_thread.start()
            except RuntimeError as error:
                if external_identity:
                    self.external_stopping = None
                else:
                    self.record["status"] = state["status"]
                    self._save_record()
                raise DomainError(503, "无法开始停止 ComfyUI，请重试。", "comfy_stop_failed") from error
            return {**state, "status": "stopping", "can_stop": False, "external_stop_target": None}

    def _stop_worker(self, external_identity: dict | None = None, force: bool = False) -> None:
        restart_installation = None
        try:
            with self.lock:
                if external_identity is None:
                    processes = self._owned_processes()
                    self._remember_descendants(processes)
                else:
                    root = identity_process(external_identity)
                    if root is None:
                        return
                    processes = [root, *root.children(recursive=True)]
                identities = {}
                for process in processes:
                    try:
                        identities[process.pid] = external_identity if external_identity and process.pid == external_identity["pid"] else process_identity(process)
                    except psutil.NoSuchProcess:
                        continue
                if external_identity:
                    if not self.settings.get("installation_path"):
                        try:
                            directory = _comfy_main_directory(root)
                            restart_installation = detect_installation(directory) if directory else None
                        except (OSError, psutil.Error, RuntimeError):
                            pass
                    if not _external_listener(self.port, external_identity, require_idle=not force):
                        raise RuntimeError("已确认的 ComfyUI 进程不再监听此端口，请刷新状态。")
            for identity in reversed(identities.values()):
                process = identity_process(identity)
                if process:
                    try:
                        process.terminate()
                    except psutil.NoSuchProcess:
                        pass
            _, alive = psutil.wait_procs([p for p in processes if p.pid in identities], timeout=5)
            for process in alive:
                verified = identity_process(identities[process.pid])
                if verified:
                    verified.kill()
            psutil.wait_procs(alive, timeout=3)
            if external_identity is not None:
                if any(identity_process(item) is not None for item in identities.values()):
                    raise RuntimeError("仍有 ComfyUI 进程未退出，请检查进程权限。")
                with self.lock:
                    if self.record.get("status") in ("starting", "running", "error", "port_conflict") and not self._owned_processes():
                        self.record.update(status="stopped", identity=None, descendants=[], error=None)
                        self._save_record()
                    if restart_installation and not self.settings.get("installation_path"):
                        self.record["last_external_installation"] = {"path": restart_installation["path"], "port": self.port}
                        try:
                            self._save_record()
                        except OSError:
                            # The service has stopped. Keep the hint available for this session.
                            pass
                return
            deadline = time.monotonic() + 2
            while self._port_open(self.port) and time.monotonic() < deadline:
                time.sleep(0.05)
            with self.lock:
                if self._owned_processes():
                    raise RuntimeError("仍有托管子进程未退出，请查看进程权限。")
                error = "托管进程已停止，但端口仍被其他服务占用。" if self._port_open(self.port) else None
                self.record.update(status="stopped", identity=None, descendants=[], error=error)
                self._save_record()
        except (psutil.Error, OSError, RuntimeError) as error:
            with self.lock:
                if external_identity is not None:
                    self.external_stop_error = self.external_stopping, f"停止失败：{error}"
                else:
                    self.record.update(status="error", error=f"停止失败：{error}")
                    self._save_record()
        finally:
            if external_identity is not None:
                with self.lock:
                    self.external_stopping = None

    def logs(self, limit: int = 200) -> dict:
        with self.lock:
            path_value = self.record.get("log_path")
        if not path_value:
            return {"lines": [], "path": None, "truncated": False}
        path = Path(path_value).resolve()
        log_directory = self.log_directory.resolve()
        legacy_directory = self.legacy_log_directory.resolve()
        if not path.is_relative_to(log_directory) and not path.is_relative_to(legacy_directory):
            raise DomainError(409, "保存的日志路径无效。", "comfy_log_path_invalid")
        try:
            return self._log_tail(path, limit)
        except OSError:
            if log_directory == legacy_directory or not path.is_relative_to(legacy_directory):
                raise
        snapshot = self._legacy_log_snapshot(path_value, log_directory, path.name)
        return self._log_tail(snapshot, limit, partial=True)

    @staticmethod
    def _log_tail(path: Path, limit: int, *, partial: bool = False) -> dict:
        if not path.is_file():
            return {"lines": [], "path": str(path), "truncated": False}
        with path.open("rb") as stream:
            size = stream.seek(0, os.SEEK_END)
            stream.seek(max(0, size - LOG_TAIL_BYTES))
            text = stream.read(LOG_TAIL_BYTES).decode("utf-8", errors="replace")
        lines = ANSI_ESCAPE.sub("", text).splitlines()
        if size > LOG_TAIL_BYTES and lines:
            lines = lines[1:]
        return {"lines": lines[-limit:], "path": str(path),
                "truncated": partial or size > LOG_TAIL_BYTES or len(lines) > limit}

    def _legacy_log_snapshot(self, record_path: str, directory: Path, name: str) -> Path:
        # A running process keeps the original stdout handle. Its own log buffer
        # can supply recent entries without replacing the process or its log file.
        snapshot = (directory / name).resolve()
        if not snapshot.is_relative_to(directory):
            raise DomainError(409, "保存的日志路径无效。", "comfy_log_path_invalid")
        with self.lock:
            if record_path == self.record.get("log_path") and self._owns_listener(self._owned_processes(), self.port):
                try:
                    response = self.client.get(f"http://127.0.0.1:{self.port}/internal/logs")
                    response.raise_for_status()
                    text = response.json()
                except (httpx.HTTPError, ValueError):
                    text = None
                if isinstance(text, str) and text:
                    data = text.encode("utf-8", errors="replace")
                    if len(data) > LOG_TAIL_BYTES:
                        tail = data[-LOG_TAIL_BYTES:]
                        data = tail.partition(b"\n")[2] or tail
                    if not snapshot.is_file() or snapshot.read_bytes() != data:
                        snapshot.parent.mkdir(parents=True, exist_ok=True)
                        temporary = snapshot.with_suffix(f".{uuid.uuid4().hex}.tmp")
                        try:
                            temporary.write_bytes(data)
                            temporary.replace(snapshot)
                        finally:
                            temporary.unlink(missing_ok=True)
            if not snapshot.is_file():
                raise DomainError(500, "旧日志位于 Windows 受保护目录，当前无法获取 ComfyUI 的近期日志。", "comfy_log_unavailable")
        return snapshot
