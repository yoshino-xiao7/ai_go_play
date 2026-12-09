"""Tests for Japanese 2D Anime Seedance HITL prompt compiler, linter, and canvas integration."""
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
from manju.seedance_prompt import (
    EXECUTION_MODE,
    MODEL_PROFILES,
    compile_seedance_prompt,
    default_seedance_package,
    lint_seedance_prompt,
    normalize_seedance_package,
    translate_2d_camera_terms,
)
from manju.store import DomainError

ROOT = Path(__file__).resolve().parents[1]


def _make_png_bytes() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (64, 64), (242, 215, 225)).save(buf, format="PNG")
    return buf.getvalue()


PNG_1X1 = _make_png_bytes()


def _sample_shot_ir(model: str, *, mode: str = "single_shot", duration: float = 5.0) -> dict:
    beats = []
    if mode == "multi_beat":
        beats = [
            {
                "start": 0.0,
                "end": 4.5,
                "scale": "中近景",
                "camera_move": "固定机位",
                "summary": "女主坐姿端正，说到否认台词时眉尾微压、视线向右下方避开半秒",
                "dialogue": [{"speaker": "女主", "tone": "克制轻缓", "text": "昨晚真的没什么。"}],
            },
            {
                "start": 4.5,
                "end": duration,
                "scale": "近景",
                "camera_move": "dolly in",
                "summary": "反打切至前景男主侧脸，他听完停顿半拍，轻点头收回视线",
                "dialogue": [],
            },
        ]
    return {
        "narrative": {
            "shot_id": "18b",
            "mode": mode,
            "duration_sec": duration,
            "beats": beats,
            "dialogue": [] if mode == "multi_beat" else [{"speaker": "女主", "tone": "轻缓", "text": "其实没关系。"}],
        },
        "spatial_lock": {
            "camera_id": "B-tele",
            "time_of_day": "午后斜阳",
            "screen_left_right": "左窗右门，85mm 浅景深，女主坐长椅右端",
            "background_wall": "北侧米色走廊墙与木门框",
            "forbidden_background": "窗外正对镜头的整排长椅靠背木条",
            "light_type": "左侧窗自然柔顺光，人物右侧留干净赛璐珞冷色阴影",
            "eyeline_axis": "女主视线向左前方看向前景男主",
            "camera_move": "固定机位",
        },
        "acting_spec": {
            "pre_state": "女主双手轻放膝上，视线平视左前方",
            "action_chain": "开口后眉尾微压，眼底高光轻颤，手指缓缓捏紧裙摆",
            "active_listener": "前景左下男主肩背轻微呼吸起伏",
            "sakuga_cadence": "动作干脆利落，收尾留 0.8 秒静止定格，发梢自然回落",
        },
        "asset_locks": {
            "references": [
                {
                    "media_type": "image",
                    "version_id": "ver-keyframe-18b",
                    "title": "18b_keyframe.png",
                    "role": "first_frame",
                    "preserve": ["首帧构图", "长椅与窗台结构"],
                    "do_not_inherit": [],
                },
                {
                    "media_type": "image",
                    "version_id": "ver-char-a",
                    "title": "char_a_sheet.png",
                    "role": "character_identity",
                    "preserve": ["角色A脸型与右侧发夹", "校服外观"],
                    "do_not_inherit": ["原图白底背景", "原图站姿"],
                },
            ],
            "prev_observed_end_state": "女主刚坐下，右手搭膝盖",
            "expected_end_state": "女主说完台词垂眸半秒，右手轻握裙摆",
        },
        "target_profile": {
            "target_model": model,
            "gen_mode": "i2v" if model == "seedance-2.0-mini" else "r2v",
            "aspect_ratio": "16:9",
            "allow_bgm": False,
            "allow_subtitles": False,
            "sfx_notes": "窗外微风拂过樱花枝叶声，轻微布料摩擦声。",
        },
    }


