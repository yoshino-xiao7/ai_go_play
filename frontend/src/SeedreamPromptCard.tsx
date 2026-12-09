import { useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Image as ImageIcon,
  Link2,
  Palette,
  Trash2,
  Upload,
  XCircle,
} from "lucide-react";
import { api, mediaUrl, uploadAsset } from "./api";
import StudioSelect from "./StudioSelect";

export type SeedreamTaskType =
  | "character_sheet"
  | "scene_camera_base"
  | "storyboard_keyframe"
  | "seedance_first_frame"
  | "seedance_last_frame"
  | "local_edit";
export type SeedreamGenMode = "t2i" | "i2i";
export type SeedreamResolution = "1.5K" | "2K" | "3K";
export type SeedreamAspectRatio = "1:1" | "3:4" | "16:9" | "4:3" | "9:16" | "2:3" | "3:2" | "21:9";
export type SeedreamBackground = "auto" | "opaque" | "transparent";
export type SeedreamRefRole =
  | "edit_source"
  | "scene_base"
  | "character_sheet"
  | "outfit_ref"
  | "prop_ref"
  | "style_ref"
  | "first_frame_anchor";
export type SeedreamHandoffRole = "none" | "first_frame" | "last_frame" | "character_identity" | "scene_layout";
export type SeedreamVerdict = "pending" | "keep" | "local_edit" | "re_roll" | "targeted_rewrite" | "rebuild_upstream";
export type SeedreamAttribution = "" | "L1_space" | "L2_refs" | "L3_edit_scope" | "L4_prompt_style" | "L5_anatomy_grounding";

export type SeedreamReference = {
  slot: string;
  version_id: string;
  title: string;
  role: SeedreamRefRole;
  preserve: string[];
  do_not_inherit: string[];
};

export type SeedreamCriterion = {
  id: string;
  category: "spatial" | "anime" | "grounding" | "editing" | "handoff";
  text: string;
  checked: boolean;
};

export type SeedreamLintIssue = { code: string; message: string };
export type SeedreamLintReport = {
  status: "pass" | "warn" | "error";
  model: string;
  task_type: string;
  char_count: number;
  errors: SeedreamLintIssue[];
  warnings: SeedreamLintIssue[];
};

export type SeedreamPackage = {
  schema_version: 1;
  model: "seedream_5.5";
  task_type: SeedreamTaskType;
  gen_mode: SeedreamGenMode;
  resolution: SeedreamResolution;
  aspect_ratio: SeedreamAspectRatio;
  background: SeedreamBackground;
  prompt_zh: string;
  references: SeedreamReference[];
  edit_scope: string;
  preserve_list: string[];
  allow_text: boolean;
  seedance_handoff: {
    role: SeedreamHandoffRole;
    target_seedance_node_id: string;
  };
  acceptance_criteria: SeedreamCriterion[];
  result_version_id: string | null;
  review_verdict: SeedreamVerdict;
  attribution_layer: SeedreamAttribution;
  review_notes: string;
};

type StoredSeedreamReference = Partial<Omit<SeedreamReference, "version_id">> & {
  version_id?: string | null;
};

export type StoredSeedreamPackage = Partial<Omit<SeedreamPackage, "references" | "seedance_handoff">> & {
  references?: StoredSeedreamReference[] | null;
  seedance_handoff?: Partial<SeedreamPackage["seedance_handoff"]> | null;
};

export type IncomingSeedreamRef = {
  version_id: string;
  title: string;
};

const taskLabels: Record<SeedreamTaskType, string> = {
  character_sheet: "角色三视图/资产",
  scene_camera_base: "机位空镜底图",
  storyboard_keyframe: "分镜构图静帧",
  seedance_first_frame: "Seedance 首帧",
  seedance_last_frame: "Seedance 尾帧",
  local_edit: "局部精准编辑",
};

const bgLabels: Record<SeedreamBackground, string> = {
  auto: "背景:自动",
  opaque: "背景:不透明(修图稳)",
  transparent: "背景:透明RGBA",
};

