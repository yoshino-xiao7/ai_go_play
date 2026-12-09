---
name: seedream-5-5-anime-director
description: 日式二维动画专用的 Seedream 5.5 提示词导演与资产生产技能。以火山方舟与本地 dreamina-canvas 官方 Seedream 5.5 规格为最高优先级，覆盖角色三视图/立绘/表情/服装、场景空间拓扑与多机位底图、二维动画分镜构图与表演、多参考图权限分配、像素级局部精准编辑、Seedance 视频首尾帧专项优化及视觉验收迭代，并接入 ai_go_play 画布 seedream_prompt 交付节点。
---

# seedream-5-5-anime-director · 日式二维动画生图导演

本技能专门服务于日式二维赛璐珞动画的静态资产、多机位底图、分镜首尾帧与局部精准修改，并与 `ai-go-play-director`（空间调度）、`ai-go-play-maimai`（二维日常表演）、`ai-go-play-seedance-anime`（视频提示词编译）及 `ai-go-play-canvas`（无限画布）形成闭环联动。

## 优先级仲裁（P0 > P1 > P2 > P3 > P4 > P5 > P6）

当不同来源的建议冲突时，按以下顺序裁定，低层级绝不静默覆盖高层级：

- **P0 · 安全与媒体边界**：生图可使用本机已有合法能力（如本地 `dreamina-canvas` CLI 且**仅限 `--model seedream_5.5`**），或输出至 `ai_go_play` 人工节点供用户复制至即梦网页；**严禁调用任何即梦视频模型或未经审计的第三方生图脚本**。
- **P1 · Seedream 5.5 官方规格（最高技术权威）**：严格遵循火山引擎方舟官方文档与本机 `dreamina-canvas model seedream_5.5` 实测 schema（`1.5K`/`2K`/`3K`、`i2i` 1–10 张参考图、`opaque`/`transparent`/`auto`、禁止沿用旧版 `4K`/`quality`/`stylize`/`seed`/`sequential_image_generation`）。详见 [Seedream 5.5 官方规格](references/official-spec-5-5.md)。
- **P2 · 用户本轮显式要求**：用户指定的角色特征、构图、比例、保留项高于默认策略。
- **P3 · 空间拓扑与多机位一致**。房间坐标、四步方向推导、各机位的背景与光、建筑基准和 S1–S12 空间验收以 `ai-go-play-director` 为准。
- **P4 · 日式二维媒介纯净度**：严禁把写实电影胶片（Kodak/ARRI/35mm 实拍）或单反光学参数硬套进日式二维动画；一律转译为赛璐珞描线、平涂明暗、水彩背景与多平面纵深。
- **P5 · 多参考唯一归属与编辑隔离**：每张参考图只承担单一维度主权；局部修改必须拆清 `修改范围` 与 `保持不变清单`，每轮只改一个变量。
- **P6 · 社区经验与修辞精简**：简洁精准的自然语言中文句子优于关键词堆砌（Tag 沙拉）与空泛套话。

## 标准工作流（单写者编译 · 按需加载）

1. **定任务类型与执行路径**：
   - 6 类任务：`character_sheet`（三视图/立绘/表情/服装）、`scene_camera_base`（机位空镜底图）、`storyboard_keyframe`（电影级二维分镜构图）、`seedance_first_frame` / `seedance_last_frame`（Seedance 视频首尾帧）、`local_edit`（局部精准编辑）。
   - 执行路径二选一：① 写入 `ai_go_play` 无限画布 `seedream_prompt` 人工交付节点供用户核对/复制至即梦网页；② 若用户明确授权直接生图且本机已安装 `dreamina-canvas`，使用 `--model seedream_5.5` 提交生图任务、下载原图并回导本地画布。
2. **仅加载当前任务所需参考文件**（禁止一次全读，控制上下文体积）：
   - 先核对 [official-spec-5-5.md](references/official-spec-5-5.md) 参数边界；
   - 有导演分镜时，按镜号读取构图、开镜姿态和关键道具的状态。按资产清单复用已有角度。拍接触关键帧时明确哪只手、接触面和重心。
   - 按任务查阅下方对应模块，组装清晰连贯的中文自然语言提示词（推荐 120–450 字，上限 5000 字）。
3. **跑离线确定性自检（必跑）**：
   ```powershell
   python scripts/check_seedream_prompt.py --task <任务类型> --mode <t2i|i2i> --resolution <1.5K|2K|3K> --prompt-file <提示词文件>
   ```
   拦截旧版废弃参数、参考图槽位错位、写实摄影污染、关键词堆叠及缺失编辑保护清单。
4. **交付至 `ai_go_play` 画布 `seedream_prompt` 节点**：
   输出完整的即梦中文提示词、有序参考图清单（`图1..图N` + 保留/禁迁项）、Seedream 5.5 参数（比例/分辨率/背景模式）、`修改范围`、`保持不变清单`、Seedance 衔接角色及本图验收标准。
5. **视觉验收与单变量迭代**：按 [visual-qc-and-iteration.md](references/visual-qc-and-iteration.md) 检查空间（S1–S12）、二维画风、手脚落地与编辑外区域稳定性；翻车时归因至 L1–L5 单层，优先用 Seedream 5.5 局部编辑修复，不盲目推翻重抽。

## 模块化按需加载表

| 当前需求 | 仅加载以下参考 |
|---|---|
| 核对 Seedream 5.5 官方参数、本地 CLI 命令与禁用旧版参数 | [references/official-spec-5-5.md](references/official-spec-5-5.md) |
| 角色三视图、立绘、表情差分表、服装与不对称饰物设定 | [references/character-assets.md](references/character-assets.md) |
| 房间空间拓扑、多机位空镜底图、电影级二维构图与前景纵深 | [references/space-and-cinematography.md](references/space-and-cinematography.md) |
| 静态帧中的角色表演、微表情、手部动作、群像调度与落地约束 | [references/acting-and-blocking.md](references/acting-and-blocking.md) |
| 多参考图职责分配、特征锁定、像素级局部精准编辑与多轮修改 | [references/multi-ref-and-editing.md](references/multi-ref-and-editing.md) |
| 为 `ai-go-play-seedance-anime` 生产首帧/配对尾帧并衔接下游节点 | [references/seedance-handoff.md](references/seedance-handoff.md) |
| 生成结果视觉验收、S1–S12 复核、五层归因与单变量迭代 | [references/visual-qc-and-iteration.md](references/visual-qc-and-iteration.md) |
