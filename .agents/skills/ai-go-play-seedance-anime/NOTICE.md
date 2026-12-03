# 来源与许可说明（NOTICE）

本技能 `ai-go-play-seedance-anime` 为 `ai_go_play` 项目自研的净室实现（Clean-Room Original），用于日式二维动画在即梦（Seedance 2.5 Flash / 2.0 Fast / 2.0 Mini）网页端的 Human-in-the-loop 提示词编排、编译与本地质量验收。

## 设计灵感致谢（MIT 开源社区项目）

本架构的若干设计思想借鉴自以下采用 MIT 许可证的开源仓库（本项目未直接拷贝其脚本或全文，仅在架构层吸收方法论并按日式二维动画与本地画布要求重新实现）：

1. **Emily2040/seedance-2.0** (MIT License)
   - 借鉴点：按控制维度划分的优先级仲裁思路、四层能力核验观（模型能力/界面可用/语法/实测遵循）、2D 动画媒介与写实摄影词隔离原则、审片裁定与单变量返工协议。
   - 安全裁切：未引入其付费 API 提交脚本、外部评测脚本及多子技能树。
2. **MrYHM/seedance-studio** (MIT License)
   - 借鉴点：纯本地离线结构校验器思路（时间码闭合、景别/时长变奏、台词语速、声音行字面常量、Slop 词拦截）以及 2.0 与 2.5 结构分化。
3. **liyue-aigc/seedance-2-5-video-director** (MIT License)
   - 借鉴点：严格 HITL 零扣费边界、模型编译层与题材导演解耦、参考素材 `preserve / do not inherit` 职责锁、以及 2.5 规格快照与延展方向歧义消解。
4. **sjj0268/seedance2.0-prompt-skill** (MIT License)
   - 借鉴点：“心理转可见物理证据”表演公理、台词触发节点与停顿换气时序设计、4.5 字/秒台词语速标尺。

## 明确排除说明

- **未收录、未复制、未转写**任何未附带开源许可证的仓库内容或包含宿主机凭证读取与外部上传行为的脚本。
- 本技能内的 `scripts/check_seedance_prompt.py` 与后端 `backend/manju/seedance_prompt.py` 均为零网络、零外部凭证、纯本地离线校验代码。