const refRoleLabels: Record<SeedreamRefRole, string> = {
  edit_source: "编辑底图",
  scene_base: "机位底图",
  character_sheet: "角色设定",
  outfit_ref: "服装参考",
  prop_ref: "道具参考",
  style_ref: "画风参考",
  first_frame_anchor: "首帧锚点",
};

const handoffLabels: Record<SeedreamHandoffRole, string> = {
  none: "独立静帧资产",
  first_frame: "联动 Seedance · 首帧 (@图片1)",
  last_frame: "联动 Seedance · 尾帧 (@图片2)",
  character_identity: "联动 Seedance · 角色参考",
  scene_layout: "联动 Seedance · 场景参考",
};

const verdictLabels: Record<SeedreamVerdict, string> = {
  pending: "待验收",
  keep: "通过采用",
  local_edit: "局部精修",
  re_roll: "同配重抽",
  targeted_rewrite: "定位改写",
  rebuild_upstream: "退回上游",
};

const attributionLabels: Record<SeedreamAttribution, string> = {
  "": "无归因",
  L1_space: "L1 空间推导",
  L2_refs: "L2 参考冲突",
  L3_edit_scope: "L3 编辑范围",
  L4_prompt_style: "L4 提示词画风",
  L5_anatomy_grounding: "L5 解剖落地",
};

const categoryLabels: Record<SeedreamCriterion["category"], string> = {
  spatial: "空间",
  anime: "画风",
  grounding: "落地",
  editing: "修图",
  handoff: "衔接",
};

export function renumberSeedreamReferences(refs: SeedreamReference[]): SeedreamReference[] {
  return refs.map((ref, idx) => ({ ...ref, slot: `图${idx + 1}` }));
}

export function defaultSeedreamPackage(taskType: SeedreamTaskType = "seedance_first_frame"): SeedreamPackage {
  const isEdit = taskType === "local_edit" || taskType === "seedance_last_frame";
  return {
    schema_version: 1,
    model: "seedream_5.5",
    task_type: taskType,
    gen_mode: isEdit ? "i2i" : "t2i",
    resolution: "2K",
    aspect_ratio: "16:9",
    background: isEdit ? "opaque" : "auto",
    prompt_zh: "",
    references: [],
    edit_scope: "",
    preserve_list: [],
    allow_text: false,
    seedance_handoff: {
      role: taskType === "seedance_first_frame" ? "first_frame" : taskType === "seedance_last_frame" ? "last_frame" : "none",
      target_seedance_node_id: "",
    },
    acceptance_criteria: [
      { id: "SP", category: "spatial", text: "空间按导演技能验收规程逐项通过（左右、建筑尺子、光向等）；审看备注写规程编号（如“规程 S4”）", checked: false },
      { id: "A1", category: "anime", text: "纯净日式二维赛璐珞画风，角色发型/不对称饰物准确，无多余文字水印", checked: false },
      { id: "G1", category: "grounding", text: "手指与道具接触自然、全身鞋底稳踩地面；局部编辑非改区零漂移", checked: false },
    ],
    result_version_id: null,
    review_verdict: "pending",
    attribution_layer: "",
    review_notes: "",
  };
}

type Props = {
  projectId: string;
  value?: StoredSeedreamPackage;
  locked?: boolean;
  incomingRefs: IncomingSeedreamRef[];
  onChange: (next: SeedreamPackage) => void;
  onAssetsChange?: () => void;
};

