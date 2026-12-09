import { useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Film,
  Link2,
  ShieldCheck,
  Trash2,
  Upload,
  XCircle,
} from "lucide-react";
import { api, mediaUrl, uploadAsset } from "./api";
import StudioSelect from "./StudioSelect";

export type SeedanceModel = "seedance-2.5-flash" | "seedance-2.0-fast" | "seedance-2.0-mini";
export type SeedanceGenMode = "i2v" | "flf2v" | "r2v" | "extend" | "t2v";
export type SeedanceShotMode = "single_shot" | "multi_beat";
export type SeedanceRefRole =
  | "first_frame"
  | "last_frame"
  | "character_identity"
  | "scene_layout"
  | "motion_ref"
  | "audio_ref"
  | "style_ref";
export type SeedanceVerdict =
  | "pending"
  | "keep"
  | "fix_in_post"
  | "local_edit"
  | "re_roll"
  | "targeted_rewrite"
  | "split_or_upgrade";
export type SeedanceAttribution =
  | ""
  | "L1_space"
  | "L2_keyframe"
  | "L3_references"
  | "L4_prompt"
  | "L5_model_limit";

export type SeedanceReference = {
  slot: string;
  media_type: "image" | "video" | "audio";
  version_id: string;
  title: string;
  role: SeedanceRefRole;
  preserve: string[];
  do_not_inherit: string[];
  effective_range?: string;
};

export type SeedanceCriterion = {
  id: string;
  category: "spatial" | "anime" | "acting" | "continuity" | "audio";
  text: string;
  checked: boolean;
};

export type SeedanceLintIssue = { code: string; message: string };
export type SeedanceLintReport = {
  status: "pass" | "warn" | "error";
  target_model: string;
  char_count: number;
  errors: SeedanceLintIssue[];
  warnings: SeedanceLintIssue[];
};

export type SeedancePackage = {
  schema_version: 1;
  execution_mode: "human_in_the_loop_only";
  target_model: SeedanceModel;
  gen_mode: SeedanceGenMode;
  shot_mode: SeedanceShotMode;
  duration_sec: number;
  resolution: "480p" | "720p" | "1080p";
  aspect_ratio: "16:9" | "9:16" | "1:1" | "4:3" | "3:4" | "21:9";
  prompt_zh: string;
  references: SeedanceReference[];
  continuity: {
    prev_node_id: string;
    prev_observed_end_state: string;
    expected_end_state: string;
  };
  allow_bgm: boolean;
  allow_subtitles: boolean;
  acceptance_criteria: SeedanceCriterion[];
  result_version_id: string | null;
  review_verdict: SeedanceVerdict;
  attribution_layer: SeedanceAttribution;
  review_notes: string;
};

type StoredSeedanceReference = Partial<Omit<SeedanceReference, "version_id">> & {
  version_id?: string | null;
};

type StoredSeedanceContinuity = {
  [Key in keyof SeedancePackage["continuity"]]?: string | null;
};

export type StoredSeedancePackage = Partial<Omit<SeedancePackage, "references" | "continuity" | "acceptance_criteria">> & {
  references?: StoredSeedanceReference[] | null;
  continuity?: StoredSeedanceContinuity | null;
  acceptance_criteria?: Partial<SeedanceCriterion>[] | null;
};

export type IncomingSeedanceRef = {
  version_id: string;
  title: string;
  media_type: "image" | "video" | "audio";
};

export const seedanceModels: Record<SeedanceModel, { label: string; maxDuration: number; defaultRes: "480p" | "720p" }> = {
  "seedance-2.5-flash": { label: "Seedance 2.5 Flash", maxDuration: 30, defaultRes: "720p" },
  "seedance-2.0-fast": { label: "Seedance 2.0 Fast", maxDuration: 15, defaultRes: "720p" },
  "seedance-2.0-mini": { label: "Seedance 2.0 Mini", maxDuration: 6, defaultRes: "480p" },
};

const genModeLabels: Record<SeedanceGenMode, string> = {
  i2v: "首帧 I2V",
  flf2v: "首尾帧 FLF",
  r2v: "全参考 R2V",
  extend: "延展 Extend",
  t2v: "文生 T2V",
};

const refRoleLabels: Record<SeedanceRefRole, string> = {
  first_frame: "首帧",
  last_frame: "尾帧",
  character_identity: "角色锁",
  scene_layout: "场景锁",
  motion_ref: "动作参考",
  audio_ref: "音色参考",
  style_ref: "画风参考",
};

const verdictLabels: Record<SeedanceVerdict, string> = {
  pending: "待验收",
  keep: "通过采用",
  fix_in_post: "后期微修",
  local_edit: "局部修补",
  re_roll: "同配重抽",
  targeted_rewrite: "定位改写",
  split_or_upgrade: "拆条/升档",
};

