# 测试与验收

| 层次 | 内容 | 是否代表 GPU 实测 |
| --- | --- | --- |
| 单元 / API | 状态、事务、路径、错误与协议 | 否 |
| 类型与构建 | TypeScript、打包、锁文件 | 否 |
| 浏览器 | 交互、保存、恢复、播放、窄屏 | 否 |
| 隔离安装 | 空环境、中文路径、重试、包完整性 | 否 |
| 实际生成 | 指定模型、节点、参数及真实输出 | 仅覆盖实际用例 |

## 命令

```powershell
.\.venv\Scripts\python -m pytest -q
npm --prefix frontend ci
npm --prefix frontend run build
node --test tests/governance.test.cjs
node --experimental-strip-types --test tests/generation-messages.test.ts
node --experimental-strip-types --test tests/round-snapshots.test.ts
node --experimental-strip-types --test tests/canvas-node-geometry.test.ts tests/visible-bezier.test.ts tests/nearby-canvas-posters.test.ts
.\.venv\Scripts\python scripts/check_docs.py
.\.venv\Scripts\python scripts/check_agent_skills.py
.\.venv\Scripts\python scripts/check_release.py
```

`tests/round-snapshots.test.ts` 直接导入前端 `roundSnapshots.ts`，用于检查“结果轮次”回填是否只从服务端快照恢复：包括 H3 精确帧数、参考的 fit/purpose/use_audio/crop/clip、深拷贝，以及清除未确认的提交。它需要 Node 22 的类型擦除，目前尚未接入 CI，需要在本地执行。

CI quality 在 Windows、Python 3.12、Node 22 上执行，准备 FFmpeg，不持有用户资料库、模型或云端账户，不把模拟调用算作 GPU 验收。

画布几何测试覆盖多选拖动、调整尺寸、折叠分组和视口边界处的长连线。浏览器性能复测使用同一快照和初始视口，分别记录单卡拖动、多选拖动、平移和滚轮缩放的耗时与 P95 帧间隔。测量条件及结果见[大画布交互与草稿验证](../release/CANVAS-PERFORMANCE-VALIDATION.md)。

前端构建完成后，在装有 Python Playwright 和 Edge 的机器上运行 `python tests/canvas-pan.browser.py`。脚本在浏览器内模拟一个 201 节点工程，用右键、中键、空格加左键和平移工具往返拖动。每次换向前按住不动 260 毫秒，检查手势期间装饰保持暂停、松开后恢复、视口准确归位，且没有工程写入。

使用同一生产构建运行 `python tests/canvas-edge-layer.browser.py`（还需要 Pillow 和支持 WebM/VP8 的 FFmpeg），检查普通线和选中线横穿图片、文字与视频卡时的像素和点击目标。卡片之间、展开分组与空画框内部可以选线，内容卡、折叠组和分镜卡在连线上方。置顶和置底调整同层节点之间的顺序。

`python tests/subject-media-picker.browser.py` 使用 Edge 和 Pillow，检查主体图片与音频选择、不同尺寸缩略图、窄屏分页和选用状态。`python tests/comfy-panel.browser.py` 使用 Edge 和模拟服务，检查首次启动、选择多个安装、保存并启动、与旧版服务的兼容性，以及停止外部实例时的队列确认、实例更换和错误提示。`tests/test_comfy.py` 另用独立端口和子进程验证发现安装、启动、停止和再次启动。

`python tests/seedance-legacy-card.browser.py` 使用 Edge 和模拟画布，验证缺少部分字段的 Seedance 卡片可打开并编辑，已有提示词、参考槽位和验收记录可保留。

发布验收使用 GitHub Windows CI。PR 和 main 的质量检查会从候选 ZIP 解压并启动工作台，核对哈希、首次安装状态、Web 页面与退出。未覆盖范围逐版写入发布说明。详见[发布手册](RELEASING.md)。

创作技能检查离线核对九个入口、项目技能参考文档、来源包、逐文件哈希与原文解封。`happywan-pe` 只保留上游 `SKILL.md`，检查时按根目录 `skills-lock.json` 核对来源、`computedHash` 和 `wellKnownDigest`。在 Git 工作区，只有锁文件登记且目录内全部文件均未被 Git 跟踪的额外技能才视为本机安装。

`tests/test_agent_skills.py` 按打包器的 Git 文件清单复制独立目录，检查新用户读取和缺包错误。打包器要求项目技能文件与锁文件全部被 Git 收录，Windows 候选 ZIP 解压后再次使用包内 Python 检查。解压目录只允许这九个入口。这些检查不覆盖 Agent 创作质量或 GPU 生成，调用方式见 [使用手册](AGENT_SKILLS.md)。

剪辑回归使用真实 FFmpeg。运行 `python -m pytest -q tests/test_timeline.py tests/test_production.py` 可逐帧验证交替色块的切点，检查单帧片段、音轨、字幕和导出时长。存储回归见 `tests/test_library.py`，其中迁移失败用例会重启服务，检查维护期间的写入限制、继续与取消操作，以及原件能否读取。

## 按修改选取证据

画布覆盖拖动、保存失败、冲突、草稿、撤销和大节点规模；存储覆盖重复请求、并发、路径和迁移；安装覆盖缺依赖、取消和恢复；退出覆盖任务拒绝、进程归属、端口和数据保留；治理覆盖错误目标、伪装分支、非所有者、过期 SHA 和错误版本；发布覆盖候选 SHA、ZIP 内容、校验值与旧版本不可覆盖。

## 专项 GPU 排查

先等待现有创作任务完成，再使用隔离资料库和验收项目。记录模型哈希、节点版本、参数、硬件、输入、输出、耗时和失败原因。验证解码、时长、音轨、浏览器播放；自动逐帧检测不能替代视觉审阅。

历史结果见 [生成验收](../release/GENERATION-VALIDATION.md)，作为对应环境和版本的功能排查参考。
