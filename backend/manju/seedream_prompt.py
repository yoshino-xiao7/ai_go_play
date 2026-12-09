"""Japanese 2D Anime Seedream 5.5 prompt compiler, offline linter, and canvas node schema.

Official specification authority:
- Volcengine Ark Seedream 5.5 docs + live local `dreamina-canvas model seedream_5.5` schema.
- Strictly offline and local-only (zero network calls, zero credential reads).
"""
from __future__ import annotations

import re
from typing import Any

from .store import DomainError

MODEL_ID = "seedream_5.5"
GEN_MODES = ("t2i", "i2i")
RESOLUTIONS = ("1.5K", "2K", "3K")
ASPECT_RATIOS = ("1:1", "3:4", "16:9", "4:3", "9:16", "2:3", "3:2", "21:9")
BACKGROUNDS = ("auto", "opaque", "transparent")
TASK_TYPES = (
    "character_sheet",
    "scene_camera_base",
    "storyboard_keyframe",
    "seedance_first_frame",
    "seedance_last_frame",
    "local_edit",
)
REF_ROLES = (
    "edit_source",
    "scene_base",
    "character_sheet",
    "outfit_ref",
    "prop_ref",
    "style_ref",
    "first_frame_anchor",
)
SEEDANCE_HANDOFF_ROLES = ("none", "first_frame", "last_frame", "character_identity", "scene_layout")
REVIEW_VERDICTS = ("pending", "keep", "local_edit", "re_roll", "targeted_rewrite", "rebuild_upstream")
ATTRIBUTION_LAYERS = ("", "L1_space", "L2_refs", "L3_edit_scope", "L4_prompt_style", "L5_anatomy_grounding")
CRITERION_CATEGORIES = ("spatial", "anime", "grounding", "editing", "handoff")

SEEDREAM_55_SPEC: dict[str, Any] = {
    "model": MODEL_ID,
    "display_name": "Seedream 5.5",
    "modes": list(GEN_MODES),
    "resolutions": list(RESOLUTIONS),
    "default_resolution": "2K",
    "aspect_ratios": list(ASPECT_RATIOS),
    "backgrounds": list(BACKGROUNDS),
    "max_i2i_refs": 10,
    "recommended_anime_refs": 5,
    "max_prompt_chars": 5000,
    "recommended_prompt_chars": 700,
    "forbidden_legacy_params": ["4K", "1K", "quality", "stylize", "seed", "sequential_image_generation"],
}

CHINESE_DIGITS = {"一": 1, "二": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7, "八": 8, "九": 9, "十": 10}
REF_TAG_RE = re.compile(r"(?:参考)?图\s*([1-9]\d?|[一二三四五六七八九十])")
PARAM_LEAK_RE = re.compile(r"(--ar\b|--size\b|--resolution\b|--stylize\b|--quality\b|\bsequential_image_generation\b|\b[1234]K\s*分辨率|\bseed\s*[:=]\s*\d+)", re.IGNORECASE)
FORBIDDEN_VIDEO_RE = re.compile(r"(dreamina-canvas\s+node\s+create\s+video|seedance_2|自动生成视频)", re.IGNORECASE)

PHOTOREAL_POLLUTION_TERMS = (
    ("kodak", "禁止套用写实胶片型号，改用日式二维赛璐珞与水彩背景描述"),
    ("arri alexa", "禁止套用电影机传感器词，改用二维动画分镜构图描述"),
    ("35mm film", "禁止套用写实35mm胶片摄影词，改用日式二维赛璐珞作画质感"),
    ("photorealistic", "删除写实词，锁定手绘日式二维赛璐珞动画"),
    ("hyperrealistic", "删除超写实词，锁定日式二维赛璐珞动画"),
    ("unreal engine", "删除3D引擎词，防止滑向3D CG"),
    ("volumetric lighting", "改用具体可见介质，如斜阳尘埃光点或飘落樱花瓣"),
    ("体积光", "改用具体物理光源与赛璐珞高光描边"),
    ("85mm", "改用「平视中近景，前景虚化肩背与手绘水彩背景柔和淡化」"),
    ("f/1.4", "删除单反光圈参数，改用「手绘背景柔和虚化」"),
    ("bokeh", "改用「手绘水彩背景柔和虚化」"),
    ("浅景深", "改用「主体清晰勾线、手绘背景柔和淡化」"),
    ("8K", "删除空泛分辨率 Slop 词（分辨率请通过参数面板设为 1.5K/2K/3K）"),
    ("4K", "Seedream 5.5 禁用 4K 参数/Slop 词，请在面板使用 2K 或 3K"),
    ("masterpiece", "删除空泛评价词"),
    ("大师级", "删除空泛评价词"),
    ("电影感", "删除空泛感觉词，改写具体构图、前景层次与光源方向"),
    ("高级感", "删除空泛感觉词"),
    ("氛围感", "改写制造氛围的具体光源与空气介质"),
)