export function SeedreamPromptFields({ projectId, value: storedValue, locked, incomingRefs, onChange, onAssetsChange }: Props) {
  const value = useMemo<SeedreamPackage>(() => {
    const defaults = defaultSeedreamPackage(storedValue?.task_type);
    if (!storedValue) return defaults;

    const handoff = storedValue.seedance_handoff;
    const isEdit = defaults.task_type === "local_edit" || defaults.task_type === "seedance_last_frame";
    return {
      ...defaults,
      ...storedValue,
      seedance_handoff: {
        ...handoff,
        role: handoff?.role ?? defaults.seedance_handoff.role,
        target_seedance_node_id: handoff?.target_seedance_node_id ?? defaults.seedance_handoff.target_seedance_node_id,
      },
      references: (storedValue.references ?? []).map((ref, index) => ({
        ...ref,
        slot: ref.slot ?? `图${index + 1}`,
        version_id: ref.version_id ?? "",
        title: ref.title ?? "",
        role: ref.role ?? (isEdit && index === 0 ? "edit_source" : "scene_base"),
        preserve: ref.preserve ?? [],
        do_not_inherit: ref.do_not_inherit ?? [],
      })),
    };
  }, [storedValue]);

  const [copied, setCopied] = useState(false);
  const [lint, setLint] = useState<SeedreamLintReport | null>(null);
  const [linting, setLinting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [qcOpen, setQcOpen] = useState(false);
  const [statusError, setStatusError] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);

  const patch = (partial: Partial<SeedreamPackage>) => {
    onChange({ ...value, ...partial, model: "seedream_5.5" });
  };

  const charCount = value.prompt_zh.replace(/\s+/g, "").length;
  const checkedCount = value.acceptance_criteria.filter(item => item.checked).length;
  const preserveText = value.preserve_list.join("\n");

  async function copyPrompt() {
    if (!value.prompt_zh.trim()) return;
    try {
      await navigator.clipboard.writeText(value.prompt_zh);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setStatusError("剪贴板复制失败，请手动全选文本框复制。");
    }
  }

  async function runOfflineLint() {
    setLinting(true);
    setStatusError("");
    try {
      const report = await api<SeedreamLintReport>("/api/seedream/lint", {
        method: "POST",
        body: JSON.stringify({
          prompt_zh: value.prompt_zh,
          model: "seedream_5.5",
          task_type: value.task_type,
          gen_mode: value.gen_mode,
          resolution: value.resolution,
          aspect_ratio: value.aspect_ratio,
          background: value.background,
          references: value.references,
          edit_scope: value.edit_scope,
          preserve_list: value.preserve_list,
          allow_text: value.allow_text,
        }),
      });
      setLint(report);
    } catch (error) {
      setStatusError(error instanceof Error ? error.message : String(error));
    } finally {
      setLinting(false);
    }
  }

  function syncIncomingReferences() {
    if (locked || !incomingRefs.length) return;
    const existing = new Set(value.references.map(ref => ref.version_id));
    const next: SeedreamReference[] = [...value.references];
    for (const incoming of incomingRefs) {
      if (existing.has(incoming.version_id)) continue;
      if (next.length >= 10) break;
      const role: SeedreamRefRole =
        next.length === 0 && (value.task_type === "local_edit" || value.task_type === "seedance_last_frame")
          ? "edit_source"
          : next.length === 0
            ? "scene_base"
            : "character_sheet";
      next.push({
        slot: "",
        version_id: incoming.version_id,
        title: incoming.title,
        role,
        preserve: [],
        do_not_inherit: [],
      });
    }
    patch({
      gen_mode: next.length > 0 ? "i2i" : value.gen_mode,
      references: renumberSeedreamReferences(next),
    });
  }

  function moveRef(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (locked || target < 0 || target >= value.references.length) return;
    const next = value.references.slice();
    const [item] = next.splice(index, 1);
    next.splice(target, 0, item);
    patch({ references: renumberSeedreamReferences(next) });
  }

  function removeRef(index: number) {
    if (locked) return;
    patch({ references: renumberSeedreamReferences(value.references.filter((_, i) => i !== index)) });
  }

  function updateRefRole(index: number, role: SeedreamRefRole) {
    if (locked) return;
    patch({ references: value.references.map((item, i) => (i === index ? { ...item, role } : item)) });
  }

  async function importResultImage(file: File | undefined) {
    if (!file || locked) return;
    setImporting(true);
    setStatusError("");
    try {
      const asset = await uploadAsset(file, { projectId });
      const versionId = asset.imported_version_id || asset.current_version_id;
      patch({ result_version_id: versionId });
      onAssetsChange?.();
    } catch (error) {
      setStatusError(error instanceof Error ? error.message : String(error));
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="seedance-card-body nodrag nopan nowheel" onPointerDown={event => event.stopPropagation()}>
      <div className="seedream-spec-banner" title="以火山方舟与本地 dreamina-canvas 官方 Seedream 5.5 规格为准">
        <Palette size={13} />
        <span>Seedream 5.5 · 日式二维动画导演</span>
        <span className="seedance-char-pill">{charCount} 字</span>
      </div>

      <div className="seedance-spec-grid">
        <StudioSelect
          aria-label="生图任务类型"
          value={value.task_type}
          disabled={locked}
          onChange={event => {
            const nextTask = event.target.value as SeedreamTaskType;
            const isEdit = nextTask === "local_edit" || nextTask === "seedance_last_frame";
            const nextHandoff: SeedreamHandoffRole =
              nextTask === "seedance_first_frame"
                ? "first_frame"
                : nextTask === "seedance_last_frame"
                  ? "last_frame"
                  : nextTask === "character_sheet"
                    ? "character_identity"
                    : nextTask === "scene_camera_base"
                      ? "scene_layout"
                      : value.seedance_handoff.role;
            patch({
              task_type: nextTask,
              gen_mode: isEdit ? "i2i" : value.gen_mode,
              background: isEdit ? "opaque" : value.background,
              seedance_handoff: { ...value.seedance_handoff, role: nextHandoff },
            });
          }}
        >
          {(Object.keys(taskLabels) as SeedreamTaskType[]).map(id => (
            <option key={id} value={id}>{taskLabels[id]}</option>
          ))}
        </StudioSelect>

        <StudioSelect
          aria-label="生成模式"
          value={value.gen_mode}
          disabled={locked}
          onChange={event => patch({ gen_mode: event.target.value as SeedreamGenMode })}
        >
          <option value="t2i">文生图 t2i</option>
          <option value="i2i">参考/编辑 i2i</option>
        </StudioSelect>

        <StudioSelect
          aria-label="官方分辨率"
          value={value.resolution}
          disabled={locked}
          onChange={event => patch({ resolution: event.target.value as SeedreamResolution })}
        >
          <option value="1.5K">1.5K</option>
          <option value="2K">2K (推荐)</option>
          <option value="3K">3K</option>
        </StudioSelect>

        <StudioSelect
          aria-label="画幅比例"
          value={value.aspect_ratio}
          disabled={locked}
          onChange={event => patch({ aspect_ratio: event.target.value as SeedreamAspectRatio })}
        >
          {(["16:9", "9:16", "1:1", "3:4", "4:3", "2:3", "3:2", "21:9"] as SeedreamAspectRatio[]).map(r => (
            <option key={r} value={r}>{r}</option>
          ))}
        </StudioSelect>

        <StudioSelect
          aria-label="背景模式"
          value={value.background}
          disabled={locked}
          onChange={event => patch({ background: event.target.value as SeedreamBackground })}
        >
          {(Object.keys(bgLabels) as SeedreamBackground[]).map(id => (
            <option key={id} value={id}>{bgLabels[id]}</option>
          ))}
        </StudioSelect>

        <StudioSelect
          aria-label="Seedance 联动角色"
          value={value.seedance_handoff.role}
          disabled={locked}
          onChange={event => patch({ seedance_handoff: { ...value.seedance_handoff, role: event.target.value as SeedreamHandoffRole } })}
        >
          {(Object.keys(handoffLabels) as SeedreamHandoffRole[]).map(id => (
            <option key={id} value={id}>{handoffLabels[id]}</option>
          ))}
        </StudioSelect>
      </div>

      <div className="seedance-section">
        <div className="seedance-section-head">
          <span>参考图顺序（{value.references.length}/10）</span>
          {incomingRefs.length > 0 && !locked && (
            <button type="button" className="seedance-inline-btn" onClick={syncIncomingReferences}>
              <Link2 size={12} />同步连线 ({incomingRefs.length})
            </button>
          )}
        </div>
        {value.references.length === 0 ? (
          <p className="seedance-empty-hint">连线角色/机位底图至本卡后点「同步连线」，按序生成 图1..图10 槽位。</p>
        ) : (
          <div className="seedance-ref-list">
            {value.references.map((ref, idx) => (
              <div key={`${ref.slot}-${ref.version_id || idx}`} className="seedance-ref-row">
                <span className="seedance-slot-badge">{ref.slot}</span>
                {ref.version_id && (
                  <img className="seedance-ref-thumb" src={mediaUrl(ref.version_id)} alt={ref.title || ref.slot} loading="lazy" />
                )}
                <div className="seedance-ref-meta">
                  <strong title={ref.title}>{ref.title || "未命名参考图"}</strong>
                  {ref.do_not_inherit.length > 0 && <small>禁迁：{ref.do_not_inherit.join("、")}</small>}
                </div>
                <StudioSelect
                  aria-label={`${ref.slot} 职责`}
                  value={ref.role}
                  disabled={locked}
                  onChange={event => updateRefRole(idx, event.target.value as SeedreamRefRole)}
                >
                  {(Object.keys(refRoleLabels) as SeedreamRefRole[]).map(role => (
                    <option key={role} value={role}>{refRoleLabels[role]}</option>
                  ))}
                </StudioSelect>
                {!locked && (
                  <div className="seedance-ref-actions">
                    <button type="button" aria-label="上移" disabled={idx === 0} onClick={() => moveRef(idx, -1)}><ArrowUp size={12} /></button>
                    <button type="button" aria-label="下移" disabled={idx === value.references.length - 1} onClick={() => moveRef(idx, 1)}><ArrowDown size={12} /></button>
                    <button type="button" aria-label="移除" onClick={() => removeRef(idx)}><Trash2 size={12} /></button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="seedance-section">
        <div className="seedance-section-head">
          <span>修改范围 &amp; 保持不变清单</span>
        </div>
        <div className="seedream-edit-pair">
          <input
            type="text"
            className="seedream-scope-input"
            disabled={locked}
            placeholder="修改范围（如：仅将右侧角色右手改为轻握裙摆、视线垂向右下方）"
            value={value.edit_scope}
            onChange={event => patch({ edit_scope: event.target.value })}
          />
          <textarea
            className="seedance-notes-box"
            rows={2}
            disabled={locked}
            placeholder="保持不变清单（每行一项：如 机位视角与构图 / 窗台与长椅齐平结构 / 角色发型与右侧发夹）"
            value={preserveText}
            onChange={event =>
              patch({
                preserve_list: event.target.value
                  .split(/\r?\n/)
                  .map(line => line.trim())
                  .filter(Boolean),
              })
            }
          />
        </div>
      </div>

      <div className="seedance-section">
        <div className="seedance-section-head">
          <span>即梦中文提示词（Seedream 5.5）</span>
          <div className="seedance-head-actions">
            <button type="button" className="seedance-inline-btn" disabled={linting} onClick={() => void runOfflineLint()}>
              <ClipboardCheck size={12} />{linting ? "校验中…" : "离线自检"}
            </button>
            <button type="button" className="seedance-copy-btn" disabled={!value.prompt_zh.trim()} onClick={() => void copyPrompt()}>
              {copied ? <Check size={12} /> : <Copy size={12} />}
              {copied ? "已复制" : "一键复制"}
            </button>
          </div>
        </div>
        <textarea
          className="seedance-prompt-box"
          rows={5}
          disabled={locked}
          placeholder="在此编写或由 seedream-5-5-anime-director 编译写入即梦中文提示词……"
          value={value.prompt_zh}
          onChange={event => patch({ prompt_zh: event.target.value })}
        />
        {lint && (
          <div className={`seedance-lint-box is-${lint.status}`}>
            <div className="seedance-lint-summary">
              {lint.status === "pass" && <><CheckCircle2 size={13} /><span>Seedream 5.5 离线自检通过（{lint.char_count} 字）</span></>}
              {lint.status === "warn" && <><AlertTriangle size={13} /><span>通过但有 {lint.warnings.length} 项优化提示</span></>}
              {lint.status === "error" && <><XCircle size={13} /><span>命中 {lint.errors.length} 项红线错误</span></>}
            </div>
            {(lint.errors.length > 0 || lint.warnings.length > 0) && (
              <ul>
                {lint.errors.map((e, i) => <li key={`e-${i}`} className="is-err">[ERROR] {e.message}</li>)}
                {lint.warnings.map((w, i) => <li key={`w-${i}`} className="is-warn">[WARN] {w.message}</li>)}
              </ul>
            )}
          </div>
        )}
      </div>

      <div className="seedance-section">
        <div className="seedance-section-head">
          <span>视觉验收标准（{checkedCount}/{value.acceptance_criteria.length}）</span>
          <button type="button" className="seedance-inline-btn" onClick={() => setQcOpen(open => !open)}>
            {qcOpen ? "收起验图" : "展开验图与回导"}
          </button>
        </div>
        <div className="seedance-criteria-list">
          {value.acceptance_criteria.map((item, idx) => (
            <label key={item.id || idx} className="seedance-criterion">
              <input
                type="checkbox"
                checked={item.checked}
                disabled={locked}
                onChange={event => {
                  const next = value.acceptance_criteria.map((entry, i) =>
                    i === idx ? { ...entry, checked: event.target.checked } : entry,
                  );
                  patch({ acceptance_criteria: next });
                }}
              />
              <span className="seedance-cat-tag">{categoryLabels[item.category]}</span>
              <span>{item.text}</span>
            </label>
          ))}
        </div>

        {qcOpen && (
          <div className="seedance-qc-panel">
            <div className="seedance-qc-row">
              <input
                ref={fileInput}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                hidden
                onChange={event => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  void importResultImage(file);
                }}
              />
              <button
                type="button"
                className="seedance-inline-btn"
                disabled={locked || importing}
                onClick={() => fileInput.current?.click()}
              >
                <Upload size={12} />{importing ? "导入中…" : value.result_version_id ? "替换结果图" : "导入 Seedream 成图"}
              </button>
              {value.result_version_id && (
                <span className="seedance-result-badge"><ImageIcon size={12} />已绑定 · 可连线至 Seedance 卡</span>
              )}
            </div>

            {value.result_version_id && (
              <img
                className="seedream-result-preview"
                src={mediaUrl(value.result_version_id)}
                alt="Seedream 5.5 生成结果"
                loading="lazy"
              />
            )}

            <div className="seedance-qc-selects">
              <StudioSelect
                aria-label="视觉验收裁定"
                value={value.review_verdict}
                disabled={locked}
                onChange={event => patch({ review_verdict: event.target.value as SeedreamVerdict })}
              >
                {(Object.keys(verdictLabels) as SeedreamVerdict[]).map(key => (
                  <option key={key} value={key}>{verdictLabels[key]}</option>
                ))}
              </StudioSelect>
              <StudioSelect
                aria-label="错误归因层级"
                value={value.attribution_layer}
                disabled={locked}
                onChange={event => patch({ attribution_layer: event.target.value as SeedreamAttribution })}
              >
                {(Object.keys(attributionLabels) as SeedreamAttribution[]).map(key => (
                  <option key={key || "none"} value={key}>{attributionLabels[key]}</option>
                ))}
              </StudioSelect>
            </div>
            <textarea
              className="seedance-notes-box"
              rows={2}
              disabled={locked}
              placeholder="记录 S1-S12 空间依据、手脚落地检查或下轮单变量修改点……"
              value={value.review_notes}
              onChange={event => patch({ review_notes: event.target.value })}
            />
          </div>
        )}
      </div>

      {statusError && <p className="seedance-error-msg">{statusError}</p>}
    </div>
  );
}
