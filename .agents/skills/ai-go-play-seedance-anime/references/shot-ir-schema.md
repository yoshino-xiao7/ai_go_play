# Shot IR 结构化镜头规格与画布 HITL 交付协议

为防止多个技能同时修改同一份提示词造成规则冲突与上下文膨胀，本系统强制使用 **Shot IR（中间表示）** 分域写入，最终由唯一目标模型适配器编译为即梦网页端中文提示词。

## 一、Shot IR 字段与写权限隔离

| 字段组 | 唯一写入者 | 下游权限 | 必填核心字段 |
|---|---|---|---|
| `narrative` | 拆镜层（`ai-go-play-maimai` / 剧本） | 后续只读 | `shot_id`, `mode` (`single_shot` / `multi_beat`), `duration_sec`, `dramatic_turn`, `beats[]`, `dialogue[]` |
| `spatial_lock` | `ai-go-play-director` | 后续只读 | `camera_id`, `room_coords`, `screen_left_right`, `background_wall`, `forbidden_background`, `light_type`, `eyeline_axis`, `depth_layers`, `camera_move` |
| `acting_spec` | `anime-2d-grammar` 表演层 | 后续只读 | `pre_state`, `action_chain`（起势→触发→峰值→回落）, `active_listener`, `anime_cues`, `sakuga_cadence`, `dialogue_timing` |
| `asset_locks` | `continuity-and-refs` 连续性层 | 后续只读 | 有序参考表 `references[]`（`slot`, `version_id`, `role`, `preserve[]`, `do_not_inherit[]`, `effective_range`）、`prev_observed_end_state`、`expected_end_state` |
| `target_profile` | 路由层 + 用户确认 | 编译器读取 | `target_model`, `gen_mode` (`i2v`/`flf2v`/`r2v`/`extend`), `resolution`, `aspect_ratio`, `allow_bgm`, `allow_subtitles` |
| `compiled_output` | **唯一 Model Adapter** | 离线 Linter 校验 → 画布 | `prompt_zh`, `char_count`, `lint_summary`, `acceptance_criteria[]` |

### Shot IR 示例片段

```json
{
  "narrative": {
    "shot_id": "18b",
    "mode": "single_shot",
    "duration_sec": 5,
    "dramatic_turn": "女主假装镇定却在提到昨晚时短暂避开视线",
    "beats": [
      { "start": 0.0, "end": 5.0, "scale": "中近景", "summary": "开口回应并垂眸收手" }
    ]
  },
  "spatial_lock": {
    "camera_id": "B-tele",
    "screen_left_right": "左窗右门，女主在画面右侧，男主肩背在前景左下",
    "background_wall": "北侧淡米色走廊墙与木门框",
    "forbidden_background": "不可出现窗外樱花正对镜头或整排长椅靠背木条",
    "light_type": "左侧窗自然柔顺光，人物右侧留干净赛璐珞冷色阴影",
    "eyeline_axis": "女主视线向左前方看向前景男主，不直视镜头",
    "camera_move": "固定机位"
  },
  "acting_spec": {
    "pre_state": "女主坐姿端正，双手轻放膝上，视线平视左前方",
    "action_chain": "说到「没什么」时眉尾微压、眼底高光轻颤，随即视线向右下方避开半秒，手指轻收捏住裙摆",
    "active_listener": "前景左下男主肩背保持极轻微呼吸起伏，在女主停顿后头微偏向她",
    "sakuga_cadence": "动作干脆偏一拍二节奏，收尾留 0.8 秒静止定格，发梢自然回落"
  }
}
```

## 二、ai_go_play 无限画布 `seedance_prompt` 节点契约

写入画布时，通过 `ai-go-play-canvas` 创建 `type: "seedance_prompt"` 节点，`data.seedance_package` 遵循以下固定 schema（受 `backend/manju/seedance_prompt.py` 校验及 `store.py` 资产引用保护）：

- `schema_version`: `1`
- `execution_mode`: 必须恒为 `"human_in_the_loop_only"`（后端拒绝任何非 HITL 模式）
- `target_model`: `"seedance-2.5-flash"` | `"seedance-2.0-fast"` | `"seedance-2.0-mini"`
- `gen_mode`: `"i2v"` | `"flf2v"` | `"r2v"` | `"extend"` | `"t2v"`
- `shot_mode`: `"single_shot"` | `"multi_beat"`
- `duration_sec`: 整数或一位小数（4–30，受目标型号硬限约束）
- `resolution`: `"480p"` | `"720p"` | `"1080p"`
- `aspect_ratio`: `"16:9"` | `"9:16"` | `"1:1"` | `"4:3"` | `"3:4"` | `"21:9"`
- `prompt_zh`: 经离线校验后、可直接复制到即梦网页端的最终中文提示词
- `references`: 有序数组，按即梦网页端实际上传顺序 `1..N` 排列，每项含：
  - `slot`: `"@图片1"` / `"@视频1"` / `"@音频1"`（同类介质从 1 连续编号）
  - `media_type`: `"image"` | `"video"` | `"audio"`
  - `version_id`: 画布固定资产版本 ID（纳入 `store.node_version_ids()` 防误删与 `.manju` 打包）
  - `title`: 显示名称
  - `role`: `"first_frame"` | `"last_frame"` | `"character_identity"` | `"scene_layout"` | `"motion_ref"` | `"audio_ref"` | `"style_ref"`
  - `preserve`: 保留维度数组
  - `do_not_inherit`: 禁止迁移维度数组
  - `effective_range`: 可选生效时段（如 `"全片"` / `"0-6s"`）
- `continuity`: `{ prev_node_id, prev_observed_end_state, expected_end_state }`
- `acceptance_criteria`: `[{ id, category, text, checked }]`（含空间 S1–S12、二次元画风、表演与连续性条目）
- `allow_bgm`: 布尔，默认 `false`
- `allow_subtitles`: 布尔，默认 `false`
- `result_version_id`: 人类从即梦下载并回导后的视频版本 ID（初始 `null`）
- `review_verdict`: `"pending"` | `"keep"` | `"fix_in_post"` | `"local_edit"` | `"re_roll"` | `"targeted_rewrite"` | `"split_or_upgrade"`
- `attribution_layer`: `""` | `"L1_space"` | `"L2_keyframe"` | `"L3_references"` | `"L4_prompt"` | `"L5_model_limit"`
- `review_notes`: 审片依据与下轮单变量改动记录
