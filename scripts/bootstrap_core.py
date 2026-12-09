"""Prepare core dependencies and built frontend with a private, pinned toolchain."""
from __future__ import annotations
import argparse
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import traceback
import uuid

sys.path.insert(0, str(Path(__file__).resolve().parent))
from install_local_ai import download, find_system_media, load_media_settings, unpack, usable_media_binary, write_json
from manju.download_sources import run_from_registry


def source_fingerprints(project):
    frontend = hashlib.sha256()
    frontend_deps = hashlib.sha256()
    files = []
    for directory, folders, names in os.walk(project / 'frontend'):
        folders[:] = [name for name in folders if name not in ('node_modules', 'dist', '.git')]
        files.extend(Path(directory) / name for name in names if not name.endswith('.tsbuildinfo'))
    for file in sorted(files):
        if file.is_file():
            relative = file.relative_to(project).as_posix().encode()
            data = file.read_bytes()
            frontend.update(relative)
            frontend.update(data)
            if file.parent == project / 'frontend' and file.name in ('package.json', 'package-lock.json'):
                frontend_deps.update(relative)
                frontend_deps.update(data)
    dependencies = (project / 'requirements.lock').read_bytes() + (project / 'pyproject.toml').read_bytes()
    return {
        'dependencies': hashlib.sha256(dependencies).hexdigest(),
        'frontend': frontend.hexdigest(),
        'frontend_deps': frontend_deps.hexdigest(),
    }


def dependencies_ready(python):
    required = ('manju.cli', 'fastapi', 'uvicorn', 'multipart', 'PIL', 'httpx', 'psutil', 'websocket')
    try:
        same_python = Path(sys.executable).resolve() == Path(python).resolve()
    except OSError:
        same_python = False
    if same_python:
        return sys.version_info >= (3, 12) and all(importlib.util.find_spec(name) is not None for name in required)
    check = 'import sys, manju.cli, fastapi, uvicorn, multipart, PIL, httpx, psutil, websocket; assert sys.version_info >= (3, 12)'
    try:
        return subprocess.run([str(python), '-I', '-c', check], capture_output=True, timeout=20,
                              creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0)).returncode == 0
    except (OSError, subprocess.TimeoutExpired):
        return False


def read_stamp(path):
    try:
        value = json.loads(path.read_bytes())
        return value if isinstance(value, dict) else {}
    except (OSError, ValueError):
        return {}


def environment_ready(project):
    stamp = read_stamp(project / '.manju/bootstrap/core-stamp.json')
    if not stamp or not (project / 'frontend/dist/index.html').is_file() or not (project / '.venv/Scripts/pythonw.exe').is_file():
        return False
    if stamp != source_fingerprints(project) or not dependencies_ready(project / '.venv/Scripts/python.exe'):
        return False
    media = load_media_settings(project / '.manju/local-ai-paths.json')
    names = ('ffmpeg', 'ffprobe')
    if any(os.environ.get(f'MANJU_{name.upper()}') for name in names):
        return find_system_media(os.environ, media) == {name: media.get(name) for name in names}
    return all(isinstance(media.get(name), str) and usable_media_binary(Path(media[name]), name, os.environ)
               for name in names)


