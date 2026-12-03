"""Verify media setup against a local package server, without external downloads."""
from hashlib import sha256
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
from threading import Thread
from urllib.error import HTTPError
import zipfile

import pytest


@pytest.fixture
def media_setup(tmp_path, monkeypatch):
    monkeypatch.syspath_prepend(str(Path(__file__).resolve().parents[1] / 'scripts'))
    import bootstrap_core
    import install_local_ai

    runtime = tmp_path / '.manju/bootstrap'
    (runtime / 'logs').mkdir(parents=True)
    statuses = []

    def run(env):
        bootstrap_core.prepare_media(tmp_path, runtime, env, lambda phase, progress, **data:
                                     statuses.append({'phase': phase, 'progress': progress, **data}))

    return bootstrap_core, install_local_ai, runtime, statuses, run


def test_reuses_verified_system_pair_without_download(tmp_path, monkeypatch, media_setup):
    _, installer, runtime, _, run = media_setup
    stale = tmp_path / 'stale-link'
    stale.mkdir()
    for name in ('ffmpeg', 'ffprobe'):
        (tmp_path / f'{name}.exe').touch()
        (stale / f'{name}.exe').touch()
    monkeypatch.setattr(installer, 'usable_media_binary', lambda path, name, env: path.parent == tmp_path and path.stem == name)
    # No download manifest is present. Reading it would fail this test.
    run({'PATH': os.pathsep.join(map(str, (stale, tmp_path)))})
    saved = json.loads((runtime.parent / 'local-ai-paths.json').read_text())
    assert saved == {name: str(tmp_path / f'{name}.exe') for name in ('ffmpeg', 'ffprobe')}
    assert not (runtime / 'downloads').exists()


def test_cold_launch_reuses_only_a_current_working_environment(tmp_path, monkeypatch, media_setup):
    core, installer, runtime, _, _ = media_setup
    for name in ('frontend/dist/index.html', 'frontend/app.ts', '.venv/Scripts/pythonw.exe',
                 'requirements.lock', 'pyproject.toml'):
        path = tmp_path / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.touch()
    monkeypatch.setattr(core, 'dependencies_ready', lambda python: True)
    monkeypatch.setattr(core, 'usable_media_binary', lambda path, name, env: path.is_file())
    for variable in ('MANJU_FFMPEG', 'MANJU_FFPROBE'):
        monkeypatch.delenv(variable, raising=False)
    media = {name: str(tmp_path / name) for name in ('ffmpeg', 'ffprobe')}
    for file in media.values():
        Path(file).touch()
    installer.write_json(runtime.parent / 'local-ai-paths.json', media)
    assert not core.environment_ready(tmp_path)
    installer.write_json(runtime / 'core-stamp.json', core.source_fingerprints(tmp_path))
    assert core.environment_ready(tmp_path)
    for name in ('frontend/app.ts', 'requirements.lock'):
        path = tmp_path / name
        path.write_bytes(b'changed')
        assert not core.environment_ready(tmp_path)
        path.write_bytes(b'')
    Path(media['ffprobe']).unlink()
    assert not core.environment_ready(tmp_path)


def test_frontend_deps_fingerprint_skips_npm_ci_on_source_only_edits(tmp_path, media_setup):
    core, _, _, _, _ = media_setup
    for name, content in (
        ('frontend/package.json', '{"name":"app"}'),
        ('frontend/package-lock.json', '{"lockfileVersion":3}'),
        ('frontend/src/App.tsx', 'export default 1;'),
        ('frontend/node_modules/.package-lock.json', '{"lockfileVersion":3}'),
        ('requirements.lock', ''),
        ('pyproject.toml', ''),
    ):
        path = tmp_path / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding='utf-8')
    first = core.source_fingerprints(tmp_path)
    assert core.frontend_dependencies_ready(tmp_path, first, first)

    # Editing source code changes frontend fingerprint, NOT frontend_deps.
    (tmp_path / 'frontend/src/App.tsx').write_text('export default 2;', encoding='utf-8')
    after_src_edit = core.source_fingerprints(tmp_path)
    assert after_src_edit['frontend'] != first['frontend']
    assert after_src_edit['frontend_deps'] == first['frontend_deps']
    assert core.frontend_dependencies_ready(tmp_path, first, after_src_edit)

    # Editing package-lock.json invalidates frontend_deps and requires npm ci.
    (tmp_path / 'frontend/package-lock.json').write_text('{"lockfileVersion":3,"updated":true}', encoding='utf-8')
    after_lock_edit = core.source_fingerprints(tmp_path)
    assert not core.frontend_dependencies_ready(tmp_path, first, after_lock_edit)