MENTAL_WORDS = ("内心涌起", "表情复杂", "五味杂陈", "心里一惊", "感到羞愧", "内心犹豫")

ANIME_2D_REPLACEMENTS: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"\b(?:Kodak\s+\w+|ARRI\s+Alexa(?:\s+\d+)?|35mm\s+film(?:\s+still)?)\b", re.IGNORECASE), "手绘日式二维赛璐珞动画"),
    (re.compile(r"\b(?:photorealistic|hyperrealistic|unreal\s+engine|masterpiece)\b", re.IGNORECASE), ""),
    (re.compile(r"\b(?:8K|4K)\b", re.IGNORECASE), ""),
    (re.compile(r"\b85\s*mm\b", re.IGNORECASE), "平视过肩中近景"),
    (re.compile(r"\bf/\d+(?:\.\d+)?\b", re.IGNORECASE), ""),
    (re.compile(r"浅景深|\b(?:shallow\s+dof|bokeh)\b", re.IGNORECASE), "手绘水彩背景柔和淡化"),
    (re.compile(r"体积光|\bvolumetric\s+lighting\b", re.IGNORECASE), "斜阳中的细微手绘光尘"),
)


def translate_2d_anime_terms(text: str) -> str:
    """Translate live-action film/lens/slop wording into Japanese 2D cel-anime grammar."""
    result = text
    for pattern, replacement in ANIME_2D_REPLACEMENTS:
        result = pattern.sub(replacement, result)
    return re.sub(r"[，,]{2,}", "，", re.sub(r"\s{2,}", " ", result)).strip(" ，,")


def _issue(code: str, message: str) -> dict[str, str]:
    return {"code": code, "message": message}


def _extract_ref_indices(text: str) -> set[int]:
    indices: set[int] = set()
    for match in REF_TAG_RE.finditer(text):
        token = match.group(1)
        if token.isdigit():
            indices.add(int(token))
        elif token in CHINESE_DIGITS:
            indices.add(CHINESE_DIGITS[token])
    return indices


