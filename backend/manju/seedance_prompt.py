"""Human-in-the-loop (HITL) Japanese 2D Anime Seedance prompt compiler, linter, and node schema.

Strictly offline and local-only:
- Zero network calls, zero credential reads, zero video API submission.
- Supports Seedance 2.5 Flash, Seedance 2.0 Fast, and Seedance 2.0 Mini.
"""
from __future__ import annotations

import re
from typing import Any

from .store import DomainError

EXECUTION_MODE = "human_in_the_loop_only"

DEFAULT_AUDIO_LOCK_BGM = "不生成任何背景音乐"
DEFAULT_AUDIO_LOCK_SUB = "不生成任何画面字幕"
DEFAULT_AUDIO_LINE = "仅生成自然环境音、动作音效与角色对白，不生成任何背景音乐，不生成任何画面字幕或文字。"

# Platform limits follow .agents/skills/ai-go-play-director/references/engine-profiles.md,
# which records each source. "ref_limit_source" says whether the reference caps are the
# platform's own ("platform") or a stricter project policy ("project").
#   2.5 Flash: 4-30 s, 480p/720p, 10 images / 5 videos / 5 audios (BytePlus API docs as
#              relayed by third parties; 30/10/10 belongs to Seedance 2.5 standard).
#   2.0 Fast:  4-15 s, 480p/720p, 0-9 images / 0-3 videos / 0-3 audios (Volcengine docs;
#              no overall file cap is documented).
#   2.0 Mini:  platform matches 2.0 Fast; the project keeps Mini to short single shots.
MODEL_PROFILES: dict[str, dict[str, Any]] = {
    "seedance-2.5-flash": {
        "label": "Seedance 2.5 Flash",
        "family": "2.5",
        "min_duration_sec": 4.0,
        "max_duration_sec": 30.0,
        "warn_duration_sec": 30.0,
        "max_image_refs": 10,
        "recommended_image_refs": 8,
        "max_video_refs": 5,
        "max_audio_refs": 5,
        "max_total_refs": 20,
        "ref_limit_source": "platform",
        "allow_multishot": True,
        "max_shots": 8,
        "char_warn": 2400,
        "char_max": 4000,
        "max_dialogue_line_chars": 15,
        "default_resolution": "720p",
        "supported_resolutions": ("480p", "720p"),
        "requires_asset_declaration": True,
    },
    "seedance-2.0-fast": {
        "label": "Seedance 2.0 Fast",
        "family": "2.0",
        "min_duration_sec": 4.0,
        "max_duration_sec": 15.0,
        "warn_duration_sec": 15.0,
        "max_image_refs": 9,
        "recommended_image_refs": 5,
        "max_video_refs": 3,
        "max_audio_refs": 3,
        "max_total_refs": 15,
        "ref_limit_source": "platform",
        "allow_multishot": True,
        "max_shots": 3,
        "char_warn": 950,
        "char_max": 1200,
        "max_dialogue_line_chars": 15,
        "default_resolution": "720p",
        "supported_resolutions": ("480p", "720p"),
        "requires_asset_declaration": False,
    },
    "seedance-2.0-mini": {
        "label": "Seedance 2.0 Mini",
        "family": "2.0",
        "min_duration_sec": 4.0,
        "max_duration_sec": 10.0,
        "warn_duration_sec": 6.0,
        "max_image_refs": 3,
        "recommended_image_refs": 2,
        "max_video_refs": 0,
        "max_audio_refs": 1,
        "max_total_refs": 3,
        "ref_limit_source": "project",
        "allow_multishot": False,
        "max_shots": 1,
        "char_warn": 400,
        "char_max": 500,
        "max_dialogue_line_chars": 12,
        "default_resolution": "480p",
        "supported_resolutions": ("480p", "720p"),
        "requires_asset_declaration": False,
    },
}

GEN_MODES = ("i2v", "flf2v", "r2v", "extend", "t2v")
SHOT_MODES = ("single_shot", "multi_beat")
ASPECT_RATIOS = ("16:9", "9:16", "1:1", "4:3", "3:4", "21:9")
# Stored packages may still carry 1080p from earlier cards. Loading keeps accepting it so old
# canvases open; lint_seedance_prompt reports it against the target model's supported list.
RESOLUTIONS = ("480p", "720p", "1080p")
REF_ROLES = (
    "first_frame",
    "last_frame",
    "character_identity",
    "scene_layout",
    "motion_ref",
    "audio_ref",
    "style_ref",
)
MEDIA_TYPES = ("image", "video", "audio")
REVIEW_VERDICTS = (
    "pending",
    "keep",
    "fix_in_post",
    "local_edit",
    "re_roll",
    "targeted_rewrite",
    "split_or_upgrade",
)
ATTRIBUTION_LAYERS = (
    "",
    "L1_space",
    "L2_keyframe",
    "L3_references",
    "L4_prompt",
    "L5_model_limit",
)
CRITERION_CATEGORIES = ("spatial", "anime", "acting", "continuity", "audio")

SLOT_PREFIX = {"image": "@图片", "video": "@视频", "audio": "@音频"}

SEG_RE = re.compile(
    r"(\d+(?:\.\d+)?)\s*(?:s|S|秒)?\s*[—–\-~至]\s*(\d+(?:\.\d+)?)\s*(?:s|S|秒)"
)
QUOTE_RE = re.compile(r"「([^」]+)」|“([^”]+)”")
CJK_RE = re.compile(r"[\u4e00-\u9fff\u3040-\u30ff]")
SCALE_RE = re.compile(r"大远景|大全景|小全景|大特写|中近景|远景|全景|中景|近景|特写")
SCALE_FAMILY = {
    "大特写": "特写",
    "特写": "特写",
    "近景": "近景",
    "中近景": "近景",
    "中景": "中景",
    "大远景": "全/远景",
    "远景": "全/远景",
    "大全景": "全/远景",
    "小全景": "全/远景",
    "全景": "全/远景",
}
REF_TAG_RE = re.compile(r"@(图片|视频|音频)(\d+)")
CUT_KEYWORD_RE = re.compile(r"随后切至|(?<!不)(?<!勿)(?<!无)(?<!禁止)切镜|紧接着切|反打切至|镜头\s*[2-9]")
FORBIDDEN_AUTO_RE = re.compile(
    r"(atlascloud|api_key|dreamina-canvas\s+node\s+create\s+video|自动提交即梦|自动点击生成)",
    re.IGNORECASE,
)

