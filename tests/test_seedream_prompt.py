"""Tests for Japanese 2D Anime Seedream 5.5 compiler, offline linter, and Seedream->Seedance canvas wiring."""
from __future__ import annotations

import ast
import importlib.util
import io
import json
from pathlib import Path

from fastapi.testclient import TestClient
from PIL import Image
import pytest

from manju.app import create_app
from manju.seedance_prompt import default_seedance_package
from manju.seedream_prompt import (
    MODEL_ID,
    SEEDREAM_55_SPEC,
    compile_seedream_prompt,
    default_seedream_package,
    lint_seedream_prompt,
    normalize_seedream_package,
    translate_2d_anime_terms,
)
from manju.store import DomainError

ROOT = Path(__file__).resolve().parents[1]


def _make_png_bytes() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (64, 64), (218, 232, 245)).save(buf, format="PNG")
    return buf.getvalue()


PNG_BYTES = _make_png_bytes()


def test_zero_network_and_zero_credential_imports():
    """Security invariant: Seedream backend linter & skill CLI must stay 100% offline with zero network/env imports."""
    forbidden_modules = {"urllib", "requests", "httpx", "aiohttp", "http", "socket", "subprocess"}
    files = [
        ROOT / "backend" / "manju" / "seedream_prompt.py",
        ROOT / ".agents" / "skills" / "seedream-5-5-anime-director" / "scripts" / "check_seedream_prompt.py",
    ]
    for path in files:
        tree = ast.parse(path.read_text(encoding="utf-8"))
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                for alias in node.names:
                    assert alias.name.split(".")[0] not in forbidden_modules, f"{path} imports {alias.name}"
            elif isinstance(node, ast.ImportFrom) and node.module:
                assert node.module.split(".")[0] not in forbidden_modules, f"{path} imports from {node.module}"
            elif isinstance(node, ast.Attribute) and node.attr in {"environ", "getenv"}:
                raise AssertionError(f"{path} accesses environment credentials via .{node.attr}")


def test_translate_2d_anime_terms_removes_photoreal_film_stocks():
    cleaned = translate_2d_anime_terms("35mm film still on Kodak Vision3 500T, 85mm f/1.4 浅景深, volumetric lighting, 8K masterpiece")
    lowered = cleaned.lower()
    for bad in ("kodak", "35mm", "85mm", "f/1.4", "8k", "masterpiece", "volumetric"):
        assert bad not in lowered
    assert "手绘日式二维赛璐珞动画" in cleaned
    assert "手绘水彩背景柔和淡化" in cleaned


@pytest.mark.parametrize(
    "task_type",
    ["character_sheet", "scene_camera_base", "seedance_first_frame", "seedance_last_frame", "local_edit"],
)
def test_compile_seedream_prompt_across_anime_tasks(task_type):
    is_edit = task_type in ("local_edit", "seedance_last_frame")
    ir = {
        "task_type": task_type,
        "gen_mode": "i2i" if is_edit or task_type == "seedance_first_frame" else "t2i",
        "resolution": "2K",
        "aspect_ratio": "16:9",
        "background": "opaque" if is_edit else "auto",
        "subject_action": "女主坐姿端正，右手轻握校服裙摆，视线落在左前方人物肩侧",
        "space_composition": "平视 85mm 浅景深过肩中近景，左窗右门，窗台与长椅靠背顶齐平",
        "lighting": "左侧窗午后暖斜阳柔光，背光侧保留干净冷色赛璐珞阴影",
        "edit_scope": "仅将右侧女主的右手姿态改为轻握裙摆并垂眸向右下方" if is_edit else "",
        "preserve_list": ["机位视角与构图", "窗台与长椅齐平结构", "角色发型与右侧红色发夹", "赛璐珞线条与光线"],
        "forbidden_elements": "窗下透空或整排长椅靠背木条",
        "references": (
            [
                {
                    "version_id": "ver-base",
                    "title": "camera_b_base.png",
                    "role": "edit_source" if is_edit else "scene_base",
                    "preserve": ["机位透视", "走廊窗台结构"],
                    "do_not_inherit": [],
                },
                {
                    "version_id": "ver-char",
                    "title": "char_a_sheet.png",
                    "role": "character_sheet",
                    "preserve": ["角色A五官与右侧发夹", "校服细节"],
                    "do_not_inherit": ["纯灰背景", "原三视图站姿"],
                },
            ]
            if is_edit or task_type == "seedance_first_frame"
            else []
        ),
    }
    pkg = compile_seedream_prompt(ir)
    assert pkg["model"] == MODEL_ID
    assert pkg["resolution"] == "2K"
    assert pkg["lint_summary"]["errors"] == [], pkg["lint_summary"]
    assert "85mm" not in pkg["prompt_zh"]
    assert "浅景深" not in pkg["prompt_zh"]
    if is_edit:
        assert "【修改范围】" in pkg["prompt_zh"]
        assert "【保持不变】" in pkg["prompt_zh"]
    if task_type == "seedance_first_frame":
        assert pkg["seedance_handoff"]["role"] == "first_frame"
    elif task_type == "seedance_last_frame":
        assert pkg["seedance_handoff"]["role"] == "last_frame"