def test_zero_network_and_zero_credential_imports():
    """Security invariant: seedance backend module & skill CLI must never import network/subprocess/env APIs."""
    forbidden_modules = {"urllib", "requests", "httpx", "aiohttp", "http", "socket", "subprocess"}
    files = [
        ROOT / "backend" / "manju" / "seedance_prompt.py",
        ROOT / ".agents" / "skills" / "ai-go-play-seedance-anime" / "scripts" / "check_seedance_prompt.py",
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


def test_translate_2d_camera_terms_strips_optical_pollution():
    translated = translate_2d_camera_terms("85mm f/1.4 浅景深 dolly in handheld shake")
    assert "85mm" not in translated.lower()
    assert "f/1.4" not in translated.lower()
    assert "浅景深" not in translated
    assert "dolly" not in translated.lower()
    assert "手绘背景柔和淡化" in translated


@pytest.mark.parametrize(
    ("model", "mode", "duration"),
    [
        ("seedance-2.5-flash", "multi_beat", 9.0),
        ("seedance-2.0-fast", "multi_beat", 9.0),
        ("seedance-2.0-mini", "single_shot", 5.0),
    ],
)
def test_single_writer_compiler_for_all_three_models(model, mode, duration):
    pkg = compile_seedance_prompt(_sample_shot_ir(model, mode=mode, duration=duration))
    assert pkg["execution_mode"] == EXECUTION_MODE
    assert pkg["target_model"] == model
    assert pkg["lint_summary"]["errors"] == [], pkg["lint_summary"]
    assert "85mm" not in pkg["prompt_zh"]
    assert "浅景深" not in pkg["prompt_zh"]
    assert "不生成任何背景音乐" in pkg["prompt_zh"]
    assert "不生成任何画面字幕" in pkg["prompt_zh"]
    if model == "seedance-2.5-flash":
        assert "【素材声明】" in pkg["prompt_zh"]
        assert "不参考" in pkg["prompt_zh"]
    elif model == "seedance-2.0-fast":
        assert "【参考】" in pkg["prompt_zh"]
        assert "随后切至" in pkg["prompt_zh"]
    else:
        assert pkg["lint_summary"]["char_count"] <= MODEL_PROFILES["seedance-2.0-mini"]["char_max"]


def test_linter_catches_model_limits_dialogue_slots_and_hitl_violations():
    # 1. Non-HITL mode & forbidden API command
    bad_hitl = lint_seedance_prompt(
        prompt_zh="手绘日式二维动画，调用 dreamina-canvas node create video 自动生成。不生成任何背景音乐，不生成任何画面字幕。",
        target_model="seedance-2.0-fast",
        duration_sec=5,
        execution_mode="auto_api",
    )
    codes = {item["code"] for item in bad_hitl["errors"]}
    assert "security.hitl" in codes

    # 2. Mini rejects multi-shot cut, excess refs, excess duration
    mini_bad = lint_seedance_prompt(
        prompt_zh="手绘日式二维动画。0-6s 镜头1：走路。随后切至 6-12s 镜头2：抬头。引用@图片1 @图片2 @图片3 @图片4。不生成任何背景音乐，不生成任何画面字幕。",
        target_model="seedance-2.0-mini",
        duration_sec=12,
        shot_mode="multi_beat",
        references=[{"slot": f"@图片{i}", "media_type": "image"} for i in range(1, 5)],
    )
    mini_codes = {item["code"] for item in mini_bad["errors"]}
    assert {"model.duration", "model.multishot_unsupported", "model.ref_count"} <= mini_codes

    # 3. Dialogue speed + slot mismatch + audio constant missing
    fast_bad = lint_seedance_prompt(
        prompt_zh="手绘日式二维动画。0-3s 镜头1：85mm 浅景深，表情复杂，引用@图片3。女主说：「这是一句超级超级超级长而且完全超过十五字的台词啊哈哈哈哈」。",
        target_model="seedance-2.0-fast",
        duration_sec=5,
        shot_mode="multi_beat",
        references=[{"slot": "@图片1", "media_type": "image"}],
    )
    err_codes = {item["code"] for item in fast_bad["errors"]}
    warn_codes = {item["code"] for item in fast_bad["warnings"]}
    assert {"timeline.duration", "dialogue.line", "dialogue.speed", "ref.slot_alignment", "audio.constant"} <= err_codes
    assert {"anime.medium_purity", "anime.mental_word"} <= warn_codes


def test_normalize_seedance_package_enforces_hitl():
    pkg = default_seedance_package("seedance-2.5-flash")
    normalized = normalize_seedance_package(pkg)
    assert normalized["execution_mode"] == EXECUTION_MODE
    assert normalized["target_model"] == "seedance-2.5-flash"

    tampered = {**pkg, "execution_mode": "auto_submit"}
    with pytest.raises(DomainError) as exc:
        normalize_seedance_package(tampered)
    assert exc.value.detail["code"] == "seedance_hitl_required"


def test_canvas_seedance_node_persistence_asset_protection_and_lint_api(tmp_path):
    app = create_app(data_dir=tmp_path / "library", config_file=tmp_path / "config.json")
    with TestClient(app) as client:
        # Profiles & offline lint endpoints
        prof = client.get("/api/seedance/profiles")
        assert prof.status_code == 200
        assert prof.json()["execution_mode"] == EXECUTION_MODE
        assert set(prof.json()["profiles"]) == {"seedance-2.5-flash", "seedance-2.0-fast", "seedance-2.0-mini"}

        project = client.post("/api/projects", json={"name": "EP04 Seedance Test", "aspect_ratio": "16:9"}).json()
        upload = client.post(
            "/api/assets/upload",
            params={"project_id": project["id"]},
            files={"file": ("keyframe_18b.png", PNG_1X1, "image/png")},
        )
        assert upload.status_code == 201
        asset = upload.json()
        version_id = asset["imported_version_id"]

        pkg = compile_seedance_prompt(_sample_shot_ir("seedance-2.0-fast", mode="single_shot", duration=5.0))
        pkg["references"] = [
            {
                "slot": "@图片1",
                "media_type": "image",
                "version_id": version_id,
                "title": "keyframe_18b.png",
                "role": "first_frame",
                "preserve": ["首帧构图"],
                "do_not_inherit": [],
                "effective_range": "全片",
            }
        ]
        # Replace @图片2 mention in compiled prompt so slot alignment is clean for 1 ref
        pkg["prompt_zh"] = pkg["prompt_zh"].replace("，@图片2 负责角色A脸型与右侧发夹、校服外观（不迁移原图白底背景、原图站姿）", "")

        lint_resp = client.post("/api/seedance/lint", json=pkg)
        assert lint_resp.status_code == 200
        assert lint_resp.json()["status"] == "pass"

        # Save canvas with image node + seedance_prompt node + reference edge
        canvas_put = client.put(
            f"/api/projects/{project['id']}/canvas",
            json={
                "revision": project["revision"],
                "viewport": {"x": 0, "y": 0, "zoom": 1},
                "nodes": [
                    {
                        "id": "img-18b",
                        "type": "media",
                        "position": {"x": 0, "y": 0},
                        "data": {"kind": "image", "title": "18b首帧", "asset_version_id": version_id},
                    },
                    {
                        "id": "sd-18b",
                        "type": "seedance_prompt",
                        "position": {"x": 420, "y": 0},
                        "data": {"title": "18b · Seedance 2.0 Fast", "seedance_package": pkg},
                    },
                ],
                "edges": [
                    {
                        "id": "e-1",
                        "source": "img-18b",
                        "target": "sd-18b",
                        "data": {"role": "reference"},
                    }
                ],
            },
        )
        assert canvas_put.status_code == 200
        saved = canvas_put.json()
        assert len(saved["nodes"]) == 2

        # Deleting the referenced asset must be blocked because seedance_prompt pins its version_id
        trash_resp = client.delete(f"/api/projects/{project['id']}/assets/{asset['id']}")
        assert trash_resp.status_code == 409
        assert trash_resp.json()["detail"]["code"] == "asset_in_canvas"
        assert "sd-18b" in trash_resp.json()["detail"]["node_ids"]

        # Reject tampered non-HITL payload on canvas save
        bad_pkg = {**pkg, "execution_mode": "auto_api"}
        bad_put = client.put(
            f"/api/projects/{project['id']}/canvas",
            json={
                "revision": saved["revision"],
                "viewport": {"x": 0, "y": 0, "zoom": 1},
                "nodes": [
                    {
                        "id": "sd-bad",
                        "type": "seedance_prompt",
                        "position": {"x": 0, "y": 0},
                        "data": {"title": "非法模式", "seedance_package": bad_pkg},
                    }
                ],
                "edges": [],
            },
        )
        assert bad_put.status_code == 422
        assert bad_put.json()["detail"]["code"] == "seedance_hitl_required"


def test_skill_cli_check_seedance_prompt(tmp_path):
    script_path = ROOT / ".agents" / "skills" / "ai-go-play-seedance-anime" / "scripts" / "check_seedance_prompt.py"
    spec = importlib.util.spec_from_file_location("check_seedance_prompt", script_path)
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)

    pkg = compile_seedance_prompt(_sample_shot_ir("seedance-2.5-flash", mode="multi_beat", duration=9.0))
    pkg_file = tmp_path / "shot_pkg.json"
    pkg_file.write_text(json.dumps(pkg, ensure_ascii=False), encoding="utf-8")
    assert mod.main(["--package-json", str(pkg_file), "--json"]) == 0

    bad_file = tmp_path / "bad.txt"
    bad_file.write_text("一段没有声音常量和媒介锁的错误短句。", encoding="utf-8")
    assert mod.main(["--model", "seedance-2.0-mini", "--duration", "12", "--prompt-file", str(bad_file)]) == 1


