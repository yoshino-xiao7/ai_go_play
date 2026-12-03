---
name: ai-go-play-seedance-anime
description: 日式二维动画 Seedance 提示词增强、单写者编译与本地质量验收技能。面向即梦网页端 Human-in-the-loop 工作流，适配 Seedance 2.5 Flash、Seedance 2.0 Fast 与 Seedance 2.0 Mini，统一编排拆镜、空间拓扑、二次元表演、跨镜连续性、离线校验及画布交付卡。严禁调用任何视频生成 API 或自动提交任务。
---

# ai-go-play · 日式二维动画 Seedance 提示词增强体系

本技能负责把日式二维动画的剧本、空间调度与固定素材，通过 **单写者（Single-Writer）管线** 编译为可直接复制到**即梦网页端**的中文提示词，并在 `ai_go_play` 无限画布中以 HITL 交付卡（`seedance_prompt`）展示参考顺序、模型、时长、分辨率与验收标准。

## 硬性安全边界（P0 · 不可覆盖）

1. **100% Human-in-the-loop**：本技能只做规划、提示词编译、离线校验、画布记录与本地质量验收。
2. **零 API / 零自动提交 / 零积分消耗**：严禁调用任何即梦、火山引擎、Dreamina CLI 或第三方视频生成 API；严禁使用浏览器自动填表或点击网页生成按钮。
3. **不越权篡改上游技能**：剧本拆镜与二维日常表演按需读取 `ai-go-play-maimai` 原版；房间坐标、180° 轴线、四步方向推导与 S1–S12 空间验收以 `ai-go-play-director` 为唯一权威；角色资产、机位底图、首尾帧生成与局部修图由 `seedream-5-5-anime-director` 负责；画布读写与资产导入由 `ai-go-play-canvas` 执行。

## 冲突仲裁优先级（按所控维度裁定）

冲突时严格按 `P0 > P1 > P2 > P3 > P4 > P5 > P6 > P7` 裁定；低层级不得静默覆盖高层级，发生让渡须写明变更及理由：

- **P0** HITL 安全边界与内容合规红线
- **P1** 目标 Seedance 型号与即梦网页当前 UI 硬限（以实机界面为准）
- **P2** 用户本轮显式硬要求
- **P3** 房间空间拓扑、180° 轴线与四步方向推导（`ai-go-play-director`）；参考图的图面事实（门窗在哪一侧、几扇）高于剧本设想的布局，冲突时改图或改计划，不用文字改图
- **P4** 参考素材单维度归属锁与跨镜连续性（`observed_end_state` 覆盖计划态）
- **P5** 物理因果与二次元表演/台词语速可读性
- **P6** 日式二维赛璐珞媒介纯净度（摄影词转译为手绘分层语言）
- **P7** 默认修辞、氛围装饰与压缩偏好（超预算时优先裁剪）

## 单写者工作流（严禁多技能同时改写同一提示词）

0. **先读两篇导演参考，再动笔**：`ai-go-play-director` 的 `references/generation-mechanics.md`（生成机制与路由）和 `references/engine-profiles.md`（模型能力卡）。它们解释模型怎样读首帧、参考图和文字，以及每个型号真实的上限。本技能的适配器只管句式，不替代这两篇。
1. **定生成方式、模式与目标型号**：
   - 先按生成机制第三节逐镜选生成方式。换墙反打、越轴、人物背对镜头、单侧特征要朝向镜头的镜头，用已验收的首帧单独生成；参考模式（`r2v`）锁不住这些。
   - 一次生成（`multi_beat`）只放同一机位或同一背景墙的镜头。跨机位的反打拆成几段，各用自己的首帧。
   - 再确认 `single_shot`（单镜精控，默认 4–6s）或 `multi_beat`，以及目标模型：`seedance-2.5-flash`、`seedance-2.0-fast` 或 `seedance-2.0-mini`。上限以能力卡为准。
2. **看图写图面事实**：打开每一张要挂的参考图，写下左侧、右侧、背景墙、门窗数量和光向；核对角色参考图每一格的朝向和单侧特征（导演技能 `space-and-axis.md` 的“角色参考图核对”）。图面事实和调度计划冲突时，先改图或改计划。正文只指认图里已有的地标，不再描述它们。
3. **分域写入 Shot IR**：各阶段只写自己拥有权限的字段（见 [Shot IR 与画布交付协议](references/shot-ir-schema.md)）：
   - 叙事拆镜 → `narrative`（可参考 `ai-go-play-maimai`）
   - 空间与机位 → `spatial_lock`（权威来源 `ai-go-play-director`）
   - 二次元表演与台词 → `acting_spec`（见 [日式二维语法与表演](references/anime-2d-grammar.md)）
   - 参考锁与前镜尾态 → `asset_locks`（见 [连续性与参考槽位](references/continuity-and-refs.md)）
4. **单一模型适配器编译**：仅加载**当前目标型号的 1 个适配器**，经 2D 摄影转译器把 Shot IR 一次性编译为即梦网页中文提示词：
   - [Seedance 2.5 Flash 适配器](references/adapters/seedance-2.5-flash.md)
   - [Seedance 2.0 Fast 适配器](references/adapters/seedance-2.0-fast.md)
   - [Seedance 2.0 Mini 适配器](references/adapters/seedance-2.0-mini.md)
5. **离线确定性自检（必跑）**：运行本技能目录脚本（零网络、纯标准库）：
   ```powershell
   python scripts/check_seedance_prompt.py --model <seedance-2.5-flash|seedance-2.0-fast|seedance-2.0-mini> --duration <秒数> --prompt-file <提示词文件>
   ```
   存在 `ERROR` 必须修正后再交付；`WARN` 逐项复核说明。脚本只检查格式、时长、字数和槽位，查不出空间错误，也查不出参考图和文字的冲突；通过脚本不等于可以交付，第 2 步的检查仍要做。
6. **写入画布 HITL 交付卡**：通过 `ai-go-play-canvas` 在无限画布创建或更新 `seedance_prompt` 节点，固定展示目标模型、模式、时长、分辨率、有序 `@图片1..N` 参考清单、一键可复制中文提示词与本镜验收标准。
7. **回导与本地三维验收**：人类在即梦网页端手动生成并下载 MP4 回导画布后，按 [质量验收与失败归因](references/qc-and-attribution.md) 走空间（S1–S12）+ 二次元表演 + 连续性三维评审、L1–L5 单变量迭代，验收通过后回写 `observed_end_state`。

## 按需加载表（禁止一次全读）

| 当前任务 | 仅加载以下文件 |
|---|---|
| 选生成方式（首帧 / 首尾帧 / 参考 / 多镜头）、查型号真实上限 | `ai-go-play-director` 的 `references/generation-mechanics.md` 与 `references/engine-profiles.md` |
| 构建 Shot IR 或写入画布 `seedance_prompt` 节点 | [references/shot-ir-schema.md](references/shot-ir-schema.md) |
| 写二次元表演、微表情、台词语速或做摄影词 2D 转译 | [references/anime-2d-grammar.md](references/anime-2d-grammar.md) |
| 多参考图权限分配、首尾帧衔接、抽帧接力或跨镜状态胶囊 | [references/continuity-and-refs.md](references/continuity-and-refs.md) |
| 编译目标提示词 | 仅加载对应型号：`references/adapters/seedance-2.5-flash.md` / `seedance-2.0-fast.md` / `seedance-2.0-mini.md` |
| 审片、失败归因与提示词迭代 | [references/qc-and-attribution.md](references/qc-and-attribution.md) 与 `ai-go-play-director` 空间验收规程 |