def test_linter_enforces_official_seedream_55_spec_and_rejects_legacy_params():
    # Rejects 4K preset, legacy model, legacy params, >10 i2i refs, missing edit scope/preserve, dangling ref
    report = lint_seedream_prompt(
        prompt_zh="Kodak 35mm film still, 85mm f/1.4 电影感 表情复杂，参考图12，--ar 16:9，调用 dreamina-canvas node create video",
        model="seedream_4.5",
        task_type="local_edit",
        gen_mode="i2i",
        resolution="4K",
        background="transparent",
        references=[{"slot": f"图{i}", "role": "scene_base"} for i in range(1, 12)],
        edit_scope="",
        preserve_list=[],
        legacy_params={"sequential_image_generation": "auto", "quality": "high", "stylize": 50},
    )
    err_codes = {e["code"] for e in report["errors"]}
    warn_codes = {w["code"] for w in report["warnings"]}
    assert {
        "spec.model",
        "spec.resolution",
        "spec.legacy_param",
        "spec.ref_count",
        "ref.slot_alignment",
        "edit.scope_required",
        "edit.preserve_required",
        "security.image_only",
    } <= err_codes
    assert {"edit.background_opaque", "anime.photoreal_pollution", "anime.mental_word", "prompt.param_leak"} <= warn_codes


def test_normalize_seedream_package_rejects_4k_and_legacy_model():
    pkg = default_seedream_package("local_edit")
    normalized = normalize_seedream_package(pkg)
    assert normalized["model"] == MODEL_ID
    assert normalized["background"] == "opaque"

    with pytest.raises(DomainError) as bad_res:
        normalize_seedream_package({**pkg, "resolution": "4K"})
    assert bad_res.value.detail["code"] == "seedream_invalid_resolution"

    with pytest.raises(DomainError) as bad_model:
        normalize_seedream_package({**pkg, "model": "seedream_5.0_lite"})
    assert bad_model.value.detail["code"] == "seedream_invalid_model"


