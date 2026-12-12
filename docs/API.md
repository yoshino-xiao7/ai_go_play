# API 与 CLI 约定

启动后访问 `/docs` 和 `/openapi.json` 获取当前版本的接口定义；以运行版本 schema 和实现为准，不另维护一份容易失效的完整接口清单。

```powershell
.\.venv\Scripts\python -m manju --help
.\.venv\Scripts\python -m manju --url http://127.0.0.1:8780 project --help
Invoke-RestMethod http://127.0.0.1:8780/api/health
```

以上使用隔离服务，见 [开发环境](DEVELOPMENT.md)。

| 路径域 | 用途 |
| --- | --- |
| /api/health | 健康和运行版本 |
| /api/about | 应用身份、运行摘要和最近更新检查（仅本机读取） |
| /api/about/updates/check | POST，显式检查 GitHub 正式 Releases |
| /api/projects、/api/assets | 项目、画布、素材与版本 |
| /api/generations、/api/tasks | 生成和后台任务 |
| /api/seedance、/api/seedream | 动画提示词卡的模型规格与离线校验 |
| /api/workflows、/api/comfy | 工作流与本机引擎 |
| /api/setup | 引导与模型准备 |
| /api/share | 用户授权的账号和分享 |
| /api/share/import、/api/share/export | 从亦可广场公开作品生成本地可编辑副本或 `.manju` 项目包 |
| /api/system/shutdown | 退出预检与显式确认 |
| /api/events | SSE 变化通知 |

本地 H3 Turbo 可选工作流存放在当前资料库的 `workflows/h3-turbo/<id>.json`。例如 `studio.json` 可写为 `{"name":"工作室镜头","lora_name":"studio.safetensors","strength_model":1.0}`。文件名使用小写字母、数字、连字符或下划线，首字符为字母或数字。`lora_name` 使用 ComfyUI 模型列表中的名称。配置、模型和加载节点齐全时，该条目出现在视频卡的模型菜单。移走 JSON 后，下次打开菜单即隐藏。选择条目会在原有 Turbo 采样前加载指定的模型 LoRA，已提交任务保存当次配置。

`GET /api/video/settings` 的 `turbo_presets` 返回可用条目。以 `video_options: {"engine":"turbo","preset":"studio"}` 提交全参考视频，或通过 `GET /api/video/workflow?mode=reference&engine=turbo&preset=studio` 查看 ComfyUI API 图。

H3 请求省略时长、声音或采样参数时，使用提交时的工作流设置。用同一个 `request_id` 重放请求时沿用首次快照，显式改成不同的有效参数会返回 409 `idempotency_conflict`。已有任务可直接重放，无需迁移数据库。参考片段的 `clip_start` 省略或传入 `null` 时从头开始，`clip_end` 省略或传入 `null` 时取素材末尾。

分镜批量生成 `POST /api/projects/{project_id}/production/generate` 保留 H3 源卡的 `frame_count` 和 `h3_guides`。精确帧数按 24 fps 换算，必须覆盖镜头入点加时长。过短的镜头会在批次的 `errors` 中返回 `production_video_too_short`，不会创建该视频任务。画布预检发现工作流缺少定帧引导节点时，返回 `valid: false` 和 `video_guide_unavailable`。

`GET /api/seedance/profiles` 返回支持的 Seedance 模型配置，`GET /api/seedream/spec` 返回 Seedream 5.5 规格。将卡片的 `data.seedance_package` 或 `data.seedream_package` 作为 JSON 对象提交到对应的 `POST /api/seedance/lint` 或 `POST /api/seedream/lint`，即可离线校验提示词与参考素材配置。画布可保存 `seedance_prompt` 与 `seedream_prompt` 节点，包内的参考和结果通过 `version_id` 或 `result_version_id` 固定素材版本。

`GET /api/comfy` 返回当前引擎的状态和队列。`POST /api/comfy/start` 的空请求体或 `{}` 沿用已保存的启动配置。当状态含 `supports_start_options: true` 时，客户端还可发送 `{"auto_discover":true}`。尚未配置时，服务会使用上次停止且可验证的外部安装，或在常用位置完整扫描到唯一安装后保存并启动。没有候选时返回 `comfy_installation_not_found`。存在多个候选或有候选但扫描未完成时，返回 `comfy_installation_ambiguous` 和候选列表。用户明确选择后可发送 `installation_path` 和可选的 `port`，一次完成保存与启动。

