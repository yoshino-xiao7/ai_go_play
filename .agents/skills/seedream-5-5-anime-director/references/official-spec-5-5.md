# Seedream 5.5 官方技术规格与本地执行契约（P1 最高权威）

> 本文件汇总火山引擎方舟官方文档（`doubao-seedream-5-5`）与本机已安装 `dreamina-canvas model seedream_5.5 --format json` 实测 schema。若服务端版本更新导致界面参数变化，以实时查询结果为准。

## 一、实测核心参数表（Seedream 5.5）

| 参数 | Seedream 5.5 官方/实测支持值 | 工程默认值（日式二维动画） | 旧版废弃/禁止项（严禁盲目套用） |
|---|---|---|---|
| `model` | `seedream_5.5`（方舟 ID 如 `doubao-seedream-5-5-261028`） | `seedream_5.5` | 禁止退回 `seedream_4.5` / `seedream_5.0_lite` |
| `mode` | `t2i`（文生图）、`i2i`（图生图/局部编辑/多图融合） | 新建用 `t2i`，参考/编辑用 `i2i` | — |
| `resolution` | **`1.5K`、`2K`、`3K`**（`1.5K` 非会员可用；`2K`/`3K` 会员档） | 探索 `1.5K` → 定稿 **`2K`**（精细三视图/场景底图可用 `3K`） | **禁用 `4K` 预设与 `1K` 预设**（5.5 易报参数错误） |
| `aspect_ratio` | `1:1`、`3:4`、`16:9`、`4:3`、`9:16`、`2:3`、`3:2`、`21:9` | 分镜/首尾帧与视频画幅对齐（默认 `16:9`）；角色立绘 `3:4` 或 `2:3`；三视图 `16:9` | 禁止把比例/分辨率写进提示词正文替代面板参数 |
| `background` | **`auto`、`opaque`、`transparent`** | 常规画面 `auto`；**多轮局部编辑强制 `opaque`**；透明贴纸/立绘抠图/道具件用 **`transparent`** | 区分“透明背景（RGBA）”与“半透明材质（玻璃/薄纱）” |
| `prompt` | 自然语言文本，上限 **5000 字符** | 推荐简洁自然语言 **120–450 字**（复杂多参考/局部编辑可至 700 字） | 禁止 Tag 沙拉（逗号关键词堆砌） |
| 参考图上限 | **`i2i` 严格 1–10 张**（单图 ≤50 MB，≤8192×8192 px） | 日式二维动画稳定推荐 **1–5 张**（超 6 张易引发画风或身份竞争） | **禁止套用旧版 4.5/5.0-lite 的 14 图 `i2i` 上限** |
| 明确禁用参数 | — | — | `quality`（forbidden）、`stylize`（forbidden）、`seed`（5.5 不支持确定性种子）、`sequential_image_generation`（旧版组图参数，5.5 不支持） |

## 二、Seedream 5.5 官方提示词核心规范

1. **自然语言完整句子优先**：采用 `[画面用途/媒介] + [主体与动作/姿态] + [空间与环境] + [光影与色彩] + [构图与视角] + [精确文字/保留约束]` 的连贯中文段落，不用孤立关键词拼盘。
2. **精确文字必须加双引号**：画面内确需出现的招牌、黑板字、徽章文字必须用 `""` 包裹并说明位置与版式（如 `教室门牌上写着 "2-B"`）；**动画首尾帧默认不要多余文字与水印**，显式声明“画面无任何文字、字幕、对白框与水印”。
3. **局部编辑与多轮修改公式（Seedream 5.5 核心强项）**：
   - 5.5 支持像素级非编辑区保持（上百轮连续编辑不易漂移）。
   - 必须明确写清：**① 目标对象与位置 → ② 具体增删改动作 → ③ 保持不变清单**（背景、构图、机位、光线、角色其余部位）。
   - 多轮修改时，始终以上一轮确认后的 RGB 成图作为输入，设置 `background: opaque`，每轮只改 1 处核心变量。
4. **参数不进正文**：`2K`、`3K`、`16:9`、`--ar` 等参数通过工具参数或画布面板设置，不在提示词正文里写“4K超清/8K画质”。

## 三、本地生图执行边界（已有 CLI 能力复用）

- **人工交付优先**：任何任务均可先写入 `ai_go_play` 画布的 `seedream_prompt` 节点，展示中文提示词、参考图顺序、参数、修改范围、保持不变清单与验收标准。
- **允许调用本机 `dreamina-canvas` CLI 执行生图（仅限 `seedream_5.5`）**：
  - 当用户明确授权直接生成图片时，调用本机已安装的 `dreamina-canvas`：
    - 文生图：`node create image --project-id '<画布ID>' --mode t2i --model seedream_5.5 --ratio 16:9 --resolution 2K --count 1 --prompt '<提示词>' --run --non-interactive --format json`
    - 参考图/局部编辑：`node create image --project-id '<画布ID>' --mode i2i --model seedream_5.5 --ratio 16:9 --resolution 2K --background opaque ...`
  - 生成完成后通过 `operation wait` + `resource download` 下载原件，并通过 `ai-go-play-canvas` 导入本地画布并绑定至 `seedream_prompt.result_version_id`。
  - 生图步骤只运行 Seedream 5.5 图片任务。画布同步可按全局规则使用不带 `--run` 的 `node create video` / `node edit video` 保存原生视频草稿和连线，视频由用户提交。严禁引入未经审计的第三方生图脚本。