OPTICAL_POLLUTION_TERMS = (
    ("85mm", "改用「平视中近景，前景肩轮廓与手绘背景柔和虚化」"),
    ("50mm", "改用「平视中景手绘构图」"),
    ("35mm", "改用「中全景手绘透视构图」"),
    ("24mm", "改用「全景强烈透视汇聚构图」"),
    ("f/1.4", "删除光圈参数，改用「手绘背景柔和淡化」"),
    ("f/1.8", "删除光圈参数，改用「手绘背景柔和淡化」"),
    ("bokeh", "改用「手绘水彩背景柔和虚化」"),
    ("shallow dof", "改用「主体线条清晰、手绘背景柔和淡化」"),
    ("浅景深", "改用「主体清晰勾线、手绘水彩背景柔和虚化」"),
    ("景深", "改用「手绘前后景层次与背景柔化」"),
    ("广角畸变", "改用「强烈手绘走廊透视汇聚」"),
    ("dolly in", "改用「画面沿赛璐珞图层中心缓慢平顺推进」"),
    ("dolly out", "改用「画面沿赛璐珞图层缓慢平顺后拉」"),
    ("handheld shake", "删除写实手持抖动词"),
    ("lens breathing", "删除光学呼吸效应词"),
    ("光线追踪", "改用「赛璐珞高光描边与干净平涂阴影」"),
    ("电影感", "删除空泛 Slop 词，改用具体手绘赛璐珞质感与光型"),
    ("大师级", "删除空泛 Slop 词"),
    ("8K", "删除写实分辨率 Slop 词"),
    ("4K", "删除写实分辨率 Slop 词"),
    ("超清", "删除空泛 Slop 词"),
    ("高清画质", "删除空泛 Slop 词"),
    ("高级感", "删除空泛 Slop 词"),
)

MENTAL_STATE_WORDS = (
    "内心涌起",
    "表情复杂",
    "五味杂陈",
    "心里一惊",
    "感到羞愧",
    "心中一震",
    "内心愧疚",
    "强忍着情绪",
    "意识到",
)

CAMERA_2D_REPLACEMENTS: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"\b85\s*mm\b", re.IGNORECASE), "中近景平视压缩透视"),
    (re.compile(r"\b(?:24|28)\s*mm\b", re.IGNORECASE), "全景明显透视汇聚"),
    (re.compile(r"\bf/\d+(?:\.\d+)?\b", re.IGNORECASE), ""),
    (re.compile(r"浅景深"), "手绘背景柔和淡化"),
    (re.compile(r"\b(?:shallow\s+dof|bokeh)\b", re.IGNORECASE), "手绘背景柔和虚化"),
    (re.compile(r"\bdolly\s+in\b", re.IGNORECASE), "画面沿赛璐珞图层缓慢平顺推进"),
    (re.compile(r"\bdolly\s+out\b", re.IGNORECASE), "画面沿赛璐珞图层缓慢平顺后拉"),
    (re.compile(r"\bhandheld(?:\s+shake)?\b", re.IGNORECASE), "平稳画面"),
)


def translate_2d_camera_terms(text: str) -> str:
    """Translate live-action camera/lens terms into Japanese 2D cel-animation grammar."""
    result = text
    for pattern, replacement in CAMERA_2D_REPLACEMENTS:
        result = pattern.sub(replacement, result)
    return re.sub(r"[，,]{2,}", "，", result).strip()


def _issue(code: str, message: str) -> dict[str, str]:
    return {"code": code, "message": message}