def reusable_node(runtime, spec, env):
    version_dir = 'node-' + spec['version']
    expected = spec['sha256']
    for candidate in (runtime / version_dir, runtime / 'tools' / version_dir):
        exe = candidate / 'node.exe'
        marker = candidate / '.manju-source.json'
        if not exe.is_file() or not marker.is_file():
            continue
        saved = read_stamp(marker)
        if saved.get('archive_sha256') != expected:
            continue
        try:
            probe = subprocess.run([str(exe), '--version'], env=env, stdin=subprocess.DEVNULL,
                                   capture_output=True, timeout=8,
                                   creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
            if probe.returncode == 0:
                return candidate
        except (OSError, subprocess.TimeoutExpired):
            continue
    return None


def frontend_dependencies_ready(project, previous, fingerprints):
    modules = project / 'frontend/node_modules'
    if not modules.is_dir():
        return False
    lock_file = project / 'frontend/package-lock.json'
    if lock_file.is_file() and not (modules / '.package-lock.json').is_file():
        return False
    return previous.get('frontend_deps') == fingerprints['frontend_deps']


def prepare_media(project, runtime, env, status):
    status('检查本机 FFmpeg 和 FFprobe', .85)
    progress = .85
    phase = '检查本机 FFmpeg 和 FFprobe'
    log = runtime / 'logs/ffmpeg.log'

    def stage(label, value, **fields):
        nonlocal phase, progress
        phase, progress = label, value
        status(phase, progress, **fields)

    def report(event, *, received=0, total=None, attempt=1, attempts=3, host='', error=''):
        if event == 'connect':
            stage('正在连接 FFmpeg 下载源', .85, detail=f'{host} · 第 {attempt} / {attempts} 次尝试')
        elif event == 'download':
            amount = f'{received / 1024**2:.1f} MiB'
            if total:
                fraction = min(received / total, 1)
                detail = f'已下载 {amount} / {total / 1024**2:.1f} MiB（{fraction:.1%}）'
                stage('正在下载 FFmpeg', .85 + .08 * fraction, detail=detail)
            else:
                stage('正在下载 FFmpeg', .85, detail=f'已下载 {amount}，下载源未提供总大小', indeterminate=True)
        elif event == 'verify':
            stage('正在校验 FFmpeg 压缩包', .93)
        elif event == 'retry':
            stage('FFmpeg 下载失败，正在切换下载源', progress, detail=f'{host} · 第 {attempt} / {attempts} 次尝试', error=error)

    try:
        settings = project / '.manju/local-ai-paths.json'
        existing = load_media_settings(settings)
        if not any(env.get(f'MANJU_{name.upper()}') for name in ('ffmpeg', 'ffprobe')) and all(
            isinstance(existing.get(name), str) and Path(existing[name]).is_file() and usable_media_binary(Path(existing[name]), name, env)
            for name in ('ffmpeg', 'ffprobe')
        ):
            binaries = {name: existing[name] for name in ('ffmpeg', 'ffprobe')}
        else:
            binaries = find_system_media(env, existing)
        if binaries:
            stage('已找到可用的 FFmpeg 和 FFprobe', .95)
        else:
            media = json.loads((project / 'scripts/local_ai/sources.json').read_text())['ffmpeg']
            archive = download(media, runtime / 'downloads', on_progress=report, timeout=25, env=env)
            stage('正在解压或检查已安装的 FFmpeg', .94)
            folder = unpack(archive, runtime / 'ffmpeg', media['sha256']) / 'bin'
            stage('正在验证 FFmpeg 和 FFprobe', .95)
            binaries = {}
            for name in ('ffmpeg', 'ffprobe'):
                path = folder / (name + '.exe')
                if not usable_media_binary(path, name, env):
                    raise RuntimeError(f'{path.name} 无法运行或未返回版本信息')
                binaries[name] = str(path)
        write_json(settings, {**existing, **binaries})
    except Exception as exc:
        with log.open('a', encoding='utf-8') as output:
            traceback.print_exc(file=output)
        reason = str(exc) or type(exc).__name__
        status('准备 FFmpeg 和 FFprobe 失败', progress, status='failed',
               detail=f'出错步骤：{phase}', error=f'{reason}\n日志：{log}')
        raise


def bootstrap(project, uv, state_dir):
    sources = json.loads((project / 'release/setup-sources.json').read_text())
    runtime = project / '.manju/bootstrap'
    logs = runtime / 'logs'
    logs.mkdir(parents=True, exist_ok=True)
    env = dict(os.environ)
    for key in ('PYTHONHOME', 'PYTHONPATH', 'VIRTUAL_ENV', 'CONDA_PREFIX'): env.pop(key, None)
    env.update(PYTHONUTF8='1', PYTHONIOENCODING='utf-8', UV_NO_CONFIG='1', UV_NO_PROJECT='1', UV_LINK_MODE='copy',
               UV_CACHE_DIR=str(runtime / 'cache/uv'), TEMP=str(runtime / 'tmp'), TMP=str(runtime / 'tmp'))
    def status(phase, progress, **fields):
        write_json(state_dir / 'status.json', {'status': 'running', 'phase': phase, 'progress': progress, **fields})
    def run(command, log, child_env=None):
        with (logs / log).open('ab', buffering=0) as output:
            result = subprocess.run([str(x) for x in command], cwd=project, env=child_env or env, stdin=subprocess.DEVNULL,
                                    stdout=output, stderr=subprocess.STDOUT, timeout=3600, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
        if result.returncode: raise RuntimeError((logs / log).read_text(encoding='utf-8', errors='replace')[-3500:])
    def install_from_registry(kind, command, log, label, progress):
        def attempt(child_env, host):
            status(label, progress, detail=f'下载源：{host}')
            return run(command, log, child_env)
        return run_from_registry(kind, env, attempt)
    python = project / '.venv/Scripts/python.exe'
    status('准备 Python 项目环境', .2)
    if python.is_file():
        try:
            compatible = subprocess.run([str(python), '-I', '-c', 'import sys; assert sys.version_info >= (3,12)'],
                                        env=env, capture_output=True, timeout=20, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0)).returncode == 0
        except OSError: compatible = False
        if not compatible or not python.with_name('pythonw.exe').is_file():
            backups = runtime / 'backups'
            backups.mkdir(parents=True, exist_ok=True)
            (project / '.venv').rename(backups / ('venv-' + uuid.uuid4().hex[:8]))
    if not python.is_file(): run([uv, 'venv', '--python', sys.executable, project / '.venv'], 'python.log')
    fingerprints = source_fingerprints(project)
    stamp = runtime / 'core-stamp.json'
    previous = read_stamp(stamp)
    if previous.get('dependencies') != fingerprints['dependencies'] or not dependencies_ready(python):
        install_from_registry('pypi', [uv, 'pip', 'install', '--python', python, '-c', project / 'requirements.lock', '-e', project],
                              'dependencies.log', '安装 Python 项目依赖', .25)
    if previous.get('frontend') != fingerprints['frontend'] or not (project / 'frontend/dist/index.html').is_file():
        node = reusable_node(runtime, sources['node'], env)
        if node is None:
            status('准备网页运行环境', .4)
            def report_node(event, *, host='', **_):
                if event == 'connect':
                    status('准备网页运行环境', .4, detail=f'下载 Node.js：{host}')
            destination = runtime / ('node-' + sources['node']['version'])
            if destination.exists() and not (destination / '.manju-source.json').is_file():
                destination = runtime / 'tools' / destination.name
            node = unpack(download(sources['node'], runtime / 'downloads', on_progress=report_node, timeout=25, env=env),
                          destination, sources['node']['sha256'])
        env['PATH'] = str(node) + os.pathsep + env.get('PATH', '')
        npm = [node / 'node.exe', node / 'node_modules/npm/bin/npm-cli.js', '--prefix', project / 'frontend']
        if not frontend_dependencies_ready(project, previous, fingerprints):
            status('安装网页依赖', .55)
            install_from_registry('npm', [*npm, 'ci', '--no-audit', '--no-fund'],
                                  'frontend.log', '安装网页依赖', .55)
        status('构建创作工作台', .7)
        run([*npm, 'run', 'build'], 'frontend.log')
    prepare_media(project, runtime, env, status)
    write_json(stamp, fingerprints)
    status('正在启动本机服务', .96)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--project', type=Path, required=True)
    parser.add_argument('--check-ready', action='store_true')
    parser.add_argument('--uv', type=Path)
    parser.add_argument('--state-dir', type=Path)
    args = parser.parse_args()
    if args.check_ready:
        sys.exit(0 if environment_ready(args.project.resolve()) else 1)
    if not args.uv or not args.state_dir:
        parser.error('--uv and --state-dir are required for preparation')
    bootstrap(args.project.resolve(), args.uv.resolve(), args.state_dir.resolve())