def test_reusable_node_skips_download_when_verified(tmp_path, monkeypatch, media_setup):
    core, installer, runtime, _, _ = media_setup
    spec = {'version': '22.23.5', 'sha256': 'abc123'}
    node_dir = runtime / 'tools/node-22.23.5'
    node_dir.mkdir(parents=True)
    (node_dir / 'node.exe').touch()
    installer.write_json(node_dir / '.manju-source.json', {'archive_sha256': 'abc123', 'files': {}})

    class Ok:
        returncode = 0

    monkeypatch.setattr(core.subprocess, 'run', lambda *a, **kw: Ok())
    assert core.reusable_node(runtime, spec, {}) == node_dir
    assert core.reusable_node(runtime, {'version': '22.23.5', 'sha256': 'different'}, {}) is None


def test_runtime_reuses_bootstrap_pair_with_no_path_entry(tmp_path, monkeypatch, media_setup):
    _, installer, _, _, _ = media_setup
    media = tmp_path / 'media'
    media.mkdir()
    paths = {name: media / f'{name}.exe' for name in ('ffmpeg', 'ffprobe')}
    for path in paths.values():
        path.touch()
    monkeypatch.setattr(installer, 'PROJECT', tmp_path)
    monkeypatch.setattr(installer, 'usable_media_binary', lambda path, name, env: path == paths[name])
    installer.write_json(tmp_path / '.manju/local-ai-paths.json', {name: str(path) for name, path in paths.items()})
    runtime = tmp_path / 'local-ai'
    assert installer.prepare_runtime_media(None, runtime, {}, {'PATH': ''}) == tuple(paths.values())
    assert not (runtime / 'downloads').exists()


@pytest.mark.parametrize('denied', [False, True])
def test_missing_probe_download_progress_and_error(tmp_path, monkeypatch, media_setup, denied):
    bootstrap, installer, runtime, statuses, run = media_setup
    archive = tmp_path / 'package.zip'
    with zipfile.ZipFile(archive, 'w') as package:
        for name in ('ffmpeg', 'ffprobe'):
            package.writestr(f'ffmpeg-test/bin/{name}.exe', name)
    content = archive.read_bytes()
    attempts = []

    class Source(BaseHTTPRequestHandler):
        def do_GET(self):
            attempts.append(self.path)
            if denied:
                self.send_error(403)
                return
            self.send_response(200)
            self.send_header('Content-Length', str(len(content)))
            self.end_headers()
            self.wfile.write(content)

    tool = tmp_path / 'ffmpeg.exe'
    tool.touch()
    monkeypatch.setattr(bootstrap, 'usable_media_binary',
                        lambda path, name, env: path == tool or path.is_relative_to(runtime / 'ffmpeg'))
    monkeypatch.setattr(installer, 'usable_media_binary', lambda path, name, env: path == tool)
    with ThreadingHTTPServer(('127.0.0.1', 0), Source) as server:
        thread = Thread(target=server.serve_forever)
        thread.start()
        try:
            spec = tmp_path / 'scripts/local_ai/sources.json'
            spec.parent.mkdir(parents=True)
            spec.write_text(json.dumps({'ffmpeg': {
                'url': f'http://127.0.0.1:{server.server_port}/archive.zip',
                'sha256': sha256(content).hexdigest(),
            }}))
            env = {'PATH': str(tmp_path), 'MANJU_FFMPEG': str(tool)}
            if denied:
                with pytest.raises(HTTPError):
                    run(env)
                assert len(attempts) == 3
                assert statuses[-1]['status'] == 'failed'
                assert '403' in statuses[-1]['error']
                assert '403' in (runtime / 'logs/ffmpeg.log').read_text(encoding='utf-8')
                assert not (runtime.parent / 'local-ai-paths.json').exists()
            else:
                run(env)
                assert len(attempts) == 1
                assert any('100.0%' in row.get('detail', '') for row in statuses)
                assert any('校验' in row['phase'] for row in statuses)
                assert any('解压' in row['phase'] for row in statuses)
                saved = json.loads((runtime.parent / 'local-ai-paths.json').read_text())
                assert Path(saved['ffprobe']).is_file()
        finally:
            server.shutdown()
            thread.join()