AUDIO_CONSTANT = "仅生成自然环境音、动作音效与角色对白，不生成任何背景音乐，不生成任何画面字幕或文字。"


def test_model_profiles_match_documented_platform_limits():
    flash = MODEL_PROFILES["seedance-2.5-flash"]
    # 30 images / 10 videos / 10 audios belong to Seedance 2.5 standard, not Flash.
    assert (flash["max_image_refs"], flash["max_video_refs"], flash["max_audio_refs"]) == (10, 5, 5)
    fast = MODEL_PROFILES["seedance-2.0-fast"]
    assert (fast["max_image_refs"], fast["max_video_refs"], fast["max_audio_refs"]) == (9, 3, 3)
    for profile in MODEL_PROFILES.values():
        assert profile["supported_resolutions"] == ("480p", "720p")
    assert MODEL_PROFILES["seedance-2.0-mini"]["ref_limit_source"] == "project"


def test_lint_flags_flash_image_cap_and_unsupported_resolution():
    refs = [{"slot": f"@图片{i}", "media_type": "image"} for i in range(1, 12)]
    tags = "".join(f"@图片{i}" for i in range(1, 12))
    report = lint_seedance_prompt(
        prompt_zh=f"手绘日式二维赛璐珞动画。【素材声明】{tags} 锁定角色外观，不参考白底。镜头1 ｜ 0.0–5.0s ｜ 中景，固定机位，她轻轻抬头。【声音】{AUDIO_CONSTANT}",
        target_model="seedance-2.5-flash",
        duration_sec=5,
        gen_mode="r2v",
        references=refs,
        resolution="1080p",
    )
    codes = {item["code"] for item in report["errors"]}
    assert {"model.ref_count", "model.resolution"} <= codes

    ok = lint_seedance_prompt(
        prompt_zh=f"手绘日式二维赛璐珞动画。以@图片1为首帧，她轻轻抬头。【声音】{AUDIO_CONSTANT}",
        target_model="seedance-2.0-fast",
        duration_sec=5,
        references=[{"slot": "@图片1", "media_type": "image"}],
        resolution="720p",
    )
    assert "model.resolution" not in {item["code"] for item in ok["errors"]}