const attributionLabels: Record<SeedanceAttribution, string> = {
  "": "无归因",
  L1_space: "L1 空间拓扑",
  L2_keyframe: "L2 首帧底图",
  L3_references: "L3 参考冲突",
  L4_prompt: "L4 提示词层",
  L5_model_limit: "L5 模型上限",
};

const categoryLabels: Record<SeedanceCriterion["category"], string> = {
  spatial: "空间",
  anime: "画风",
  acting: "表演",
  continuity: "连续",
  audio: "声音",
};

const slotPrefix = { image: "@图片", video: "@视频", audio: "@音频" } as const;

function normalizeSeedanceReferences(refs: StoredSeedanceReference[], preserveSlots: boolean): SeedanceReference[] {
  const counts = { image: 0, video: 0, audio: 0 };
  return refs.map(ref => {
    const mediaType = ref.media_type ?? "image";
    const number = ++counts[mediaType];
    return {
      ...ref,
      media_type: mediaType,
      slot: (preserveSlots ? ref.slot : undefined) ?? `${slotPrefix[mediaType]}${number}`,
      version_id: ref.version_id ?? "",
      title: ref.title ?? "",
      role: ref.role ?? (mediaType === "image" && number === 1 ? "first_frame" : "character_identity"),
      preserve: ref.preserve ?? [],
      do_not_inherit: ref.do_not_inherit ?? [],
    };
  });
}

export function renumberSeedanceReferences(refs: SeedanceReference[]): SeedanceReference[] {
  return normalizeSeedanceReferences(refs, false);
}

export function defaultSeedancePackage(targetModel: SeedanceModel = "seedance-2.0-fast"): SeedancePackage {
  return {
    schema_version: 1,
    execution_mode: "human_in_the_loop_only",
    target_model: targetModel,
    gen_mode: "i2v",
    shot_mode: "single_shot",
    duration_sec: 5,
    resolution: seedanceModels[targetModel].defaultRes,
    aspect_ratio: "16:9",
    prompt_zh: "",
    references: [],
    continuity: { prev_node_id: "", prev_observed_end_state: "", expected_end_state: "" },
    allow_bgm: false,
    allow_subtitles: false,
    acceptance_criteria: [
      { id: "SP", category: "spatial", text: "空间按导演技能验收规程 S1–S12 逐项通过；审看备注写规程编号（如“规程 S3”）", checked: false },
      { id: "A1", category: "anime", text: "全程保持手绘赛璐珞二维画风，无3D写实漂移、无多余BGM与字幕", checked: false },
      { id: "C1", category: "continuity", text: "首尾姿态与角色发型/饰物/服装保持连续，无跳边或融化", checked: false },
    ],
    result_version_id: null,
    review_verdict: "pending",
    attribution_layer: "",
    review_notes: "",
  };
}

type Props = {
  projectId: string;
  value?: StoredSeedancePackage;
  locked?: boolean;
  incomingRefs: IncomingSeedanceRef[];
  onChange: (next: SeedancePackage) => void;
  onAssetsChange?: () => void;
};

