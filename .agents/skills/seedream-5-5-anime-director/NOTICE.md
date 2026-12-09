# 第三方资源安全、许可证审计与来源说明（NOTICE）

本技能 `seedream-5-5-anime-director` 为 `ai_go_play` 项目自研的净室实现（Clean-Room Original），专用于日式二维动画的 Seedream 5.5 提示词编排、资产生产与视觉验收。整合前已对全部 5 项外部参考源完成静态安全扫描（网络请求、凭证读取、外部进程、提示词注入、隐形 Unicode）与许可证审计：

## 审计结果与处置清单

1. **Volcengine Ark Official Docs — Seedream 5.5** (`https://docs.volcengine.com/docs/ark/seedream-5-5?lang=zh`)
   - **性质与许可**：火山引擎官方技术文档（平台规范事实来源，不复制原文）。
   - **安全结论**：官方权威规格，辅以本机 `dreamina-canvas model seedream_5.5 --format json` 实测 schema 交叉核验。
   - **处置**：作为 **P1 最高技术优先级**，锁定 Seedream 5.5 实际参数与约束（`1.5K`/`2K`/`3K`、`i2i` 1–10 参考图、`opaque`/`transparent`/`auto`、禁止沿用旧版 `4K`/`quality`/`stylize`/`seed`/`sequential_image_generation`）。

2. **wangcanyu/super-prompt** (`commit 28ed8d62`, 17 files, 84 KB)
   - **许可证**：**MIT License** (`LICENSE`, Copyright © 2026 wang)。
   - **安全结论**：**安全**（0 脚本、0 网络、0 凭证、0 提示词注入、0 隐形 Unicode）。
   - **处置（MIT 致谢吸收方法论）**：借鉴其“提示词是导演手记而非许愿”、正面状态优于裸 NOT、主体与动作前置、参考单职责分配、反套话词典与翻车归因结构；未沿用其文档中面向旧版 4.5/5.0-lite 的多图组图参数。

3. **Evolink-AI/awesome-seedream-5-5-guide-and-prompt** (`commit b85df681`, 74 files, 83 MB)
   - **许可证**：**Creative Commons Attribution 4.0 International (CC BY 4.0)**（注：其 README 视觉徽章标注 MIT，但仓库实际 `LICENSE` 文件明确为 CC BY 4.0，以 `LICENSE` 原件为准）。
   - **安全结论**：**安全**（0 脚本、0 网络、0 凭证、0 提示词注入）。
   - **处置（CC BY 4.0 署名借鉴 5.5 范式）**：借鉴其 Seedream 5.5 实测能力总结——100 轮像素级局部编辑句式（明确变更区域 + 严格保持不变清单）、透明背景与半透明材质区分、以及红框/涂抹标注引导编辑思路；未收录其 83 MB 演示媒体与旧版 5.0 Pro 案例。

4. **TomClive Gist (`seedream-cinema_SKILL.md`)** (`commit 20bbfe9b`, 1 file, 20.6 KB)
   - **许可证**：**无 LICENSE 声明（默认保留所有权利 / All Rights Reserved）**。
   - **安全结论**：纯文本无恶意代码，但绑定第三方 PixVerse MCP 配额规则且大量采用写实 35mm 胶片摄影参数。
   - **处置**：**严禁复制、收录或逐段转写**；仅在净室中独立形成日式二维动画对应的前景遮挡层次、全身落地接触与群像共享道具调度原则，并剥离全部写实胶片/传感器词汇。

5. **benlim9785/seedream-skill** (`commit cacb8bbe`, 8 files, 45 KB)
   - **许可证**：**无 LICENSE 声明（默认保留所有权利 / All Rights Reserved）**。
   - **安全结论**：**存在凭证与外部付费脚本风险 + 模型版本过期**——`scripts/generate_image.py` 读取本地 `config.json` 的 Bearer `api_key` 向 BytePlus 东南亚端点提交付费生图，且仅适配旧版 **Seedream 4.5 / 5.0-lite**（含 5.5 已不兼容的 14 图 `i2i`、`4K`、`sequential_image_generation` 参数）。
   - **处置**：**严禁收录、复制其代码或文档**；生图执行统一复用本机已审计的 `dreamina-canvas` CLI（仅 `--model seedream_5.5`）或 `ai_go_play` 人工节点。