def lint_seedance_prompt(
    *,
    prompt_zh: str,
    target_model: str,
    duration_sec: float,
    shot_mode: str = "single_shot",
    gen_mode: str = "i2v",
    references: list[dict[str, Any]] | None = None,
    allow_bgm: bool = False,
    allow_subtitles: bool = False,
    execution_mode: str = EXECUTION_MODE,
    spatial_anchors: list[str] | None = None,
    resolution: str | None = None,
) -> dict[str, Any]:
    """Run deterministic offline checks for a compiled Japanese 2D anime Seedance prompt."""
    errors: list[dict[str, str]] = []
    warnings: list[dict[str, str]] = []

    if execution_mode != EXECUTION_MODE:
        errors.append(_issue("security.hitl", "仅允许 human_in_the_loop_only 模式，禁止任何自动提交或外部 API 调用。"))

    if target_model not in MODEL_PROFILES:
        errors.append(_issue("model.unknown", f"不支持的目标型号：{target_model}"))
        return {
            "status": "error",
            "target_model": target_model,
            "char_count": len(re.sub(r"\s+", "", prompt_zh or "")),
            "errors": errors,
            "warnings": warnings,
        }

    profile = MODEL_PROFILES[target_model]
    text = (prompt_zh or "").strip()
    char_count = len(re.sub(r"\s+", "", text))
    limit_note = "（项目约定，平台本身允许更多）" if profile.get("ref_limit_source") == "project" else ""

    if resolution is not None and resolution not in profile["supported_resolutions"]:
        supported = "、".join(profile["supported_resolutions"])
        errors.append(
            _issue("model.resolution", f"{profile['label']} 不支持 {resolution}，可选分辨率为 {supported}。")
        )

    if not text:
        errors.append(_issue("prompt.empty", "中文提示词不能为空。"))
        return {
            "status": "error",
            "target_model": target_model,
            "char_count": 0,
            "errors": errors,
            "warnings": warnings,
        }

    if FORBIDDEN_AUTO_RE.search(text):
        errors.append(_issue("security.hitl", "提示词包含禁止的外部 API / 自动生成指令词。"))

    # 1. Duration check
    if duration_sec < profile["min_duration_sec"]:
        errors.append(
            _issue("model.duration", f"{profile['label']} 时长 {duration_sec:g}s 低于最小基线 {profile['min_duration_sec']:g}s。")
        )
    elif duration_sec > profile["max_duration_sec"]:
        errors.append(
            _issue(
                "model.duration",
                f"{profile['label']} 时长 {duration_sec:g}s 超过上限 {profile['max_duration_sec']:g}s，请拆条或升级模型。",
            )
        )
    elif duration_sec > profile["warn_duration_sec"]:
        warnings.append(
            _issue(
                "model.duration",
                f"{profile['label']} 动画稳定推荐 ≤{profile['warn_duration_sec']:g}s（当前 {duration_sec:g}s），超时长易漂移。",
            )
        )

    # 2. Shot mode & timeline checks
    segs = [(float(m.group(1)), float(m.group(2))) for m in SEG_RE.finditer(text)]
    if not profile["allow_multishot"]:
        if shot_mode == "multi_beat" or len(segs) > 1 or CUT_KEYWORD_RE.search(text):
            errors.append(
                _issue(
                    "model.multishot_unsupported",
                    f"{profile['label']} 仅限单镜头（single_shot），禁止镜内切镜；多镜请改用 Seedance 2.0 Fast 或 2.5 Flash。",
                )
            )
    elif shot_mode == "multi_beat":
        if not segs:
            errors.append(_issue("timeline.missing", "multi_beat 模式未识别到时间段（如 0-4s 或 0.0–4.5s）。"))
        else:
            if abs(segs[0][0]) > 0.05:
                errors.append(_issue("timeline.start", f"时间轴必须从 0 开始（当前首段起点 {segs[0][0]:g}s）。"))
            for idx, (start, end) in enumerate(segs, 1):
                if end <= start:
                    errors.append(_issue("timeline.invalid", f"第 {idx} 段 {start:g}-{end:g}s 结束时间必须大于开始时间。"))
            for idx in range(1, len(segs)):
                prev_end, cur_start = segs[idx - 1][1], segs[idx][0]
                if cur_start > prev_end + 0.05:
                    errors.append(_issue("timeline.gap", f"第 {idx} 段结束 {prev_end:g}s 与第 {idx + 1} 段开始 {cur_start:g}s 存在断档。"))
                elif cur_start < prev_end - 0.05:
                    errors.append(_issue("timeline.overlap", f"第 {idx + 1} 段开始 {cur_start:g}s 与第 {idx} 段结束 {prev_end:g}s 重叠。"))
            if abs(segs[-1][1] - duration_sec) > 0.05:
                errors.append(
                    _issue("timeline.duration", f"末段结束 {segs[-1][1]:g}s 与目标总时长 {duration_sec:g}s 不一致。")
                )
            if len(segs) > profile["max_shots"]:
                warnings.append(
                    _issue("pacing.shot_count", f"{profile['label']} 含 {len(segs)} 镜，超过稳定建议值 {profile['max_shots']} 镜。")
                )

            durs = [round(end - start, 2) for start, end in segs]
            if len(durs) >= 2:
                avg = sum(durs) / len(durs)
                if avg < 2.2:
                    warnings.append(_issue("pacing.avg", f"平均镜长 {avg:.1f}s < 2.2s，切分过碎，建议合并为动作链。"))
                run = 1
                for i in range(1, len(durs)):
                    run = run + 1 if abs(durs[i] - durs[i - 1]) < 0.05 else 1
                    if run >= 4:
                        warnings.append(_issue("pacing.monotony", "连续 4 镜时长相同，缺乏节奏变奏。"))
                        break

            # Shot scale variation
            matches = list(SEG_RE.finditer(text))
            families: list[str | None] = []
            for idx, match in enumerate(matches):
                span_end = matches[idx + 1].start() if idx + 1 < len(matches) else len(text)
                span = text[match.end():span_end]
                sm = SCALE_RE.search(span[:50])
                families.append(SCALE_FAMILY.get(sm.group(0)) if sm else None)
            scale_run = 1
            for i in range(1, len(families)):
                if families[i] is not None and families[i] == families[i - 1]:
                    scale_run += 1
                    if scale_run >= 3:
                        warnings.append(_issue("pacing.scale", f"第 {i - 1}–{i + 1} 镜连续同为「{families[i]}」，建议穿插景别变奏。"))
                        break
                else:
                    scale_run = 1

    # 3. Dialogue speed & line length check
    dialogue_matches = list(QUOTE_RE.finditer(text))
    if dialogue_matches:
        if target_model == "seedance-2.0-mini" and len(dialogue_matches) > 1:
            warnings.append(_issue("dialogue.mini_count", "Seedance 2.0 Mini 建议单镜最多 1 句短台词。"))
        if segs and shot_mode == "multi_beat":
            matches = list(SEG_RE.finditer(text))
            for idx, match in enumerate(matches):
                span_end = matches[idx + 1].start() if idx + 1 < len(matches) else len(text)
                span = text[match.end():span_end]
                dur = max(0.5, segs[idx][1] - segs[idx][0])
                seg_chars = 0
                for qm in QUOTE_RE.finditer(span):
                    line = qm.group(1) or qm.group(2) or ""
                    n_chars = len(CJK_RE.findall(line))
                    seg_chars += n_chars
                    if n_chars > profile["max_dialogue_line_chars"]:
                        errors.append(
                            _issue(
                                "dialogue.line",
                                f"第 {idx + 1} 镜单句台词「{line[:12]}」共 {n_chars} 字，超过上限 {profile['max_dialogue_line_chars']} 字。",
                            )
                        )
                if seg_chars > dur * 5.5:
                    errors.append(
                        _issue("dialogue.speed", f"第 {idx + 1} 镜台词共 {seg_chars} 字，超 {dur:g}s × 5.5 字/秒红线，易赶词崩口型。")
                    )
                elif seg_chars > dur * 4.5:
                    warnings.append(
                        _issue("dialogue.speed", f"第 {idx + 1} 镜台词共 {seg_chars} 字，略超推荐语速 {dur:g}s × 4.5 字/秒。")
                    )
        else:
            total_chars = 0
            for qm in dialogue_matches:
                line = qm.group(1) or qm.group(2) or ""
                n_chars = len(CJK_RE.findall(line))
                total_chars += n_chars
                if n_chars > profile["max_dialogue_line_chars"]:
                    errors.append(
                        _issue(
                            "dialogue.line",
                            f"单句台词「{line[:12]}」共 {n_chars} 字，超过 {profile['label']} 上限 {profile['max_dialogue_line_chars']} 字。",
                        )
                    )
            if total_chars > max(1.0, duration_sec) * 5.5:
                errors.append(
                    _issue("dialogue.speed", f"总台词 {total_chars} 字超过 {duration_sec:g}s × 5.5 字/秒硬上限。")
                )
            elif total_chars > max(1.0, duration_sec) * 4.5:
                warnings.append(
                    _issue("dialogue.speed", f"总台词 {total_chars} 字略超推荐语速 {duration_sec:g}s × 4.5 字/秒（请确保留出呼吸停顿）。")
                )

    # 4. Reference counts & slot alignment
    prompt_slots: dict[str, set[int]] = {"image": set(), "video": set(), "audio": set()}
    kind_map = {"图片": "image", "视频": "video", "音频": "audio"}
    for match in REF_TAG_RE.finditer(text):
        prompt_slots[kind_map[match.group(1)]].add(int(match.group(2)))

    if references is not None:
        declared_counts = {"image": 0, "video": 0, "audio": 0}
        declared_slots: set[str] = set()
        for ref in references:
            mtype = ref.get("media_type", "image")
            if mtype in declared_counts:
                declared_counts[mtype] += 1
            slot = ref.get("slot")
            if slot:
                declared_slots.add(slot)

        if declared_counts["image"] > profile["max_image_refs"]:
            errors.append(
                _issue("model.ref_count", f"{profile['label']} 图片参考 {declared_counts['image']} 张超过上限 {profile['max_image_refs']} 张{limit_note}。")
            )
        elif declared_counts["image"] > profile["recommended_image_refs"]:
            warnings.append(
                _issue(
                    "model.ref_count",
                    f"{profile['label']} 图片参考 {declared_counts['image']} 张超过稳定推荐值 {profile['recommended_image_refs']} 张。",
                )
            )
        if declared_counts["video"] > profile["max_video_refs"]:
            errors.append(
                _issue("model.ref_count", f"{profile['label']} 视频参考 {declared_counts['video']} 个超过上限 {profile['max_video_refs']} 个{limit_note}。")
            )
        if declared_counts["audio"] > profile["max_audio_refs"]:
            errors.append(
                _issue("model.ref_count", f"{profile['label']} 音频参考 {declared_counts['audio']} 个超过上限 {profile['max_audio_refs']} 个{limit_note}。")
            )
        total_refs = sum(declared_counts.values())
        if total_refs > profile["max_total_refs"]:
            errors.append(
                _issue("model.ref_count", f"{profile['label']} 参考素材总数 {total_refs} 超过上限 {profile['max_total_refs']}{limit_note}。")
            )
        if (
            profile["family"] == "2.0"
            and declared_counts["audio"] > 0
            and declared_counts["image"] == 0
            and declared_counts["video"] == 0
        ):
            errors.append(
                _issue("model.audio_only", f"{profile['label']} 不支持只用音频参考，需要同时提供图片或视频参考。")
            )

        # Check every prompt @tag maps to a declared slot
        for mtype, indices in prompt_slots.items():
            prefix = SLOT_PREFIX[mtype]
            for idx in sorted(indices):
                tag = f"{prefix}{idx}"
                if idx < 1 or idx > declared_counts[mtype] or (declared_slots and tag not in declared_slots):
                    errors.append(
                        _issue("ref.slot_alignment", f"提示词引用了 {tag}，但参考清单中不存在对应槽位（已声明 {declared_counts[mtype]} 个）。")
                    )

        # Check declared slots are referenced in prompt
        for mtype in ("image", "video", "audio"):
            prefix = SLOT_PREFIX[mtype]
            for idx in range(1, declared_counts[mtype] + 1):
                if idx not in prompt_slots[mtype]:
                    warnings.append(
                        _issue("ref.unused_slot", f"参考清单中的 {prefix}{idx} 未在提示词正文中引用，请确认是否多余。")
                    )

        if gen_mode == "flf2v" and declared_counts["image"] < 2:
            errors.append(_issue("ref.flf_missing", "首尾帧模式（flf2v）至少需要 2 张图片参考（首帧 @图片1 与尾帧 @图片2）。"))
        if gen_mode == "i2v" and declared_counts["image"] < 1:
            errors.append(_issue("ref.i2v_missing", "首帧图生视频模式（i2v）至少需要 1 张图片参考（@图片1）。"))
    else:
        for mtype, limit_key in (("image", "max_image_refs"), ("video", "max_video_refs"), ("audio", "max_audio_refs")):
            if len(prompt_slots[mtype]) > profile[limit_key]:
                errors.append(
                    _issue("model.ref_count", f"{profile['label']} 提示词中引用了 {len(prompt_slots[mtype])} 个 {mtype} 槽位，超过上限 {profile[limit_key]}{limit_note}。")
                )

    has_any_ref = any(prompt_slots.values()) or bool(references)
    if profile["requires_asset_declaration"] and has_any_ref:
        if "【素材声明】" not in text:
            warnings.append(_issue("ref.authority", "Seedance 2.5 Flash 引用素材时建议包含【素材声明】区块（写明职责与禁止迁移项）。"))
        elif not re.search(r"不参考|不引入|禁止迁移|不复制|不迁移", text):
            warnings.append(_issue("ref.authority", "【素材声明】建议显式写出每个参考素材的禁止迁移项（do_not_inherit）。"))

    # 5. 2D Anime medium purity & anti-slop
    lower_text = text.lower()
    for term, fix_hint in OPTICAL_POLLUTION_TERMS:
        if term.lower() in lower_text:
            warnings.append(_issue("anime.medium_purity", f"出现写实摄影或 Slop 词「{term}」，易诱发 3D/写实漂移：{fix_hint}"))
    for word in MENTAL_STATE_WORDS:
        if word in text:
            warnings.append(_issue("anime.mental_word", f"出现不可见心理直述词「{word}」，请替换为具体五官/视线/肢体可见动作。"))
    if not re.search(r"二维|赛璐珞|手绘|动画|番剧", text):
        warnings.append(_issue("anime.medium_lock", "未检测到明确的日式二维/手绘赛璐珞媒介锁，首句建议锁定画风媒介。"))

    # 6. Audio & subtitle constants
    if not allow_bgm and not re.search(r"不要?生成任何背景音乐|无背景音乐|不要背景音乐", text):
        errors.append(_issue("audio.constant", f"缺少默认无配乐常量（需包含「{DEFAULT_AUDIO_LOCK_BGM}」或开启 allow_bgm）。"))
    if not allow_subtitles and not re.search(r"不要?生成任何(?:画面)?字幕|无(?:画面)?字幕|不要字幕", text):
        errors.append(_issue("audio.constant", f"缺少默认无字幕常量（需包含「{DEFAULT_AUDIO_LOCK_SUB}」或开启 allow_subtitles）。"))

    # 7. Spatial anchor preservation (when provided)
    for anchor in spatial_anchors or []:
        anchor_text = anchor.strip()
        if anchor_text and anchor_text not in text:
            warnings.append(_issue("spatial.anchor", f"未在编译后提示词中检测到导演空间锚点「{anchor_text}」。"))

    # 8. Length budget
    if char_count > profile["char_max"]:
        errors.append(
            _issue("length.budget", f"去空白字数 {char_count} 超过 {profile['label']} 上限 {profile['char_max']} 字，请按 P7→P6 优先级压缩。")
        )
    elif char_count > profile["char_warn"]:
        warnings.append(
            _issue("length.budget", f"去空白字数 {char_count} 超过 {profile['label']} 建议值 {profile['char_warn']} 字。")
        )

    status = "error" if errors else ("warn" if warnings else "pass")
    return {
        "status": status,
        "target_model": target_model,
        "char_count": char_count,
        "errors": errors,
        "warnings": warnings,
    }