托管实例沿用 `can_stop`。已识别的外部本机 ComfyUI 会额外返回 `external_stop_target`。客户端在用户点击停止时将这个实例标识连同 `force: false` 提交到 `POST /api/comfy/stop`，然后轮询状态直到进程退出。队列有任务或无法读取时，服务返回 HTTP 409 和 `comfy_queue_busy`。用户确认中断后，可用同一标识和 `force: true` 重试。若返回 `comfy_external_changed`，应刷新并让用户重新选择目标。旧客户端的无标识请求只作用于托管实例。

`GET /api/system/shutdown` 的 `busy` 列出正在阻止退出的本地工作。`awaiting_openai_confirmation` 单独统计已提交、响应未知且本机没有执行或结果待保存的 OpenAI 图片请求。这些记录会在重启后保留。旧版服务缺少此字段，客户端仍按该服务返回的 `busy` 判断能否退出。

服务不应直接暴露公网，浏览器跨站请求受来源检查。写入前读取现有文档并遵循 revision / request ID；冲突后处理差异。HTTP 成功不一定表示后台生成完成，应跟踪任务状态。

错误通常含 detail.code、detail.message 及相关字段；调用方按状态和错误码处理，不仅匹配中文文案。上传使用 multipart，素材路径由服务管理。CLI 的非零退出码不能忽略。

`GET /api/setup/models` 返回 `copy_bytes`、`import_disk_full` 和 `reusable_roots`。`reusable_roots` 中的 `matched` 表示大小与清单一致的文件数。客户端可使用 `PATCH /api/setup` 设置该目录为 `models_root`，再提交 `verify` 任务以核对完整 SHA-256。

亦可广场导入使用 `POST /api/share/import`，请求体为 `{"link":"亦可公开作品链接"}`，返回新建的本地项目及跳过的历史素材数 `omitted_history`。`GET /api/share/export?link=…` 返回含素材的 `.manju` 文件，适用于既有项目包导入接口。服务只读取所配置亦可站点的公开快照，并校验对象存储下载的内容哈希。只有封面而无可下载文件的历史视频会省略。缺少画布正在引用的素材时，导入失败且不会建立项目。

接口路径、字段、默认值、错误码或状态机变化须说明迁移方式并测试。旧后端与新前端并存要提供明确兼容或更新提示；退出先保存，有任务时拒绝，不用强杀替代。

## GitHub 更新检查

`GET /api/about` 不访问外网；当前版本来自 `manju.__version__`，与 health 及发布校验一致。运行摘要只含系统类型、架构、Python 与应用版本，不含主机名、资料库路径或账号。

`POST /api/about/updates/check` 由本机服务匿名读取固定上游 `yoshino-xiao7/ai_go_play` 的 `/releases/latest`，不接收自定义地址或令牌，不上传工程信息。接口只返回正式的 `X.Y.Z` / `vX.Y.Z` 发布，按数字比较版本，不把分支提交或预发布视为更新。

返回 `status` 为 `available`、`up_to_date`、`ahead` 或 `unavailable`，并提供 `checked_at`、`cached`、`retry_after_seconds` 和可空的 `latest`（版本、日期、说明、官方发布链接）。上游错误也以 HTTP 200 返回检查结果，调用方必须判断 `status`；404 表示无可公开访问的 Release，无法区分未发布与私有仓库，不能展示“已是最新版”。网络、超时、限流、格式错误均有独立 `reason`。

单次连接超时 10 秒，响应上限 1 MiB，说明上限 20,000 字符，以纯文本显示。每个服务实例串行合并并发检查，成功缓存 5 分钟，失败至少缓存 1 分钟，限流按响应头最多等待 1 小时；缓存只在内存，不进行后台轮询。此接口不下载、不执行、不安装更新。GitHub API 约定参见 [官方 Releases 文档](https://docs.github.com/en/rest/releases/releases#get-the-latest-release)。