def test_canvas_seedream_to_seedance_linkage_and_asset_protection(tmp_path):
    app = create_app(data_dir=tmp_path / "library", config_file=tmp_path / "config.json")
    with TestClient(app) as client:
        spec_resp = client.get("/api/seedream/spec")
        assert spec_resp.status_code == 200
        assert spec_resp.json()["model"] == MODEL_ID
        assert spec_resp.json()["resolutions"] == ["1.5K", "2K", "3K"]
        assert spec_resp.json()["max_i2i_refs"] == SEEDREAM_55_SPEC["max_i2i_refs"]

        project = client.post("/api/projects", json={"name": "EP04 Seedream+Seedance", "aspect_ratio": "16:9"}).json()
        up_base = client.post(
            "/api/assets/upload",
            params={"project_id": project["id"]},
            files={"file": ("camera_b.png", PNG_BYTES, "image/png")},
        )
        assert up_base.status_code == 201
        base_asset = up_base.json()
        base_ver = base_asset["imported_version_id"]

        up_out = client.post(
            "/api/assets/upload",
            params={"project_id": project["id"]},
            files={"file": ("18b_first_frame.png", PNG_BYTES, "image/png")},
        )
        assert up_out.status_code == 201
        out_ver = up_out.json()["imported_version_id"]

        sr_pkg = compile_seedream_prompt(
            {
                "task_type": "seedance_first_frame",
                "gen_mode": "i2i",
                "resolution": "2K",
                "aspect_ratio": "16:9",
                "subject_action": "女主坐在木质长椅右端，双手轻放膝上看向左前方",
                "space_composition": "过肩中近景，窗台与长椅靠背顶齐平",
                "lighting": "左侧窗午后暖斜阳柔光",
                "references": [
                    {
                        "version_id": base_ver,
                        "title": "camera_b.png",
                        "role": "scene_base",
                        "preserve": ["机位构图与窗台结构"],
                        "do_not_inherit": [],
                    }
                ],
            }
        )
        sr_pkg["result_version_id"] = out_ver

        lint_resp = client.post("/api/seedream/lint", json=sr_pkg)
        assert lint_resp.status_code == 200
        assert lint_resp.json()["status"] == "pass"

        sd_pkg = default_seedance_package("seedance-2.0-fast")
        sd_pkg["references"] = [
            {
                "slot": "@图片1",
                "media_type": "image",
                "version_id": out_ver,
                "title": "18b_first_frame.png",
                "role": "first_frame",
                "preserve": ["首帧构图"],
                "do_not_inherit": [],
                "effective_range": "全片",
            }
        ]

        # Wire media -> seedream_prompt -> seedance_prompt on the infinite canvas
        put = client.put(
            f"/api/projects/{project['id']}/canvas",
            json={
                "revision": project["revision"],
                "viewport": {"x": 0, "y": 0, "zoom": 1},
                "nodes": [
                    {
                        "id": "img-base",
                        "type": "media",
                        "position": {"x": 0, "y": 0},
                        "data": {"kind": "image", "title": "机位B底图", "asset_version_id": base_ver},
                    },
                    {
                        "id": "sr-18b",
                        "type": "seedream_prompt",
                        "position": {"x": 420, "y": 0},
                        "data": {"title": "18b 首帧 · Seedream 5.5", "seedream_package": sr_pkg},
                    },
                    {
                        "id": "sd-18b",
                        "type": "seedance_prompt",
                        "position": {"x": 920, "y": 0},
                        "data": {"title": "18b 视频 · Seedance 2.0 Fast", "seedance_package": sd_pkg},
                    },
                ],
                "edges": [
                    {"id": "e1", "source": "img-base", "target": "sr-18b", "data": {"role": "reference"}},
                    {"id": "e2", "source": "sr-18b", "target": "sd-18b", "data": {"role": "reference"}},
                ],
            },
        )
        assert put.status_code == 200
        assert len(put.json()["nodes"]) == 3

        archive = client.get(f"/api/projects/{project['id']}/export")
        archive.raise_for_status()
        imported = client.post("/api/projects/import", files={"file": ("shots.manju", archive.content)})
        imported.raise_for_status()
        restored = client.get(f"/api/projects/{imported.json()['id']}/canvas").json()
        cards = {node["id"]: node["data"] for node in restored["nodes"]}
        new_base = cards["img-base"]["asset_version_id"]
        first_frame = cards["sr-18b"]["seedream_package"]
        assert first_frame["references"][0]["version_id"] == new_base != base_ver
        assert cards["sd-18b"]["seedance_package"]["references"][0]["version_id"] == first_frame["result_version_id"] != out_ver

        # Referenced image pinned by seedream_prompt must be protected from deletion
        del_resp = client.delete(f"/api/projects/{project['id']}/assets/{base_asset['id']}")
        assert del_resp.status_code == 409
        assert del_resp.json()["detail"]["code"] == "asset_in_canvas"
        assert "sr-18b" in del_resp.json()["detail"]["node_ids"]


def test_skill_cli_check_seedream_prompt(tmp_path):
    script_path = ROOT / ".agents" / "skills" / "seedream-5-5-anime-director" / "scripts" / "check_seedream_prompt.py"
    spec = importlib.util.spec_from_file_location("check_seedream_prompt", script_path)
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)

    pkg = compile_seedream_prompt(
        {
            "task_type": "local_edit",
            "gen_mode": "i2i",
            "resolution": "2K",
            "aspect_ratio": "16:9",
            "background": "opaque",
            "edit_scope": "仅将图1右侧女主的视线调整为垂眸看向右下方",
            "preserve_list": ["机位构图", "走廊窗台高度", "角色发型与发夹", "赛璐珞画风"],
            "references": [{"version_id": "v1", "title": "18b.png", "role": "edit_source", "preserve": ["整图基础"]}],
        }
    )
    pkg_file = tmp_path / "sr_pkg.json"
    pkg_file.write_text(json.dumps(pkg, ensure_ascii=False), encoding="utf-8")
    assert mod.main(["--package-json", str(pkg_file), "--json"]) == 0

    bad_file = tmp_path / "bad.txt"
    bad_file.write_text("改一下图1的背景。", encoding="utf-8")
    assert mod.main(["--task", "local_edit", "--mode", "i2i", "--resolution", "2K", "--refs", "1", "--prompt-file", str(bad_file)]) == 1


def test_default_criteria_avoid_spatial_protocol_ids():
    ids = [item["id"] for item in default_seedream_package()["acceptance_criteria"]]
    assert "SP" in ids
    assert not any(cid in {f"S{n}" for n in range(1, 13)} for cid in ids)