def compile_seedance_prompt(shot_ir: dict[str, Any]) -> dict[str, Any]:
    """Single-Writer Compiler: Shot IR -> model-adapted Chinese Jimeng Web prompt + lint report."""
    target = shot_ir.get("target_profile") or {}
    narrative = shot_ir.get("narrative") or {}
    spatial = shot_ir.get("spatial_lock") or {}
    acting = shot_ir.get("acting_spec") or {}
    assets = shot_ir.get("asset_locks") or {}

    model = target.get("target_model", "seedance-2.0-fast")
    if model not in MODEL_PROFILES:
        raise DomainError(422, f"不支持的 Seedance 目标型号：{model}", "seedance_invalid_model")
    profile = MODEL_PROFILES[model]

    gen_mode = target.get("gen_mode", "i2v")
    shot_mode = narrative.get("mode", "single_shot")
    duration_sec = float(narrative.get("duration_sec", 5))
    resolution = target.get("resolution", profile["default_resolution"])
    aspect_ratio = target.get("aspect_ratio", "16:9")
    allow_bgm = bool(target.get("allow_bgm", False))
    allow_subtitles = bool(target.get("allow_subtitles", False))

    raw_refs = list(assets.get("references") or [])
    counters = {"image": 0, "video": 0, "audio": 0}
    normalized_refs: list[dict[str, Any]] = []
    for ref in raw_refs:
        mtype = ref.get("media_type", "image")
        counters[mtype] += 1
        slot = f"{SLOT_PREFIX[mtype]}{counters[mtype]}"
        normalized_refs.append({
            "slot": slot,
            "media_type": mtype,
            "version_id": ref.get("version_id", ""),
            "title": ref.get("title", slot),
            "role": ref.get("role", "first_frame" if counters["image"] == 1 else "character_identity"),
            "preserve": list(ref.get("preserve") or []),
            "do_not_inherit": list(ref.get("do_not_inherit") or []),
            "effective_range": ref.get("effective_range", "全片"),
        })

    # Apply 2D photography translation to spatial fields
    screen_lr = translate_2d_camera_terms(spatial.get("screen_left_right", ""))
    bg_wall = translate_2d_camera_terms(spatial.get("background_wall", ""))
    forbid_bg = translate_2d_camera_terms(spatial.get("forbidden_background", ""))
    light_type = translate_2d_camera_terms(spatial.get("light_type", ""))
    cam_move = translate_2d_camera_terms(spatial.get("camera_move", "固定机位"))
    eyeline = translate_2d_camera_terms(spatial.get("eyeline_axis", ""))

    sound_sfx = target.get("sfx_notes", "").strip()
    audio_parts = ["仅生成自然环境音、动作音效与角色对白"]
    if not allow_bgm:
        audio_parts.append(DEFAULT_AUDIO_LOCK_BGM)
    if not allow_subtitles:
        audio_parts.append(f"{DEFAULT_AUDIO_LOCK_SUB}或文字")
    audio_line = "，".join(audio_parts) + "。" + (sound_sfx if sound_sfx else "")

    beats = list(narrative.get("beats") or [])
    dialogues = list(narrative.get("dialogue") or [])
    pre_state = acting.get("pre_state", "").strip()
    action_chain = acting.get("action_chain", "").strip()
    listener = acting.get("active_listener", "").strip()
    cadence = acting.get("sakuga_cadence", "").strip()

    lines: list[str] = []
    if model == "seedance-2.5-flash":
        lines.append("【风格与画质】手绘日式二维赛璐珞动画，清晰纤细的深色手绘线条，干净的两层赛璐珞平涂明暗，柔和的手绘水彩背景。")
        lines.append(f"【时间】{spatial.get('time_of_day', '午后自然光')}　【场景】{bg_wall or spatial.get('room_coords', '室内场景')}，{screen_lr}。")
        if normalized_refs:
            lines.append("【素材声明】")
            for ref in normalized_refs:
                preserve_txt = "、".join(ref["preserve"]) if ref["preserve"] else ref["title"]
                forbid_txt = "、".join(ref["do_not_inherit"]) if ref["do_not_inherit"] else "无关背景与错位动作"
                lines.append(f"{ref['slot']} 锁定{preserve_txt}，{ref['effective_range']}生效；不参考{forbid_txt}。")
        if beats:
            for idx, beat in enumerate(beats, 1):
                scale = beat.get("scale", "中近景")
                start = float(beat.get("start", 0.0))
                end = float(beat.get("end", duration_sec))
                summary = translate_2d_camera_terms(beat.get("summary", action_chain))
                beat_move = translate_2d_camera_terms(beat.get("camera_move", cam_move))
                parts = [p for p in (f"{scale}、{beat_move}", pre_state if idx == 1 else "", summary, listener if idx == 1 else "", cadence if idx == len(beats) else "", eyeline if idx == 1 else "") if p]
                lines.append(f"镜头{idx} ｜ {start:.1f}–{end:.1f}s ｜ " + "。".join(parts) + "。")
                for dl in beat.get("dialogue", []):
                    lines.append(f"　　{dl.get('speaker', '角色')}（{dl.get('tone', '自然轻缓')}）：「{dl.get('text', '')}」")
        else:
            parts = [p for p in (f"中近景、{cam_move}", pre_state, action_chain, listener, cadence, eyeline) if p]
            lines.append(f"镜头1 ｜ 0.0–{duration_sec:.1f}s ｜ " + "。".join(parts) + "。")
            for dl in dialogues:
                lines.append(f"　　{dl.get('speaker', '角色')}（{dl.get('tone', '自然轻缓')}）：「{dl.get('text', '')}」")
        if light_type:
            lines.append(f"【光影】{light_type}。")
        lines.append(f"【声音】{audio_line}")
        forbid_clause = f"；不出现{forbid_bg}" if forbid_bg else ""
        lines.append(f"【限制】保持角色五官、发型、饰物侧别与服装一致；保持二维手绘赛璐珞风格不转3D写实{forbid_clause}；无多指变形，无画面文字与字幕。")

    elif model == "seedance-2.0-fast":
        lines.append("【风格与画质】手绘日式二维赛璐珞动画，清晰纤细手绘线条，干净两层赛璐珞平涂与手绘水彩背景。")
        lines.append(f"【场景与空间】{light_type or '自然柔光'}，{screen_lr}，背景为{bg_wall or '固定场景墙'}" + (f"，不出现{forbid_bg}" if forbid_bg else "") + "。")
        if normalized_refs:
            ref_items = []
            for ref in normalized_refs:
                preserve_txt = "、".join(ref["preserve"]) if ref["preserve"] else ref["title"]
                forbid_txt = f"（不迁移{'、'.join(ref['do_not_inherit'])}）" if ref["do_not_inherit"] else ""
                ref_items.append(f"{ref['slot']} 负责{preserve_txt}{forbid_txt}")
            lines.append("【参考】" + "，".join(ref_items) + "。")
        if beats and shot_mode == "multi_beat":
            for idx, beat in enumerate(beats, 1):
                prefix = "" if idx == 1 else "随后切至 "
                start = float(beat.get("start", 0.0))
                end = float(beat.get("end", duration_sec))
                scale = beat.get("scale", "中近景")
                beat_move = translate_2d_camera_terms(beat.get("camera_move", cam_move))
                summary = translate_2d_camera_terms(beat.get("summary", action_chain))
                lines.append(f"{prefix}{start:g}-{end:g}s 镜头{idx}：【{scale}·{beat_move}】{summary}。")
                for dl in beat.get("dialogue", []):
                    lines.append(f"　　{dl.get('speaker', '角色')}（{dl.get('tone', '自然')}）：「{dl.get('text', '')}」")
        else:
            parts = [p for p in (pre_state, action_chain, listener, cadence, eyeline) if p]
            lines.append(f"0-{duration_sec:g}s 镜头1：【中近景·{cam_move}】" + "。".join(parts) + "。")
            for dl in dialogues:
                lines.append(f"　　{dl.get('speaker', '角色')}（{dl.get('tone', '自然')}）：「{dl.get('text', '')}」")
        lines.append(f"【声音】{audio_line}")
        lines.append("【限制】保持人物脸型、发色、饰物侧别与服装稳定；保持手绘赛璐珞风格不转3D写实；无多指变形，无文字字幕。")

    else:  # seedance-2.0-mini
        lines.append("【风格与画质】手绘日式二维赛璐珞动画，清晰线条与干净平涂明暗，手绘水彩背景。")
        if normalized_refs:
            first_ref = normalized_refs[0]["slot"]
            extra = f"，平滑过渡至{normalized_refs[1]['slot']}" if gen_mode == "flf2v" and len(normalized_refs) > 1 else ""
            lines.append(f"【参考】以{first_ref}为首帧{extra}，保持构图、背景墙与人物造型稳定。")
        core_parts = [p for p in (f"{cam_move}，{screen_lr}" if screen_lr else cam_move, pre_state, action_chain) if p]
        lines.append(f"【画面与动作】0-{duration_sec:g}s：" + "，".join(core_parts) + "，结尾自然停顿半秒，发梢轻落。")
        if dialogues:
            dl = dialogues[0]
            lines.append(f"　　{dl.get('speaker', '角色')}（{dl.get('tone', '轻缓')}）：「{dl.get('text', '')}」")
        lines.append(f"【声音】{audio_line}")
        forbid_clause = f"，不出现{forbid_bg}" if forbid_bg else ""
        lines.append(f"【限制】单镜头不切镜；保持人物造型与赛璐珞画风稳定，不转3D写实{forbid_clause}，无画面字幕。")

    prompt_zh = "\n".join(lines)
    lint = lint_seedance_prompt(
        prompt_zh=prompt_zh,
        target_model=model,
        duration_sec=duration_sec,
        shot_mode=shot_mode,
        gen_mode=gen_mode,
        references=normalized_refs,
        allow_bgm=allow_bgm,
        allow_subtitles=allow_subtitles,
        resolution=resolution,
    )
    return {
        "schema_version": 1,
        "execution_mode": EXECUTION_MODE,
        "target_model": model,
        "gen_mode": gen_mode,
        "shot_mode": shot_mode,
        "duration_sec": duration_sec,
        "resolution": resolution,
        "aspect_ratio": aspect_ratio,
        "prompt_zh": prompt_zh,
        "references": normalized_refs,
        "continuity": {
            "prev_node_id": assets.get("prev_node_id") or "",
            "prev_observed_end_state": assets.get("prev_observed_end_state") or "",
            "expected_end_state": assets.get("expected_end_state") or "",
        },
        "allow_bgm": allow_bgm,
        "allow_subtitles": allow_subtitles,
        "lint_summary": lint,
        "acceptance_criteria": list(target.get("acceptance_criteria") or []),
        "result_version_id": None,
        "review_verdict": "pending",
        "attribution_layer": "",
        "review_notes": "",
    }