def test_lint_rejects_audio_only_reference_for_seedance_2_0():
    report = lint_seedance_prompt(
        prompt_zh=f"手绘日式二维赛璐珞动画。她轻声说话，音色参考@音频1。【声音】{AUDIO_CONSTANT}",
        target_model="seedance-2.0-fast",
        duration_sec=5,
        gen_mode="r2v",
        references=[{"slot": "@音频1", "media_type": "audio"}],
    )
    assert "model.audio_only" in {item["code"] for item in report["errors"]}


def test_legacy_1080p_card_still_loads_and_default_criteria_avoid_protocol_ids():
    pkg = {**default_seedance_package("seedance-2.0-fast"), "resolution": "1080p"}
    assert normalize_seedance_package(pkg)["resolution"] == "1080p"

    ids = [item["id"] for item in default_seedance_package()["acceptance_criteria"]]
    assert "SP" in ids
    assert not any(cid in {f"S{n}" for n in range(1, 13)} for cid in ids)


def test_lint_api_passes_resolution(tmp_path):
    app = create_app(data_dir=tmp_path / "library", config_file=tmp_path / "config.json")
    with TestClient(app) as client:
        response = client.post(
            "/api/seedance/lint",
            json={
                "prompt_zh": f"手绘日式二维赛璐珞动画。她轻轻抬头。【声音】{AUDIO_CONSTANT}",
                "target_model": "seedance-2.0-mini",
                "duration_sec": 5,
                "resolution": "1080p",
            },
        )
        assert response.status_code == 200
        assert "model.resolution" in {item["code"] for item in response.json()["errors"]}