def lint_seedream_prompt(
    *,
    prompt_zh: str,
    model: str = MODEL_ID,
    task_type: str = "storyboard_keyframe",
    gen_mode: str = "i2i",
    resolution: str = "2K",
    aspect_ratio: str = "16:9",
    background: str = "auto",
    references: list[dict[str, Any]] | None = None,
    edit_scope: str = "",
    preserve_list: list[str] | None = None,
    allow_text: bool = False,
    legacy_params: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Run offline deterministic validation against Seedream 5.5 official spec & 2D anime rules."""
    errors: list[dict[str, str]] = []
    warnings: list[dict[str, str]] = []

    text = (prompt_zh or "").strip()
    char_count = len(re.sub(r"\s+", "", text))

    if model != MODEL_ID:
        errors.append(_issue("spec.model", f"当前技能与全局规则限定使用 {MODEL_ID}，禁止退回旧版模型「{model}」。"))

    if resolution not in RESOLUTIONS:
        errors.append(_issue("spec.resolution", f"Seedream 5.5 官方分辨率仅支持 1.5K / 2K / 3K，不支持「{resolution}」。"))

    if aspect_ratio not in ASPECT_RATIOS:
        errors.append(_issue("spec.aspect_ratio", f"Seedream 5.5 不支持画幅比例「{aspect_ratio}」。"))

    if background not in BACKGROUNDS:
        errors.append(_issue("spec.background", f"Seedream 5.5 background 仅支持 auto / opaque / transparent，不支持「{background}」。"))

    if legacy_params:
        for key in ("quality", "stylize", "seed", "sequential_image_generation"):
            if key in legacy_params and legacy_params[key] not in (None, "", False, "disabled"):
                errors.append(_issue("spec.legacy_param", f"Seedream 5.5 已禁用或不支持旧版参数「{key}」。"))

    if not text:
        errors.append(_issue("prompt.empty", "Seedream 5.5 中文提示词不能为空。"))
        return {
            "status": "error",
            "model": model,
            "task_type": task_type,
            "char_count": 0,
            "errors": errors,
            "warnings": warnings,
        }

    if FORBIDDEN_VIDEO_RE.search(text):
        errors.append(_issue("security.image_only", "Seedream 5.5 生图节点禁止包含任何视频生成命令。"))

    # Reference count & slot alignment
    prompt_indices = _extract_ref_indices(text)
    if references is not None:
        ref_count = len(references)
        if gen_mode == "i2i" and ref_count < 1:
            errors.append(_issue("spec.ref_count", "i2i 模式至少需要 1 张参考图（图1）。"))
        if gen_mode == "i2i" and ref_count > SEEDREAM_55_SPEC["max_i2i_refs"]:
            errors.append(
                _issue("spec.ref_count", f"Seedream 5.5 i2i 最多支持 {SEEDREAM_55_SPEC['max_i2i_refs']} 张参考图（当前 {ref_count} 张，禁止套用旧版 14 图上限）。")
            )
        elif ref_count > SEEDREAM_55_SPEC["recommended_anime_refs"]:
            warnings.append(
                _issue("spec.ref_count", f"当前参考图 {ref_count} 张超过日式二维动画稳定建议值 {SEEDREAM_55_SPEC['recommended_anime_refs']} 张，易发生风格或身份竞争。")
            )
        for idx in sorted(prompt_indices):
            if idx < 1 or idx > ref_count:
                errors.append(_issue("ref.slot_alignment", f"提示词引用了「图{idx}」，但参考清单仅声明了 {ref_count} 张图。"))
        for idx in range(1, ref_count + 1):
            if idx not in prompt_indices and ref_count > 1:
                warnings.append(_issue("ref.unused_slot", f"参考清单中的「图{idx}」未在提示词正文中指明用途，建议显式分配单一职责。"))
    elif len(prompt_indices) > SEEDREAM_55_SPEC["max_i2i_refs"]:
        errors.append(_issue("spec.ref_count", f"提示词中引用超过 Seedream 5.5 i2i 上限 {SEEDREAM_55_SPEC['max_i2i_refs']} 张参考图。"))

    # Local edit & Seedance last-frame preservation checks
    needs_edit_guard = task_type in ("local_edit", "seedance_last_frame")
    if needs_edit_guard:
        if not (edit_scope or "").strip() and "修改范围" not in text and "仅将" not in text and "只把" not in text:
            errors.append(_issue("edit.scope_required", "局部编辑 / 尾帧衔接任务必须明确写清「修改范围」（edit_scope）。"))
        has_preserve = bool(preserve_list) or bool(re.search(r"保持不变|完全不变|严格保持|保持原有", text))
        if not has_preserve:
            errors.append(_issue("edit.preserve_required", "局部编辑 / 尾帧衔接任务必须包含「保持不变清单」（preserve_list），防止非编辑区域漂移。"))
        if background == "transparent":
            warnings.append(_issue("edit.background_opaque", "多轮局部编辑建议将 background 设为 opaque（不透明底），像素级一致性最稳。"))

    # Photorealism & Slop guard for Japanese 2D Anime
    lower_text = text.lower()
    for term, fix in PHOTOREAL_POLLUTION_TERMS:
        if term.lower() in lower_text:
            warnings.append(_issue("anime.photoreal_pollution", f"检测到写实摄影或 Slop 词「{term}」：{fix}"))

    for word in MENTAL_WORDS:
        if word in text:
            warnings.append(_issue("anime.mental_word", f"检测到抽象心理词「{word}」，建议改写为可见眉眼、视线与手部动作。"))

    if not re.search(r"二维|赛璐珞|手绘|动画|番剧|水彩", text):
        warnings.append(_issue("anime.medium_lock", "未检测到明确的日式二维/赛璐珞作画媒介锚定，建议首句锁定画风。"))

    # Detect comma-separated Tag Salad (many commas with almost no sentence-ending punctuation)
    comma_count = text.count("，") + text.count(",")
    period_count = text.count("。") + text.count(".") + text.count("；")
    if comma_count >= 10 and period_count <= 1 and char_count < 260:
        warnings.append(_issue("anime.tag_salad", "提示词疑似关键词堆砌（Tag 沙拉）；Seedream 5.5 更适合连贯自然的中文完整句子。"))

    # Parameter-in-prose leak check
    if PARAM_LEAK_RE.search(text):
        warnings.append(_issue("prompt.param_leak", "请将分辨率/画幅/旧版 CLI 参数放在参数面板中，不要直接写进提示词正文。"))

    # Seedance first/last frame clean-frame guard
    if task_type in ("seedance_first_frame", "seedance_last_frame") and not allow_text:
        if not re.search(r"无(?:任何)?文字|不要文字|无字幕|无水印", text):
            warnings.append(_issue("seedance.clean_frame", "Seedance 首尾帧建议显式声明「无任何文字、字幕与水印」，防止动态视频生成伪字幕。"))
        if aspect_ratio not in ("16:9", "9:16"):
            warnings.append(_issue("seedance.ratio_check", f"Seedance 首尾帧当前画幅为 {aspect_ratio}，请确认与目标视频画幅一致（通常 16:9 或 9:16）。"))

    # Length budget
    if char_count > SEEDREAM_55_SPEC["max_prompt_chars"]:
        errors.append(_issue("prompt.length", f"提示词 {char_count} 字超过 Seedream 5.5 上限 {SEEDREAM_55_SPEC['max_prompt_chars']} 字符。"))
    elif char_count > SEEDREAM_55_SPEC["recommended_prompt_chars"]:
        warnings.append(_issue("prompt.length", f"提示词 {char_count} 字偏长（建议 ≤{SEEDREAM_55_SPEC['recommended_prompt_chars']} 字），精简冗余修饰可提升遵循度。"))

    status = "error" if errors else ("warn" if warnings else "pass")
    return {
        "status": status,
        "model": model,
        "task_type": task_type,
        "char_count": char_count,
        "errors": errors,
        "warnings": warnings,
    }


def compile_seedream_prompt(image_ir: dict[str, Any]) -> dict[str, Any]:
    """Single-Writer Compiler: Image IR -> Seedream 5.5 Chinese prompt + structured canvas package."""
    task_type = image_ir.get("task_type", "storyboard_keyframe")
    if task_type not in TASK_TYPES:
        raise DomainError(422, f"不支持的生图任务类型：{task_type}", "seedream_invalid_task")

    gen_mode = image_ir.get("gen_mode", "i2i" if image_ir.get("references") else "t2i")
    resolution = image_ir.get("resolution", "2K")
    aspect_ratio = image_ir.get("aspect_ratio", "16:9")
    background = image_ir.get("background", "opaque" if task_type in ("local_edit", "seedance_last_frame") else "auto")
    allow_text = bool(image_ir.get("allow_text", False))

    raw_refs = list(image_ir.get("references") or [])
    normalized_refs: list[dict[str, Any]] = []
    for idx, ref in enumerate(raw_refs, 1):
        normalized_refs.append({
            "slot": f"图{idx}",
            "version_id": ref.get("version_id", ""),
            "title": ref.get("title", f"参考图{idx}"),
            "role": ref.get("role", "edit_source" if idx == 1 and task_type in ("local_edit", "seedance_last_frame") else "scene_base"),
            "preserve": list(ref.get("preserve") or []),
            "do_not_inherit": list(ref.get("do_not_inherit") or []),
        })

    subject_action = translate_2d_anime_terms(image_ir.get("subject_action", ""))
    space_comp = translate_2d_anime_terms(image_ir.get("space_composition", ""))
    lighting = translate_2d_anime_terms(image_ir.get("lighting", ""))
    edit_scope = translate_2d_anime_terms(image_ir.get("edit_scope", ""))
    preserve_list = [translate_2d_anime_terms(x) for x in (image_ir.get("preserve_list") or []) if str(x).strip()]
    forbidden_bg = translate_2d_anime_terms(image_ir.get("forbidden_elements", ""))
    exact_text = str(image_ir.get("exact_text", "") or "").strip()

    lines: list[str] = []
    if task_type in ("local_edit", "seedance_last_frame"):
        header = "基于图1的首帧画面生成同一镜头的结束尾帧，保持日式二维赛璐珞动画画风。" if task_type == "seedance_last_frame" else "对图1进行日式二维赛璐珞动画局部精准编辑。"
        lines.append(header)
        if len(normalized_refs) > 1:
            extras = [
                f"{r['slot']}仅提供{'、'.join(r['preserve']) or r['title']}"
                + (f"（不迁移{'、'.join(r['do_not_inherit'])}）" if r["do_not_inherit"] else "")
                for r in normalized_refs[1:]
            ]
            lines.append("【参考分工】" + "；".join(extras) + "。")
        lines.append(f"【修改范围】{edit_scope or subject_action}。")
        preserve_body = "、".join(preserve_list) if preserve_list else "图1的机位视角、构图裁切、建筑比例、角色身份与未修改区域、光线色温和赛璐珞线条粗细"
        clean_clause = "" if allow_text else "，无任何文字、字幕或水印"
        lines.append(f"【保持不变】严格保持{preserve_body}完全不变{clean_clause}。")
    else:
        medium = (
            "日式二维赛璐珞动画角色设定稿，干净均匀的深色手绘勾线，两层清晰赛璐珞平涂明暗，柔和均匀平光。"
            if task_type == "character_sheet"
            else "手绘日式二维赛璐珞动画分镜画面，清晰纤细手绘线条，干净两层赛璐珞平涂明暗与柔和手绘水彩背景。"
        )
        lines.append(medium)
        if normalized_refs:
            role_sentences = []
            for ref in normalized_refs:
                keep_txt = "、".join(ref["preserve"]) if ref["preserve"] else ref["title"]
                forbid_txt = f"（不迁移{'、'.join(ref['do_not_inherit'])}）" if ref["do_not_inherit"] else ""
                role_sentences.append(f"{ref['slot']}负责锁定{keep_txt}{forbid_txt}")
            lines.append("参考分工：" + "；".join(role_sentences) + "。")
        body_parts = [p for p in (subject_action, space_comp, lighting) if p]
        if body_parts:
            lines.append("。".join(body_parts) + "。")
        if exact_text:
            lines.append(f'画面中指定位置清晰呈现文字 "{exact_text}"。')
        constraints = []
        if preserve_list:
            constraints.append("严格保持" + "、".join(preserve_list) + "一致")
        if forbidden_bg:
            constraints.append(f"画面不出现{forbidden_bg}")
        if background == "transparent":
            constraints.append("背景完全透明（RGBA），人物与服饰材质保持不透明")
        if not allow_text and not exact_text:
            constraints.append("画面无任何文字、字幕、色卡块或水印")
        if constraints:
            lines.append("约束：" + "；".join(constraints) + "。")

    prompt_zh = "\n".join(lines)
    lint = lint_seedream_prompt(
        prompt_zh=prompt_zh,
        model=MODEL_ID,
        task_type=task_type,
        gen_mode=gen_mode,
        resolution=resolution,
        aspect_ratio=aspect_ratio,
        background=background,
        references=normalized_refs,
        edit_scope=edit_scope,
        preserve_list=preserve_list,
        allow_text=allow_text,
    )
    handoff_role = (
        "first_frame"
        if task_type == "seedance_first_frame"
        else "last_frame"
        if task_type == "seedance_last_frame"
        else "character_identity"
        if task_type == "character_sheet"
        else "scene_layout"
        if task_type == "scene_camera_base"
        else "none"
    )
    return {
        "schema_version": 1,
        "model": MODEL_ID,
        "task_type": task_type,
        "gen_mode": gen_mode,
        "resolution": resolution,
        "aspect_ratio": aspect_ratio,
        "background": background,
        "prompt_zh": prompt_zh,
        "references": normalized_refs,
        "edit_scope": edit_scope,
        "preserve_list": preserve_list,
        "allow_text": allow_text,
        "seedance_handoff": {
            "role": handoff_role,
            "target_seedance_node_id": image_ir.get("target_seedance_node_id") or "",
        },
        "lint_summary": lint,
        "acceptance_criteria": list(image_ir.get("acceptance_criteria") or default_seedream_package(task_type)["acceptance_criteria"]),
        "result_version_id": None,
        "review_verdict": "pending",
        "attribution_layer": "",
        "review_notes": "",
    }


def default_seedream_package(task_type: str = "seedance_first_frame") -> dict[str, Any]:
    """Return a clean initial Seedream 5.5 delivery package for a new canvas card."""
    resolved_task = task_type if task_type in TASK_TYPES else "seedance_first_frame"
    is_edit = resolved_task in ("local_edit", "seedance_last_frame")
    return {
        "schema_version": 1,
        "model": MODEL_ID,
        "task_type": resolved_task,
        "gen_mode": "i2i" if is_edit else "t2i",
        "resolution": "2K",
        "aspect_ratio": "16:9",
        "background": "opaque" if is_edit else "auto",
        "prompt_zh": "",
        "references": [],
        "edit_scope": "",
        "preserve_list": [],
        "allow_text": False,
        "seedance_handoff": {
            "role": "first_frame" if resolved_task == "seedance_first_frame" else "last_frame" if resolved_task == "seedance_last_frame" else "none",
            "target_seedance_node_id": "",
        },
        "acceptance_criteria": [
            {"id": "SP", "category": "spatial", "text": "空间按导演技能验收规程逐项通过（左右、建筑尺子、光向等）；审看备注写规程编号（如“规程 S4”）", "checked": False},
            {"id": "A1", "category": "anime", "text": "纯净日式二维赛璐珞画风，角色发型/不对称饰物准确，无多余文字水印", "checked": False},
            {"id": "G1", "category": "grounding", "text": "手指与道具接触自然、全身鞋底稳踩地面；局部编辑非改区零漂移", "checked": False},
        ],
        "result_version_id": None,
        "review_verdict": "pending",
        "attribution_layer": "",
        "review_notes": "",
    }


def normalize_seedream_package(value: Any) -> dict[str, Any]:
    """Validate and normalize a canvas `seedream_prompt` node payload."""
    if not isinstance(value, dict):
        raise DomainError(422, "Seedream 5.5 提示词交付卡数据格式无效。", "seedream_package_invalid")

    model = value.get("model", MODEL_ID)
    if model != MODEL_ID:
        raise DomainError(422, f"当前画布生图节点仅支持 {MODEL_ID}，禁止旧版模型。", "seedream_invalid_model")

    task_type = value.get("task_type", "storyboard_keyframe")
    if task_type not in TASK_TYPES:
        raise DomainError(422, "Seedream 生图任务类型无效。", "seedream_invalid_task")

    gen_mode = value.get("gen_mode", "i2i")
    if gen_mode not in GEN_MODES:
        raise DomainError(422, "Seedream 生成模式无效（仅支持 t2i / i2i）。", "seedream_invalid_mode")

    resolution = value.get("resolution", "2K")
    if resolution not in RESOLUTIONS:
        raise DomainError(422, "Seedream 5.5 分辨率仅支持 1.5K / 2K / 3K。", "seedream_invalid_resolution")

    aspect_ratio = value.get("aspect_ratio", "16:9")
    if aspect_ratio not in ASPECT_RATIOS:
        raise DomainError(422, "Seedream 5.5 画幅比例无效。", "seedream_invalid_ratio")

    background = value.get("background", "auto")
    if background not in BACKGROUNDS:
        raise DomainError(422, "Seedream 5.5 背景模式仅支持 auto / opaque / transparent。", "seedream_invalid_background")

    prompt_zh = value.get("prompt_zh", "")
    if not isinstance(prompt_zh, str) or len(prompt_zh) > 10000:
        raise DomainError(422, "中文提示词须为不超过 10000 字符的文本。", "seedream_invalid_prompt")

    raw_refs = value.get("references", [])
    if not isinstance(raw_refs, list) or len(raw_refs) > 14:
        raise DomainError(422, "参考图列表无效（最多 14 张，i2i 推荐 ≤10 张）。", "seedream_invalid_references")
    references: list[dict[str, Any]] = []
    for idx, item in enumerate(raw_refs, 1):
        if not isinstance(item, dict):
            raise DomainError(422, "参考图条目格式无效。", "seedream_invalid_references")
        version_id = item.get("version_id")
        if version_id is not None and (not isinstance(version_id, str) or len(version_id) > 200):
            raise DomainError(422, "参考图版本标识无效。", "seedream_invalid_references")
        title = item.get("title", "")
        if not isinstance(title, str) or len(title) > 250:
            raise DomainError(422, "参考图名称无效。", "seedream_invalid_references")
        role = item.get("role", "edit_source" if idx == 1 and task_type in ("local_edit", "seedance_last_frame") else "scene_base")
        if role not in REF_ROLES:
            raise DomainError(422, "参考图职责无效。", "seedream_invalid_references")
        preserve = item.get("preserve", [])
        do_not_inherit = item.get("do_not_inherit", [])
        if (
            not isinstance(preserve, list)
            or not isinstance(do_not_inherit, list)
            or any(not isinstance(x, str) or len(x) > 200 for x in preserve)
            or any(not isinstance(x, str) or len(x) > 200 for x in do_not_inherit)
        ):
            raise DomainError(422, "参考图保留或禁止迁移项格式无效。", "seedream_invalid_references")
        references.append({
            "slot": f"图{idx}",
            "version_id": version_id or "",
            "title": title,
            "role": role,
            "preserve": preserve,
            "do_not_inherit": do_not_inherit,
        })

    edit_scope = value.get("edit_scope", "")
    if not isinstance(edit_scope, str) or len(edit_scope) > 4000:
        raise DomainError(422, "修改范围格式无效。", "seedream_invalid_edit_scope")

    preserve_list = value.get("preserve_list", [])
    if not isinstance(preserve_list, list) or len(preserve_list) > 50 or any(not isinstance(x, str) or len(x) > 300 for x in preserve_list):
        raise DomainError(422, "保持不变清单格式无效。", "seedream_invalid_preserve")

    raw_handoff = value.get("seedance_handoff") or {}
    if not isinstance(raw_handoff, dict):
        raise DomainError(422, "Seedance 衔接配置格式无效。", "seedream_invalid_handoff")
    handoff_role = raw_handoff.get("role", "none")
    if handoff_role not in SEEDANCE_HANDOFF_ROLES:
        raise DomainError(422, "Seedance 衔接角色无效。", "seedream_invalid_handoff")
    target_node = raw_handoff.get("target_seedance_node_id", "") or ""
    if not isinstance(target_node, str) or len(target_node) > 200:
        raise DomainError(422, "目标 Seedance 节点 ID 无效。", "seedream_invalid_handoff")

    raw_criteria = value.get("acceptance_criteria", [])
    if not isinstance(raw_criteria, list) or len(raw_criteria) > 50:
        raise DomainError(422, "验收标准格式无效。", "seedream_invalid_criteria")
    criteria: list[dict[str, Any]] = []
    for idx, item in enumerate(raw_criteria, 1):
        if not isinstance(item, dict):
            raise DomainError(422, "验收标准条目格式无效。", "seedream_invalid_criteria")
        cid = item.get("id", f"Q{idx}")
        cat = item.get("category", "spatial")
        ctext = item.get("text", "")
        if not isinstance(cid, str) or not cid or len(cid) > 40 or cat not in CRITERION_CATEGORIES or not isinstance(ctext, str) or len(ctext) > 500:
            raise DomainError(422, "验收标准条目字段无效。", "seedream_invalid_criteria")
        criteria.append({"id": cid, "category": cat, "text": ctext, "checked": bool(item.get("checked", False))})

    result_version_id = value.get("result_version_id")
    if result_version_id is not None and (not isinstance(result_version_id, str) or len(result_version_id) > 200):
        raise DomainError(422, "结果图版本标识无效。", "seedream_invalid_result")

    review_verdict = value.get("review_verdict", "pending")
    if review_verdict not in REVIEW_VERDICTS:
        raise DomainError(422, "验收裁定无效。", "seedream_invalid_verdict")

    attribution_layer = value.get("attribution_layer", "")
    if attribution_layer not in ATTRIBUTION_LAYERS:
        raise DomainError(422, "失败归因层级无效。", "seedream_invalid_attribution")

    review_notes = value.get("review_notes", "")
    if not isinstance(review_notes, str) or len(review_notes) > 8000:
        raise DomainError(422, "审片备注格式无效。", "seedream_invalid_notes")

    return {
        "schema_version": 1,
        "model": MODEL_ID,
        "task_type": task_type,
        "gen_mode": gen_mode,
        "resolution": resolution,
        "aspect_ratio": aspect_ratio,
        "background": background,
        "prompt_zh": prompt_zh,
        "references": references,
        "edit_scope": edit_scope,
        "preserve_list": preserve_list,
        "allow_text": bool(value.get("allow_text", False)),
        "seedance_handoff": {"role": handoff_role, "target_seedance_node_id": target_node},
        "acceptance_criteria": criteria,
        "result_version_id": result_version_id or None,
        "review_verdict": review_verdict,
        "attribution_layer": attribution_layer,
        "review_notes": review_notes,
    }