def default_seedance_package(target_model: str = "seedance-2.0-fast") -> dict[str, Any]:
    """Return a clean, valid initial HITL delivery package for a new canvas card."""
    profile = MODEL_PROFILES.get(target_model, MODEL_PROFILES["seedance-2.0-fast"])
    return {
        "schema_version": 1,
        "execution_mode": EXECUTION_MODE,
        "target_model": target_model if target_model in MODEL_PROFILES else "seedance-2.0-fast",
        "gen_mode": "i2v",
        "shot_mode": "single_shot",
        "duration_sec": 5,
        "resolution": profile["default_resolution"],
        "aspect_ratio": "16:9",
        "prompt_zh": "",
        "references": [],
        "continuity": {
            "prev_node_id": "",
            "prev_observed_end_state": "",
            "expected_end_state": "",
        },
        "allow_bgm": False,
        "allow_subtitles": False,
        "acceptance_criteria": [
            {"id": "SP", "category": "spatial", "text": "空间按导演技能验收规程 S1–S12 逐项通过；审看备注写规程编号（如“规程 S3”）", "checked": False},
            {"id": "A1", "category": "anime", "text": "全程保持手绘赛璐珞二维画风，无3D写实漂移、无多余BGM与字幕", "checked": False},
            {"id": "C1", "category": "continuity", "text": "首尾姿态与角色发型/饰物/服装保持连续，无跳边或融化", "checked": False},
        ],
        "result_version_id": None,
        "review_verdict": "pending",
        "attribution_layer": "",
        "review_notes": "",
    }