export function SeedancePromptFields({ projectId, value: storedValue, locked, incomingRefs, onChange, onAssetsChange }: Props) {
  const value = useMemo<SeedancePackage>(() => {
    const defaults = defaultSeedancePackage(storedValue?.target_model);
    if (!storedValue) return defaults;

    const continuity = storedValue.continuity;
    return {
      ...defaults,
      ...storedValue,
      references: normalizeSeedanceReferences(storedValue.references ?? [], true),
      continuity: {
        ...continuity,
        prev_node_id: continuity?.prev_node_id ?? defaults.continuity.prev_node_id,
        prev_observed_end_state: continuity?.prev_observed_end_state ?? defaults.continuity.prev_observed_end_state,
        expected_end_state: continuity?.expected_end_state ?? defaults.continuity.expected_end_state,
      },
      acceptance_criteria: storedValue.acceptance_criteria?.map((item, index) => ({
        ...item,
        id: item.id ?? `Q${index + 1}`,
        category: item.category ?? "spatial",
        text: item.text ?? "",
        checked: item.checked ?? false,
      })) ?? defaults.acceptance_criteria,
    };
  }, [storedValue]);

  const [copied, setCopied] = useState(false);
  const [lint, setLint] = useState<SeedanceLintReport | null>(null);
  const [linting, setLinting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [qcOpen, setQcOpen] = useState(false);
  const [statusError, setStatusError] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);

  const patch = (partial: Partial<SeedancePackage>) => {
    onChange({ ...value, ...partial, execution_mode: "human_in_the_loop_only" });
  };

  const charCount = value.prompt_zh.replace(/\s+/g, "").length;
  const checkedCount = value.acceptance_criteria.filter(item => item.checked).length;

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
      const report = await api<SeedanceLintReport>("/api/seedance/lint", {
        method: "POST",
        body: JSON.stringify({
          prompt_zh: value.prompt_zh,
          target_model: value.target_model,
          duration_sec: value.duration_sec,
          shot_mode: value.shot_mode,
          gen_mode: value.gen_mode,
          references: value.references,
          allow_bgm: value.allow_bgm,
          allow_subtitles: value.allow_subtitles,
          execution_mode: "human_in_the_loop_only",
          resolution: value.resolution,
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
    const existingByVersion = new Map(value.references.map(ref => [ref.version_id, ref]));
    const next: SeedanceReference[] = [...value.references];
    for (const incoming of incomingRefs) {
      if (existingByVersion.has(incoming.version_id)) continue;
      const role: SeedanceRefRole =
        incoming.media_type === "video"
          ? "motion_ref"
          : incoming.media_type === "audio"
            ? "audio_ref"
            : next.filter(r => r.media_type === "image").length === 0
              ? "first_frame"
              : value.gen_mode === "flf2v" && next.filter(r => r.media_type === "image").length === 1
                ? "last_frame"
                : "character_identity";
      next.push({
        slot: "",
        media_type: incoming.media_type,
        version_id: incoming.version_id,
        title: incoming.title,
        role,
        preserve: [],
        do_not_inherit: [],
        effective_range: "全片",
      });
    }
    patch({ references: renumberSeedanceReferences(next) });
  }

  function moveRef(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (locked || target < 0 || target >= value.references.length) return;
    const next = value.references.slice();
    const [item] = next.splice(index, 1);
    next.splice(target, 0, item);
    patch({ references: renumberSeedanceReferences(next) });
  }

  function removeRef(index: number) {
    if (locked) return;
    patch({ references: renumberSeedanceReferences(value.references.filter((_, i) => i !== index)) });
  }

  function updateRefRole(index: number, role: SeedanceRefRole) {
    if (locked) return;
    const next = value.references.map((item, i) => (i === index ? { ...item, role } : item));
    patch({ references: next });
  }

  async function importResultVideo(file: File | undefined) {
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
      <div className="seedance-hitl-banner" title="零 API 扣费：仅本地编排与校验，请人工复制至即梦网页端生成">
        <ShieldCheck size={13} />
        <span>人工即梦交付 · 零 API 提交</span>
        <span className="seedance-char-pill">{charCount} 字</span>
      </div>

      <div className="seedance-spec-grid">
        <StudioSelect
          aria-label="目标 Seedance 模型"
          value={value.target_model}
          disabled={locked}
          onChange={event => {
            const nextModel = event.target.value as SeedanceModel;
            const cfg = seedanceModels[nextModel];
            patch({
              target_model: nextModel,
              shot_mode: nextModel === "seedance-2.0-mini" ? "single_shot" : value.shot_mode,
              duration_sec: Math.min(value.duration_sec, cfg.maxDuration),
              resolution: value.resolution === "1080p" ? "720p" : value.resolution,
            });
          }}
        >
          {(Object.keys(seedanceModels) as SeedanceModel[]).map(id => (
            <option key={id} value={id}>{seedanceModels[id].label}</option>
          ))}
        </StudioSelect>

        <StudioSelect
          aria-label="生成模式"
          value={value.gen_mode}
          disabled={locked}
          onChange={event => patch({ gen_mode: event.target.value as SeedanceGenMode })}
        >
          {(Object.keys(genModeLabels) as SeedanceGenMode[]).map(id => (
            <option key={id} value={id}>{genModeLabels[id]}</option>
          ))}
        </StudioSelect>

        <StudioSelect
          aria-label="分镜模式"
          value={value.shot_mode}
          disabled={locked || value.target_model === "seedance-2.0-mini"}
          onChange={event => patch({ shot_mode: event.target.value as SeedanceShotMode })}
        >
          <option value="single_shot">单镜精控</option>
          <option value="multi_beat">连续多镜</option>
        </StudioSelect>

        <label className="seedance-mini-input" aria-label="时长秒数">
          <input
            type="number"
            min={4}
            max={seedanceModels[value.target_model].maxDuration}
            step={1}
            disabled={locked}
            value={value.duration_sec}
            onChange={event => {
              const num = Number(event.target.value);
              if (Number.isFinite(num) && num >= 1) patch({ duration_sec: num });
            }}
          />
          <span>s</span>
        </label>

        <StudioSelect
          aria-label="分辨率"
          value={value.resolution}
          disabled={locked}
          onChange={event => patch({ resolution: event.target.value as SeedancePackage["resolution"] })}
        >
          <option value="480p">480p</option>
          <option value="720p">720p</option>
          {value.resolution === "1080p" && <option value="1080p">1080p（当前型号不支持，请改选）</option>}
        </StudioSelect>

        <StudioSelect
          aria-label="画幅比例"
          value={value.aspect_ratio}
          disabled={locked}
          onChange={event => patch({ aspect_ratio: event.target.value as SeedancePackage["aspect_ratio"] })}
        >
          <option value="16:9">16:9</option>
          <option value="9:16">9:16</option>
          <option value="1:1">1:1</option>
          <option value="4:3">4:3</option>
          <option value="3:4">3:4</option>
          <option value="21:9">21:9</option>
        </StudioSelect>
      </div>

      <div className="seedance-section">
        <div className="seedance-section-head">
          <span>参考素材上传顺序（{value.references.length}）</span>
          {incomingRefs.length > 0 && !locked && (
            <button type="button" className="seedance-inline-btn" onClick={syncIncomingReferences}>
              <Link2 size={12} />同步连线 ({incomingRefs.length})
            </button>
          )}
        </div>
        {value.references.length === 0 ? (
          <p className="seedance-empty-hint">将图片/主体卡连线至本卡后点「同步连线」，按序生成 @图片1..N 槽位。</p>
        ) : (
          <div className="seedance-ref-list">
            {value.references.map((ref, idx) => (
              <div key={`${ref.slot}-${ref.version_id || idx}`} className="seedance-ref-row">
                <span className="seedance-slot-badge">{ref.slot}</span>
                {ref.version_id && ref.media_type === "image" && (
                  <img className="seedance-ref-thumb" src={mediaUrl(ref.version_id)} alt={ref.title || ref.slot} loading="lazy" />
                )}
                <div className="seedance-ref-meta">
                  <strong title={ref.title}>{ref.title || "未命名素材"}</strong>
                  {ref.do_not_inherit.length > 0 && (
                    <small>禁迁：{ref.do_not_inherit.join("、")}</small>
                  )}
                </div>
                <StudioSelect
                  aria-label={`${ref.slot} 职责`}
                  value={ref.role}
                  disabled={locked}
                  onChange={event => updateRefRole(idx, event.target.value as SeedanceRefRole)}
                >
                  {(Object.keys(refRoleLabels) as SeedanceRefRole[]).map(role => (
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
          <span>即梦网页端中文提示词</span>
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
          rows={6}
          disabled={locked}
          placeholder="在此编写或由 ai-go-play-seedance-anime 技能编译写入即梦中文提示词……"
          value={value.prompt_zh}
          onChange={event => patch({ prompt_zh: event.target.value })}
        />
        {lint && (
          <div className={`seedance-lint-box is-${lint.status}`}>
            <div className="seedance-lint-summary">
              {lint.status === "pass" && <><CheckCircle2 size={13} /><span>离线自检通过（{lint.char_count} 字）</span></>}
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
          <span>本地质量验收（{checkedCount}/{value.acceptance_criteria.length}）</span>
          <button type="button" className="seedance-inline-btn" onClick={() => setQcOpen(open => !open)}>
            {qcOpen ? "收起审片" : "展开审片与回导"}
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
                accept="video/mp4,video/quicktime,video/webm"
                hidden
                onChange={event => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  void importResultVideo(file);
                }}
              />
              <button
                type="button"
                className="seedance-inline-btn"
                disabled={locked || importing}
                onClick={() => fileInput.current?.click()}
              >
                <Upload size={12} />{importing ? "导入中…" : value.result_version_id ? "替换回导成片" : "导入即梦下载成片"}
              </button>
              {value.result_version_id && (
                <span className="seedance-result-badge"><Film size={12} />已绑定本地成片</span>
              )}
            </div>

            {value.result_version_id && (
              <video
                className="seedance-result-preview"
                src={mediaUrl(value.result_version_id)}
                controls
                preload="metadata"
              />
            )}

            <div className="seedance-qc-selects">
              <StudioSelect
                aria-label="验收裁定"
                value={value.review_verdict}
                disabled={locked}
                onChange={event => patch({ review_verdict: event.target.value as SeedanceVerdict })}
              >
                {(Object.keys(verdictLabels) as SeedanceVerdict[]).map(key => (
                  <option key={key} value={key}>{verdictLabels[key]}</option>
                ))}
              </StudioSelect>
              <StudioSelect
                aria-label="失败归因层级"
                value={value.attribution_layer}
                disabled={locked}
                onChange={event => patch({ attribution_layer: event.target.value as SeedanceAttribution })}
              >
                {(Object.keys(attributionLabels) as SeedanceAttribution[]).map(key => (
                  <option key={key || "none"} value={key}>{attributionLabels[key]}</option>
                ))}
              </StudioSelect>
            </div>
            <textarea
              className="seedance-notes-box"
              rows={2}
              disabled={locked}
              placeholder="记录画面依据、实测尾态（observed_end_state）或下轮单变量修改点……"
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