def normalize_seedance_package(value: Any) -> dict[str, Any]:
    """Validate and normalize a canvas `seedance_prompt` node payload."""
    if not isinstance(value, dict):
        raise DomainError(422, "即梦提示词交付卡数据格式无效。", "seedance_package_invalid")
    execution_mode = value.get("execution_mode", EXECUTION_MODE)
    if execution_mode != EXECUTION_MODE:
        raise DomainError(422, "即梦提示词交付卡仅支持人工复制闭环（human_in_the_loop_only），禁止自动生成。", "seedance_hitl_required")
    target_model = value.get("target_model", "seedance-2.0-fast")
    if target_model not in MODEL_PROFILES:
        raise DomainError(422, "目标 Seedance 模型无效。", "seedance_invalid_model")
    gen_mode = value.get("gen_mode", "i2v")
    if gen_mode not in GEN_MODES:
        raise DomainError(422, "生成模式无效。", "seedance_invalid_mode")
    shot_mode = value.get("shot_mode", "single_shot")
    if shot_mode not in SHOT_MODES:
        raise DomainError(422, "分镜模式无效。", "seedance_invalid_shot_mode")
    duration_sec = value.get("duration_sec", 5)
    if not isinstance(duration_sec, (int, float)) or isinstance(duration_sec, bool) or not (1 <= float(duration_sec) <= 180):
        raise DomainError(422, "视频时长须在 1 至 180 秒之间。", "seedance_invalid_duration")
    resolution = value.get("resolution", MODEL_PROFILES[target_model]["default_resolution"])
    if resolution not in RESOLUTIONS:
        raise DomainError(422, "视频分辨率无效。", "seedance_invalid_resolution")
    aspect_ratio = value.get("aspect_ratio", "16:9")
    if aspect_ratio not in ASPECT_RATIOS:
        raise DomainError(422, "视频画幅比例无效。", "seedance_invalid_ratio")
    prompt_zh = value.get("prompt_zh", "")
    if not isinstance(prompt_zh, str) or len(prompt_zh) > 32000:
        raise DomainError(422, "中文提示词须为不超过 32000 字符的文本。", "seedance_invalid_prompt")

    raw_refs = value.get("references", [])
    if not isinstance(raw_refs, list) or len(raw_refs) > 40:
        raise DomainError(422, "参考素材列表格式无效。", "seedance_invalid_references")
    references: list[dict[str, Any]] = []
    counters = {"image": 0, "video": 0, "audio": 0}
    for item in raw_refs:
        if not isinstance(item, dict):
            raise DomainError(422, "参考素材条目格式无效。", "seedance_invalid_references")
        media_type = item.get("media_type", "image")
        if media_type not in MEDIA_TYPES:
            raise DomainError(422, "参考素材媒体类型无效。", "seedance_invalid_references")
        counters[media_type] += 1
        version_id = item.get("version_id")
        if version_id is not None and (not isinstance(version_id, str) or len(version_id) > 200):
            raise DomainError(422, "参考素材版本标识无效。", "seedance_invalid_references")
        role = item.get("role", "first_frame" if media_type == "image" and counters["image"] == 1 else "character_identity")
        if role not in REF_ROLES:
            raise DomainError(422, "参考素材职责无效。", "seedance_invalid_references")
        title = item.get("title", "")
        if not isinstance(title, str) or len(title) > 250:
            raise DomainError(422, "参考素材名称无效。", "seedance_invalid_references")
        preserve = item.get("preserve", [])
        do_not_inherit = item.get("do_not_inherit", [])
        if (
            not isinstance(preserve, list)
            or not isinstance(do_not_inherit, list)
            or any(not isinstance(x, str) or len(x) > 200 for x in preserve)
            or any(not isinstance(x, str) or len(x) > 200 for x in do_not_inherit)
        ):
            raise DomainError(422, "参考素材保留或禁止迁移项格式无效。", "seedance_invalid_references")
        effective_range = item.get("effective_range", "全片")
        if not isinstance(effective_range, str) or len(effective_range) > 80:
            raise DomainError(422, "参考素材生效时段无效。", "seedance_invalid_references")
        references.append({
            "slot": f"{SLOT_PREFIX[media_type]}{counters[media_type]}",
            "media_type": media_type,
            "version_id": version_id or "",
            "title": title,
            "role": role,
            "preserve": preserve,
            "do_not_inherit": do_not_inherit,
            "effective_range": effective_range,
        })

    raw_continuity = value.get("continuity") or {}
    if not isinstance(raw_continuity, dict):
        raise DomainError(422, "连续性记录格式无效。", "seedance_invalid_continuity")
    continuity = {}
    for key in ("prev_node_id", "prev_observed_end_state", "expected_end_state"):
        field = raw_continuity.get(key, "")
        if field is None:
            field = ""
        if not isinstance(field, str) or len(field) > 4000:
            raise DomainError(422, "连续性记录字段无效。", "seedance_invalid_continuity")
        continuity[key] = field

    raw_criteria = value.get("acceptance_criteria", [])
    if not isinstance(raw_criteria, list) or len(raw_criteria) > 50:
        raise DomainError(422, "验收标准列表格式无效。", "seedance_invalid_criteria")
    criteria: list[dict[str, Any]] = []
    for idx, item in enumerate(raw_criteria, 1):
        if not isinstance(item, dict):
            raise DomainError(422, "验收标准条目格式无效。", "seedance_invalid_criteria")
        cid = item.get("id", f"Q{idx}")
        cat = item.get("category", "spatial")
        ctext = item.get("text", "")
        checked = bool(item.get("checked", False))
        if (
            not isinstance(cid, str)
            or not cid
            or len(cid) > 40
            or cat not in CRITERION_CATEGORIES
            or not isinstance(ctext, str)
            or len(ctext) > 500
        ):
            raise DomainError(422, "验收标准条目字段无效。", "seedance_invalid_criteria")
        criteria.append({"id": cid, "category": cat, "text": ctext, "checked": checked})

    result_version_id = value.get("result_version_id")
    if result_version_id is not None and (not isinstance(result_version_id, str) or len(result_version_id) > 200):
        raise DomainError(422, "回导视频版本标识无效。", "seedance_invalid_result")

    review_verdict = value.get("review_verdict", "pending")
    if review_verdict not in REVIEW_VERDICTS:
        raise DomainError(422, "验收裁定无效。", "seedance_invalid_verdict")

    attribution_layer = value.get("attribution_layer", "")
    if attribution_layer not in ATTRIBUTION_LAYERS:
        raise DomainError(422, "失败归因层级无效。", "seedance_invalid_attribution")

    review_notes = value.get("review_notes", "")
    if not isinstance(review_notes, str) or len(review_notes) > 8000:
        raise DomainError(422, "审片备注格式无效。", "seedance_invalid_notes")

    return {
        "schema_version": 1,
        "execution_mode": EXECUTION_MODE,
        "target_model": target_model,
        "gen_mode": gen_mode,
        "shot_mode": shot_mode,
        "duration_sec": float(duration_sec) if float(duration_sec) % 1 else int(duration_sec),
        "resolution": resolution,
        "aspect_ratio": aspect_ratio,
        "prompt_zh": prompt_zh,
        "references": references,
        "continuity": continuity,
        "allow_bgm": bool(value.get("allow_bgm", False)),
        "allow_subtitles": bool(value.get("allow_subtitles", False)),
        "acceptance_criteria": criteria,
        "result_version_id": result_version_id or None,
        "review_verdict": review_verdict,
        "attribution_layer": attribution_layer,
        "review_notes": review_notes,
    }
