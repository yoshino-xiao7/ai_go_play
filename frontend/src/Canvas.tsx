import StudioSelect from "./StudioSelect";
import { useRightButtonPan } from "./useRightButtonPan";
import ImageViewer from "./ImageViewer";
import ImageVersionComparison from "./ImageVersionComparison";
import CanvasCardControls from "./CanvasCardControls";
import {
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  BackgroundVariant,
  MiniMap,
  Handle,
  Position,
  NodeResizer,
  ConnectionLineType,
  SelectionMode,
  applyEdgeChanges,
  addEdge,
  reconnectEdge,
  useReactFlow,
  useKeyPress,
  useStore,
  useNodeConnections,
} from "@xyflow/react";
import type {
  Node,
  Edge,
  NodeProps,
  NodeChange,
  EdgeChange,
  Connection,
  NodeMouseHandler,
  EdgeMouseHandler,
  IsValidConnection,
  OnConnectEnd,
  OnMove,
  OnMoveStart,
  Viewport,
} from "@xyflow/react";
import {
  ArrowLeft,
  Map as MapIcon,
  Clapperboard,
  ChevronUp,
  History,
  Mic,
  Workflow as WorkflowIcon,
  Brush,
  Check,
  CircuitBoard,
  ChevronDown,
  ChevronRight,
  Ellipsis,
  Copy,
  Crosshair,
  ClipboardPaste,
  Download,
  Expand,
  Eye,
  FastForward,
  FolderOpen,
  FolderInput,
  Frame,
  Group,
  Image as ImageIcon,
  Images,
  Lock,
  Maximize,
  Minus,
  MousePointer2,
  Music2,
  PanelLeft,
  PanelRight,
  Pencil,
  Plus,
  Redo2,
  Search,
  Scaling,
  ListChecks,
  Sparkles,
  Stamp,
  SlidersHorizontal,
  Trash2,
  Type,
  Undo2,
  Ungroup,
  Unlock,
  Upload,
  UserRoundPlus,
  UserRound,
  Mountain,
  Package,
  Video,
  X,
  AlignLeft,
  AlignCenterHorizontal,
  AlignRight,
  AlignStartVertical,
  AlignCenterVertical,
  AlignEndVertical,
  BetweenHorizontalStart,
  BetweenVerticalStart,
  Loader2,
  AlertCircle,
  ArrowUp,
  ArrowDown,
} from "lucide-react";
import { api, uploadAsset, mediaUrl } from "./api";
import type { Asset, AssetVersion, Project } from "./types";
import { Confirm, ErrorBoundary, Loading } from "./ui";
import CanvasContextMenu from "./CanvasContextMenu";
import type { CanvasMenuItem } from "./CanvasContextMenu";
import { parseClipboardText, readCanvasClipboard } from "./clipboardHelpers";
import SubjectLibrary, {
  SaveSubjectDialog,
  SUBJECT_DRAG_TYPE,
} from "./Subjects";
import { subjectSnapshot } from "./subjectTypes";
import type {
  Subject,
  SubjectKind,
  SubjectMediaCandidate,
  SubjectSnapshot,
} from "./subjectTypes";
import SubjectNodeView from "./SubjectNodeView";
import SaveToCanvasDialog, { cloneCanvasSelection, mergeCanvasSelection } from "./SaveToCanvasDialog";
import DraftRecovery from "./DraftRecovery";
import { listCanvasDrafts, readCanvasDraft, removeCanvasDraft, writeCanvasDraft } from "./canvasDraftStore";
import CanvasProjectMenu from "./CanvasProjectMenu";
import CanvasBeginnerGuide, { beginnerImagePrompt, beginnerVideoPrompt } from "./CanvasBeginnerGuide";
import type { BeginnerGuideStep } from "./CanvasBeginnerGuide";
import SharePanel from "./SharePanel";
import type { RecoverableCanvas } from "./DraftRecovery";
import ProductionPanel from "./ProductionPanel";
import ScreenplayWorkspace from "./ScreenplayWorkspace";
import CanvasRunPanel from "./CanvasRunPanel";
import TimelineEditor from "./TimelineEditor";
import LipSyncPanel from "./LipSyncPanel";
import GenerationComposer, {
  defaultGenerationDraft,
} from "./GenerationComposer";
import AudioComposer, {defaultSpeechDraft} from "./AudioComposer";
import VideoComposer, { defaultVideoDraft } from "./VideoComposer";
import VideoEnhanceComposer, { defaultVideoEnhanceDraft, videoEnhanceLabels } from "./VideoEnhanceComposer";
import VideoViewer from "./VideoViewer";
import CanvasVideoPlayer from "./CanvasVideoPlayer";
import { CanvasNearbyPreviews, CanvasPosterImage } from "./CanvasNearbyPreviews";
import CanvasConnectionEdge, { CanvasEdgeViewport } from "./CanvasConnectionEdge";
import {GenerationProgress, useGenerationJob} from "./GenerationProgress";
import { isVideoEnhanceWorkflow, VIDEO_INTERPOLATE_WORKFLOW, VIDEO_UPSCALE_WORKFLOW, VIDEO_WATERMARK_WORKFLOW } from "./generationTypes";
import type {
  GenerationDraft,
  GenerationJob,
  ImageHistoryItem,
  ImageReference,
  VideoEnhanceWorkflow,
} from "./generationTypes";
import GenerationRounds from "./GenerationRounds";
import { draftFromRound } from "./roundSnapshots";
import { takeDraftIntent } from "./draftIntent";
import type { Workflow, WorkflowMode } from "./workflowTypes";
import { createPortal } from "react-dom";
import { isLightPalette, usePalette } from "./design/appearance";
import type { CanvasView } from "./shell/Studio";
import { clearRoundsIntent, takeRoundsIntent } from "./shell/roundsIntent";
import { registerCanvasFlush } from "./shell/canvasBridge";
import { useShellSlots } from "./shell/slots";
import { useLayer } from "./shell/layers";
import type { CanvasCommand } from "./shell/canvasBridge";
import { cameraMotionRole, canConnectCameraMotion, canReference, edgeLocked, edgeRole, reconcileReferences, resolveVideoEnhanceInput } from "./canvasReferences";
import { applyCanvasNodeChanges, canvasNodeLayers, indexCanvasNodes, projectCanvasGeometry, type CanvasNodeSet } from "./canvasNodeGeometry";
import { CameraMotionFields, CameraMotionPicker, cameraMotionLabel, cameraPresets } from "./CameraMotion";
import type { CameraMotion } from "./CameraMotion";
import FrameComparison from "./FrameComparison";
import type { FrameComparisonLink, FrameComparisonSources } from "./FrameComparison";
import {
  defaultSeedancePackage,
  SeedancePromptFields,
  type IncomingSeedanceRef,
  type SeedancePackage,
} from "./SeedancePromptCard";
import {
  defaultSeedreamPackage,
  SeedreamPromptFields,
  type IncomingSeedreamRef,
  type SeedreamPackage,
} from "./SeedreamPromptCard";

type CanvasData = Record<string, unknown> & {
  title?: string;
  text?: string;
  note?: string;
  kind?: string;
  asset_version_id?: string;
  previous_image_version_id?: string;
  locked?: boolean;
  collapsed?: boolean;
  color?: string;
  generation?: GenerationDraft;
  generation_id?: string;
  image_history?: ImageHistoryItem[];
  subject?: SubjectSnapshot;
  camera_motion?: CameraMotion;
  seedance_package?: SeedancePackage;
  seedream_package?: SeedreamPackage;
  frame_comparison?: FrameComparisonLink;
};
type CanvasNode = Node<CanvasData>;

const videoEnhanceTools = [
  { workflowId: VIDEO_INTERPOLATE_WORKFLOW, Icon: FastForward },
  { workflowId: VIDEO_UPSCALE_WORKFLOW, Icon: Scaling },
  { workflowId: VIDEO_WATERMARK_WORKFLOW, Icon: Stamp },
] as const;

function canConnectCanvasNodes(source: CanvasNode | undefined, target: CanvasNode | undefined, edges: Edge[], nodes: CanvasNode[], replacing?: Edge | null) {
  if (!source || !target || source.id === target.id || source.data.locked || target.data.locked || target.type === cameraMotionRole) return false;
  if (source.type === cameraMotionRole || (replacing && edgeRole(replacing) === cameraMotionRole)) {
    return (!replacing || edgeRole(replacing) === cameraMotionRole) && canConnectCameraMotion(source, target, edges, replacing?.id);
  }
  if (isVideoEnhanceWorkflow(target.data.generation?.workflow_id)) {
    const watermark = target.data.generation?.workflow_id === VIDEO_WATERMARK_WORKFLOW;
    return (!replacing || edgeRole(replacing) === "reference") && canReference(source, target) &&
      !edges.some(edge => edge.id !== replacing?.id && edge.target === target.id && edgeRole(edge) === "reference" &&
        (!watermark || nodes.find(node => node.id === edge.source)?.data.kind === source.data.kind));
  }
  return !replacing || edgeRole(replacing) !== "reference" || canReference(source, target);
}

type CanvasDocument = {
  revision: number;
  nodes: CanvasNode[];
  edges: Edge[];
  viewport: Viewport;
};
type SaveRequest = CanvasDocument & { request_id: string };
type PendingSave = { document: SaveRequest; localVersion: number };
type Snapshot = { nodes: CanvasNode[]; edges: Edge[] };
type MenuState = {
  x: number;
  y: number;
  position: { x: number; y: number };
  kind: "node" | "pane";
};
type CanvasProps = {
  project: Project;
  onBack: () => void;
  onProjectChange: (project: Project) => void;
  onPreview: (versionId: string) => void;
  assetsRefresh: number;
  onAssetsChange: () => void;
  onOpenComfy: () => void;
  onOpenTasks: () => void;
  /** Which project view the shell route asks for; the canvas stays mounted underneath. */
  view: CanvasView;
  onCloseView: () => void;
};
type CanvasActions = {
  projectId: string;
  flushCanvas: () => Promise<void>;
  getCanvasMedia: () => SubjectMediaCandidate[];
  getSeedanceIncomingRefs: (nodeId: string) => IncomingSeedanceRef[];
  getSeedreamIncomingRefs: (nodeId: string) => IncomingSeedreamRef[];
  onAssetsChange: () => void;
  preview: (versionId: string) => void;
  compareFrames: (link: FrameComparisonLink) => void;
  updateSubject: (id: string, snapshot: SubjectSnapshot) => void;
  openMedia: (nodeId: string, versionId: string) => void;
  previewingNode?: string;
  beginEdit: () => void;
  updateData: (id: string, patch: Partial<CanvasData>) => void;
  toggleGroup: (id: string) => void;
  resizeStart: () => void;
  resizeEnd: () => void;
};
const Actions = createContext<CanvasActions | null>(null);
const MediaRevisions = createContext<Record<string, number>>({});
const initialViewport = { x: 80, y: 70, zoom: 1 };
// Keep previews mounted across short trips outside the viewport on ordinary canvases.
const maxUnculledNodes = 200;
const maxUnculledEdges = 400;
const defaultEdgeOptions = {
  type: "default",
  interactionWidth: 24,
  labelStyle: { fontSize: 11.5, fontWeight: 550 },
  labelBgPadding: [8, 4] as [number, number],
  labelBgBorderRadius: 999,
};
const connectionLineStyle = { stroke: "var(--accent)", strokeWidth: 2.2 };
const flowProOptions = { hideAttribution: true };
const middleButtonPan = [1];
const multiSelectionKeys = ["Shift", "Control", "Meta"];
const compactCanvasQuery = "(max-width: 1180px)";
const minimapNodeClass = (node: CanvasNode) =>
  node.data.kind === "image" || node.data.kind === "video" ? "is-media" : "is-plain";
const assetDragType = "application/x-manju-asset";
const uid = () => crypto.randomUUID();
const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);
const subjectKindNames: Record<SubjectKind, string> = {
  character: "人物主体",
  scene: "场景主体",
  prop: "道具主体",
};
const subjectKindIcons = {
  character: UserRound,
  scene: Mountain,
  prop: Package,
};
const isImageReferenceNode = (node: CanvasNode) =>
  (node.type === "media" || node.type === "subject") &&
  node.data.kind === "image";

function legacyVoiceAuditionIds(nodes: CanvasNode[], edges: Edge[]) {
  const used = new Set<string>();
  for (const { source, target } of edges) {
    used.add(source);
    used.add(target);
  }
  for (const { data } of nodes) {
    for (const reference of data.generation?.references ?? []) {
      if (reference.node_id) used.add(reference.node_id);
    }
  }
  // The old delivery path created these cards alongside the saved audio asset.
  // Keep their data for existing projects and leave repurposed cards on the canvas.
  return new Set(nodes.filter(({ id, type, parentId, data }) =>
    type === "media" && data.kind === "audio" && data.title === "角色音色候选" &&
    data.generation_id && id === `generation-${data.generation_id}-0` &&
    !parentId && !data.locked && !data.note && !data.generation && !used.has(id)
  ).map(node => node.id));
}

function cleanNodes(nodes: CanvasNode[]): CanvasNode[] {
  return nodes.map(
    ({
      selected: _selected,
      dragging: _dragging,
      measured: _measured,
      resizing: _resizing,
      ...node
    }) => node,
  );
}

function dimensions(node: CanvasNode) {
  return {
    width: Number(
      node.width ?? node.style?.width ?? node.measured?.width ?? 260,
    ),
    height: Number(
      node.height ?? node.style?.height ?? node.measured?.height ?? 200,
    ),
  };
}

function absolutePosition(
  node: CanvasNode,
  nodes: CanvasNode[],
  indexById?: ReadonlyMap<string, number>,
): { x: number; y: number } {
  let x = node.position.x;
  let y = node.position.y;
  let parentId = node.parentId;
  const visited = new Set([node.id]);
  while (parentId && !visited.has(parentId)) {
    visited.add(parentId);
    const parent: CanvasNode | undefined = indexById
      ? nodes[indexById.get(parentId)!]
      : nodes.find((item) => item.id === parentId);
    if (!parent) break;
    x += parent.position.x;
    y += parent.position.y;
    parentId = parent.parentId;
  }
  return { x, y };
}

function isDescendant(node: CanvasNode, parentId: string, nodes: CanvasNode[]) {
  let next = node.parentId;
  const visited = new Set<string>();
  while (next && !visited.has(next)) {
    if (next === parentId) return true;
    visited.add(next);
    next = nodes.find((item) => item.id === next)?.parentId;
  }
  return false;
}

function canUngroup(node: CanvasNode, nodes: CanvasNode[], edges: Edge[]) {
  return node.type === "group" && !node.data.locked &&
    !edges.some(edge => (edge.source === node.id || edge.target === node.id) && edgeLocked(edge, nodes));
}

function NodeChrome({
  selected,
  data,
  children,
  className = "",
}: NodeProps<CanvasNode> & { children: React.ReactNode; className?: string }) {
  const actions = useContext(Actions)!;
  const subject = !!data.subject;
  const cameraMotion = !!data.camera_motion;
  const seedancePrompt = !!data.seedance_package || !!data.seedream_package;
  const incoming = useNodeConnections({ handleType: "target" });
  const outgoing = useNodeConnections({ handleType: "source" });
  return (
    <div
      className={`canvas-node ${className} ${selected ? "is-selected" : ""} ${data.locked ? "is-locked" : ""}`}
    >
      <NodeResizer
        isVisible={selected && !data.locked && !data.collapsed}
        minWidth={seedancePrompt ? 380 : subject || cameraMotion ? 260 : 150}
        minHeight={seedancePrompt ? 360 : subject ? 400 : cameraMotion ? 160 : 90}
        onResizeStart={actions.resizeStart}
        onResizeEnd={actions.resizeEnd}
      />
      {children}
      {data.locked && (
        <span className="node-lock">
          <Lock size={12} />
        </span>
      )}
      {!cameraMotion && <Handle
        type="target"
        position={Position.Left}
        id="in"
        className={`nodrag nopan ${incoming.length ? "is-connected" : ""}`}
        title="连接到此卡片：点击或拖动连线"
        aria-label="连接到此卡片"
      >
        <Plus size={12} strokeWidth={1.7} />
      </Handle>}
      <Handle
        type="source"
        position={Position.Right}
        id="out"
        className={`nodrag nopan ${outgoing.length ? "is-connected" : ""}`}
        title="从此卡片连接：点击或拖动连线"
        aria-label="从此卡片连接"
      >
        <Plus size={12} strokeWidth={1.7} />
      </Handle>
    </div>
  );
}

function NodeHeading({
  id,
  data,
  icon,
  fallback = "未命名素材",
}: {
  id: string;
  data: CanvasData;
  icon: React.ReactNode;
  fallback?: string;
}) {
  const actions = useContext(Actions)!;
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState("");
  const cancelled = useRef(false);
  const commit = () => {
    if (
      !cancelled.current &&
      !data.locked &&
      name.trim() !== (data.title || "")
    ) {
      actions.beginEdit();
      actions.updateData(id, { title: name.trim() || fallback });
    }
    setEditing(false);
  };
  return (
    <div className="media-node-caption node-heading-caption">
      <span className="node-heading-icon">{icon}</span>
      {editing ? (
        <input
          className="node-heading-input nodrag nopan"
          aria-label="编辑节点名称"
          value={name}
          maxLength={250}
          autoFocus
          onFocus={(event) => event.target.select()}
          onChange={(event) => setName(event.target.value)}
          onBlur={commit}
          onPointerDown={(event) => event.stopPropagation()}
          onDoubleClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Enter") event.currentTarget.blur();
            if (event.key === "Escape") {
              cancelled.current = true;
              setEditing(false);
            }
          }}
        />
      ) : (
        <span className="node-heading-name" title={data.title || fallback}>
          {data.title || fallback}
        </span>
      )}
      {!editing && !data.locked && (
        <button
          className="node-heading-rename nodrag nopan"
          title="重命名节点"
          aria-label="重命名节点"
          onPointerDown={(event) => event.stopPropagation()}
          onDoubleClick={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation();
            cancelled.current = false;
            setName(data.title || "");
            setEditing(true);
          }}
        >
          <Pencil size={12} />
        </button>
      )}
      {data.locked && <Lock size={11} />}
    </div>
  );
}

function mediaHistoryFor(data: CanvasData) {
  const history = (data.image_history || []).filter(
    (item, index, items) => items.findIndex(other => other.version_id === item.version_id) === index,
  );
  if (data.asset_version_id && !history.some(item => item.version_id === data.asset_version_id)) {
    history.push({ version_id: data.asset_version_id });
  }
  return history;
}

const MediaNode = memo(function MediaNode(props: NodeProps<CanvasNode>) {
  const { data } = props;
  const comparison = data.frame_comparison;
  const generationJob = useGenerationJob(data.generation?.last_job_id);
  const needsOriginal = useStore(state =>
    Math.max(props.width || 264, props.height || 220) * state.transform[2] * (window.devicePixelRatio || 1) > 480,
  );
  const actions = useContext(Actions)!;
  const [showHistory, setShowHistory] = useState(false);
  const mediaVersionsButton = useRef<HTMLButtonElement>(null);
  const [previewVersion,setPreviewVersion]=useState<string>();
  const previewOpen = actions.previewingNode === props.id;
  const openPreview = (versionId: string) => {
    setPlaying(false);
    actions.openMedia(props.id, versionId);
  };
  const [playing,setPlaying]=useState(false);
  useEffect(()=>{if(!props.selected)setPlaying(false);},[props.selected]);
  useEffect(() => { if (previewOpen) setPlaying(false); }, [previewOpen]);
  const imageHistory = mediaHistoryFor(data);
  const latestResult = imageHistory.at(-1);
  const adoptedIndex = imageHistory.findIndex((item) => item.version_id === data.asset_version_id);
  const previousImageVersion = data.kind === "image" && data.asset_version_id
    ? (data.previous_image_version_id !== data.asset_version_id ? data.previous_image_version_id : undefined) ||
      (adoptedIndex > 0 ? imageHistory.slice(0, adoptedIndex).reverse().find((item) => !item.candidate)?.version_id : undefined)
    : undefined;
  useEffect(() => {
    if (!props.selected) setShowHistory(false);
  }, [props.selected]);
  const adopt = (id:string) => {
    if(data.locked || data.asset_version_id === id) return;
    actions.beginEdit();
    actions.updateData(props.id,{
      asset_version_id:id,
      ...(data.kind === "image" && { previous_image_version_id: data.asset_version_id }),
      generation_id:imageHistory.find(item=>item.version_id===id)?.job_id,
      image_history:imageHistory.map(item=>item.version_id===id?{...item,candidate:false}:item),
    });
    setPreviewVersion(undefined);
  };
  const visibleVersion=previewVersion && imageHistory.some(item=>item.version_id===previewVersion) ? previewVersion:data.asset_version_id;
  const mediaRevisions = useContext(MediaRevisions);
  const mediaRevision = data.asset_version_id
    ? mediaRevisions[data.asset_version_id] || 0
    : 0;
  const [failed, setFailed] = useState(false);
  const imageVariant = data.kind === "audio" ? "waveform" : data.kind === "image" && (needsOriginal || props.selected) ? "original" : "thumbnail";
  useEffect(() => setFailed(false), [visibleVersion, mediaRevision, imageVariant]);
  const Icon =
    data.kind === "video" ? Video : data.kind === "audio" ? Music2 : ImageIcon;
  const isVideo = data.kind === "video";
  const overlayHistory = isVideo && (props.height ?? 214) >= 170;
  const compactVideo = isVideo && (!overlayHistory || (props.width ?? 264) < 230);
  const showMediaHistory = imageHistory.length > 1 && showHistory && (isVideo || data.kind === "audio");
  const mediaHistory = showMediaHistory && <div className={`video-history nodrag nopan nowheel ${isVideo ? "canvas-video-history" : ""} ${overlayHistory ? "canvas-video-history-overlay" : ""}`} aria-label={isVideo ? "视频版本" : "配音版本"}
    onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()}
    onDoubleClick={event => event.stopPropagation()} onKeyDown={event => {
      event.stopPropagation();
      if (event.key === "Escape") {
        setShowHistory(false);
        mediaVersionsButton.current?.focus();
      }
    }}>
    {imageHistory.map((item, index) => {
      const current = item.version_id === data.asset_version_id;
      const previewing = isVideo && item.version_id === visibleVersion;
      const status = current ? "当前版本" : previewing ? "正在预览" : item.candidate ? "候选版本" : "历史版本";
      return <div key={item.version_id}>
        <button className={previewing || (!isVideo && current) ? "adopted" : ""} aria-pressed={isVideo ? previewing : undefined}
          title={`预览${isVideo ? "视频" : "配音"}版本 ${index + 1}`} onClick={() => {
            if (isVideo) setPreviewVersion(item.version_id);
            else openPreview(item.version_id);
          }}>
          <img src={mediaUrl(item.version_id, isVideo ? "thumbnail" : "waveform")} alt={`媒体版本 ${index + 1}`} draggable={false} />
          {isVideo ? <span><strong>版本 {index + 1}</strong><small>{status}</small></span> : <span>{status}</span>}
        </button>
        {!current && <>
          <button disabled={data.locked} onClick={() => adopt(item.version_id)}>采用此版</button>
          <button disabled={data.locked} onClick={() => {
            actions.beginEdit();
            actions.updateData(props.id, { image_history: imageHistory.filter(entry => entry.version_id !== item.version_id) });
          }}>移出候选</button>
        </>}
      </div>;
    })}
  </div>;
  return (
    <NodeChrome {...props} className={`media-node${isVideo && visibleVersion ? " video-media-node" : ""}`}>
      <div className="media-node-heading">
        <NodeHeading id={props.id} data={data} icon={<Icon size={14} />} />
        {data.note && <p className="media-node-note">{data.note}</p>}
      </div>
      <div
        className={`media-node-poster ${data.kind === "audio" ? "audio-poster" : ""} ${compactVideo ? "compact-video-poster" : ""} ${!data.asset_version_id && data.generation ? "generation-draft-poster" : ""}`}
        onDoubleClick={event => {
          if (!visibleVersion) return;
          event.stopPropagation();
          openPreview(visibleVersion);
        }}
      >
        {data.kind === "image" && visibleVersion && (
          <button
            type="button"
            className="media-open-image nodrag nopan"
            aria-label={imageHistory.length > 1 ? `预览图片版本，共 ${imageHistory.length} 张` : "预览原图"}
            title={imageHistory.length > 1 ? "查看图片版本" : "预览原图"}
            onPointerDown={(event) => event.stopPropagation()}
            onDoubleClick={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              openPreview(latestResult?.candidate ? latestResult.version_id : visibleVersion);
            }}
          >
            {imageHistory.length > 1 ? `预览版本 · ${imageHistory.length}` : "预览原图"}
          </button>
        )}
        {isVideo && visibleVersion ? (
          <CanvasVideoPlayer key={visibleVersion} versionId={visibleVersion} selected={!!props.selected}
            previewOpen={previewOpen} onOpen={() => openPreview(visibleVersion)}
            onCompare={comparison && (() => actions.compareFrames(comparison))} />
        ) : data.kind==="audio" && playing && visibleVersion ? <audio className="inline-audio nodrag nopan nowheel" src={mediaUrl(visibleVersion,"original")} autoPlay controls preload="metadata" onPointerDown={e=>e.stopPropagation()}/> : data.asset_version_id && !failed ? (
          <CanvasPosterImage
            src={`${mediaUrl(visibleVersion || data.asset_version_id, imageVariant)}&refresh=${mediaRevision}`}
            poster={`${mediaUrl(visibleVersion || data.asset_version_id, data.kind === "audio" ? "waveform" : "thumbnail")}&refresh=${mediaRevision}`}
            className={
              data.kind === "audio" ? "audio-waveform-image" : undefined
            }
            alt={data.title || "媒体素材"}
            onError={() => setFailed(true)}
          />
        ) : !data.asset_version_id && data.generation ? (
          <div className="generation-draft-art">
            <Sparkles size={31} strokeWidth={1.3} />
            <span>{data.kind==="audio"?"输入台词，用人物的声音讲述故事":data.kind==="video"?"描述动作与声音，让画面动起来":"描述画面，生成你的下一张图片"}</span>
          </div>
        ) : (
          <div className="media-node-unavailable">
            <Icon size={28} />
            <span>{failed ? "预览暂不可用" : "媒体素材"}</span>
          </div>
        )}
        {previousImageVersion && !failed && (
          <ImageVersionComparison
            key={previousImageVersion}
            previous={previousImageVersion}
            variant={needsOriginal || props.selected ? "original" : "thumbnail"}
            revision={mediaRevisions[previousImageVersion] || 0}
          />
        )}
        {data.kind !== "image" && !(isVideo && visibleVersion) && (
          <span className="media-kind">
            <Icon size={12} />
            {data.kind === "video"
              ? "视频"
              : data.kind === "audio"
                ? "音频"
                : "图片"}
          </span>
        )}
        {data.kind === "audio" && visibleVersion && !playing && <button className="poster-play nodrag nopan" title="试听配音" onPointerDown={e=>e.stopPropagation()} onClick={e=>{e.stopPropagation();setPlaying(true);}}>▶</button>}
        {(isVideo || data.kind === "audio") && visibleVersion && imageHistory.length > 1 && (
          <button ref={mediaVersionsButton} type="button" className="canvas-video-versions nodrag nopan" aria-label={`查看${isVideo ? "视频" : "配音"}版本，共 ${imageHistory.length} 个`}
            aria-expanded={showHistory} onPointerDown={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()}
            onKeyDown={event => {
              event.stopPropagation();
              if (event.key === "Escape") setShowHistory(false);
            }}
            onClick={event => { event.stopPropagation(); setShowHistory(value => !value); }}>
            {imageHistory.length}<ChevronDown size={13} />
          </button>
        )}
        {overlayHistory && mediaHistory}
        <GenerationProgress job={generationJob} pending={!!data.generation?.pending_submission}/>
      </div>
      {!overlayHistory && mediaHistory}
    </NodeChrome>
  );
});

const TextNode = memo(function TextNode(props: NodeProps<CanvasNode>) {
  const actions = useContext(Actions)!;
  return (
    <NodeChrome {...props} className="text-node">
      <div className="text-node-label">
        <Type size={13} />
        <span>{props.data.title || "文字备注"}</span>
      </div>
      <textarea
        className="nodrag nowheel"
        value={props.data.text || ""}
        placeholder="写下灵感、分镜或对白…"
        readOnly={!!props.data.locked}
        onFocus={actions.beginEdit}
        onChange={(event) =>
          actions.updateData(props.id, { text: event.target.value })
        }
      />
    </NodeChrome>
  );
});

const SubjectNode = memo(function SubjectNode(props: NodeProps<CanvasNode>) {
  const actions = useContext(Actions)!;
  const subject = props.data.subject;
  if (!subject)
    return (
      <NodeChrome {...props} className="subject-node">
        主体资料暂不可用
      </NodeChrome>
    );
  const Icon = subjectKindIcons[subject.kind] || UserRound;
  return (
    <NodeChrome {...props} className="subject-node">
      <div className="media-node-heading">
        <NodeHeading
          id={props.id}
          data={props.data}
          icon={<Icon size={14} />}
          fallback={subjectKindNames[subject.kind] || "主体"}
        />
      </div>
      <SubjectNodeView
        subject={subject}
        subjectId={props.id}
        onBeforeVoiceDesign={actions.flushCanvas}
        onCreateVideo={()=>window.dispatchEvent(new CustomEvent("manju:create-native-video",{detail:{nodeId:props.id}}))}
        onCreateSpeech={()=>window.dispatchEvent(new CustomEvent("manju:create-speech",{detail:{nodeId:props.id}}))}
        displayWidth={props.width || 340}
        selected={props.selected}
        locked={!!props.data.locked}
        projectId={actions.projectId}
        getCanvasMedia={actions.getCanvasMedia}
        onChange={(snapshot: SubjectSnapshot) =>
          actions.updateSubject(props.id, snapshot)
        }
        onPreview={actions.preview}
      />
    </NodeChrome>
  );
});

const GroupNode = memo(function GroupNode(props: NodeProps<CanvasNode>) {
  const actions = useContext(Actions)!;
  return (
    <NodeChrome
      {...props}
      className={`group-node ${props.data.collapsed ? "is-collapsed" : ""}`}
    >
      <div className="group-node-heading">
        <button
          className="nodrag group-toggle"
          title={props.data.collapsed ? "展开分组" : "折叠分组"}
          onClick={() => actions.toggleGroup(props.id)}
        >
          {props.data.collapsed ? (
            <ChevronRight size={15} />
          ) : (
            <ChevronDown size={15} />
          )}
        </button>
        <Group size={14} />
        <span>{props.data.title || "分组"}</span>
      </div>
    </NodeChrome>
  );
});

const FrameNode = memo(function FrameNode(props: NodeProps<CanvasNode>) {
  const shot=props.data.shot as {title?:string;order?:number;scene?:string;dialogue?:string;speaker?:string;duration?:number;video_version_id?:string;audio_version_id?:string;status?:string}|undefined;
  return (
    <NodeChrome {...props} className={`frame-node ${shot?"production-shot-node":""}`}>
      <div className="frame-node-label">
        <Frame size={13} />
        <span>{props.data.title || "画框"}</span>
      </div>
      {shot&&<div className="production-shot-overview"><header><b>镜头 {shot.order||1}</b><span>{shot.duration||0} 秒 · {{draft:"草稿",ready:"待审核",approved:"已采用"}[shot.status||"draft"]||"草稿"}</span></header>{shot.video_version_id?<img src={mediaUrl(shot.video_version_id)} alt={shot.title||"镜头素材"} loading="lazy" draggable={false}/>:<div className="production-shot-placeholder"><Video size={25}/><span>尚未选择镜头素材</span></div>}<strong>{shot.title||props.data.title||"未命名镜头"}</strong><small>{shot.scene||"未设置场景"}{shot.audio_version_id?" · 已绑定配音":""}</small><p>{shot.speaker?shot.speaker+"：":""}{shot.dialogue||"未填写台词"}</p><small>双击打开分镜成片</small></div>}
    </NodeChrome>
  );
});

const CameraMotionNode = memo(function CameraMotionNode(props: NodeProps<CanvasNode>) {
  const actions = useContext(Actions)!;
  const motion = props.data.camera_motion!;
  return (
    <NodeChrome {...props} className="camera-motion-node">
      <NodeHeading id={props.id} data={props.data} icon={<Crosshair size={15} />} fallback="运镜" />
      <CameraMotionFields value={motion} locked={props.data.locked} onChange={value => {
        actions.beginEdit();
        const title = props.data.title === cameraPresets[motion.preset].label ? cameraPresets[value.preset].label : props.data.title;
        actions.updateData(props.id, { camera_motion: value, title });
      }} />
    </NodeChrome>
  );
});

const SeedancePromptNode = memo(function SeedancePromptNode(props: NodeProps<CanvasNode>) {
  const actions = useContext(Actions)!;
  const pkg = props.data.seedance_package ?? defaultSeedancePackage();
  const incomingRefs = actions.getSeedanceIncomingRefs(props.id);
  return (
    <NodeChrome {...props} className="seedance-prompt-node">
      <NodeHeading id={props.id} data={props.data} icon={<Clapperboard size={15} />} fallback="即梦动画提示词卡" />
      <SeedancePromptFields
        projectId={actions.projectId}
        value={pkg}
        locked={props.data.locked}
        incomingRefs={incomingRefs}
        onAssetsChange={actions.onAssetsChange}
        onChange={next => {
          actions.beginEdit();
          actions.updateData(props.id, { seedance_package: next });
        }}
      />
    </NodeChrome>
  );
});

const SeedreamPromptNode = memo(function SeedreamPromptNode(props: NodeProps<CanvasNode>) {
  const actions = useContext(Actions)!;
  const pkg = props.data.seedream_package ?? defaultSeedreamPackage();
  const incomingRefs = actions.getSeedreamIncomingRefs(props.id);
  return (
    <NodeChrome {...props} className="seedance-prompt-node seedream-prompt-node">
      <NodeHeading id={props.id} data={props.data} icon={<Brush size={15} />} fallback="Seedream 5.5 生图导演卡" />
      <SeedreamPromptFields
        projectId={actions.projectId}
        value={pkg}
        locked={props.data.locked}
        incomingRefs={incomingRefs}
        onAssetsChange={actions.onAssetsChange}
        onChange={next => {
          actions.beginEdit();
          actions.updateData(props.id, { seedream_package: next });
        }}
      />
    </NodeChrome>
  );
});

const nodeTypes = {
  media: MediaNode,
  subject: SubjectNode,
  text: TextNode,
  group: GroupNode,
  frame: FrameNode,
  camera_motion: CameraMotionNode,
  seedance_prompt: SeedancePromptNode,
  seedream_prompt: SeedreamPromptNode,
};
const edgeTypes = { canvasConnection: CanvasConnectionEdge };

export default function Canvas(props: CanvasProps) {
  return (
    <ReactFlowProvider>
      <CanvasEditor {...props} />
    </ReactFlowProvider>
  );
}

function CanvasEditor({
  project,
  onProjectChange,
  onPreview,
  assetsRefresh,
  onAssetsChange,
  onOpenComfy,
  onOpenTasks,
  view,
  onCloseView,
}: CanvasProps) {
  const guideEnabled = view === "guide";
  const onCloseGuide = onCloseView;
  // 剧本 and 时间线 are full views laid over this canvas. The canvas stays mounted (selection,
  // viewport and undo history survive the round trip) but must not take a key or a click meanwhile.
  const covered = view === "script" || view === "timeline";
  const coveredRef = useRef(covered);
  coveredRef.current = covered;
  const workspaceRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = workspaceRef.current;
    if (!root) return;
    for (const child of Array.from(root.children)) {
      const keep = child.classList.contains("is-page") || child.classList.contains("modal-shade");
      if (covered && !keep) child.setAttribute("inert", "");
      else child.removeAttribute("inert");
    }
  });
  const flow = useReactFlow<CanvasNode>();
  const palette = usePalette();
  const [editorSessionId] = useState(() => {
    try {
      const existing = sessionStorage.getItem("manju:canvas-editor-session");
      if (existing) return existing;
      const sessionId = uid();
      sessionStorage.setItem("manju:canvas-editor-session", sessionId);
      return sessionId;
    } catch {
      return uid();
    }
  });
  const [recoverableDraft, setRecoverableDraft] = useState<string | null>(null);
  const [nodeSet, setNodeSet] = useState(() => indexCanvasNodes<CanvasNode>([]));
  const { nodes, contentNodes } = nodeSet;
  const nodeSetRef = useRef(nodeSet);
  const [edges, setEdges] = useState<Edge[]>([]);
  const guideStorageKey = `manju:beginner-guide:${project.id}`;
  const [guideProgress, setGuideProgress] = useState<{ imageId?: string; videoId?: string }>(() => {
    if (!guideEnabled) return {};
    try {
      const saved = JSON.parse(sessionStorage.getItem(guideStorageKey) || "{}");
      return {
        imageId: typeof saved?.imageId === "string" ? saved.imageId : undefined,
        videoId: typeof saved?.videoId === "string" ? saved.videoId : undefined,
      };
    } catch {
      return {};
    }
  });
  useEffect(() => {
    if (!guideEnabled) return;
    try { sessionStorage.setItem(guideStorageKey, JSON.stringify(guideProgress)); } catch { /* The canvas still autosaves. */ }
  }, [guideEnabled, guideProgress, guideStorageKey]);
  const [guidePreparingVideo, setGuidePreparingVideo] = useState(false);
  const guideFileInput = useRef<HTMLInputElement>(null);
  const [frameComparison, setFrameComparison] = useState<FrameComparisonLink>();
  const frameComparisonSources = useMemo<FrameComparisonSources | null>(() => {
    if (!frameComparison) return null;
    const { original_node_id, remake_node_id, fps, first_master_frame, frame_count } = frameComparison;
    const original = contentNodes.find((node) => node.id === original_node_id && node.data.kind === "video");
    const remake = contentNodes.find((node) => node.id === remake_node_id && node.data.kind === "video");
    if (!original?.data.asset_version_id || !remake?.data.asset_version_id || !Number.isFinite(fps) || fps <= 0 ||
      !Number.isSafeInteger(first_master_frame) || first_master_frame < 0 || !Number.isSafeInteger(frame_count) || frame_count < 1) return null;
    return { originalVersionId: original.data.asset_version_id, remakeVersionId: remake.data.asset_version_id,
      title: original.data.title || "", fps, firstMasterFrame: first_master_frame, frameCount: frame_count };
  }, [frameComparison, contentNodes]);
  const workbenchNodes = useMemo(() => {
    const auditions = legacyVoiceAuditionIds(contentNodes, edges);
    return auditions.size ? contentNodes.filter(node => !auditions.has(node.id)) : contentNodes;
  }, [contentNodes, edges]);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [assetPage, setAssetPage] = useState(0);
  const [assetTotal, setAssetTotal] = useState(0);
  const [mediaRevisions, setMediaRevisions] = useState<Record<string, number>>(
    {},
  );
  const [assetScope, setAssetScope] = useState<"project" | "all" | "subjects">(
    "project",
  );
  const [subjectRefresh, setSubjectRefresh] = useState(0);
  const [subjectDraft, setSubjectDraft] = useState<SubjectSnapshot | null>(
    null,
  );
  const [saveSelection, setSaveSelection] = useState<Snapshot | null>(null);
  const [contextMenu, setContextMenu] = useState<MenuState | null>(null);
  const [cameraPicker, setCameraPicker] = useState<CanvasNode["position"] | null>(null);
  const [search, setSearch] = useState("");
  const [assetFilter, setAssetFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [assetLoading, setAssetLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [notice, setNotice] = useState("");
  const [saveState, setSaveState] = useState<
    "saved" | "pending" | "saving" | "error" | "conflict"
  >("saved");
  const [changeSerial, setChangeSerial] = useState(0);
  const [historySerial, setHistorySerial] = useState(0);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [movingLargeNodes, setMovingLargeNodes] = useState(false);
  const [navigatingLargeCanvas, setNavigatingLargeCanvas] = useState(false);
  const viewportGestureActive = useRef(false);
  const nativePanButton = useRef<0 | 1 | null>(null);
  useEffect(() => {
    // React Flow's native mouse pan releases its window mousemove listener on mouseup.
    // The release may happen in another window while this one has lost focus.
    const release = () => {
      const button = nativePanButton.current;
      if (button === null) return;
      nativePanButton.current = null;
      window.dispatchEvent(new MouseEvent("mouseup", { button, buttons: 0, view: window, bubbles: true, cancelable: true }));
    };
    const move = (event: MouseEvent) => {
      const button = nativePanButton.current;
      if (button !== null && !(event.buttons & (button === 0 ? 1 : 4))) release();
    };
    const up = (event: MouseEvent) => {
      if (nativePanButton.current === event.button) nativePanButton.current = null;
    };
    const cancel = (event: PointerEvent) => { if (event.pointerType === "mouse") release(); };
    window.addEventListener("mousemove", move, true);
    window.addEventListener("mouseup", up, true);
    window.addEventListener("pointercancel", cancel, true);
    window.addEventListener("blur", release);
    return () => {
      window.removeEventListener("mousemove", move, true);
      window.removeEventListener("mouseup", up, true);
      window.removeEventListener("pointercancel", cancel, true);
      window.removeEventListener("blur", release);
      release();
    };
  }, []);
  const [tool, setTool] = useState<"select" | "pan">("select");
  const spacePan = useKeyPress(covered ? null : "Space", { target: window, actInsideInputWithModifier: false });
  const panActive = tool === "pan" || spacePan;
  const [showFrames, setShowFrames] = useState(false);
  const [showSubjects, setShowSubjects] = useState(false);
  const [showLibrary, setShowLibrary] = useState(false);
  const [showInspector, setShowInspector] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [rounds, setRounds] = useState<{ nodeId: string; version?: string } | null>(null);
  const [panelTab, setPanelTab] = useState<"results" | "props">("results");
  const [editorOpen, setEditorOpen] = useState<{ id: string; value: boolean } | null>(null);
  const editorTrigger = useRef<HTMLButtonElement>(null);
  const previewTrigger = useRef<HTMLButtonElement>(null);
  const [mediaPreview, setMediaPreview] = useState<{ nodeId: string; versionId: string } | null>(null);
  const openMedia = useCallback((nodeId: string, versionId: string) => setMediaPreview({ nodeId, versionId }), []);
  const [showEnhance, setShowEnhance] = useState(false);
  // The shell owns the top bar and its portal hosts; the canvas renders its project switcher and save state into them.
  const { project: projectSlot, status: statusSlot } = useShellSlots();
  const selectedVideoRef = useRef<string | undefined>(undefined);
  const [showShare, setShowShare] = useState(false);
  const [showProduction, setShowProduction] = useState(false);
  const [showCanvasRun, setShowCanvasRun] = useState(false);
  const [showLipSync, setShowLipSync] = useState(false);
  const [lipSyncNodeId,setLipSyncNodeId] = useState<string>();
  const [showDrafts, setShowDrafts] = useState(false);
  const [showNavigator, setShowNavigator] = useState(false);
  const [showMinimap, setShowMinimap] = useState(() => { try { return localStorage.getItem("manju:canvas-minimap") !== "off"; } catch { return true; } });
  useEffect(() => { try { localStorage.setItem("manju:canvas-minimap", showMinimap ? "on" : "off"); } catch { /* optional */ } }, [showMinimap]);
  const [compactCanvas, setCompactCanvas] = useState(() => window.matchMedia(compactCanvasQuery).matches);
  useEffect(() => {
    const query = window.matchMedia(compactCanvasQuery);
    const update = () => setCompactCanvas(query.matches);
    query.addEventListener("change", update);
    update();
    return () => query.removeEventListener("change", update);
  }, []);
  const minimapVisible = showMinimap && !covered && !compactCanvas && !(showInspector && showLibrary);
  /** 环形创作: screen position inside the stage plus the matching flow position. */
  const [radial, setRadial] = useState<{ x: number; y: number; flow: { x: number; y: number } } | null>(null);
  const [nodeSearch, setNodeSearch] = useState("");
  const [renderingFrame, setRenderingFrame] = useState(false);
  const reconnectingEdge = useRef<Edge | null>(null);
  const [canvasPick,setCanvasPick]=useState<{kind:"image"|"audio";onChoose:(media:SubjectMediaCandidate)=>void}|null>(null);
  const [pickOptions,setPickOptions]=useState<SubjectMediaCandidate[]>([]);
  useEffect(()=>{
    const begin=(event:Event)=>{setCanvasPick((event as CustomEvent).detail);setPickOptions([]);};
    const cancel=(event:KeyboardEvent)=>{if(event.key==="Escape" && document.querySelector(".canvas-pick-banner")){event.stopImmediatePropagation();event.preventDefault();setCanvasPick(null);setPickOptions([]);}};
    window.addEventListener("manju:pick-canvas-media",begin);window.addEventListener("keydown",cancel,true);
    return()=>{window.removeEventListener("manju:pick-canvas-media",begin);window.removeEventListener("keydown",cancel,true);};
  },[]);
  const [connectionDrop, setConnectionDrop] = useState<{x:number;y:number;source:string} | null>(null);
  const [edgeMenu, setEdgeMenu] = useState<{x:number;y:number;id:string} | null>(null);
  // Every floating part of the canvas sits on the shared layer stack (shell/layers.ts): Esc and
  // outside clicks peel one layer at a time and focus returns to the control that opened it.
  const moreRef = useRef<HTMLDivElement>(null);
  const spineRef = useRef<HTMLDivElement>(null);
  const radialRef = useRef<HTMLDivElement>(null);
  const navigatorRef = useRef<HTMLElement>(null);
  const libraryRef = useRef<HTMLElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  useLayer(showMore, () => setShowMore(false), { ref: moreRef, outside: true });
  useLayer(showSubjects || showEnhance || showFrames, () => { setShowSubjects(false); setShowEnhance(false); setShowFrames(false); }, { ref: spineRef, outside: true });
  useLayer(!!radial, () => setRadial(null), { ref: radialRef, returnFocus: false });
  useLayer(showNavigator, () => setShowNavigator(false), { ref: navigatorRef, outside: true, fallback: '.viewkit-bar [aria-label="搜索画布节点"]' });
  // side sheets: Esc folds them only while the user is working inside them
  // 主体 (#/canvas/:id/subjects) is this drawer on the subject library: closing the drawer also
  // leaves that route, so the 主体 entry in the navigation opens it again next time.
  const closeLibrary = () => { setShowLibrary(false); if (view === "subjects") onCloseView(); };
  useLayer(showLibrary, closeLibrary, { ref: libraryRef, scope: "focus", fallback: '.spine-btn[aria-label="素材与主体抽屉"]' });
  useLayer(showInspector, () => setShowInspector(false), { ref: panelRef, scope: "focus", fallback: ".panel-reopen" });
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [stageDimensions, setStageDimensions] = useState({
    width: 900,
    height: 700,
  });
  const [selectedAsset, setSelectedAsset] = useState<Asset | null>(null);
  const [assetDisplayName, setAssetDisplayName] = useState("");
  const [renamingAsset, setRenamingAsset] = useState(false);
  const [removeAsset, setRemoveAsset] = useState<Asset | null>(null);
  const [removingAsset, setRemovingAsset] = useState(false);
  const [failedUploads, setFailedUploads] = useState<
    { file: File; position: { x: number; y: number } }[]
  >([]);
  const nodesRef = useRef(nodes);
  const edgesRef = useRef(edges);
  const viewportRef = useRef<Viewport>(initialViewport);
  const draftTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const viewportTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pendingViewport = useRef<Viewport | null>(null);
  const revisionRef = useRef(project.revision || 0);
  const dirtyRef = useRef(false);
  const savingRef = useRef(false);
  const pendingSaveRef = useRef<PendingSave | null>(null);
  const savedDocumentRef = useRef<CanvasDocument | null>(null);
  const generationSyncTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const generationUpdatedNodes = useRef(new Set<string>());
  const removingAssetRef = useRef(false);
  const conflictRef = useRef(false);
  const interactingRef = useRef(false);
  const activeProjectRef = useRef(project.id);
  const localVersionRef = useRef(0);
  const history = useRef<{ past: Snapshot[]; future: Snapshot[] }>({
    past: [],
    future: [],
  });
  const clipboard = useRef<Snapshot | null>(null);
  const ownRequests = useRef(new Set<string>());
  const loadSequence = useRef(0);
  const canvasOpened = useRef(false);
  const assetLoadSequence = useRef(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const importPosition = useRef<{ x: number; y: number } | undefined>(
    undefined,
  );
  const stage = useRef<HTMLDivElement>(null);
  const composerAnchor = useRef<HTMLElement>(null);
  const promptFocusIntent = useRef<string | null>(null);
  const manualViewportSerial = useRef(0);
  const draftPrefix = `manju:canvas-draft:${project.id}`;
  const draftKey = `${draftPrefix}:${editorSessionId}`;
  const viewKey = `manju:canvas-view:${project.id}`;
  const closeContextMenu = useCallback(() => setContextMenu(null), []);
  const openFilePicker = useCallback(
    (
      position?: { x: number; y: number },
      accept = "image/*,video/*,audio/*",
    ) => {
      importPosition.current = position;
      if (fileInput.current) {
        fileInput.current.accept = accept;
        fileInput.current.click();
      }
    },
    [],
  );

  useEffect(() => {
    if (!stage.current) return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry)
        setStageDimensions({
          width: entry.contentRect.width,
          height: entry.contentRect.height,
        });
    });
    observer.observe(stage.current);
    return () => observer.disconnect();
  }, []);

  const replace = useCallback(
    (nextNodes: CanvasNode[], nextEdges = edgesRef.current, nextSet?: CanvasNodeSet<CanvasNode>) => {
      if (nextNodes !== nodesRef.current) {
        const state = nextSet ?? indexCanvasNodes(nextNodes);
        nodesRef.current = nextNodes;
        nodeSetRef.current = state;
        setNodeSet(state);
      }
      edgesRef.current = nextEdges;
      setEdges(nextEdges);
    },
    [],
  );

  const persistDraft = useCallback(() => {
    clearTimeout(draftTimer.current);
    draftTimer.current = undefined;
    return writeCanvasDraft(draftKey, {
          revision: revisionRef.current,
          nodes: cleanNodes(nodesRef.current),
          edges: edgesRef.current.map(
            ({ selected: _selected, ...edge }) => edge,
          ),
          viewport: viewportRef.current,
          pending_request: pendingSaveRef.current?.document,
          saved_at: Date.now(),
        }).then(() => true).catch(() => {
      setNotice("本机草稿暂时无法写入，请保持页面打开，保存到服务端或下载草稿备份。");
      return false;
    });
  }, [draftKey]);

  const changed = useCallback(() => {
    dirtyRef.current = true;
    localVersionRef.current += 1;
    if (!conflictRef.current) setSaveState("pending");
    // Drag/resize updates stay in memory. Persist once at gesture end, not
    // once per pointer event for a multi-megabyte document.
    if (!interactingRef.current) {
      clearTimeout(draftTimer.current);
      draftTimer.current = setTimeout(() => void persistDraft(), 350);
      setChangeSerial((value) => value + 1);
    }
  }, [persistDraft]);

  const finishInteraction = useCallback(() => {
    interactingRef.current = false;
    stage.current?.removeAttribute("data-moving-nodes");
    setMovingLargeNodes(false);
    if (dirtyRef.current) {
      void persistDraft();
      setChangeSerial(value => value + 1);
    }
  }, [persistDraft]);

  const persistViewport = useCallback(() => {
    const viewport = pendingViewport.current;
    if (!viewport) return;
    pendingViewport.current = null;
    const previous = viewportRef.current;
    if (previous.x === viewport.x && previous.y === viewport.y && previous.zoom === viewport.zoom) return;
    viewportRef.current = viewport;
    try { localStorage.setItem(viewKey, JSON.stringify(viewport)); }
    catch { /* Browsing does not depend on storage availability. */ }
  }, [viewKey]);

  const settleViewport = useCallback((viewport: Viewport) => {
    const element = stage.current;
    if (!element) return;
    if (!element.classList.contains("canvas-navigating")) {
      element.classList.add("canvas-navigating");
      setHoveredNodeId(null);
      if (element.hasAttribute("data-large-canvas")) setNavigatingLargeCanvas(true);
    }
    clearTimeout(viewportTimer.current);
    viewportTimer.current = undefined;
    // A pause or a programmatic move-end from setViewport can occur mid-drag.
    // Both pan handlers request the final settle when the pointer is released.
    if (viewportGestureActive.current || element.classList.contains("right-button-panning")) return;
    viewportTimer.current = setTimeout(() => {
      viewportTimer.current = undefined;
      stage.current?.classList.remove("canvas-navigating");
      setNavigatingLargeCanvas(false);
      setZoom(viewport.zoom);
      persistViewport();
    }, 100);
  }, [persistViewport]);

  useRightButtonPan(stage, flow.getViewport, flow.setViewport, () => {
    manualViewportSerial.current += 1;
    closeContextMenu();
    setEdgeMenu(null);
    setConnectionDrop(null);
  }, () => settleViewport(flow.getViewport()));

  const remember = useCallback(() => {
    const snapshot = {
      nodes: nodesRef.current,
      edges: edgesRef.current,
    };
    history.current.past.push(snapshot);
    if (history.current.past.length > 80) history.current.past.shift();
    history.current.future = [];
    setHistorySerial((value) => value + 1);
  }, []);

  const beginInteraction = useCallback(() => {
    remember();
    interactingRef.current = true;
    stage.current?.setAttribute("data-moving-nodes", "");
    if (stage.current?.hasAttribute("data-large-canvas")) setMovingLargeNodes(true);
  }, [remember]);

  const edit = useCallback(
    (nextNodes: CanvasNode[], nextEdges = edgesRef.current) => {
      remember();
      replace(reconcileReferences(nextNodes, nextEdges), nextEdges);
      changed();
    },
    [remember, replace, changed],
  );

  const loadCanvas = useCallback(
    async (preserveDraft = true, replaceDraft = false) => {
      const projectId = project.id;
      const sequence = ++loadSequence.current;
      const localVersion = localVersionRef.current;
      const restoreView = preserveDraft || !canvasOpened.current;
      const foreground = restoreView || replaceDraft;
      if (foreground) {
        setLoading(true);
        setLoadError("");
      }
      try {
        const document = await api<CanvasDocument>(
          `/api/projects/${projectId}/canvas`,
        );
        if (
          activeProjectRef.current !== projectId ||
          sequence !== loadSequence.current
        )
          return;
        // A remote refresh must not replace edits made while its GET was pending.
        if (!restoreView && (savingRef.current || interactingRef.current || localVersionRef.current !== localVersion || (!replaceDraft && dirtyRef.current))) {
          if (document.revision > revisionRef.current) {
            conflictRef.current = true;
            persistDraft();
            setSaveState("conflict");
            setNotice("画布出现新的外部修改，当前草稿已保留。");
          }
          return;
        }
        if (!restoreView && document.revision < revisionRef.current) return;
        if (!restoreView) pendingSaveRef.current = null;
        savedDocumentRef.current = clone(document);
        let restored = document;
        let hasDraft = false;
        let hasConflict = false;
        if (restoreView) {
          try {
            const draft = await readCanvasDraft<CanvasDocument & {
                pending_request?: SaveRequest;
              }>(draftKey);
            if (activeProjectRef.current !== projectId || sequence !== loadSequence.current) return;
            if (draft) {
              if (
                Array.isArray(draft.nodes) &&
                Array.isArray(draft.edges) &&
                draft.viewport
              ) {
                restored = draft;
                hasDraft = true;
                if (draft.pending_request?.request_id) {
                  const pending = draft.pending_request;
                  const sameContent =
                    JSON.stringify([
                      pending.nodes,
                      pending.edges,
                    ]) ===
                    JSON.stringify([draft.nodes, draft.edges]);
                  pendingSaveRef.current = {
                    document: pending,
                    localVersion: sameContent ? localVersionRef.current : -1,
                  };
                  ownRequests.current.add(pending.request_id);
                }
                hasConflict =
                  draft.revision !== document.revision &&
                  !pendingSaveRef.current;
                setNotice(
                  hasConflict
                    ? "本机草稿与服务端版本存在差异，草稿已保留。"
                    : "已恢复上次未完成保存的本机草稿。",
                );
              }
            } else {
              const otherDrafts: { key: string; savedAt: number }[] = [];
              for (const { key, document: candidate } of await listCanvasDrafts<CanvasDocument & { saved_at?: number }>(draftPrefix)) {
                  if (
                    candidate &&
                    Array.isArray(candidate.nodes) &&
                    Array.isArray(candidate.edges)
                  )
                    otherDrafts.push({
                      key,
                      savedAt: Number(candidate.saved_at) || 0,
                    });
              }
              otherDrafts.sort(
                (first, second) => second.savedAt - first.savedAt,
              );
              setRecoverableDraft(otherDrafts[0]?.key || null);
            }
          } catch {
            setNotice("本机草稿读取失败，已加载服务端保存的画布。");
          }
        }
        // Older clients also wrote drafts for camera-only changes. If all content
        // already matches the server, there is no outstanding edit to recover.
        if (activeProjectRef.current !== projectId || sequence !== loadSequence.current) return;
        if (hasDraft &&
          JSON.stringify(cleanNodes(restored.nodes)) === JSON.stringify(cleanNodes(document.nodes)) &&
          JSON.stringify(restored.edges.map(({ selected: _selected, ...edge }) => edge)) ===
            JSON.stringify(document.edges.map(({ selected: _selected, ...edge }) => edge))) {
          restored = document;
          hasDraft = false;
          hasConflict = false;
          pendingSaveRef.current = null;
          void removeCanvasDraft(draftKey).catch(() => {});
          setNotice("");
        }
        revisionRef.current =
          hasConflict || pendingSaveRef.current
            ? restored.revision
            : document.revision;
        dirtyRef.current = hasDraft;
        conflictRef.current = hasConflict;
        history.current = { past: [], future: [] };
        if (restoreView) {
          replace(restored.nodes || [], restored.edges || []);
        } else {
          // Measurements and selection live in the editor. Dropping them hides
          // existing cards and their wires until ResizeObserver runs again.
          const currentNodes = new Map(nodesRef.current.map(node => [node.id, node]));
          const currentEdges = new Map(edgesRef.current.map(edge => [edge.id, edge]));
          replace((restored.nodes || []).map(node => {
            const current = currentNodes.get(node.id);
            return current && current.type === node.type
              ? { ...node, measured: current.measured, selected: current.selected }
              : node;
          }), (restored.edges || []).map(edge => ({ ...edge, selected: currentEdges.get(edge.id)?.selected })));
        }
        setSaveState(hasConflict ? "conflict" : hasDraft ? "pending" : "saved");
        setHistorySerial((value) => value + 1);
        setChangeSerial((value) => value + 1);
        const movement = manualViewportSerial.current;
        // Keep the loading cover up while React Flow installs the document and
        // jumps from its default camera to the saved project viewport.
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        if (activeProjectRef.current !== projectId || sequence !== loadSequence.current) return;
        if (!restoreView) return;
        let localView: Viewport | null = null;
        try {
          const value = JSON.parse(localStorage.getItem(viewKey) || "null");
          if (value && Number.isFinite(value.x) && Number.isFinite(value.y) && Number.isFinite(value.zoom) && value.zoom >= 0.12 && value.zoom <= 8)
            localView = value;
        } catch { /* The shared document remains usable without local view storage. */ }
        const bounds = stage.current?.getBoundingClientRect();
        const viewport = localView || restored.viewport || initialViewport;
        let fitNodes: CanvasNode[] | undefined;
        if (!hasDraft && !localView && bounds && bounds.width <= 860 && manualViewportSerial.current === movement) {
          const auditions = legacyVoiceAuditionIds(restored.nodes, restored.edges);
          const visibleNodes = restored.nodes.filter((node) => !node.hidden && !node.data.production_settings && !auditions.has(node.id));
          const hasNodeInView = visibleNodes.some((node) => {
            const { x, y } = absolutePosition(node, restored.nodes);
            const { width, height } = dimensions(node);
            const left = x * viewport.zoom + viewport.x;
            const top = y * viewport.zoom + viewport.y;
            return left < bounds.width && top < bounds.height &&
              left + width * viewport.zoom > 0 && top + height * viewport.zoom > 0;
          });
          // A shared desktop viewport may open on empty space on a narrow screen.
          if (visibleNodes.length > 0 && !hasNodeInView) fitNodes = visibleNodes;
        }
        if (fitNodes) await flow.fitView({ nodes: fitNodes, padding: 0.18, maxZoom: 1 });
        else await flow.setViewport(viewport);
        if (activeProjectRef.current !== projectId || sequence !== loadSequence.current) return;
        canvasOpened.current = true;
        viewportRef.current = flow.getViewport();
        setZoom(viewportRef.current.zoom);
      } catch (error) {
        if (activeProjectRef.current === projectId && sequence === loadSequence.current) {
          if (foreground) setLoadError(errorText(error));
          else setNotice(`刷新画布失败：${errorText(error)}`);
        }
      } finally {
        if (
          activeProjectRef.current === projectId &&
          sequence === loadSequence.current
        )
          setLoading(false);
      }
    },
    [project.id, draftKey, draftPrefix, viewKey, replace, flow, persistDraft],
  );

  useEffect(() => {
    if (!flow.viewportInitialized) return;
    activeProjectRef.current = project.id;
    dirtyRef.current = false;
    conflictRef.current = false;
    savingRef.current = false;
    pendingSaveRef.current = null;
    void loadCanvas();
    return () => {
      activeProjectRef.current = "";
    };
  }, [project.id, flow.viewportInitialized, loadCanvas]);

  const reloadAssets = useCallback(async () => {
    if (assetScope === "subjects") return;
    const sequence = ++assetLoadSequence.current;
    setAssetLoading(true);
    try {
      const params = new URLSearchParams();
      if (assetScope === "project") params.set("project_id", project.id);
      if (search.trim()) params.set("search", search.trim());
      if (assetFilter) params.set("type", assetFilter);
      params.set("offset", String(assetPage * 60));
      const result = await api<{ items: Asset[]; total: number }>(
        `/api/assets?${params}`,
      );
      if (
        activeProjectRef.current === project.id &&
        sequence === assetLoadSequence.current
      ) {
        setAssets(result.items);
        setAssetTotal(result.total);
        if (!result.items.length && assetPage > 0)
          setAssetPage((value) => value - 1);
      }
    } catch (error) {
      setNotice(errorText(error));
    } finally {
      if (sequence === assetLoadSequence.current) setAssetLoading(false);
    }
  }, [project.id, assetScope, search, assetFilter, assetPage]);

  useEffect(() => setAssetPage(0), [assetScope, search, assetFilter]);

  useEffect(() => {
    const timer = setTimeout(() => void reloadAssets(), 150);
    return () => clearTimeout(timer);
  }, [reloadAssets, assetsRefresh]);

  const save = useCallback(async () => {
    if (
      !dirtyRef.current ||
      savingRef.current ||
      conflictRef.current ||
      interactingRef.current ||
      loading
    )
      return;
    const projectId = project.id;
    const pending = pendingSaveRef.current || {
      localVersion: localVersionRef.current,
      document: {
        revision: revisionRef.current,
        nodes: cleanNodes(nodesRef.current),
        edges: edgesRef.current.map(({ selected: _selected, ...edge }) => edge),
        // Camera navigation is local; content saves retain the shared viewport.
        viewport: savedDocumentRef.current?.viewport || initialViewport,
        request_id: uid(),
      },
    };
    const { localVersion, document } = pending;
    const requestId = document.request_id;
    pendingSaveRef.current = pending;
    savingRef.current = true;
    ownRequests.current.add(requestId);
    await persistDraft();
    setSaveState("saving");
    let savedSuccessfully = false;
    try {
      const saved = await api<CanvasDocument>(
        `/api/projects/${projectId}/canvas`,
        { method: "PUT", body: JSON.stringify(document) },
      );
      if (activeProjectRef.current !== projectId) return;
      pendingSaveRef.current = null;
      revisionRef.current = saved.revision;
      savedDocumentRef.current = clone(saved);
      savedSuccessfully = true;
      if (conflictRef.current) {
        persistDraft();
        setSaveState("conflict");
      } else if (localVersionRef.current === localVersion) {
        dirtyRef.current = false;
        clearTimeout(draftTimer.current);
        void removeCanvasDraft(draftKey).catch(() => {});
        setSaveState("saved");
      } else {
        persistDraft();
        setSaveState("pending");
      }
    } catch (error) {
      if (activeProjectRef.current !== projectId) return;
      const status = (error as { status?: number }).status;
      const conflict =
        status === 409 ||
        /revision|conflict|409|版本冲突|修订/i.test(errorText(error));
      conflictRef.current = conflict;
      if (status && status < 500) pendingSaveRef.current = null;
      setSaveState(conflict ? "conflict" : "error");
      setNotice(
        conflict
          ? "画布已被其他窗口或 Agent 修改。当前编辑已保存在本机草稿。"
          : `保存失败，编辑已保留在本机。${errorText(error)}`,
      );
      persistDraft();
    } finally {
      savingRef.current = false;
      if (
        savedSuccessfully &&
        activeProjectRef.current === projectId &&
        dirtyRef.current &&
        !conflictRef.current &&
        localVersionRef.current !== localVersion
      )
        setChangeSerial((value) => value + 1);
      if (ownRequests.current.size > 200)
        ownRequests.current.delete(ownRequests.current.values().next().value!);
    }
  }, [draftKey, loading, persistDraft, project.id]);

  const flushCanvas = useCallback(async () => {
    const deadline = Date.now() + 15000;
    while (savingRef.current && Date.now() < deadline)
      await new Promise((resolve) => setTimeout(resolve, 50));
    if (conflictRef.current)
      throw new Error("请先处理画布版本冲突，再继续操作。");
    if (savingRef.current) throw new Error("画布仍在保存，请稍后重试。");
    if (dirtyRef.current) await save();
    if (dirtyRef.current || conflictRef.current)
      throw new Error("画布尚未保存成功，请保持页面打开，恢复保存后再试。");
  }, [save]);

  const synchronizeGeneration: (updatedNodeIds?: string[]) => Promise<void> =
    useCallback(
      async (updatedNodeIds = []) => {
        updatedNodeIds.forEach((id) => generationUpdatedNodes.current.add(id));
        if (activeProjectRef.current !== project.id) return;
        if (savingRef.current || interactingRef.current || stage.current?.classList.contains("canvas-navigating")) {
          clearTimeout(generationSyncTimer.current);
          generationSyncTimer.current = setTimeout(
            () => void synchronizeGeneration(),
            150,
          );
          return;
        }
        try {
          const remote = await api<CanvasDocument>(
            `/api/projects/${project.id}/canvas`,
          );
          if (
            activeProjectRef.current !== project.id ||
            remote.revision <= revisionRef.current
          )
            return;
          if (savingRef.current || interactingRef.current || stage.current?.classList.contains("canvas-navigating")) {
            generationSyncTimer.current = setTimeout(
              () => void synchronizeGeneration(),
              150,
            );
            return;
          }
          const base = savedDocumentRef.current;
          const remoteNodes = new Map(remote.nodes.map(node => [node.id, node]));
          const remoteEdges = new Map(remote.edges.map(edge => [edge.id, edge]));
          const baseNodes = new Map(base?.nodes.map(node => [node.id, node]) || []);
          const baseEdges = new Set(base?.edges.map(edge => edge.id) || []);
          const same = (first: unknown, second: unknown) =>
            JSON.stringify(first) === JSON.stringify(second);
          const withoutGeneratedImage = (node: CanvasNode) => {
            const copy = clone(node);
            delete copy.data.asset_version_id;
            delete copy.data.previous_image_version_id;
            delete copy.data.generation_id;
            delete copy.data.image_history;
            if (copy.data.kind === "image") delete copy.data.kind;
            return copy;
          };
          const resultUpdates = new Map<string, CanvasNode>();
          if (base)
            for (const node of base.nodes) {
              const next = remoteNodes.get(node.id);
              if (
                next &&
                generationUpdatedNodes.current.has(node.id) &&
                next.data.asset_version_id &&
                next.data.image_history?.some(
                  (item) => item.version_id === next.data.asset_version_id,
                ) &&
                same(withoutGeneratedImage(node), withoutGeneratedImage(next))
              )
                resultUpdates.set(node.id, next);
            }
          const generationOnly =
            !!base &&
            base.revision === revisionRef.current &&
            base.nodes.every(
              (node) =>
                resultUpdates.has(node.id) ||
                same(
                  node,
                  remoteNodes.get(node.id),
                ),
            ) &&
            base.edges.every((edge) =>
              same(
                edge,
                remoteEdges.get(edge.id),
              ),
            ) &&
            same(base.viewport, remote.viewport);
          if (!generationOnly) {
            if (dirtyRef.current || conflictRef.current) {
              conflictRef.current = true;
              persistDraft();
              setSaveState("conflict");
              setNotice(
                "生成结果已入库，同时检测到其他画布修改。当前草稿已保留，请处理版本冲突。",
              );
            } else await loadCanvas(false);
            return;
          }
          const newNodes = remote.nodes.filter(
            (node) => !baseNodes.has(node.id),
          );
          const newEdges = remote.edges.filter(
            (edge) => !baseEdges.has(edge.id),
          );
          const append = (
            snapshot: Snapshot,
            preserveSelection = false,
          ): Snapshot => {
            const snapshotIds = new Set(snapshot.nodes.map(node => node.id));
            const snapshotEdges = new Set(snapshot.edges.map(edge => edge.id));
            const mergedNodes = [
              ...snapshot.nodes.map((node) => {
                const updated = resultUpdates.get(node.id);
                if (!updated) return node;
                const imageHistory = [...(node.data.image_history || [])];
                if (
                  node.data.asset_version_id &&
                  !imageHistory.some(
                    (item) => item.version_id === node.data.asset_version_id,
                  )
                )
                  imageHistory.push({
                    version_id: node.data.asset_version_id,
                    job_id: node.data.generation_id,
                  });
                for (const item of updated.data.image_history || []) {
                  const existing = imageHistory.findIndex(
                    (entry) => entry.version_id === item.version_id,
                  );
                  if (existing < 0) imageHistory.push(item);
                  else
                    imageHistory[existing] = {
                      ...imageHistory[existing],
                      ...item,
                    };
                }
                const baseVersion = baseNodes.get(node.id)?.data.asset_version_id;
                const selectedVersion =
                  node.data.asset_version_id &&
                  (preserveSelection ||
                    node.data.asset_version_id !== baseVersion)
                    ? node.data.asset_version_id
                    : updated.data.asset_version_id;
                return {
                  ...node,
                  data: {
                    ...node.data,
                    kind: updated.data.kind || node.data.kind,
                    asset_version_id: selectedVersion,
                    ...((updated.data.kind || node.data.kind) === "image" && {
                      previous_image_version_id: selectedVersion === node.data.asset_version_id
                        ? node.data.previous_image_version_id
                        : updated.data.previous_image_version_id || node.data.asset_version_id,
                    }),
                    generation_id: imageHistory.find(
                      (item) => item.version_id === selectedVersion,
                    )?.job_id,
                    image_history: imageHistory,
                  },
                };
              }),
              ...newNodes.filter(
                (node) => !snapshotIds.has(node.id),
              ),
            ];
            const ids = new Set(mergedNodes.map((node) => node.id));
            const mergedEdges = [
              ...snapshot.edges,
              ...newEdges.filter(
                (edge) =>
                  !snapshotEdges.has(edge.id) &&
                  ids.has(edge.source) &&
                  ids.has(edge.target),
              ),
            ];
            return { nodes: mergedNodes, edges: mergedEdges };
          };
          const merged = append({
            nodes: nodesRef.current,
            edges: edgesRef.current,
          });
          history.current.past = history.current.past.map((snapshot) =>
            append(snapshot, true),
          );
          history.current.future = history.current.future.map((snapshot) =>
            append(snapshot, true),
          );
          revisionRef.current = remote.revision;
          savedDocumentRef.current = clone(remote);
          pendingSaveRef.current = null;
          generationUpdatedNodes.current.clear();
          conflictRef.current = false;
          replace(merged.nodes, merged.edges);
          if (dirtyRef.current) changed();
          else setSaveState("saved");
          setNotice("");
          void reloadAssets();
          onAssetsChange();
        } catch (error) {
          setNotice(errorText(error));
        }
      },
      [
        project.id,
        changed,
        loadCanvas,
        onAssetsChange,
        persistDraft,
        reloadAssets,
        replace,
      ],
    );

  useEffect(() => () => clearTimeout(generationSyncTimer.current), []);

  useEffect(() => {
    if (!loading) {
      const timer = setTimeout(() => void save(), 500);
      return () => clearTimeout(timer);
    }
  }, [changeSerial, loading, save]);
  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      persistViewport();
      if (!dirtyRef.current) return;
      persistDraft();
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", beforeUnload);
    const hidden = () => { if (document.visibilityState === "hidden" && dirtyRef.current) void persistDraft(); };
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      document.removeEventListener("visibilitychange", hidden);
      clearTimeout(viewportTimer.current);
      viewportTimer.current = undefined;
      persistViewport();
      if (dirtyRef.current) void persistDraft();
      else clearTimeout(draftTimer.current);
    };
  }, [persistDraft, persistViewport]);

  useEffect(() => {
    let disposed = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    const reconcile = async () => {
      if (disposed || loading || removingAssetRef.current) return;
      if (savingRef.current) {
        retryTimer = setTimeout(() => void reconcile(), 250);
        return;
      }
      if (dirtyRef.current && pendingSaveRef.current && !conflictRef.current)
        await save();
      if (disposed || conflictRef.current) return;
      try {
        const latest = await api<CanvasDocument>(
          `/api/projects/${project.id}/canvas`,
        );
        if (disposed || activeProjectRef.current !== project.id) return;
        if (latest.revision > revisionRef.current) {
          if (dirtyRef.current || savingRef.current) {
            conflictRef.current = true;
            persistDraft();
            setSaveState("conflict");
            setNotice("连接已恢复，服务端有新的画布版本。当前草稿已保留。");
          } else await loadCanvas(false);
        }
        void reloadAssets();
      } catch (error) {
        if (!disposed) setNotice(errorText(error));
      }
    };
    const onReconnect = () => {
      setSubjectRefresh((value) => value + 1);
      void reconcile();
    };
    window.addEventListener("manju:reconnected", onReconnect);
    return () => {
      disposed = true;
      clearTimeout(retryTimer);
      window.removeEventListener("manju:reconnected", onReconnect);
    };
  }, [loading, project.id, save, loadCanvas, persistDraft, reloadAssets]);

  useEffect(() => {
    const onEvent = (event: Event) => {
      const detail = (event as CustomEvent).detail || {};
      const payload = detail.data || detail.payload || detail;
      const eventType = String(
        detail.type || detail.event || payload.type || "",
      );
      if (payload.request_id && ownRequests.current.has(payload.request_id))
        return;
      if (eventType.includes("asset")) void reloadAssets();
      if (eventType.startsWith("subject."))
        setSubjectRefresh((value) => value + 1);
      if (eventType === "asset.updated" && payload.version_id) {
        setMediaRevisions((current) => ({
          ...current,
          [payload.version_id]: (current[payload.version_id] || 0) + 1,
        }));
      }
      if (payload.project_id !== project.id || !eventType.includes("canvas"))
        return;
      if (
        removingAssetRef.current ||
        Number(payload.revision) <= revisionRef.current
      )
        return;
      if (payload.reason === "generation_result") {
        void synchronizeGeneration(
          Array.isArray(payload.updated_node_ids)
            ? payload.updated_node_ids
            : [],
        );
        return;
      }
      if (dirtyRef.current || savingRef.current) {
        conflictRef.current = true;
        setSaveState("conflict");
        persistDraft();
        setNotice("画布出现新的外部修改，当前草稿已保留。");
      } else void loadCanvas(false);
    };
    window.addEventListener("manju:event", onEvent);
    return () => window.removeEventListener("manju:event", onEvent);
  }, [
    loadCanvas,
    persistDraft,
    project.id,
    reloadAssets,
    synchronizeGeneration,
  ]);

  const undo = useCallback(() => {
    const snapshot = history.current.past.pop();
    if (!snapshot) return;
    history.current.future.push({
      nodes: nodesRef.current,
      edges: edgesRef.current,
    });
    replace(snapshot.nodes, snapshot.edges);
    changed();
    setHistorySerial((value) => value + 1);
  }, [changed, replace]);

  const redo = useCallback(() => {
    const snapshot = history.current.future.pop();
    if (!snapshot) return;
    history.current.past.push({
      nodes: nodesRef.current,
      edges: edgesRef.current,
    });
    replace(snapshot.nodes, snapshot.edges);
    changed();
    setHistorySerial((value) => value + 1);
  }, [changed, replace]);

  const updateData = useCallback(
    (id: string, patch: Partial<CanvasData>) => {
      const current = nodesRef.current.find(node => node.id === id);
      if (!current || Object.entries(patch).every(([key, value]) => JSON.stringify(current.data[key]) === JSON.stringify(value))) return;
      replace(
        nodesRef.current.map((node) =>
          node.id === id ? { ...node, data: { ...node.data, ...patch } } : node,
        ),
      );
      changed();
    },
    [replace, changed],
  );

  const centerPosition = useCallback(() => {
    const rect = stage.current?.getBoundingClientRect();
    return flow.screenToFlowPosition({
      x: rect ? rect.left + rect.width / 2 - 130 : 400,
      y: rect ? rect.top + rect.height / 2 - 90 : 300,
    });
  }, [flow]);

  const addMedia = useCallback(
    async (asset: Asset, position = centerPosition()) => {
      const projectId = project.id;
      try {
        await api(`/api/projects/${projectId}/assets`, {
          method: "POST",
          body: JSON.stringify({ asset_id: asset.id }),
        });
        if (activeProjectRef.current !== projectId) return;
        const node: CanvasNode = {
          id: uid(),
          type: "media",
          position,
          style: { width: 264, height: asset.type === "audio" ? 184 : 214 },
          data: {
            asset_version_id: asset.current_version_id,
            title: asset.name,
            kind: asset.type,
          },
          selected: true,
        };
        edit([
          ...nodesRef.current.map((item) => ({ ...item, selected: false })),
          node,
        ]);
        void reloadAssets();
        onAssetsChange();
      } catch (error) {
        if (activeProjectRef.current === projectId) setNotice(errorText(error));
      }
    },
    [centerPosition, edit, onAssetsChange, project.id, reloadAssets],
  );

  const importFiles = useCallback(
    async (files: File[], position = centerPosition()) => {
      if (!files.length) return [];
      const projectId = project.id;
      setUploadProgress(0);
      const imported: CanvasNode[] = [];
      const errors: string[] = [];
      const failed: { file: File; position: { x: number; y: number } }[] = [];
      for (let index = 0; index < files.length; index += 1) {
        try {
          const asset = await uploadAsset(files[index], {
            projectId,
            onProgress: (progress) =>
              setUploadProgress(
                Math.round(((index + progress / 100) / files.length) * 100),
              ),
          });
          imported.push({
            id: uid(),
            type: "media",
            position: {
              x: position.x + (index % 3) * 290,
              y: position.y + Math.floor(index / 3) * 240,
            },
            style: { width: 264, height: asset.type === "audio" ? 184 : 214 },
            data: {
              asset_version_id:
                asset.imported_version_id || asset.current_version_id,
              title: asset.name,
              kind: asset.type,
            },
            selected: true,
          });
        } catch (error) {
          errors.push(`${files[index].name}：${errorText(error)}`);
          failed.push({
            file: files[index],
            position: {
              x: position.x + (index % 3) * 290,
              y: position.y + Math.floor(index / 3) * 240,
            },
          });
        }
      }
      if (activeProjectRef.current === projectId) {
        if (imported.length)
          edit([
            ...nodesRef.current.map((item) => ({ ...item, selected: false })),
            ...imported,
          ]);
        setUploadProgress(null);
        if (errors.length) setNotice(errors.join("；"));
        if (failed.length)
          setFailedUploads((current) => [...current, ...failed]);
        void reloadAssets();
        onAssetsChange();
      }
      return imported;
    },
    [centerPosition, edit, onAssetsChange, project.id, reloadAssets],
  );

  const addSubject = useCallback(
    async (subject: Subject, position = centerPosition()) => {
      const projectId = project.id;
      try {
        if (subject.asset_id)
          await api(`/api/projects/${projectId}/assets`, {
            method: "POST",
            body: JSON.stringify({ asset_id: subject.asset_id }),
          });
        if (activeProjectRef.current !== projectId) return;
        const snapshot = subjectSnapshot(subject);
        edit([
          ...nodesRef.current.map((node) => ({ ...node, selected: false })),
          {
            id: uid(),
            type: "subject",
            position,
            style: { width: 360, height: 400 },
            data: {
              kind: "image",
              title: subject.name,
              subject: snapshot,
              asset_version_id: snapshot.image_version_ids[0],
            },
            selected: true,
          },
        ]);
        onAssetsChange();
      } catch (error) {
        if (activeProjectRef.current === projectId) setNotice(errorText(error));
      }
    },
    [centerPosition, edit, onAssetsChange, project.id],
  );

  const addEmptySubject = useCallback(
    (kind: SubjectKind, position = centerPosition()) => {
      const name = subjectKindNames[kind];
      edit([
        ...nodesRef.current.map((node) => ({ ...node, selected: false })),
        {
          id: uid(),
          type: "subject",
          position,
          style: { width: 360, height: 400 },
          data: {
            title: name,
            kind: "image",
            subject: { kind, name, description: "", image_version_ids: [] },
          },
          selected: true,
        },
      ]);
      setShowSubjects(false);
    },
    [centerPosition, edit],
  );

  const convertToSubject = useCallback(
    (id: string, kind: SubjectKind) => {
      edit(
        nodesRef.current.map((node) => {
          if (
            node.id !== id ||
            node.type !== "media" ||
            node.data.kind !== "image" ||
            node.data.locked
          )
            return node;
          const {
            generation: _generation,
            generation_id: _generationId,
            ...data
          } = node.data;
          const size = dimensions(node);
          const width = Math.max(360, size.width);
          const height = Math.max(400, size.height);
          return {
            ...node,
            type: "subject",
            width,
            height,
            style: { ...node.style, width, height },
            data: {
              ...data,
              kind: "image",
              subject: {
                kind,
                name: data.title || subjectKindNames[kind],
                description: data.note || "",
                image_version_ids: data.asset_version_id
                  ? [data.asset_version_id]
                  : [],
              },
            },
          };
        }),
      );
    },
    [edit],
  );

  const addText = useCallback(
    (position = centerPosition(), text = "") => {
      edit([
        ...nodesRef.current.map((node) => ({ ...node, selected: false })),
        {
          id: uid(),
          type: "text",
          position,
          style: { width: 260, height: 190 },
          data: { title: "文字备注", text },
          selected: true,
        },
      ]);
    },
    [centerPosition, edit],
  );

  const addGeneration = useCallback(
    (targetPosition?: { x: number; y: number }, prompt = "") => {
      const bounds = stage.current?.getBoundingClientRect();
      const position =
        targetPosition ||
        (bounds
          ? flow.screenToFlowPosition({
              x: bounds.left + bounds.width / 2 - 180,
              y: bounds.top + 108,
            })
          : centerPosition());
      const id = uid();
      edit([
        ...nodesRef.current.map((node) => ({ ...node, selected: false })),
        {
          id,
          type: "media",
          position,
          style: { width: 360, height: 240 },
          data: {
            title: "图片创作",
            kind: "image",
            generation: { ...defaultGenerationDraft(), prompt },
          },
          selected: true,
        },
      ]);
      return id;
    },
    [centerPosition, edit, flow],
  );

  const addCameraMotion = (motion: CameraMotion) => {
    if (!cameraPicker) return;
    edit([
      ...nodesRef.current.map(node => ({ ...node, selected: false })),
      {
        id: uid(), type: cameraMotionRole, position: cameraPicker, selected: true,
        style: { width: 266, height: 162 },
        data: { title: cameraPresets[motion.preset].label, camera_motion: motion },
      },
    ]);
    setCameraPicker(null);
  };

  const addSeedancePrompt = (targetPosition?: { x: number; y: number }) => {
    const position = targetPosition || centerPosition();
    edit([
      ...nodesRef.current.map(node => ({ ...node, selected: false })),
      {
        id: uid(),
        type: "seedance_prompt",
        position,
        selected: true,
        style: { width: 440, height: 540 },
        data: { title: "即梦动画提示词卡", seedance_package: defaultSeedancePackage() },
      },
    ]);
  };

  const addSeedreamPrompt = (targetPosition?: { x: number; y: number }) => {
    const position = targetPosition || centerPosition();
    edit([
      ...nodesRef.current.map(node => ({ ...node, selected: false })),
      {
        id: uid(),
        type: "seedream_prompt",
        position,
        selected: true,
        style: { width: 440, height: 580 },
        data: { title: "Seedream 5.5 生图导演卡", seedream_package: defaultSeedreamPackage() },
      },
    ]);
  };

  const addVideoGeneration = async (targetPosition?: {x:number;y:number}, sourceId?:string, starterPrompt?: string) => {
    const source=nodesRef.current.find(node=>node.id===sourceId);
    const bounds=stage.current?.getBoundingClientRect();
    const position=targetPosition || (bounds?flow.screenToFlowPosition({x:bounds.left+bounds.width/2-190,y:bounds.top+110}):centerPosition());
    const id=uid();
    const projectId=project.id;
    let profile: import("./videoProfile").VideoProfile;
    try { profile=await api<import("./videoProfile").VideoProfile>("/api/video/settings"); }
    catch(error){setNotice("无法读取视频工作流默认配置："+errorText(error));return;}
    if(activeProjectRef.current!==projectId)return;
    if(source&&!nodesRef.current.some(node=>node.id===source.id))return;
    const draft=defaultVideoDraft(profile.defaults);
    if(source?.data.asset_version_id || starterPrompt !== undefined)draft.video_mode="frames";
    if (starterPrompt !== undefined) draft.prompt = starterPrompt;
    const character=source?.data.subject;
    if(character){
      draft.audio=true;
      draft.references=character.image_version_ids.slice(0,1).map(version_id=>({id:uid(),version_id,node_id:source!.id,title:character.name,description:character.description,use_description:true,source:"mention",media_type:"image",role:"reference",purpose:"identity"}));
      if(character.voice_version_id)draft.references.push({id:uid(),version_id:character.voice_version_id,node_id:source!.id,title:character.voice_name||character.name+" · 音色",source:"mention",media_type:"audio",role:"reference",purpose:"voice"});
      draft.video_mode=draft.references.length?"reference":"text";
    }
    const card:CanvasNode={id,type:"media",position,style:{width:380,height:240},data:{title:"视频创作",kind:"video",generation:draft},selected:true};
    const role = source?.type === cameraMotionRole ? cameraMotionRole : source?.data.asset_version_id && !character ? "reference" : null;
    edit([...nodesRef.current.map(node=>({...node,selected:false})),card],source && role ? [...edgesRef.current,{id:uid(),source:source.id,target:id,sourceHandle:"out",targetHandle:"in",type:"default",data:{role}}] : edgesRef.current);
    return id;
  };
  useEffect(()=>{const handler=(event:Event)=>{void addVideoGeneration(undefined,(event as CustomEvent<{nodeId:string}>).detail.nodeId);};window.addEventListener("manju:create-native-video",handler);return()=>window.removeEventListener("manju:create-native-video",handler);});

  const addVideoEnhance = (workflowId: VideoEnhanceWorkflow, targetPosition?: { x: number; y: number }, sourceId?: string) => {
    const source = nodesRef.current.find(node => node.id === sourceId);
    const sourcePosition = source && absolutePosition(source, nodesRef.current);
    const position = targetPosition || (source && sourcePosition
      ? { x: sourcePosition.x + dimensions(source).width + 100, y: sourcePosition.y }
      : centerPosition());
    const card: CanvasNode = {
      id: uid(), type: "media", position, style: { width: 380, height: 240 }, selected: true,
      data: { title: videoEnhanceLabels[workflowId], kind: "video", generation: defaultVideoEnhanceDraft(workflowId) },
    };
    if (sourceId && !canConnectCanvasNodes(source, card, edgesRef.current, nodesRef.current)) return;
    const nextEdges = source ? [...edgesRef.current, {
      id: uid(), source: source.id, target: card.id, sourceHandle: "out", targetHandle: "in", type: "default", data: { role: "reference" },
    }] : edgesRef.current;
    edit([...nodesRef.current.map(node => ({ ...node, selected: false })), card], nextEdges);
  };

  const addSpeechGeneration = async (targetPosition?:{x:number;y:number}, sourceId?:string) => {
    const source=nodesRef.current.find(n=>n.id===sourceId),id=uid(),projectId=project.id;
    const position=targetPosition || (source?{x:absolutePosition(source,nodesRef.current).x+dimensions(source).width+100,y:absolutePosition(source,nodesRef.current).y}:centerPosition());
    let profile:import("./AudioWorkflow").AudioProfile;
    try{profile=await api<import("./AudioWorkflow").AudioProfile>("/api/audio/settings");}catch(error){setNotice(errorText(error));return;}
    if(activeProjectRef.current!==projectId || source&&!nodesRef.current.some(n=>n.id===source.id))return;
    const draft=defaultSpeechDraft(profile);
    const card:CanvasNode={id,type:"media",position,style:{width:380,height:200},data:{title:source?.data.subject?source.data.subject.name+" · 配音":"人物配音",kind:"audio",generation:draft},selected:true};
    edit([...nodesRef.current.map(n=>({...n,selected:false})),card],source?[...edgesRef.current,{id:uid(),source:source.id,target:id,type:"default",data:{role:"reference"}}]:edgesRef.current);
  };
  useEffect(()=>{const handler=(event:Event)=>{void addSpeechGeneration(undefined,(event as CustomEvent<{nodeId:string}>).detail.nodeId);};window.addEventListener("manju:create-speech",handler);return()=>window.removeEventListener("manju:create-speech",handler);});

  const addFrame = (aspect: "16:9" | "9:16", position = centerPosition()) => {
    edit([
      ...nodesRef.current.map((node) => ({ ...node, selected: false })),
      {
        id: uid(),
        type: "frame",
        position,
        style: {
          width: aspect === "16:9" ? 640 : 360,
          height: aspect === "16:9" ? 360 : 640,
        },
        zIndex: -10,
        data: { title: `画框 ${aspect}` },
        selected: true,
      },
    ]);
    setShowFrames(false);
  };

  const deleteSelection = useCallback(() => {
    const deleting = new Set(
      nodesRef.current
        .filter((node) => node.selected && !node.data.locked && !edgesRef.current.some(edge=>(edge.source===node.id || edge.target===node.id) && edgeLocked(edge,nodesRef.current)))
        .map((node) => node.id),
    );
    const selectedEdges = edgesRef.current.some((edge) => edge.selected);
    if (!deleting.size && !selectedEdges) return;
    const nextNodes = nodesRef.current
      .filter((node) => !deleting.has(node.id))
      .map((node) => {
        if (!node.parentId || !deleting.has(node.parentId)) return node;
        return {
          ...node,
          position: absolutePosition(node, nodesRef.current),
          parentId: undefined,
          extent: undefined,
          expandParent: undefined,
        };
      });
    edit(
      nextNodes,
      edgesRef.current.filter(
        (edge) =>
          (!edge.selected || edgeLocked(edge,nodesRef.current)) &&
          !deleting.has(edge.source) &&
          !deleting.has(edge.target),
      ),
    );
  }, [edit]);

  const getSelectionSnapshot = useCallback((): Snapshot | null => {
    const selection = nodesRef.current.filter((node) => node.selected);
    if (!selection.length) return null;
    const selectedIds = new Set(selection.map((node) => node.id));
    const copied = nodesRef.current.filter(
      (node) =>
        selectedIds.has(node.id) ||
        selection.some((parent) =>
          isDescendant(node, parent.id, nodesRef.current),
        ),
    );
    const ids = new Set(copied.map((node) => node.id));
    return {
      nodes: clone(
        copied.map((node) =>
          node.parentId && !ids.has(node.parentId)
            ? {
                ...node,
                position: absolutePosition(node, nodesRef.current),
                parentId: undefined,
                extent: undefined,
              }
            : node,
        ),
      ),
      edges: clone(
        edgesRef.current.filter(
          (edge) => ids.has(edge.source) && ids.has(edge.target),
        ),
      ),
    };
  }, []);

  const copySelection = useCallback(() => {
    const snapshot = getSelectionSnapshot();
    if (!snapshot) return;
    clipboard.current = snapshot;
    void navigator.clipboard
      ?.writeText(JSON.stringify({ manju_canvas: 1, ...clipboard.current }))
      .catch(() => {});
  }, [getSelectionSnapshot]);

  const pasteSnapshot = useCallback(
    (snapshot: Snapshot, targetPosition?: { x: number; y: number }) => {
      if (!snapshot.nodes.length) return;
      const ids = new Map(snapshot.nodes.map((node) => [node.id, uid()]));
      const roots = snapshot.nodes.filter(
        (node) => !node.parentId || !ids.has(node.parentId),
      );
      const origin = {
        x: Math.min(...roots.map((node) => node.position.x)),
        y: Math.min(...roots.map((node) => node.position.y)),
      };
      const copiedEdges = snapshot.edges.filter(
        (edge) => ids.has(edge.source) && ids.has(edge.target),
      );
      const edgeIds = new Map(copiedEdges.map((edge) => [edge.id, uid()]));
      const nextNodes = snapshot.nodes.map((node) => {
        const copied = clone(node);
        // A copied card keeps its creative draft, never another card's live job.
        delete copied.data.generation_id;
        copied.data.image_history?.forEach((item) => {
          delete item.job_id;
        });
        const draft = copied.data.generation;
        if (draft) {
          delete draft.last_job_id;
          delete draft.pending_submission;
          delete draft.pending_request_id;
          if(draft.subject_node_id)draft.subject_node_id=ids.get(draft.subject_node_id) || (nodesRef.current.some(item=>item.id===draft.subject_node_id)?draft.subject_node_id:undefined);
          draft.references = (draft.references || []).map((reference) => ({
            ...reference,
            node_id: reference.node_id
              ? ids.get(reference.node_id) ||
                (nodesRef.current.some((item) => item.id === reference.node_id)
                  ? reference.node_id
                  : undefined)
              : undefined,
            edge_id: reference.edge_id
              ? edgeIds.get(reference.edge_id)
              : undefined,
            source:
              reference.source === "connection" &&
              (!reference.edge_id || !edgeIds.has(reference.edge_id))
                ? "mention"
                : reference.source,
          }));
          if (draft.excluded_edge_ids)
            draft.excluded_edge_ids = draft.excluded_edge_ids.flatMap((id) => {
              const mapped = edgeIds.get(id);
              return mapped ? [mapped] : [];
            });
        }
        return {
          ...copied,
          id: ids.get(node.id)!,
          selected: true,
          parentId: node.parentId ? ids.get(node.parentId) : undefined,
          position:
            node.parentId && ids.has(node.parentId)
              ? node.position
              : targetPosition
                ? {
                    x: targetPosition.x + node.position.x - origin.x,
                    y: targetPosition.y + node.position.y - origin.y,
                  }
                : { x: node.position.x + 40, y: node.position.y + 40 },
        };
      });
      const nextEdges = copiedEdges.map((edge) => ({
        ...clone(edge),
        id: edgeIds.get(edge.id)!,
        source: ids.get(edge.source)!,
        target: ids.get(edge.target)!,
        selected: false,
      }));
      edit(
        [
          ...nodesRef.current.map((node) => ({ ...node, selected: false })),
          ...nextNodes,
        ],
        [...edgesRef.current, ...nextEdges],
      );
      clipboard.current = { nodes: clone(nextNodes), edges: clone(nextEdges) };
    },
    [edit],
  );

  const pasteAtPosition = useCallback(
    async (position: { x: number; y: number }) => {
      const projectId = project.id;
      const { payload, error } = await readCanvasClipboard(clipboard.current);
      if (activeProjectRef.current !== projectId) return;
      if (!payload) {
        setNotice(
          error
            ? "浏览器未允许直接读取剪贴板，请在画布按 Ctrl+V 粘贴。"
            : "剪贴板为空，请先复制卡片、图片或文字。",
        );
        return;
      }
      if (payload.kind === "canvas") pasteSnapshot(payload.snapshot, position);
      else if (payload.kind === "files")
        await importFiles(payload.files, position);
      else addText(position, payload.text);
    },
    [project.id, pasteSnapshot, importFiles, addText],
  );

  const groupSelection = useCallback(() => {
    const selected = nodesRef.current.filter(
      (node) => node.selected && !node.data.locked,
    );
    const roots = selected.filter(
      (node) =>
        !selected.some((parent) =>
          isDescendant(node, parent.id, nodesRef.current),
        ),
    );
    if (!roots.length) return;
    const positions = roots.map((node) => ({
      node,
      position: absolutePosition(node, nodesRef.current),
      size: dimensions(node),
    }));
    const left = Math.min(...positions.map((item) => item.position.x)) - 28;
    const top = Math.min(...positions.map((item) => item.position.y)) - 54;
    const right =
      Math.max(...positions.map((item) => item.position.x + item.size.width)) +
      28;
    const bottom =
      Math.max(...positions.map((item) => item.position.y + item.size.height)) +
      28;
    const id = uid();
    const group: CanvasNode = {
      id,
      type: "group",
      position: { x: left, y: top },
      style: { width: right - left, height: bottom - top },
      data: { title: "新建分组", collapsed: false },
      selected: true,
      zIndex: -5,
    };
    const rootIds = new Set(roots.map((node) => node.id));
    const nextNodes = nodesRef.current.map((node) => {
      if (!rootIds.has(node.id)) return { ...node, selected: false };
      const position = absolutePosition(node, nodesRef.current);
      return {
        ...node,
        parentId: id,
        position: { x: position.x - left, y: position.y - top },
        selected: false,
      };
    });
    edit([group, ...nextNodes]);
  }, [edit]);

  const ungroupSelection = useCallback(() => {
    const nodes = nodesRef.current;
    const edges = edgesRef.current;
    const groupIds = new Set(
      nodes
        .filter((node) => node.selected && canUngroup(node, nodes, edges))
        .map((node) => node.id),
    );
    if (!groupIds.size) return;
    const byId = new Map(nodes.map(node => [node.id, node]));
    const nextNodes = nodes
      .filter((node) => !groupIds.has(node.id))
      .map((node) => {
        if (!node.parentId || !groupIds.has(node.parentId)) return node;
        let parentId: string | undefined = node.parentId;
        let { x, y } = node.position;
        while (parentId && groupIds.has(parentId)) {
          const parent: CanvasNode = byId.get(parentId)!;
          x += parent.position.x;
          y += parent.position.y;
          parentId = parent.parentId;
        }
        return {
          ...node,
          parentId,
          extent: undefined,
          expandParent: undefined,
          position: { x, y },
          selected: true,
        };
      });
    edit(
      nextNodes,
      edges.filter(
        (edge) => !groupIds.has(edge.source) && !groupIds.has(edge.target),
      ),
    );
  }, [edit]);

  const alignSelection = (mode: string) => {
    const selected = nodesRef.current.filter(
      (node) => node.selected && !node.data.locked,
    );
    const roots = selected.filter(
      (node) =>
        !selected.some((parent) =>
          isDescendant(node, parent.id, nodesRef.current),
        ),
    );
    if (roots.length < 2) return;
    const items = roots.map((node) => ({
      node,
      ...absolutePosition(node, nodesRef.current),
      ...dimensions(node),
    }));
    const minX = Math.min(...items.map((item) => item.x));
    const minY = Math.min(...items.map((item) => item.y));
    const maxX = Math.max(...items.map((item) => item.x + item.width));
    const maxY = Math.max(...items.map((item) => item.y + item.height));
    const next = new Map<string, { x: number; y: number }>();
    if (mode === "distribute-x" || mode === "distribute-y") {
      if (items.length < 3) return;
      const horizontal = mode === "distribute-x";
      items.sort((a, b) => (horizontal ? a.x - b.x : a.y - b.y));
      const span = horizontal ? maxX - minX : maxY - minY;
      const occupied = items.reduce(
        (sum, item) => sum + (horizontal ? item.width : item.height),
        0,
      );
      const gap = (span - occupied) / (items.length - 1);
      let cursor = horizontal ? minX : minY;
      items.forEach((item) => {
        next.set(item.node.id, {
          x: horizontal ? cursor : item.x,
          y: horizontal ? item.y : cursor,
        });
        cursor += (horizontal ? item.width : item.height) + gap;
      });
    } else {
      items.forEach((item) => {
        let { x, y } = item;
        if (mode === "left") x = minX;
        if (mode === "center-x") x = (minX + maxX - item.width) / 2;
        if (mode === "right") x = maxX - item.width;
        if (mode === "top") y = minY;
        if (mode === "center-y") y = (minY + maxY - item.height) / 2;
        if (mode === "bottom") y = maxY - item.height;
        next.set(item.node.id, { x, y });
      });
    }
    edit(
      nodesRef.current.map((node) => {
        const position = next.get(node.id);
        if (!position) return node;
        const parent = nodesRef.current.find(
          (item) => item.id === node.parentId,
        );
        const parentPosition = parent
          ? absolutePosition(parent, nodesRef.current)
          : { x: 0, y: 0 };
        return {
          ...node,
          position: {
            x: position.x - parentPosition.x,
            y: position.y - parentPosition.y,
          },
        };
      }),
    );
  };

  useEffect(() => {
    const typing = (target: EventTarget | null) =>
      target instanceof HTMLElement &&
      (!!target.closest(
        'input,textarea,select,[contenteditable="true"],.generation-composer',
      ) ||
        target.isContentEditable);
    const keydown = (event: KeyboardEvent) => {
      if (
        coveredRef.current ||
        typing(event.target) ||
        event.isComposing ||
        loading ||
        document.querySelector('[aria-modal="true"]')
      )
        return;
      const modifier = event.ctrlKey || event.metaKey;
      if (modifier && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
      } else if (modifier && event.key.toLowerCase() === "y") {
        event.preventDefault();
        redo();
      } else if (modifier && event.key.toLowerCase() === "a") {
        event.preventDefault();
        const auditions = legacyVoiceAuditionIds(nodesRef.current, edgesRef.current);
        replace(nodesRef.current.map((node) => ({ ...node, selected: !auditions.has(node.id) })));
      } else if (modifier && event.key.toLowerCase() === "c") {
        event.preventDefault();
        copySelection();
      } else if (modifier && event.key.toLowerCase() === "d") {
        event.preventDefault();
        copySelection();
        if (clipboard.current) pasteSnapshot(clipboard.current);
      } else if (modifier && event.key.toLowerCase() === "g") {
        event.preventDefault();
        if (event.shiftKey) ungroupSelection();
        else groupSelection();
      } else if (modifier && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void save();
      } else if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        deleteSelection();
      } else if (!modifier && event.key.toLowerCase() === "t") addText();
      else if (!modifier && event.key.toLowerCase() === "v") setTool("select");
      else if (event.key === "Escape")
        replace(
          nodesRef.current.map((node) => ({ ...node, selected: false })),
          edgesRef.current.map((edge) => ({ ...edge, selected: false })),
        );
    };
    const paste = (event: ClipboardEvent) => {
      if (
        coveredRef.current ||
        typing(event.target) ||
        loading ||
        document.querySelector('[aria-modal="true"]')
      )
        return;
      const files = Array.from(event.clipboardData?.files || []);
      if (files.length) {
        event.preventDefault();
        void importFiles(files);
        return;
      }
      const raw = event.clipboardData?.getData("text/plain");
      if (raw) {
        const parsed = parseClipboardText(raw);
        if (parsed?.kind === "canvas") {
          event.preventDefault();
          pasteSnapshot(parsed.snapshot);
          return;
        }
        event.preventDefault();
        edit([
          ...nodesRef.current.map((node) => ({ ...node, selected: false })),
          {
            id: uid(),
            type: "text",
            position: centerPosition(),
            style: { width: 280, height: 200 },
            data: { title: "文字备注", text: raw },
            selected: true,
          },
        ]);
      } else if (clipboard.current) {
        event.preventDefault();
        pasteSnapshot(clipboard.current);
      }
    };
    window.addEventListener("keydown", keydown);
    window.addEventListener("paste", paste);
    return () => {
      window.removeEventListener("keydown", keydown);
      window.removeEventListener("paste", paste);
    };
  }, [
    addText,
    centerPosition,
    copySelection,
    deleteSelection,
    edit,
    groupSelection,
    importFiles,
    loading,
    pasteSnapshot,
    redo,
    replace,
    save,
    undo,
    ungroupSelection,
  ]);

  const onNodesChange = useCallback(
    (changes: NodeChange<CanvasNode>[]) => {
      const current = nodeSetRef.current;
      const contentChanged = changes.some(change => {
        if (change.type !== "position" && change.type !== "dimensions") return false;
        const index = current.indexById.get(change.id);
        if (index === undefined) return false;
        const node = current.nodes[index];
        if (change.type === "position")
          return !!change.position && (change.position.x !== node.position.x || change.position.y !== node.position.y);
        return change.resizing === true && !!change.dimensions &&
          (change.dimensions.width !== dimensions(node).width || change.dimensions.height !== dimensions(node).height);
      });
      const next = applyCanvasNodeChanges(current, changes);
      replace(next.nodes, edgesRef.current, next);
      if (contentChanged) changed();
    },
    [changed, replace],
  );

  const onEdgesChange = useCallback(
    (changes: EdgeChange[]) => {
      replace(nodesRef.current, applyEdgeChanges(changes, edgesRef.current));
    },
    [replace],
  );
  const onConnect = useCallback(
    (connection: Connection) => {
      const source=nodesRef.current.find(node=>node.id===connection.source);
      const target=nodesRef.current.find(node=>node.id===connection.target);
      if (!canConnectCanvasNodes(source, target, edgesRef.current, nodesRef.current)) return;
      const role = source?.type === cameraMotionRole ? cameraMotionRole : canReference(source, target) ? "reference" : "relation";
      edit(
        nodesRef.current.map(node=>node.id===target?.id && target.data.kind==="video" && !isVideoEnhanceWorkflow(target.data.generation?.workflow_id) && (!node.data.generation?.video_mode || node.data.generation.video_mode==="text") && role==="reference" ? {...node,data:{...node.data,generation:{...defaultVideoDraft(),...node.data.generation,video_mode:"reference"}}}:node),
        addEdge(
          {
            ...connection,
            id: uid(),
            type: "default",
            label: "",
            data: {role},
          },
          edgesRef.current,
        ),
      );
    },
    [edit],
  );
  const reconnectCanvasEdge = useCallback((edge:Edge, connection:Connection) => {
    const source=nodesRef.current.find(node=>node.id===connection.source),target=nodesRef.current.find(node=>node.id===connection.target);
    if (!source || !target || edgeLocked(edge,nodesRef.current) || !canConnectCanvasNodes(source, target, edgesRef.current, nodesRef.current, edge)) return;
    const nextNodes=nodesRef.current.map(node=>{
      const generation=node.data.generation;
      const activateVideo=node.id===target.id && target.data.kind==="video" && !isVideoEnhanceWorkflow(generation?.workflow_id) && edgeRole(edge)==="reference" && (!generation?.video_mode || generation.video_mode==="text");
      if(!generation && !activateVideo)return node;
      return {...node,data:{...node.data,generation:{...(activateVideo?defaultVideoDraft():{}),...generation,...(activateVideo?{video_mode:"reference" as const}:{}),references:(generation?.references||[]).filter(ref=>ref.source!=="connection" || ref.edge_id!==edge.id)}}} as CanvasNode;
    });
    edit(nextNodes,reconnectEdge(edgesRef.current.find(item=>item.id===edge.id)||edge,connection,edgesRef.current));
  },[edit]);
  const selected = useMemo(() => workbenchNodes.filter(node => node.selected), [workbenchNodes]);
  const hasSelectedGroup = useMemo(() => selected.some(node => node.type === "group"), [selected]);
  const canUngroupSelection = useMemo(() => selected.some(node => canUngroup(node, contentNodes, edges)), [selected, contentNodes, edges]);
  const single = selected.length === 1 ? nodes[nodeSet.indexById.get(selected[0].id)!] : null;
  const selectedEdge = useMemo(() => edges.find(edge => edge.selected), [edges]);
  const selectedVersionId = single?.data.asset_version_id;
  const selectedImage =
    single?.type === "media" && single.data.kind === "image" ? single : null;
  const selectedSubject = single?.type === "subject" ? single : null;
  const selectedVideo=single?.type==="media" && single.data.kind==="video"?single:null;
  const selectedVideoWorkflow = selectedVideo?.data.generation?.workflow_id;
  const selectedEnhanceWorkflow = isVideoEnhanceWorkflow(selectedVideoWorkflow) ? selectedVideoWorkflow : undefined;
  const canEnhanceSelectedVideo = !!selectedVideo && !selectedVideo.data.locked && !!(selectedVideo.data.asset_version_id || selectedVideo.data.generation);
  const connectionDropSource = connectionDrop && nodes[nodeSet.indexById.get(connectionDrop.source)!];
  const cameraEdge = useMemo(() => selectedVideo ? edges.find(edge => edge.target === selectedVideo.id && edgeRole(edge) === cameraMotionRole) : undefined, [edges, selectedVideo?.id]);
  const selectedVideoMotion = cameraEdge ? nodes[nodeSet.indexById.get(cameraEdge.source)!]?.data.camera_motion : undefined;
  const selectedAudio=single?.type==="media" && single.data.kind==="audio"?single:null;
  const selectedPlayback=selectedVideo || selectedAudio;
  const composerNode = selectedImage || selectedPlayback;
  const editorExpanded = !!composerNode && (editorOpen?.id === composerNode.id
    ? editorOpen.value
    : true);
  const activePreviewNode = mediaPreview && nodes[nodeSet.indexById.get(mediaPreview.nodeId)!];
  const previewHistory = activePreviewNode ? mediaHistoryFor(activePreviewNode.data) : [];
  const previewVersions = mediaPreview
    ? [...new Set([...previewHistory.map(item => item.version_id), mediaPreview.versionId])]
    : [];
  useLayer(!covered && editorExpanded, () => {
    if (!composerNode) return;
    setEditorOpen({ id: composerNode.id, value: false });
    editorTrigger.current?.focus();
  }, {
    ref: composerAnchor,
    scope: "focus",
    fallback: () => editorTrigger.current,
  });
  useEffect(() => {
    setEditorOpen(current => current?.id === composerNode?.id ? current : null);
  }, [composerNode?.id]);
  useEffect(() => {
    if (!editorExpanded || !composerNode || promptFocusIntent.current !== composerNode.id) return;
    promptFocusIntent.current = null;
    composerAnchor.current?.querySelector<HTMLElement>(
      '.card-control-body [contenteditable="true"], .card-control-body textarea:not([disabled])',
    )?.focus({ preventScroll: true });
  }, [composerNode?.id, editorExpanded]);
  selectedVideoRef.current = selectedVideo?.id;
  const chosenRoundsNode = useMemo(() => rounds && workbenchNodes.find(node => node.id === rounds.nodeId), [workbenchNodes, rounds]);
  /** The results tab follows the composer target unless a round was opened explicitly. */
  const resultsNode = chosenRoundsNode || (composerNode && ["image", "video", "audio"].includes(composerNode.data.kind || "") ? composerNode : undefined);
  const showingRounds = panelTab === "results" && !!resultsNode;
  const roundNodeTitles = useMemo(() => showingRounds
    ? Object.fromEntries(contentNodes.map(node => [node.id, node.data.title || "未命名节点"]))
    : {}, [showingRounds, contentNodes]);
  const suggestedRoundNodes = useMemo(() => panelTab === "results" && !showingRounds
    ? workbenchNodes.filter(node => node.type === "media" && ["image", "video", "audio"].includes(node.data.kind || "") &&
        (node.data.generation || node.data.image_history?.length)).slice(0, 12)
    : [], [panelTab, showingRounds, workbenchNodes]);
  const videoReferences = useMemo<ImageReference[]>(() => {
    if (!selectedVideo && !selectedAudio) return [];
    const result: ImageReference[] = [];
    for (const {id, type, data} of workbenchNodes) {
      if (id === selectedVideo?.id || id === selectedAudio?.id) continue;
      const subject = data.subject;
      if (subject) {
        if (selectedVideo) subject.image_version_ids.forEach((version, i) => result.push({
          id: id + "-image-" + i, node_id: id, version_id: version, title: subject.name + (i ? " · " + (i + 1) : ""),
          description: subject.description, source: "mention", media_type: "image", purpose: "identity",
        }));
        if (subject.voice_version_id) result.push({
          id: id + "-voice", node_id: id, version_id: subject.voice_version_id, title: subject.name + " · 音色",
          source: "mention", media_type: "audio", purpose: "voice",
        });
      } else if (type === "media" && data.asset_version_id && (selectedVideo || data.kind === "audio")) {
        result.push({ id, node_id: id, version_id: data.asset_version_id, title: data.title || "参考素材",
          source: "mention", media_type: data.kind as ImageReference["media_type"] });
      }
    }
    return result;
  }, [workbenchNodes, selectedVideo?.id, selectedAudio?.id]);
  const enhanceInputs = useMemo(() => selectedVideo && selectedEnhanceWorkflow ? {
    video: resolveVideoEnhanceInput(contentNodes, edges, selectedVideo.id),
    logo: resolveVideoEnhanceInput(contentNodes, edges, selectedVideo.id, "image"),
  } : undefined, [contentNodes, edges, selectedVideo?.id, selectedEnhanceWorkflow]);
  const imageEditingDisabled =
    !!selectedImage?.data.locked ||
    !!selectedImage?.data.generation?.pending_submission;
  const imagePosition = composerNode
    ? absolutePosition(composerNode, nodes, nodeSet.indexById)
    : { x: 0, y: 0 };
  const imageSize = composerNode
    ? dimensions(composerNode)
    : { width: 264, height: 214 };
  const controlInset = useMemo(() => {
    const style = (showLibrary || showInspector) && workspaceRef.current ? getComputedStyle(workspaceRef.current) : undefined;
    return {
      left: 70 + (showLibrary ? Number.parseFloat(style?.getPropertyValue("--library-w") || "280") + 12 : 0),
      right: showInspector ? Number.parseFloat(style?.getPropertyValue("--panel-w") || "360") + 20 : 14,
    };
  }, [showLibrary, showInspector, stageDimensions.width]);
  const generationConnections = useMemo(() => (selectedImage?.data.generation?.references || []).filter(ref => ref.source === "connection"), [selectedImage?.data.generation?.references]);
  const unresolvedEdges = useMemo(() => selectedImage ? edges.filter(edge => edge.target === selectedImage.id && edgeRole(edge) === "pending") : [], [edges, selectedImage?.id]);
  const changeEdgeRole = (id:string, role:string) => {
    const edge=edgesRef.current.find(item=>item.id===id);
    if (!edge || edgeLocked(edge,nodesRef.current) || edgeRole(edge) === cameraMotionRole) return;
    if (role === "reference") {
      const source = nodesRef.current.find(node => node.id === edge.source);
      const target = nodesRef.current.find(node => node.id === edge.target);
      if (isVideoEnhanceWorkflow(target?.data.generation?.workflow_id)) {
        if (!canConnectCanvasNodes(source, target, edgesRef.current, nodesRef.current, { ...edge, data: { role } })) {
          setNotice("每个后期节点只接受一条视频参考线，水印节点可另接一张 Logo 图片。");
          return;
        }
      } else if (!canReference(source, target)) {
        setNotice("此连线的素材类型与目标节点不匹配。");
        return;
      }
    }
    edit(nodesRef.current,edgesRef.current.map(item=>item.id===id ? {...item,data:{...item.data,role}}:item));
  };
  const createFromConnection = (type:"media"|"text") => {
    if (!connectionDrop) return;
    const source=nodesRef.current.find(node=>node.id===connectionDrop.source);
    if (!source || source.data.locked) return;
    const id=uid();
    const node:CanvasNode={id,type,position:flow.screenToFlowPosition(connectionDrop),style:{width:360,height:type==="media"?240:190},selected:true,data:type==="media"?{title:"图片创作",kind:"image",generation:{...defaultGenerationDraft(),mode:"reference",use_current_image:false}}:{title:"关系备注",text:""}};
    edit([...nodesRef.current.map(node=>({...node,selected:false})),node],[...edgesRef.current,{id:uid(),source:source.id,target:id,sourceHandle:"out",targetHandle:"in",data:{role:canReference(source,node)?"reference":"relation"}}]);
    setConnectionDrop(null);
  };
  const canvasReferences = useMemo<ImageReference[]>(() => selectedImage ? contentNodes.flatMap((node) => {
    if (node.id === selectedImage?.id) return [];
    if (node.type === "subject" && node.data.subject) {
      const subject = node.data.subject;
      return subject.image_version_ids.map((versionId, index) => ({
        version_id: versionId,
        node_id: node.id,
        title: index ? `${subject.name} · 参考${index + 1}` : subject.name,
        description:subject.description, use_description:true,
        source: "mention" as const,
      }));
    }
    return isImageReferenceNode(node) && node.data.asset_version_id
      ? [
          {
            version_id: node.data.asset_version_id,
            node_id: node.id,
            title: node.data.title || "画布图片",
            source: "mention" as const,
          },
        ]
      : [];
  }) : [], [contentNodes, selectedImage?.id]);
  const hasImageSelection = !!selectedImage;
  const imageSources = useMemo(() => {
    const images: Record<string, string[]> = Object.create(null);
    const descriptions: Record<string, string> = Object.create(null);
    const versions: Record<string, string> = Object.create(null);
    if (hasImageSelection) {
      for (const {id, data} of contentNodes) {
        images[id] = data.subject?.image_version_ids ?? (data.asset_version_id ? [data.asset_version_id] : []);
        if (data.subject) descriptions[id] = data.subject.description;
        if (data.asset_version_id) versions[id] = data.asset_version_id;
      }
    }
    return { images, descriptions, versions };
  }, [contentNodes, hasImageSelection]);
  const edgePresentation = useRef(new Map<string, { source: Edge; signature: string; rendered: Edge }>());
  const previousEdges = useRef<Edge[]>([]);
  const baseEdges = useMemo(() => {
    const cache = new Map<string, { source: Edge; signature: string; rendered: Edge }>();
    const result = edges.map((edge) => {
      const source = contentNodes[nodeSet.indexById.get(edge.source)!];
      const target = contentNodes[nodeSet.indexById.get(edge.target)!];
      const kind = target?.data.kind;
      const cameraMotion = edgeRole(edge) === cameraMotionRole;
      const reference = edgeRole(edge) === "reference" && !!source?.data.asset_version_id &&
        (isImageReferenceNode(source) || source.type === "media") && target?.type === "media" &&
        (kind === "image" || kind === "video" || kind === "audio");
      const active = edge.selected || target?.selected;
      const locked = !!(source?.data.locked || target?.data.locked);
      const signature = `${cameraMotion}:${reference}:${!!active}:${locked}:${kind}`;
      const previous = edgePresentation.current.get(edge.id);
      if (previous?.source === edge && previous.signature === signature) {
        cache.set(edge.id, previous);
        return previous.rendered;
      }
      const rendered: Edge = {
        ...edge,
        type: "canvasConnection",
        data: { ...edge.data, showFlow: !!active },
        animated: false,
        reconnectable: !locked,
        zIndex: edge.selected ? 1 : 0,
        deletable: !locked,
        label: edge.label || (cameraMotion ? "运镜" : edgeRole(edge)==="pending" ? "用途待确认" : reference ? (kind==="audio"?"音色参考":kind==="video"?"素材参考":"图片参考") : ""),
        className: `${edge.className || ""} canvas-connection-edge ${cameraMotion ? "canvas-camera-edge" : reference ? "canvas-reference-edge" : ""} ${active ? "is-active-connection" : ""}`,
        style: {
          ...edge.style,
          stroke: undefined,
          strokeWidth: undefined,
        },
        markerStart: undefined,
        markerEnd: undefined,
      };
      cache.set(edge.id, { source: edge, signature, rendered });
      return rendered;
    });
    edgePresentation.current = cache;
    if (result.length === previousEdges.current.length && result.every((edge, index) => edge === previousEdges.current[index])) return previousEdges.current;
    previousEdges.current = result;
    return result;
  }, [edges, contentNodes, nodeSet.indexById]);
  const incomingEdgeIndices = useMemo(() => {
    const byTarget = new Map<string, number[]>();
    edges.forEach((edge, index) => {
      const incoming = byTarget.get(edge.target);
      if (incoming) incoming.push(index);
      else byTarget.set(edge.target, [index]);
    });
    return byTarget;
  }, [edges]);
  const displayedEdges = useMemo(() => {
    const incoming = hoveredNodeId ? incomingEdgeIndices.get(hoveredNodeId) : undefined;
    if (!incoming?.length) return baseEdges;
    let result = baseEdges;
    for (const index of incoming) {
      const edge = baseEdges[index];
      if (edge.data?.showFlow) continue;
      if (result === baseEdges) result = baseEdges.slice();
      result[index] = { ...edge, data: { ...edge.data, showFlow: true }, className: edge.className + " is-active-connection" };
    }
    return result;
  }, [baseEdges, hoveredNodeId, incomingEdgeIndices]);

  const updateGenerationDraft = useCallback(
    (draft: GenerationDraft) => {
      if (!selectedImage) return;
      updateData(selectedImage.id, { generation: draft });
    },
    [selectedImage?.id, updateData],
  );

  const removeGenerationConnections = useCallback(
    (edgeIds: string[]) => {
      edit(
        nodesRef.current,
        edgesRef.current.filter((edge) => !edgeIds.includes(edge.id) || edgeLocked(edge,nodesRef.current)),
      );
    },
    [edit],
  );
  const composerAction = (
    action: "edit" | "reference" | "mask" | "parameters",
  ) => {
    if (!selectedImage || imageEditingDisabled) return;
    setEditorOpen({ id: selectedImage.id, value: true });
    window.dispatchEvent(
      new CustomEvent("manju:composer-action", {
        detail: { nodeId: selectedImage.id, action },
      }),
    );
  };
  useEffect(() => {
    let current = true;
    setSelectedAsset(null);
    setAssetDisplayName("");
    if (selectedVersionId)
      api<{ asset: Asset; version: AssetVersion }>(
        `/api/versions/${selectedVersionId}`,
      )
        .then((result) => {
          if (current) {
            setSelectedAsset(result.asset);
            setAssetDisplayName(result.asset.name);
          }
        })
        .catch((error) => {
          if (current) setNotice(errorText(error));
        });
    return () => {
      current = false;
    };
  }, [selectedVersionId, assetsRefresh]);
  const renameSelectedAsset = async () => {
    if (
      !selectedAsset ||
      renamingAsset ||
      !assetDisplayName.trim() ||
      assetDisplayName.trim() === selectedAsset.name
    )
      return;
    const projectId = project.id;
    const assetId = selectedAsset.id;
    setRenamingAsset(true);
    try {
      await api(`/api/assets/${assetId}`, {
        method: "PATCH",
        body: JSON.stringify({ name: assetDisplayName.trim() }),
      });
      if (activeProjectRef.current !== projectId) return;
      setSelectedAsset((current) =>
        current?.id === assetId
          ? { ...current, name: assetDisplayName.trim() }
          : current,
      );
      setNotice("已更新资产显示名；节点名称保持独立。");
      void reloadAssets();
      onAssetsChange();
    } catch (error) {
      if (activeProjectRef.current === projectId) setNotice(errorText(error));
    } finally {
      if (activeProjectRef.current === projectId) setRenamingAsset(false);
    }
  };
  const getCanvasMedia = useCallback((): SubjectMediaCandidate[] => {
    const candidates: SubjectMediaCandidate[] = [];
    const auditions = legacyVoiceAuditionIds(nodesRef.current, edgesRef.current);
    for (const node of nodesRef.current) {
      if (auditions.has(node.id)) continue;
      if (node.type === "subject" && node.data.subject) {
        const snapshot = node.data.subject;
        snapshot.image_version_ids.forEach((versionId, index) =>
          candidates.push({
            version_id: versionId,
            title: index
              ? `${snapshot.name} · 参考${index + 1}`
              : snapshot.name,
            kind: "image",
            node_id: node.id,
          }),
        );
        if (snapshot.kind === "character" && snapshot.voice_version_id)
          candidates.push({
            version_id: snapshot.voice_version_id,
            title: snapshot.voice_name || `${snapshot.name} · 音色`,
            kind: "audio",
            node_id: node.id,
          });
      } else if (
        node.type === "media" &&
        node.data.asset_version_id &&
        (node.data.kind === "image" || node.data.kind === "audio")
      ) {
        candidates.push({
          version_id: node.data.asset_version_id,
          title: node.data.title || "未命名素材",
          kind: node.data.kind,
          node_id: node.id,
        });
      }
    }
    return candidates;
  }, []);
  const updateSubject = useCallback(
    (id: string, snapshot: SubjectSnapshot) => {
      if (activeProjectRef.current !== project.id) return;
      const node = nodesRef.current.find((item) => item.id === id);
      if (node?.type !== "subject" || node.data.locked) return;
      remember();
      updateData(id, {
        subject: clone(snapshot),
        kind: "image",
        asset_version_id: snapshot.image_version_ids[0],
      });
      onAssetsChange();
    },
    [project.id, remember, updateData, onAssetsChange],
  );
  const nodePresentation = useRef(new Map<string, { source: CanvasNode; hidden: boolean; picking: string; rendered: CanvasNode }>());
  const nodeLayers = useMemo(() => canvasNodeLayers(workbenchNodes), [workbenchNodes]);
  const nodeTemplates = useMemo(() => {
    const collapsedParents = new Map<string, boolean>();
    const insideCollapsed = (node: CanvasNode, visiting = new Set<string>()): boolean => {
      if (!node.parentId || visiting.has(node.id)) return false;
      const cached = collapsedParents.get(node.id);
      if (cached !== undefined) return cached;
      visiting.add(node.id);
      const parent = contentNodes[nodeSet.indexById.get(node.parentId)!];
      const hidden = !!parent && (!!(parent.type === "group" && parent.data.collapsed) || insideCollapsed(parent, visiting));
      collapsedParents.set(node.id, hidden);
      return hidden;
    };
    const cache = new Map<string, { source: CanvasNode; hidden: boolean; picking: string; rendered: CanvasNode }>();
    const picking = canvasPick?.kind || "";
    const result = workbenchNodes.map((node) => {
      const hidden = !!node.hidden || !!node.data.production_settings || insideCollapsed(node);
      const draggable = !node.data.locked && !canvasPick && !panActive;
      const layer = nodeLayers.get(node.id)!;
      const previous = nodePresentation.current.get(node.id);
      if (previous?.source === node && previous.hidden === hidden && previous.picking === picking && previous.rendered.draggable === draggable && previous.rendered.zIndex === layer) {
        cache.set(node.id, previous);
        return previous.rendered;
      }
      const collapsed = node.type === "group" && node.data.collapsed;
      const rendered: CanvasNode = {
        ...node,
        hidden,
        zIndex: layer,
        className:[node.className,canvasPick && (canvasPick.kind==="image" ? !!node.data.asset_version_id && (node.type==="subject" || node.data.kind==="image") : node.data.kind==="audio" || !!node.data.subject?.voice_version_id) ? "canvas-pick-compatible":""].filter(Boolean).join(" "),
        draggable,
        connectable: !node.data.locked,
        width: collapsed ? 260 : node.width,
        height: collapsed ? 54 : node.height,
        // A child normally inherits a minimum z from its parent. Keep its actual
        // DOM layer on the correct side of the wires, including for imported nodes.
        style: { ...node.style, zIndex: layer, ...(collapsed && { width: 260, height: 54 }) },
      };
      cache.set(node.id, { source: node, hidden, picking, rendered });
      return rendered;
    });
    nodePresentation.current = cache;
    return { nodes: result, indexById: new Map(result.map((node, index) => [node.id, index])) };
  }, [contentNodes, nodeSet.indexById, workbenchNodes, nodeLayers, canvasPick, panActive]);
  const previousProjection = useRef<ReturnType<typeof projectCanvasGeometry<CanvasNode>>>(undefined);
  const displayedNodes = useMemo(() => {
    const projection = projectCanvasGeometry(nodeSet, nodeTemplates, previousProjection.current);
    previousProjection.current = projection;
    return projection.nodes;
  }, [nodeSet, nodeTemplates]);
  const getSeedanceIncomingRefs = useCallback((nodeId: string): IncomingSeedanceRef[] => {
    const byId = new Map(nodesRef.current.map(node => [node.id, node]));
    const items: IncomingSeedanceRef[] = [];
    for (const edge of edgesRef.current) {
      if (edge.target !== nodeId) continue;
      const role = edgeRole(edge);
      if (role !== "reference" && role !== "relation") continue;
      const source = byId.get(edge.source);
      if (!source) continue;
      if (source.type === "subject") {
        const versionId = source.data.subject?.image_version_ids?.[0] || source.data.asset_version_id;
        if (versionId) items.push({ version_id: versionId, title: source.data.subject?.name || source.data.title || "角色主体", media_type: "image" });
      } else if (source.type === "seedream_prompt" && source.data.seedream_package?.result_version_id) {
        items.push({
          version_id: source.data.seedream_package.result_version_id,
          title: source.data.title || "Seedream 5.5 成图",
          media_type: "image",
        });
      } else if (source.type === "media" && source.data.asset_version_id && ["image", "video", "audio"].includes(source.data.kind || "")) {
        items.push({
          version_id: source.data.asset_version_id,
          title: source.data.title || "画布素材",
          media_type: source.data.kind as "image" | "video" | "audio",
        });
      }
    }
    return items;
  }, []);

  const getSeedreamIncomingRefs = useCallback((nodeId: string): IncomingSeedreamRef[] => {
    const byId = new Map(nodesRef.current.map(node => [node.id, node]));
    const items: IncomingSeedreamRef[] = [];
    for (const edge of edgesRef.current) {
      if (edge.target !== nodeId) continue;
      const role = edgeRole(edge);
      if (role !== "reference" && role !== "relation") continue;
      const source = byId.get(edge.source);
      if (!source) continue;
      if (source.type === "subject") {
        const versionId = source.data.subject?.image_version_ids?.[0] || source.data.asset_version_id;
        if (versionId) items.push({ version_id: versionId, title: source.data.subject?.name || source.data.title || "角色主体" });
      } else if (source.type === "seedream_prompt" && source.data.seedream_package?.result_version_id) {
        items.push({ version_id: source.data.seedream_package.result_version_id, title: source.data.title || "上游 Seedream 成图" });
      } else if (source.type === "media" && source.data.asset_version_id && source.data.kind === "image") {
        items.push({ version_id: source.data.asset_version_id, title: source.data.title || "画布图片" });
      }
    }
    return items;
  }, []);

  const actions: CanvasActions = useMemo(
    () => ({
      projectId: project.id,
      flushCanvas,
      getCanvasMedia,
      getSeedanceIncomingRefs,
      getSeedreamIncomingRefs,
      onAssetsChange,
      preview: onPreview,
      compareFrames: setFrameComparison,
      updateSubject,
      openMedia,
      previewingNode: mediaPreview?.nodeId,
      beginEdit: remember,
      updateData,
      toggleGroup: (id: string) => {
        remember();
        const node = nodesRef.current.find((item) => item.id === id);
        if (node) updateData(id, { collapsed: !node.data.collapsed });
      },
      resizeStart: beginInteraction,
      resizeEnd: finishInteraction,
    }),
    [
      project.id,
      flushCanvas,
      getCanvasMedia,
      getSeedanceIncomingRefs,
      getSeedreamIncomingRefs,
      onAssetsChange,
      onPreview,
      openMedia,
      mediaPreview?.nodeId,
      updateSubject,
      remember,
      updateData,
      changed,
      beginInteraction,
      finishInteraction,
    ],
  );

  const changeSelectionData = (patch: Partial<CanvasData>) =>
    edit(
      nodesRef.current.map((node) =>
        node.selected ? { ...node, data: { ...node.data, ...patch } } : node,
      ),
    );
  const setLayer = (front: boolean) => {
    const values = nodesRef.current.map((node) => node.zIndex || 0);
    const value = front
      ? Math.max(0, ...values) + 1
      : Math.min(0, ...values) - 1;
    edit(
      nodesRef.current.map((node) =>
        node.selected ? { ...node, zIndex: value } : node,
      ),
    );
  };
  const exportDraft = () => {
    const blob = new Blob(
      [
        JSON.stringify(
          {
            project_id: project.id,
            revision: revisionRef.current,
            nodes: cleanNodes(nodesRef.current),
            edges: edgesRef.current,
            viewport: viewportRef.current,
          },
          null,
          2,
        ),
      ],
      { type: "application/json" },
    );
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${project.name}-画布草稿.json`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const reloadAfterConflict = async () => {
    const localVersion = localVersionRef.current;
    try {
      if (!await persistDraft()) throw new Error("Draft backup unavailable");
      const draft = await readCanvasDraft(draftKey);
      if (draft) {
        const backupKey = `${draftKey}:backup:${Date.now()}`;
        await writeCanvasDraft(backupKey, draft);
        setRecoverableDraft(backupKey);
      }
      if (localVersionRef.current !== localVersion) {
        void persistDraft();
        setNotice("备份期间画布有新修改，已保留当前草稿，请停止编辑后重试加载最新。");
        return;
      }
      await removeCanvasDraft(draftKey);
      if (localVersionRef.current !== localVersion) {
        void persistDraft();
        setNotice("备份期间画布有新修改，已保留当前草稿，请停止编辑后重试加载最新。");
        return;
      }
    } catch {
      setNotice("本机草稿备份失败，请先下载草稿。");
      return;
    }
    void loadCanvas(false, true);
  };
  const restoreDraft = async (draft: RecoverableCanvas) => {
    await flushCanvas();
    const current = await api<CanvasDocument>(`/api/projects/${project.id}/canvas`);
    const selection = cloneCanvasSelection({nodes:draft.nodes.filter(node=>!node.data.production_settings && !node.data.timeline),edges:draft.edges});
    const payload = mergeCanvasSelection(current, selection, `restore-draft:${uid()}`);
    await api(`/api/projects/${project.id}/canvas`, {method:"PUT", body:JSON.stringify(payload)});
    await loadCanvas(false);
    setRecoverableDraft(null);
    setNotice(`已恢复 ${selection.nodes.length} 个节点副本，原画布与备份均已保留。`);
    await flow.fitView({nodes:selection.nodes.map(node=>({id:node.id})),padding:.2,maxZoom:1,duration:250});
  };
  const locateNode = (id:string) => {
    const node = nodesRef.current.find(item=>item.id===id);
    if (!node) return;
    const parents = new Set<string>();
    let parent = node.parentId;
    while (parent && !parents.has(parent)) {parents.add(parent);parent=nodesRef.current.find(item=>item.id===parent)?.parentId;}
    const expanded = nodesRef.current.some(item=>parents.has(item.id) && item.data.collapsed);
    const next=nodesRef.current.map(item=>({...item,selected:item.id===id,...(parents.has(item.id)?{data:{...item.data,collapsed:false}}:{})}));
    if(expanded)edit(next);else replace(next);
    const point=absolutePosition(node,nodesRef.current),size=dimensions(node);
    void flow.setCenter(point.x+size.width/2,point.y+size.height/2,{zoom:Math.min(1,stageDimensions.width/(size.width+180),stageDimensions.height/(size.height+180)),duration:250});
  };
  // ---------------------------------------------------------------- draft from one sentence
  /** New image / video card holding this description, selected so its composer opens. Never submits. */
  /** First free spot near the viewport centre, searched in rings, so a new card never covers another. */
  const freeSpot = (width: number, height: number) => {
    const start = centerPosition();
    const boxes = nodesRef.current.filter(node => !node.parentId).map(node => ({ ...absolutePosition(node, nodesRef.current), ...dimensions(node) }));
    const hits = (x: number, y: number) => boxes.some(box => x < box.x + box.width + 40 && x + width + 40 > box.x && y < box.y + box.height + 40 && y + height + 40 > box.y);
    for (let ring = 0; ring < 12; ring++)
      for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
        const x = start.x + dx * ring * (width + 60), y = start.y + dy * ring * (height + 60);
        if (!hits(x, y)) return { x, y };
      }
    return start;
  };
  const startDraft = async (kind: "image" | "video", prompt: string) => {
    const text = prompt.trim();
    if (!text) return;
    if (kind === "image") {
      const id = addGeneration(freeSpot(360, 240), text);
      requestAnimationFrame(() => locateNode(id));
      setNotice("已新建图片卡片并填好描述：可以加参考、改参数，点“生成”后结果回到这张卡片。");
      return;
    }
    const id = await addVideoGeneration(freeSpot(380, 240));
    const node = id ? nodesRef.current.find(item => item.id === id) : undefined;
    if (!id || !node?.data.generation) return;
    updateData(id, { generation: { ...node.data.generation, prompt: text, video_mode: "text" } });
    requestAnimationFrame(() => locateNode(id));
    setNotice("已新建视频卡片并填好描述：可直接文生视频，也可加首帧（尾帧可选）。结果回到这张卡片。");
  };
  useEffect(() => {
    if (loading || loadError) return;
    const intent = takeDraftIntent(project.id);
    if (intent) void startDraft(intent.kind, intent.prompt);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- consume once per loaded project
  }, [loading, loadError, project.id]);
  // ---------------------------------------------------------------- results by round (GenerationRounds)
  const openRounds = useCallback((nodeId: string, version?: string) => {
    setRounds({ nodeId, version });
    setPanelTab("results");
    setShowInspector(true);
  }, []);
  useEffect(() => {
    const open = (event: Event) => {
      const detail = (event as CustomEvent<{ nodeId: string; version?: string; projectId?: string }>).detail;
      if (!detail?.nodeId || (detail.projectId && detail.projectId !== project.id)) return;
      clearRoundsIntent();
      openRounds(detail.nodeId, detail.version);
      if (detail.projectId && nodesRef.current.some(node => node.id === detail.nodeId)) requestAnimationFrame(() => locateNode(detail.nodeId));
    };
    window.addEventListener("manju:open-rounds", open);
    return () => window.removeEventListener("manju:open-rounds", open);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- locateNode reads refs
  }, [openRounds, project.id]);
  useEffect(() => { // the tray asked for a round before this canvas existed
    if (loading || loadError) return;
    const intent = takeRoundsIntent(project.id);
    if (intent && nodesRef.current.some(node => node.id === intent.nodeId)) {
      openRounds(intent.nodeId, intent.version);
      requestAnimationFrame(() => locateNode(intent.nodeId));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- consume once per loaded project
  }, [loading, loadError, project.id]);
  // ---------------------------------------------------------------- shell bridge
  useEffect(() => {
    registerCanvasFlush(flushCanvas);
    return () => registerCanvasFlush(null);
  }, [flushCanvas]);
  useEffect(() => {
    const run = (event: Event) => {
      const command = (event as CustomEvent<{ command: CanvasCommand }>).detail?.command;
      const after = (action: () => void) => void flushCanvas().then(action).catch(error => setNotice(errorText(error)));
      if (command === "share") after(() => setShowShare(true));
      else if (command === "export") exportDraft();
      else if (command === "production") after(() => setShowProduction(true));
      else if (command === "orchestrate") after(() => setShowCanvasRun(true));
      else if (command === "lipsync") after(() => { setLipSyncNodeId(selectedVideoRef.current); setShowLipSync(true); });
      else if (command === "drafts") setShowDrafts(true);
      else if (command === "search") setShowNavigator(value => !value);
    };
    window.addEventListener("manju:canvas-command", run);
    return () => window.removeEventListener("manju:canvas-command", run);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- exportDraft reads refs
  }, [flushCanvas]);
  useEffect(() => { // 主体 view = the material drawer on the subject library
    if (view === "subjects") { setShowLibrary(true); setAssetScope("subjects"); }
  }, [view]);
  /** Same write as the node card's own "采用": undoable, keeps history and the job link. */
  const adoptVersion = (nodeId: string, versionId: string, jobId?: string) => {
    const node = nodesRef.current.find(item => item.id === nodeId);
    if (!node || node.data.locked || node.data.asset_version_id === versionId) return;
    const history = (node.data.image_history || []).filter((item, index, items) => items.findIndex(other => other.version_id === item.version_id) === index);
    if (node.data.asset_version_id && !history.some(item => item.version_id === node.data.asset_version_id)) history.push({ version_id: node.data.asset_version_id, job_id: node.data.generation_id });
    if (!history.some(item => item.version_id === versionId)) history.push({ version_id: versionId, job_id: jobId });
    remember();
    updateData(nodeId, {
      asset_version_id: versionId,
      ...(node.data.kind === "image" && { previous_image_version_id: node.data.asset_version_id }),
      generation_id: history.find(item => item.version_id === versionId)?.job_id || jobId,
      image_history: history.map(item => item.version_id === versionId ? { ...item, candidate: false } : item),
    });
    setNotice("已采用该轮结果，可撤销（Ctrl+Z）。");
  };
  /** Copy a round's server snapshot into the card draft. The job record itself is never touched. */
  const refillRound = async (job: GenerationJob, seed: "same" | "random") => {
    const node = nodesRef.current.find(item => item.id === job.source_node_id);
    if (!node || node.data.locked) return;
    let workflowMode: WorkflowMode | undefined;
    const workflowId = (job.request as { workflow_id?: string } | undefined)?.workflow_id;
    if (node.data.kind === "image" && workflowId) {
      try { workflowMode = (await api<{ items: Workflow[] }>("/api/workflows")).items.find(item => item.id === workflowId)?.mode; } catch { /* mode falls back to the snapshot */ }
    }
    const latest = nodesRef.current.find(item => item.id === node.id);
    if (!latest || latest.data.locked) return;
    const draft = draftFromRound(job, latest.data.generation, latest.id, { seed, workflowMode });
    // A connection now carrying another version would change the round: exclude it, the snapshot version is pinned instead.
    const pinned = new Set(draft.references.map(ref => ref.version_id).concat(draft.edit_base_version_id || []));
    const drift = edgesRef.current.filter(edge => edge.target === latest.id && edgeRole(edge) === "reference" && !pinned.has(nodesRef.current.find(item => item.id === edge.source)?.data.asset_version_id || "")).map(edge => edge.id);
    draft.excluded_edge_ids = [...new Set([...(latest.data.generation?.excluded_edge_ids || []), ...drift])];
    remember();
    updateData(latest.id, { generation: draft });
    locateNode(latest.id);
    setNotice(seed === "same" ? "已把这一轮回填到卡片草稿：描述、参数和参考版本与当时一致。修改后点“生成”才会产生新的一轮，原记录不变。" : "已按这一轮准备好同样的参数，种子改为随机。点“生成”才会提交。");
  };
  const useVersionAsReference = (nodeId: string, versionId: string) => {
    const node = nodesRef.current.find(item => item.id === nodeId);
    if (!node || node.data.locked) return;
    const current = node.data.generation || defaultGenerationDraft(!!node.data.asset_version_id);
    if (current.references?.some(ref => ref.version_id === versionId)) { locateNode(nodeId); return; }
    const reference: ImageReference = { id: uid(), version_id: versionId, node_id: nodeId, title: `${node.data.title || "图片"} · ${versionId.slice(0, 4)}`, source: "mention", media_type: "image" };
    remember();
    updateData(nodeId, { generation: { ...current, ...(current.mode === "text_to_image" ? { mode: "reference" as const, workflow_id: undefined, use_current_image: false } : {}), references: [...(current.references || []), reference], pending_submission: undefined } });
    locateNode(nodeId);
    setNotice("已把这个版本固定为参考（之后采用其他版本也不会改变它）。");
  };
  /** A new video card whose first frame is pinned to this exact image version (no live connection). */
  const versionToVideo = async (nodeId: string, versionId: string) => {
    const source = nodesRef.current.find(item => item.id === nodeId);
    if (!source) return;
    const projectId = project.id;
    let profile: import("./videoProfile").VideoProfile;
    try { profile = await api<import("./videoProfile").VideoProfile>("/api/video/settings"); }
    catch (error) { setNotice("无法读取视频工作流默认配置：" + errorText(error)); return; }
    if (activeProjectRef.current !== projectId || !nodesRef.current.some(item => item.id === nodeId)) return;
    const draft = defaultVideoDraft(profile.defaults);
    draft.video_mode = "frames";
    draft.references = [{ id: uid(), version_id: versionId, node_id: nodeId, title: `${source.data.title || "图片"} · ${versionId.slice(0, 4)}`, source: "mention", media_type: "image", role: "first_frame", use_description: false }];
    draft.reference_order = [versionId];
    const at = absolutePosition(source, nodesRef.current), size = dimensions(source);
    const id = uid();
    edit([...nodesRef.current.map(item => ({ ...item, selected: false })),
      { id, type: "media", position: { x: at.x + size.width + 120, y: at.y }, style: { width: 380, height: 240 }, selected: true, data: { title: "视频创作", kind: "video", generation: draft } }]);
    setRounds(null);
    setNotice(`已新建视频卡片：首帧固定为版本 ${versionId.slice(0, 6)}（尾帧可选）。写好运动描述后点“生成”。`);
  };
  const locateFromRound = (nodeId: string, versionId?: string) => {
    if (!nodesRef.current.some(item => item.id === nodeId)) { setNotice("来源节点已不在画布上。"); return; }
    locateNode(nodeId);
    const target = nodesRef.current.find(item => item.id === nodeId);
    if (versionId && target && ["image", "video", "audio"].includes(target.data.kind || "")) setRounds({ nodeId, version: versionId });
  };
  const guideImage = guideEnabled ? nodes.find(node => node.id === guideProgress.imageId) : undefined;
  const guideVideo = guideEnabled ? nodes.find(node => node.id === guideProgress.videoId) : undefined;
  const guideLink = guideVideo?.data.generation?.references.some(reference =>
    reference.node_id === guideImage?.id && reference.source === "connection" && reference.role === "first_frame"
  );
  const guideStep: BeginnerGuideStep = !guideImage ? "image"
    : !guideImage.data.asset_version_id ? "image-result"
    : !guideVideo ? "video-node"
    : guideVideo.data.asset_version_id ? "done"
    : !guideLink ? "connect" : "video-result";
  const guideConnectionNodes = guideEnabled && guideStep === "connect"
    ? displayedNodes.map(node => {
      const marker = node.id === guideImage?.id ? "canvas-guide-source"
        : node.id === guideVideo?.id ? "canvas-guide-target" : "";
      return marker ? { ...node, className: [node.className, marker].filter(Boolean).join(" ") } : node;
    })
    : displayedNodes;

  const prepareGuideVideo = async () => {
    if (!guideImage || guidePreparingVideo) return;
    const start = absolutePosition(guideImage, nodesRef.current);
    const { width } = dimensions(guideImage);
    setGuidePreparingVideo(true);
    try {
      const id = await addVideoGeneration({ x: start.x + width + 130, y: start.y }, undefined, beginnerVideoPrompt);
      if (!id) return;
      setGuideProgress(current => current.imageId === guideImage.id ? { ...current, videoId: id } : current);
      requestAnimationFrame(() => {
        void flow.fitView({ nodes: [{ id: guideImage.id }, { id }], padding: .22, maxZoom: .92, duration: 240 });
      });
    } finally {
      setGuidePreparingVideo(false);
    }
  };
  const renderFrame = async (frameId:string) => {
    setRenderingFrame(true);
    try {
      await flushCanvas();
      const result=await api<{asset_id:string;version_id:string;node_id:string}>(`/api/projects/${project.id}/frames/${frameId}/render-image`,{method:"POST",body:JSON.stringify({request_id:uid(),revision:revisionRef.current,scale:1})});
      await loadCanvas(false);onAssetsChange();void reloadAssets();
      setNotice("画框中的图片和文字已合成，结果已加入画布及资产库。");
      onPreview(result.version_id);
    } catch(error) {setNotice(errorText(error));}
    finally {setRenderingFrame(false);}
  };
  const referenceChanges = (node:CanvasNode) => {
    const refs=node.data.generation?.references||[];
    const changes=refs.flatMap((ref,index)=>{
      if(!ref.node_id)return [];
      const source=nodes[nodeSet.indexById.get(ref.node_id)!];
      if(!source)return [{ref,index,missing:true,next:undefined}];
      const audio=ref.media_type==="audio" || node.data.kind==="audio";
      const versions=source.data.subject ? (audio?[source.data.subject.voice_version_id].filter(Boolean):source.data.subject.image_version_ids) : [source.data.asset_version_id];
      const next=(audio&&source.data.subject?source.data.subject.voice_version_id:source.data.asset_version_id);
      const changed=ref.source==="connection"?next!==ref.version_id:!versions.includes(ref.version_id);
      return changed ? [{ref,index,missing:!next,next}] : [];
    });
    return changes.length>0 && <div className="canvas-reference-changes" role="status">{changes.map(({ref,index,missing,next})=><div key={ref.id||index}><span>{ref.title}：{missing?"来源已移除或暂无素材，仍使用已固定版本":"来源素材已更新，当前仍使用旧版本"}</span><button onClick={()=>onPreview(ref.version_id)}>查看当前</button>{next&&<><button onClick={()=>onPreview(next)}>查看新版</button><button disabled={!!node.data.locked||!!node.data.generation?.pending_submission} onClick={()=>{remember();updateData(node.id,{generation:{...node.data.generation!,references:refs.map((item,i)=>i===index?{...item,version_id:next}:item)}});}}>采用新版参考</button></>}</div>)}</div>;
  };
  const removeProjectAsset = async () => {
    if (!removeAsset || removingAsset) return;
    if (dirtyRef.current) await save();
    if (dirtyRef.current || conflictRef.current || savingRef.current) {
      setNotice("请先完成画布保存，再移除项目资产。");
      return;
    }
    setRemovingAsset(true);
    removingAssetRef.current = true;
    try {
      const result = await api<{ canvas: CanvasDocument }>(
        `/api/projects/${project.id}/assets/${removeAsset.id}?remove_nodes=true`,
        { method: "DELETE" },
      );
      remember();
      revisionRef.current = result.canvas.revision;
      savedDocumentRef.current = clone(result.canvas);
      replace(result.canvas.nodes, result.canvas.edges);
      setRemoveAsset(null);
      void reloadAssets();
      onAssetsChange();
    } catch (error) {
      setNotice(errorText(error));
    } finally {
      removingAssetRef.current = false;
      setRemovingAsset(false);
    }
  };

  const openContextMenu = useCallback((
    event: React.MouseEvent | MouseEvent,
    node?: CanvasNode,
  ) => {
    if (
      loading ||
      (event.target instanceof Element &&
        event.target.closest('input,textarea,select,[contenteditable="true"]'))
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    if (node) {
      if (!nodesRef.current.find((item) => item.id === node.id)?.selected)
        replace(
          nodesRef.current.map((item) => ({
            ...item,
            selected: item.id === node.id,
          })),
          edgesRef.current.map((edge) => ({ ...edge, selected: false })),
        );
    } else {
      replace(
        nodesRef.current.map((item) => ({ ...item, selected: false })),
        edgesRef.current.map((edge) => ({ ...edge, selected: false })),
      );
    }
    setContextMenu({
      x: event.clientX,
      y: event.clientY,
      position: flow.screenToFlowPosition({
        x: event.clientX,
        y: event.clientY,
      }),
      kind: node ? "node" : "pane",
    });
  }, [flow, loading, replace]);

  const composerNodeId = composerNode?.id;
  const onNodeClick = useCallback<NodeMouseHandler<CanvasNode>>((event, node) => {
    if (canvasPick) {
      const options = getCanvasMedia().filter(item => item.node_id === node.id && item.kind === canvasPick.kind);
      if (options.length === 1) {
        canvasPick.onChoose(options[0]);
        setCanvasPick(null);
      } else if (options.length > 1) setPickOptions(options);
      else setNotice("请选择包含对应素材的卡片。");
      return;
    }
    closeContextMenu();
    if (node.type === "media" && !event.shiftKey && !event.ctrlKey && !event.metaKey) {
      if (node.id !== composerNodeId || !editorExpanded) promptFocusIntent.current = node.id;
      setEditorOpen({ id: node.id, value: true });
    }
  }, [canvasPick, closeContextMenu, composerNodeId, editorExpanded, getCanvasMedia]);

  const onNodeDoubleClick = useCallback<NodeMouseHandler<CanvasNode>>((_, node) => {
    if (node.data.generation?.workflow_id === "builtin-latentsync15-local") {
      void flushCanvas().then(() => {
        setLipSyncNodeId(node.id);
        setShowLipSync(true);
      }).catch(error => setNotice(errorText(error)));
      return;
    }
    if (node.type === "media") {
      if (node.data.asset_version_id) openMedia(node.id, node.data.asset_version_id);
      else if (node.data.generation) setEditorOpen({ id: node.id, value: true });
    }
    if (node.data.shot) void flushCanvas().then(() => setShowProduction(true)).catch(error => setNotice(errorText(error)));
  }, [flushCanvas, openMedia]);

  const onNodeMouseEnter = useCallback<NodeMouseHandler<CanvasNode>>((_, node) => {
    if (!stage.current?.matches(".canvas-navigating, .right-button-panning, [data-panning], [data-moving-nodes]")) {
      setHoveredNodeId(node.id);
    }
  }, []);
  const onNodeMouseLeave = useCallback<NodeMouseHandler<CanvasNode>>((_, node) => {
    setHoveredNodeId(current => current === node.id ? null : current);
  }, []);

  const onEdgeContextMenu = useCallback<EdgeMouseHandler>((event, edge) => {
    event.preventDefault();
    setEdgeMenu({ x: event.clientX, y: event.clientY, id: edge.id });
  }, []);
  const onReconnectStart = useCallback((_: React.MouseEvent, edge: Edge) => {
    reconnectingEdge.current = edge;
  }, []);
  const onReconnectEnd = useCallback(() => { reconnectingEdge.current = null; }, []);
  const onConnectEnd = useCallback<OnConnectEnd>((event, state) => {
    if (state.isValid || !state.fromNode || state.fromHandle?.type !== "source" || state.fromNode.data.locked) return;
    if (!(event.target instanceof Element) || !event.target.closest(".react-flow__pane")) return;
    const point = "changedTouches" in event ? event.changedTouches[0] : event;
    setConnectionDrop({ x: point.clientX, y: point.clientY, source: state.fromNode.id });
  }, []);
  const isValidConnection = useCallback<IsValidConnection>((connection) => {
    const source = nodesRef.current.find(node => node.id === connection.source);
    const target = nodesRef.current.find(node => node.id === connection.target);
    return canConnectCanvasNodes(source, target, edgesRef.current, nodesRef.current, reconnectingEdge.current);
  }, []);

  const onMoveStart = useCallback<OnMoveStart>((event) => {
    if (event) {
      if (event.type === "mousedown" && event instanceof MouseEvent && (event.button === 0 || event.button === 1)) {
        nativePanButton.current = event.button;
      }
      viewportGestureActive.current = stage.current?.hasAttribute("data-large-canvas") === true;
      manualViewportSerial.current += 1;
      closeContextMenu();
    }
  }, [closeContextMenu]);
  const onMove = useCallback<OnMove>((event, viewport) => {
    if (event?.type === "mousemove" || event?.type === "touchmove") {
      stage.current?.toggleAttribute("data-panning", true);
    }
    settleViewport(viewport);
  }, [settleViewport]);
  const onMoveEnd = useCallback<OnMove>((event, viewport) => {
    if (event && nativePanButton.current === null) {
      viewportGestureActive.current = false;
      stage.current?.removeAttribute("data-panning");
    }
    if (!loading) pendingViewport.current = viewport;
    settleViewport(viewport);
  }, [loading, settleViewport]);

  const createEmptyGroup = (position: { x: number; y: number }) =>
    edit([
      ...nodesRef.current.map((node) => ({ ...node, selected: false })),
      {
        id: uid(),
        type: "group",
        position,
        style: { width: 480, height: 320 },
        data: { title: "新建分组", collapsed: false },
        selected: true,
        zIndex: -5,
      },
    ]);
  const canReadClipboard =
    !!clipboard.current?.nodes.length ||
    typeof navigator.clipboard?.read === "function" ||
    typeof navigator.clipboard?.readText === "function";
  const pasteMenuItem: CanvasMenuItem = {
    id: "paste",
    label: "粘贴",
    icon: <ClipboardPaste />,
    shortcut: "Ctrl+V",
    disabled: !canReadClipboard,
    hint: canReadClipboard ? undefined : "请先复制卡片，或使用 Ctrl+V 粘贴",
    onSelect: () => {
      if (contextMenu) void pasteAtPosition(contextMenu.position);
    },
  };
  const historyMenuItems: CanvasMenuItem[] = [
    {
      id: "undo",
      label: "撤销",
      icon: <Undo2 />,
      shortcut: "Ctrl+Z",
      disabled: !history.current.past.length,
      onSelect: undo,
    },
    {
      id: "redo",
      label: "重做",
      icon: <Redo2 />,
      shortcut: "Ctrl+Shift+Z",
      disabled: !history.current.future.length,
      onSelect: redo,
    },
  ];
  const menuItems: CanvasMenuItem[] = !contextMenu
    ? []
    : contextMenu.kind === "node"
      ? [
          ...(composerNode ? [
            { id: "rounds", label: "生成记录", icon: <History />, onSelect: () => openRounds(composerNode.id) },
            { id: "properties", label: "卡片属性", icon: <PanelRight />, onSelect: () => {
              setPanelTab("props");
              setShowInspector(true);
            } },
            { id: "locate", label: "定位卡片", icon: <Crosshair />, onSelect: () => locateNode(composerNode.id) },
          ] : []),
          ...(composerNode?.data.asset_version_id ? [{
            id: "media-details",
            label: "素材详情",
            icon: <Eye />,
            onSelect: () => onPreview(composerNode.data.asset_version_id!),
          }] : []),
          ...(selectedImage?.data.asset_version_id ? [{
            id: "image-workflow",
            label: "图片创作",
            icon: <Pencil />,
            disabled: imageEditingDisabled,
            children: [
              { id: "image-edit", label: "图片编辑", icon: <Pencil />, onSelect: () => composerAction("edit") },
              { id: "image-reference", label: "参考生图", icon: <Images />, onSelect: () => composerAction("reference") },
              { id: "image-mask", label: "局部重绘", icon: <Brush />, onSelect: () => composerAction("mask") },
              { id: "image-parameters", label: "生成参数", icon: <SlidersHorizontal />, onSelect: () => composerAction("parameters") },
              { id: "image-to-video", label: "以此图片为首帧生成视频", icon: <Video />,
                onSelect: () => void addVideoGeneration({ x: imagePosition.x + imageSize.width + 100, y: imagePosition.y }, selectedImage.id) },
            ],
          }] : []),
          ...(hasSelectedGroup ? [{
            id: "ungroup",
            label: "解散分组",
            icon: <Ungroup />,
            shortcut: "Ctrl+Shift+G",
            disabled: !canUngroupSelection,
            hint: canUngroupSelection ? undefined : "请先解锁分组及其连线端点",
            onSelect: ungroupSelection,
          }] : []),
          {
            id: "copy",
            label: "复制",
            icon: <Copy />,
            shortcut: "Ctrl+C",
            onSelect: copySelection,
          },
          {
            id: "duplicate",
            label: "复制副本",
            icon: <Copy />,
            shortcut: "Ctrl+D",
            onSelect: () => {
              const snapshot = getSelectionSnapshot();
              if (snapshot) pasteSnapshot(snapshot);
            },
          },
          pasteMenuItem,
          { id: "save-divider", divider: true },
          {
            id: "save-canvas",
            label: "保存到其他画布",
            icon: <FolderInput />,
            onSelect: () => setSaveSelection(getSelectionSnapshot()),
          },
          {
            id: "save-subject",
            label: "保存到主体库",
            icon: <UserRoundPlus />,
            disabled:
              !selectedImage?.data.asset_version_id &&
              !selectedSubject?.data.subject?.image_version_ids.length,
            hint:
              selectedImage?.data.asset_version_id ||
              selectedSubject?.data.subject?.image_version_ids.length
                ? undefined
                : "请选择图片或含图片的主体；空主体需先添加图片",
            onSelect: () => {
              if (selectedSubject?.data.subject)
                setSubjectDraft(clone(selectedSubject.data.subject));
              else if (selectedImage?.data.asset_version_id)
                setSubjectDraft({
                  kind: "character",
                  image_version_ids: [selectedImage.data.asset_version_id],
                  name: selectedImage.data.title || "未命名主体",
                  description: selectedImage.data.note || "",
                });
            },
          },
          ...(selectedImage
            ? [
                {
                  id: "convert-subject",
                  label: "转为主体",
                  icon: <UserRound />,
                  disabled: !!selectedImage.data.locked,
                  hint: selectedImage.data.locked
                    ? "请先解锁图片卡片"
                    : undefined,
                  children: (
                    ["character", "scene", "prop"] as SubjectKind[]
                  ).map((kind) => {
                    const Icon = subjectKindIcons[kind];
                    return {
                      id: `convert-${kind}`,
                      label: subjectKindNames[kind],
                      icon: <Icon />,
                      onSelect: () => convertToSubject(selectedImage.id, kind),
                    };
                  }),
                },
              ]
            : []),
          ...(selectedVideo ? videoEnhanceTools.map(({ workflowId, Icon }) => ({
            id: workflowId,
            label: `连接到${videoEnhanceLabels[workflowId]}`,
            icon: <Icon />,
            disabled: !canEnhanceSelectedVideo,
            onSelect: () => addVideoEnhance(workflowId, undefined, selectedVideo.id),
          })) : []),
          {
            id: "download",
            label: single?.data.kind === "image" ? "下载图片" : "下载媒体原件",
            icon: <Download />,
            disabled: !single?.data.asset_version_id,
            hint: selected.length > 1 ? "一次选择一张卡片下载" : undefined,
            onSelect: () => {
              if (single?.data.asset_version_id) {
                const link = document.createElement("a");
                link.href = mediaUrl(
                  single.data.asset_version_id,
                  "original",
                  true,
                );
                link.download = single.data.title || "素材";
                link.click();
              }
            },
          },
          { id: "history-divider", divider: true },
          ...historyMenuItems,
          {
            id: "delete",
            label: "删除",
            icon: <Trash2 />,
            shortcut: "Delete",
            danger: true,
            disabled: selected.every((node) => node.data.locked),
            hint: selected.every((node) => node.data.locked)
              ? "请先在属性面板解锁"
              : undefined,
            onSelect: deleteSelection,
          },
        ]
      : [
          {
            id: "create",
            label: "新建节点",
            icon: <Plus />,
            children: [
              {
                id: "create-image",
                label: "图片生成",
                icon: <Sparkles />,
                onSelect: () => addGeneration(contextMenu.position),
              },
              {id:"create-audio",label:"人物配音",icon:<Music2/>,onSelect:()=>addSpeechGeneration(contextMenu.position)},
              {id:"create-video",label:"视频生成",icon:<Video/>,onSelect:()=>addVideoGeneration(contextMenu.position)},
              ...videoEnhanceTools.map(({ workflowId, Icon }) => ({
                id: workflowId,
                label: videoEnhanceLabels[workflowId],
                icon: <Icon />,
                onSelect: () => addVideoEnhance(workflowId, contextMenu.position),
              })),
              {id:"create-camera-motion",label:"运镜",icon:<Crosshair/>,onSelect:()=>setCameraPicker(contextMenu.position)},
              {id:"create-seedance-prompt",label:"即梦动画提示词卡 (HITL)",icon:<Clapperboard/>,onSelect:()=>addSeedancePrompt(contextMenu.position)},
              {id:"create-seedream-prompt",label:"Seedream 5.5 生图导演卡",icon:<Brush/>,onSelect:()=>addSeedreamPrompt(contextMenu.position)},
              ...(["character", "scene", "prop"] as SubjectKind[]).map(
                (kind) => {
                  const Icon = subjectKindIcons[kind];
                  return {
                    id: `create-${kind}`,
                    label: subjectKindNames[kind],
                    icon: <Icon />,
                    onSelect: () => addEmptySubject(kind, contextMenu.position),
                  };
                },
              ),
              {
                id: "create-text",
                label: "文字",
                icon: <Type />,
                onSelect: () => addText(contextMenu.position),
              },
              {
                id: "create-group",
                label: "分组",
                icon: <Group />,
                onSelect: () => createEmptyGroup(contextMenu.position),
              },
              {
                id: "create-frame-horizontal",
                label: "横屏画框 16:9",
                icon: <Frame />,
                onSelect: () => addFrame("16:9", contextMenu.position),
              },
              {
                id: "create-frame-vertical",
                label: "竖屏画框 9:16",
                icon: <Frame />,
                onSelect: () => addFrame("9:16", contextMenu.position),
              },
              { id: "import-divider", divider: true },
              {
                id: "import-image",
                label: "导入图片",
                icon: <ImageIcon />,
                disabled: uploadProgress !== null,
                onSelect: () => openFilePicker(contextMenu.position, "image/*"),
              },
              {
                id: "import-video",
                label: "导入视频",
                icon: <Video />,
                disabled: uploadProgress !== null,
                onSelect: () => openFilePicker(contextMenu.position, "video/*"),
              },
              {
                id: "import-audio",
                label: "导入音频",
                icon: <Music2 />,
                disabled: uploadProgress !== null,
                onSelect: () => openFilePicker(contextMenu.position, "audio/*"),
              },
            ],
          },
          pasteMenuItem,
          { id: "history-divider", divider: true },
          ...historyMenuItems,
        ];

  const radialItems: { id: string; label: string; icon: React.ReactNode; run: (at: { x: number; y: number }) => void }[] = [
    { id: "image", label: "图像", icon: <Sparkles size={19} />, run: at => { addGeneration({ x: at.x - 180, y: at.y - 120 }); } },
    { id: "video", label: "视频", icon: <Video size={19} />, run: at => { void addVideoGeneration({ x: at.x - 190, y: at.y - 120 }); } },
    { id: "speech", label: "配音", icon: <Music2 size={19} />, run: at => { void addSpeechGeneration({ x: at.x - 180, y: at.y - 100 }); } },
    { id: "text", label: "文字", icon: <Type size={19} />, run: at => addText({ x: at.x - 130, y: at.y - 95 }) },
    { id: "character", label: "角色", icon: <UserRoundPlus size={19} />, run: at => addEmptySubject("character", { x: at.x - 140, y: at.y - 200 }) },
    { id: "frame", label: "画框", icon: <Frame size={19} />, run: at => addFrame("16:9", { x: at.x - 240, y: at.y - 135 }) },
    { id: "import", label: "导入", icon: <Upload size={19} />, run: at => openFilePicker(at) },
  ];

  const largeCanvas = guideConnectionNodes.length > maxUnculledNodes || displayedEdges.length > maxUnculledEdges;
  return (
    <div className="canvas-workspace" ref={workspaceRef} data-covered={covered ? "true" : undefined} data-history={historySerial} data-panel={showInspector ? "open" : "closed"} data-library={showLibrary ? "open" : "closed"}>
      {frameComparison && <FrameComparison
        key={`${frameComparisonSources?.originalVersionId}:${frameComparisonSources?.remakeVersionId}`}
        sources={frameComparisonSources} onClose={() => setFrameComparison(undefined)} />}
      {projectSlot && createPortal(
        <CanvasProjectMenu
          project={project}
          nodes={workbenchNodes}
          edgeCount={edges.length}
          revision={revisionRef.current}
          onProjectChange={onProjectChange}
          onNavigate={async id => {
            if (dirtyRef.current && !conflictRef.current) await flushCanvas();
            if (dirtyRef.current) persistDraft();
            window.location.hash = `/canvas/${encodeURIComponent(id)}`;
          }}
          onNotice={setNotice}
        />, projectSlot)}
      {statusSlot && createPortal(
        <div className="canvas-status" role="group" aria-label="画布状态与命令">
          <span className={`save-pill is-${saveState}`} role="status">
            <i aria-hidden="true" />
            {{ saved: "已保存到本地", pending: "待保存", saving: "正在写入本地…", error: "保存失败", conflict: "版本冲突" }[saveState]}
          </span>
          {saveState === "error" && <button className="chip" onClick={() => void save()}>重试保存</button>}
          <span className="canvas-status-div" />
          <button className="chip canvas-action" onClick={() => void flushCanvas().then(() => setShowProduction(true)).catch(error => setNotice(errorText(error)))}><Clapperboard size={14} />分镜成片</button>
          <button className="chip canvas-action" onClick={() => void flushCanvas().then(() => setShowCanvasRun(true)).catch(error => setNotice(errorText(error)))}><WorkflowIcon size={14} />自动编排</button>
          <button className="chip canvas-action" onClick={() => void flushCanvas().then(() => { setLipSyncNodeId(selectedVideo?.id); setShowLipSync(true); }).catch(error => setNotice(errorText(error)))}><Mic size={14} />口型同步</button>
          <div className="canvas-more-menu" ref={moreRef} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setShowMore(false); }}>
            <button className="chip icon" title="更多" aria-label="更多画布选项" aria-expanded={showMore} onClick={() => setShowMore(value => !value)}><Ellipsis size={16} /></button>
            {showMore && (
              <div className="dropdown canvas-more-options">
                {/* the canvas actions always live here too: inline chips fold away when the top bar is narrow */}
                <span className="canvas-more-label">画布动作</span>
                <button onClick={() => { setShowMore(false); (() => void flushCanvas().then(() => setShowProduction(true)).catch(error => setNotice(errorText(error))))(); }}><Clapperboard size={14} />分镜成片</button>
                <button onClick={() => { setShowMore(false); (() => void flushCanvas().then(() => setShowCanvasRun(true)).catch(error => setNotice(errorText(error))))(); }}><WorkflowIcon size={14} />自动编排</button>
                <button onClick={() => { setShowMore(false); (() => void flushCanvas().then(() => { setLipSyncNodeId(selectedVideo?.id); setShowLipSync(true); }).catch(error => setNotice(errorText(error))))(); }}><Mic size={14} />口型同步</button>
                <span className="canvas-more-label">导入导出</span>
                <button onClick={() => { exportDraft(); setShowMore(false); }}><Download size={14} />导出画布 JSON</button>
                <button onClick={() => { setShowDrafts(true); setShowMore(false); }}><FolderOpen size={14} />草稿恢复 / 导入 JSON</button>
                <a href={`/api/projects/${project.id}/export`} onClick={() => setShowMore(false)}><Package size={14} />导出项目包 .manju</a>
                <button onClick={() => { setShowMore(false); onOpenTasks(); }}><ListChecks size={14} />全部生成任务</button>
                <button onClick={() => { setShowMore(false); onOpenComfy(); }}><CircuitBoard size={14} />ComfyUI 引擎</button>
              </div>
            )}
          </div>
        </div>, statusSlot)}

      <div className="canvas-main">
        <aside className="canvas-library" ref={libraryRef} hidden={!showLibrary} inert={!showLibrary}>
          <div className="canvas-panel-heading">
            <h2>素材</h2>
            <div className="canvas-panel-heading-actions">
              <button
                className="canvas-icon-button"
                title="导入素材"
                onClick={() => openFilePicker()}
                disabled={uploadProgress !== null}
              >
                <Plus size={17} />
              </button>
              <button
                className="canvas-icon-button"
                title="收起素材面板"
                aria-label="收起素材面板"
                onClick={closeLibrary}
              >
                <X size={15} />
              </button>
            </div>
          </div>
          <div className="canvas-library-tabs">
            <button
              className={assetScope === "project" ? "active" : ""}
              onClick={() => setAssetScope("project")}
            >
              项目资产
            </button>
            <button
              className={assetScope === "all" ? "active" : ""}
              onClick={() => setAssetScope("all")}
            >
              全部资产
            </button>
            <button
              className={assetScope === "subjects" ? "active" : ""}
              onClick={() => setAssetScope("subjects")}
            >
              主体库
            </button>
          </div>
          {assetScope === "subjects" ? (
            <SubjectLibrary
              refresh={subjectRefresh}
              onChoose={(subject) => void addSubject(subject)}
            />
          ) : (
            <>
              <label className="canvas-search">
                <Search size={14} />
                <input
                  placeholder="搜索素材"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </label>
              <div className="canvas-asset-filters">
                {[
                  ["", "全部"],
                  ["image", "图片"],
                  ["video", "视频"],
                  ["audio", "音频"],
                ].map(([value, label]) => (
                  <button
                    key={value}
                    className={assetFilter === value ? "active" : ""}
                    onClick={() => setAssetFilter(value)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="canvas-asset-list">
                {assetLoading && !assets.length ? (
                  <div className="canvas-library-empty">
                    <Loader2 size={20} className="spin" />
                    加载素材…
                  </div>
                ) : !assets.length ? (
                  <div className="canvas-library-empty">
                    <FolderOpen size={30} strokeWidth={1.2} />
                    <strong>
                      {search ? "没有找到素材" : "素材从这里开始"}
                    </strong>
                    <span>
                      {search
                        ? "试试其他关键词"
                        : "导入图片、视频或音频，拖到画布开始创作"}
                    </span>
                    {!search && (
                      <button
                        className="canvas-small-button"
                        onClick={() => openFilePicker()}
                      >
                        <Upload size={14} />
                        导入素材
                      </button>
                    )}
                  </div>
                ) : (
                  assets.map((asset) => (
                    <div
                      key={asset.id}
                      className="canvas-asset-card"
                      draggable
                      onDragStart={(event) => {
                        event.dataTransfer.setData(
                          assetDragType,
                          JSON.stringify(asset),
                        );
                        event.dataTransfer.effectAllowed = "copy";
                      }}
                      onDoubleClick={() => onPreview(asset.current_version_id)}
                    >
                      <div
                        className={`canvas-asset-thumb ${asset.type === "audio" ? "is-audio" : ""}`}
                      >
                        {asset.type === "audio" ? (
                          <Music2 size={26} />
                        ) : (
                          <img
                            src={`${mediaUrl(asset.current_version_id)}&refresh=${mediaRevisions[asset.current_version_id] || 0}&status=${asset.version.preview_status}`}
                            alt=""
                            loading="lazy"
                            draggable={false}
                            onError={(event) => {
                              event.currentTarget.style.visibility = "hidden";
                            }}
                            onLoad={(event) => {
                              event.currentTarget.style.visibility = "visible";
                            }}
                          />
                        )}
                        <span className="canvas-asset-type">
                          {asset.type === "video" ? (
                            <Video size={12} />
                          ) : asset.type === "audio" ? (
                            <Music2 size={12} />
                          ) : (
                            <ImageIcon size={12} />
                          )}
                        </span>
                        <button
                          className="canvas-asset-add"
                          title="添加到画布"
                          onClick={() => void addMedia(asset)}
                        >
                          <Plus size={16} />
                        </button>
                      </div>
                      <div className="canvas-asset-caption">
                        <span className="canvas-asset-name" title={asset.name}>
                          {asset.name}
                        </span>
                        {assetScope === "project" && (
                          <button
                            className="canvas-asset-remove"
                            title="从项目移除素材"
                            onClick={() => setRemoveAsset(asset)}
                          >
                            <X size={12} />
                          </button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
              <div className="canvas-library-footer">
                <span>{assetTotal} 个素材</span>
                {assetTotal > 60 ? (
                  <div className="canvas-asset-pages">
                    <button
                      title="上一页素材"
                      disabled={assetPage === 0}
                      onClick={() => setAssetPage((value) => value - 1)}
                    >
                      <ArrowLeft size={12} />
                    </button>
                    <span>
                      {assetPage + 1} / {Math.ceil(assetTotal / 60)}
                    </span>
                    <button
                      title="下一页素材"
                      disabled={(assetPage + 1) * 60 >= assetTotal}
                      onClick={() => setAssetPage((value) => value + 1)}
                    >
                      <ChevronRight size={12} />
                    </button>
                  </div>
                ) : (
                  <span>拖入画布使用</span>
                )}
              </div>
            </>
          )}
        </aside>

        <main
          className={`canvas-stage ${zoom<0.55?"is-overview":""} ${dragOver ? "is-drag-over" : ""} ${panActive ? "is-pan-mode" : ""}`}
          data-large-canvas={largeCanvas || undefined}
          data-dragging-cards={composerNode?.dragging || undefined}
          ref={stage}
          style={{"--port-size":String(Math.max(22,24/zoom))+"px"} as React.CSSProperties}
          onDoubleClick={event => {
            if (guideEnabled || loading || loadError) return;
            if (!(event.target instanceof Element) || !event.target.closest(".react-flow__pane")) return;
            const box = event.currentTarget.getBoundingClientRect();
            // Keep the whole ring (radius ~130px with labels) inside the stage.
            const clamp = (value: number, size: number) => Math.min(Math.max(value, 140), Math.max(140, size - 150));
            setRadial({ x: clamp(event.clientX - box.left, box.width), y: clamp(event.clientY - box.top, box.height), flow: flow.screenToFlowPosition({ x: event.clientX, y: event.clientY }) });
          }}
          onDragOver={(event) => {
            if (
              event.dataTransfer.types.includes("Files") ||
              event.dataTransfer.types.includes(assetDragType) ||
              event.dataTransfer.types.includes(SUBJECT_DRAG_TYPE)
            ) {
              event.preventDefault();
              event.dataTransfer.dropEffect = "copy";
              setDragOver(true);
            }
          }}
          onDragLeave={(event) => {
            if (
              !event.currentTarget.contains(
                event.relatedTarget as globalThis.Node,
              )
            )
              setDragOver(false);
          }}
          onDrop={(event) => {
            event.preventDefault();
            setDragOver(false);
            const position = flow.screenToFlowPosition({
              x: event.clientX,
              y: event.clientY,
            });
            const raw = event.dataTransfer.getData(assetDragType);
            const subject = event.dataTransfer.getData(SUBJECT_DRAG_TYPE);
            if (subject) {
              try {
                void addSubject(JSON.parse(subject), position);
              } catch {
                setNotice("主体拖放内容无法读取。");
              }
            } else if (raw) {
              try {
                void addMedia(JSON.parse(raw), position);
              } catch {
                setNotice("素材拖放内容无法读取。");
              }
            } else
              void importFiles(Array.from(event.dataTransfer.files), position);
          }}
        >
          <MediaRevisions.Provider value={mediaRevisions}>
            <Actions.Provider value={actions}>
              <CanvasNearbyPreviews projectId={project.id} enabled={largeCanvas && !covered} contentNodes={workbenchNodes} revisions={mediaRevisions}>
              <CanvasEdgeViewport moving={largeCanvas && (movingLargeNodes || navigatingLargeCanvas)}>
                <ReactFlow<CanvasNode>
                  onlyRenderVisibleElements={largeCanvas}
                  reconnectRadius={Math.max(12,14/zoom)}
                  zIndexMode="manual"
                  nodes={guideConnectionNodes}
                  edges={displayedEdges}
                  nodeTypes={nodeTypes}
                  edgeTypes={edgeTypes}
                  onNodesChange={onNodesChange}
                  onEdgesChange={onEdgesChange}
                  onNodeContextMenu={openContextMenu}
                  onPaneContextMenu={openContextMenu}
                  onNodeClick={onNodeClick}
                  onPaneClick={closeContextMenu}
                  onConnect={onConnect}
                  onReconnectStart={onReconnectStart}
                  onReconnectEnd={onReconnectEnd}
                  onReconnect={reconnectCanvasEdge}
                  onEdgeContextMenu={onEdgeContextMenu}
                  onConnectEnd={onConnectEnd}
                  isValidConnection={isValidConnection}
                  defaultEdgeOptions={defaultEdgeOptions}
                  connectionLineType={ConnectionLineType.Bezier}
                  connectionLineStyle={connectionLineStyle}
                  connectOnClick
                  connectionRadius={32}
                  onNodeMouseEnter={onNodeMouseEnter}
                  onNodeMouseLeave={onNodeMouseLeave}
                  onNodeDragStart={beginInteraction}
                  onNodeDragStop={finishInteraction}
                  onSelectionDragStart={beginInteraction}
                  onSelectionDragStop={finishInteraction}
                  onNodeDoubleClick={onNodeDoubleClick}
                  onMoveStart={onMoveStart}
                  onMoveEnd={onMoveEnd}
                  onMove={onMove}
                  defaultViewport={initialViewport}
                  minZoom={0.12}
                  maxZoom={8}
                  deleteKeyCode={null}
                  selectionOnDrag={!panActive}
                  panOnDrag={panActive ? true : middleButtonPan}
                  panOnScroll={false}
                  zoomOnScroll
                  zoomOnPinch
                  selectionMode={SelectionMode.Partial}
                  multiSelectionKeyCode={covered ? null : multiSelectionKeys}
                  panActivationKeyCode={covered ? null : "Space"}
                  selectionKeyCode={covered ? null : undefined}
                  zoomActivationKeyCode={covered ? null : undefined}
                  disableKeyboardA11y={covered}
                  zoomOnDoubleClick={false}
                  colorMode={isLightPalette(palette) ? "light" : "dark"}
                  proOptions={flowProOptions}
                  elevateNodesOnSelect={false}
                >
                  <Background
                    id="table-dots"
                    variant={BackgroundVariant.Dots}
                    color="var(--canvas-grid)"
                    gap={24}
                    size={1.6}
                  />
                </ReactFlow>
              </CanvasEdgeViewport>
              </CanvasNearbyPreviews>
            </Actions.Provider>
          </MediaRevisions.Provider>
          {guideEnabled && !loading && !loadError && (
            <>
              <CanvasBeginnerGuide
                step={guideStep}
                busy={uploadProgress !== null || guidePreparingVideo}
                onImage={() => {
                  setGuideProgress({ imageId: addGeneration(undefined, beginnerImagePrompt) });
                }}
                onImport={() => guideFileInput.current?.click()}
                onVideo={() => void prepareGuideVideo()}
                onConnect={() => {
                  if (!guideImage || !guideVideo || guideLink) return;
                  onConnect({ source: guideImage.id, target: guideVideo.id, sourceHandle: "out", targetHandle: "in" });
                }}
                onLocate={() => {
                  const id = guideStep === "image-result" ? guideImage?.id : guideVideo?.id;
                  if (id) locateNode(id);
                }}
                onSetup={() => window.open("#/setup", "_blank", "noopener")}
                onClose={() => {
                  try { sessionStorage.removeItem(guideStorageKey); } catch { /* Storage can be unavailable. */ }
                  setGuideProgress({});
                  onCloseGuide();
                }}
              />
              <input hidden ref={guideFileInput} type="file" accept="image/*" aria-label="选择引导图片"
                onChange={async event => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = "";
                  if (!file) return;
                  if (file.type && !file.type.startsWith("image/")) {
                    setNotice("请选择一张图片作为视频首帧。");
                    return;
                  }
                  const [image] = await importFiles([file]);
                  if (image?.data.kind === "image") {
                    setGuideProgress({ imageId: image.id });
                  } else if (image) {
                    setNotice("素材已添加到画布，请再选择一张图片作为视频首帧。");
                  }
                }}
              />
            </>
          )}
          {!guideEnabled && !loading && !workbenchNodes.length && !loadError && (
            <div className="canvas-empty-state">
              <div className="canvas-empty-art">
                <ImageIcon size={31} strokeWidth={1.2} />
                <span>
                  <Plus size={17} />
                </span>
              </div>
              <h2>空白画布</h2>
              <p>拖入素材、添加文字，或生成第一张图片。</p>
              <div className="canvas-empty-actions">
                <button className="button primary btn" onClick={() => addGeneration()}>
                  <Sparkles size={15} />
                  生成图片
                </button>
                <button className="button secondary btn" onClick={() => openFilePicker()}>
                  <Upload size={15} />
                  导入素材
                </button>
              </div>
              <span className="canvas-empty-tip">
                支持图片、视频、音频 · 所有素材保存在本机
              </span>
            </div>
          )}
          {!loading && !loadError && !guideEnabled && composerNode && (
            <CanvasCardControls key={composerNode.id} panelRef={composerAnchor} inset={controlInset}
              anchor={{...imagePosition, ...imageSize}} expanded={editorExpanded} toolbar={
                <>
                  {composerNode.data.asset_version_id && <button ref={previewTrigger} type="button" className="card-control-preview" aria-label="预览"
                    onClick={() => openMedia(composerNode.id, composerNode.data.asset_version_id!)}>
                    <Eye size={15} /><span>预览</span>
                  </button>}
                  <button ref={editorTrigger} type="button" aria-label="编辑卡片" aria-expanded={editorExpanded}
                    onClick={() => {
                      setEditorOpen({ id: composerNode.id, value: !editorExpanded });
                      if (!editorExpanded) requestAnimationFrame(() => {
                        const prompt = composerAnchor.current?.querySelector<HTMLElement>(
                          '.card-control-body [contenteditable="true"], .card-control-body textarea:not([disabled])',
                        );
                        prompt?.focus({ preventScroll: true });
                      });
                    }}>
                    <Pencil size={15} /><span>编辑</span>
                  </button>
                  <button type="button" title="更多卡片操作" aria-label="更多卡片操作" aria-haspopup="menu"
                    onClick={event => {
                      const rect = event.currentTarget.getBoundingClientRect();
                      setContextMenu({ x: rect.left, y: rect.bottom + 6,
                        position: flow.screenToFlowPosition({ x: rect.right, y: rect.bottom }), kind: "node" });
                    }}>
                    <Ellipsis size={17} /><span>更多</span>
                  </button>
                </>
              }>
              <header className="card-editor-heading">
                <div>
                  <h2>{selectedVideo ? "视频编辑" : selectedAudio ? "配音编辑" : "图片编辑"}</h2>
                  <p title={composerNode.data.title}>{composerNode.data.title || "未命名卡片"}</p>
                </div>
                <button type="button" className="button secondary" aria-label="收起编辑"
                  onClick={() => {
                    setEditorOpen({ id: composerNode.id, value: false });
                    editorTrigger.current?.focus();
                  }}>收起<ChevronUp size={14} /></button>
              </header>
              <div className="card-control-body">
                <ErrorBoundary compact resetKey={composerNode.id} title="卡片编辑面板读取异常">
                {selectedVideo && selectedVideoWorkflow !== "builtin-latentsync15-local" && (
                  <div className="canvas-av-composer">
                    {selectedEnhanceWorkflow && selectedVideo.data.generation ? (
                      <VideoEnhanceComposer
                        key={`${selectedVideo.id}:${selectedEnhanceWorkflow}`}
                        projectId={project.id}
                        nodeId={selectedVideo.id}
                        workflowId={selectedEnhanceWorkflow}
                        draft={selectedVideo.data.generation}
                        locked={selectedVideo.data.locked}
                        input={enhanceInputs?.video}
                        getInput={() => resolveVideoEnhanceInput(nodesRef.current, edgesRef.current, selectedVideo.id)}
                        logo={enhanceInputs?.logo}
                        getLogo={() => resolveVideoEnhanceInput(nodesRef.current, edgesRef.current, selectedVideo.id, "image")}
                        mediaRevisions={mediaRevisions}
                        onPreview={onPreview}
                        onChange={patch => {
                          const current = nodesRef.current.find(node => node.id === selectedVideo.id)?.data.generation;
                          if (current?.workflow_id === selectedEnhanceWorkflow) updateData(selectedVideo.id, { generation: { ...current, ...patch } });
                        }}
                        onBeginEdit={remember}
                        onBeforeSubmit={flushCanvas}
                      />
                    ) : <>
                      {referenceChanges(selectedVideo)}
                      <VideoComposer key={selectedVideo.id} projectId={project.id} nodeId={selectedVideo.id} draft={selectedVideo.data.generation} locked={selectedVideo.data.locked} cameraMotionLabel={selectedVideoMotion && cameraMotionLabel(selectedVideoMotion)} canvasReferences={videoReferences} onChange={draft=>updateData(selectedVideo.id,{generation:draft})} onBeginEdit={remember} onBeforeSubmit={flushCanvas} onRemoveConnections={ids=>edit(nodesRef.current,edgesRef.current.filter(edge=>!ids.includes(edge.id)||edgeLocked(edge,nodesRef.current)))} onAssetsChange={onAssetsChange}/>
                    </>}
                  </div>
                )}
                {selectedVideo?.data.generation?.workflow_id==='builtin-latentsync15-local' && <section className="video-composer dock-lipsync" aria-label="口型节点"><strong>LatentSync · 口型同步</strong><p>此卡片保存视频、配音与人脸定位参数。</p><button className="button secondary" onClick={()=>void flushCanvas().then(()=>{setLipSyncNodeId(selectedVideo.id);setShowLipSync(true);}).catch(error=>setNotice(errorText(error)))}>编辑口型节点</button></section>}
                {selectedAudio && <div className="canvas-av-composer">{referenceChanges(selectedAudio)}<AudioComposer key={selectedAudio.id} projectId={project.id} nodeId={selectedAudio.id} draft={selectedAudio.data.generation} locked={selectedAudio.data.locked} canvasReferences={videoReferences} onChange={draft=>updateData(selectedAudio.id,{generation:draft})} onBeginEdit={remember} onBeforeSubmit={flushCanvas} onRemoveConnections={ids=>edit(nodesRef.current,edgesRef.current.filter(edge=>!ids.includes(edge.id)||edgeLocked(edge,nodesRef.current)))} onAssetsChange={onAssetsChange}/></div>}
                {selectedImage && (
                  <GenerationComposer
                    key={selectedImage.id}
                    projectId={project.id}
                    nodeId={selectedImage.id}
                    title={selectedImage.data.title || "图片创作"}
                    versionId={(selectedImage.data.generation?.mode==="edit" ? selectedImage.data.generation?.edit_base_version_id : undefined) || selectedImage.data.asset_version_id}
                    draft={selectedImage.data.generation}
                    connections={generationConnections}
                    unresolvedConnections={unresolvedEdges.length}
                    onConfirmConnections={(role)=>edit(nodesRef.current,edgesRef.current.map(edge=>unresolvedEdges.some(item=>item.id===edge.id) && !edgeLocked(edge,nodesRef.current) ? {...edge,data:{...edge.data,role}}:edge))}
                    onUpdateReference={(reference)=>{
                      const source=nodesRef.current.find(node=>node.id===reference.node_id);
                      if (!source?.data.asset_version_id || !selectedImage) return;
                      remember();
                      updateData(selectedImage.id,{generation:{...selectedImage.data.generation!,references:(selectedImage.data.generation?.references||[]).map(ref=>(ref.id || "ref-"+ref.version_id)===(reference.id || "ref-"+reference.version_id) ? {...ref,id:ref.id || "ref-"+ref.version_id,version_id:ref.source!=="connection" && source.data.subject?.image_version_ids.includes(ref.version_id) ? ref.version_id : source.data.asset_version_id!,description:source.data.subject?.description || ref.description}:ref)}});
                    }}
                    canvasReferences={canvasReferences}
                    sourceImages={imageSources.images}
                    sourceDescriptions={imageSources.descriptions}
                    sourceVersions={imageSources.versions}
                    locked={!!selectedImage.data.locked}
                    position={{
                      x: imagePosition.x + imageSize.width + 90,
                      y: imagePosition.y,
                    }}
                    onChange={updateGenerationDraft}
                    onBeginEdit={remember}
                    onRemoveConnections={removeGenerationConnections}
                    onBeforeSubmit={flushCanvas}
                    onReveal={(id) => {
                      const node = nodesRef.current.find((item) => item.id === id);
                      if (!node) {
                        void synchronizeGeneration().then(() =>
                          flow.fitView({ nodes: [{ id }], padding: 0.3, maxZoom: 1, duration: 300 }),
                        );
                        return;
                      }
                      replace(nodesRef.current.map((item) => ({ ...item, selected: item.id === id })));
                      void flow.fitView({ nodes: [{ id }], padding: 0.4, maxZoom: 1, duration: 300 });
                    }}
                    onAssetsChange={onAssetsChange}
                  />
                )}
                </ErrorBoundary>
              </div>
            </CanvasCardControls>
          )}
          {loading && <Loading canvas />}
          {loadError && (
            <div className="canvas-loading">
              <AlertCircle size={24} />
              <p>{loadError}</p>
              <button
                className="canvas-small-button"
                onClick={() => void loadCanvas()}
              >
                重新加载
              </button>
            </div>
          )}
          {dragOver && (
            <div className="canvas-drop-overlay">
              <Upload size={28} />
              <span>松开，将素材放到这里</span>
            </div>
          )}
          {/* 工具脊 · the creation spine: everything that puts something on the table */}
          <div className="canvas-spine nodrag nopan" ref={spineRef} role="toolbar" aria-orientation="vertical" aria-label="画布工具" onPointerDown={event => event.stopPropagation()}>
            <button className={`spine-btn ${showLibrary ? "is-on" : ""}`} aria-expanded={showLibrary} data-tip="素材与主体抽屉" aria-label="素材与主体抽屉" onClick={() => showLibrary ? closeLibrary() : setShowLibrary(true)}><PanelLeft size={18} /></button>
            <span className="spine-sep" />
            <span className="spine-label">放置</span>
            <button className="spine-btn is-make" data-tip="图片创作卡" aria-label="图片创作卡" onClick={() => addGeneration()}><Sparkles size={18} /></button>
            <button className="spine-btn is-make" data-tip="视频创作卡" aria-label="视频创作卡" onClick={() => addVideoGeneration()}><Video size={18} /></button>
            <button className="spine-btn is-make" data-tip="人物配音" aria-label="人物配音" onClick={() => addSpeechGeneration()}><Music2 size={18} /></button>
            <button className="spine-btn" data-tip="文字 T" aria-label="文字" onClick={() => addText()}><Type size={18} /></button>
            <div className="spine-fly">
              <button className={`spine-btn ${showSubjects ? "is-on" : ""}`} data-tip="新建主体" aria-label="新建主体" aria-expanded={showSubjects}
                onClick={() => { setShowSubjects(!showSubjects); setShowFrames(false); setShowEnhance(false); }}><UserRoundPlus size={18} /></button>
              {showSubjects && (
                <div className="dropdown spine-flyout" role="menu">
                  <span className="spine-flyout-title">新建主体</span>
                  {(["character", "scene", "prop"] as SubjectKind[]).map(kind => {
                    const Icon = subjectKindIcons[kind];
                    return <button key={kind} role="menuitem" onClick={() => { addEmptySubject(kind); setShowSubjects(false); }}><Icon size={15} />{subjectKindNames[kind]}</button>;
                  })}
                </div>
              )}
            </div>
            <div className="spine-fly">
              <button className={`spine-btn ${showEnhance ? "is-on" : ""}`} data-tip="视频后期 · 运镜" aria-label="视频后期" aria-expanded={showEnhance}
                onClick={() => { setShowEnhance(!showEnhance); setShowFrames(false); setShowSubjects(false); }}><Scaling size={18} /></button>
              {showEnhance && (
                <div className="dropdown spine-flyout" role="menu">
                  <span className="spine-flyout-title">视频后期</span>
                  {videoEnhanceTools.map(({ workflowId, Icon }) => (
                    <button key={workflowId} role="menuitem" onClick={() => { addVideoEnhance(workflowId, undefined, canEnhanceSelectedVideo ? selectedVideo?.id : undefined); setShowEnhance(false); }}><Icon size={15} />{videoEnhanceLabels[workflowId]}</button>
                  ))}
                  <button role="menuitem" onClick={() => { setCameraPicker(centerPosition()); setShowEnhance(false); }}><Crosshair size={15} />导演工具箱 · 运镜</button>
                  <button role="menuitem" onClick={() => { addSeedancePrompt(centerPosition()); setShowEnhance(false); }}><Clapperboard size={15} />即梦动画提示词卡 (HITL)</button>
                  <button role="menuitem" onClick={() => { addSeedreamPrompt(centerPosition()); setShowEnhance(false); }}><Brush size={15} />Seedream 5.5 生图导演卡</button>
                </div>
              )}
            </div>
            <div className="spine-fly">
              <button className={`spine-btn ${showFrames ? "is-on" : ""}`} data-tip="添加画框" aria-label="添加画框" aria-expanded={showFrames}
                onClick={() => { setShowFrames(!showFrames); setShowSubjects(false); setShowEnhance(false); }}><Frame size={18} /></button>
              {showFrames && (
                <div className="dropdown spine-flyout" role="menu">
                  <span className="spine-flyout-title">画框</span>
                  <button role="menuitem" onClick={() => { addFrame("16:9"); setShowFrames(false); }}>横屏画框 16:9</button>
                  <button role="menuitem" onClick={() => { addFrame("9:16"); setShowFrames(false); }}>竖屏画框 9:16</button>
                </div>
              )}
            </div>
            <button className="spine-btn" data-tip="导入素材" aria-label="导入素材" onClick={() => openFilePicker()} disabled={uploadProgress !== null}><Upload size={18} /></button>
            <span className="spine-sep" />
            <div className="spine-seg" data-tool={tool}>
              <button className={`spine-btn ${tool === "select" ? "is-on" : ""}`} data-tip="选择 V" aria-label="选择" onClick={() => setTool("select")}><MousePointer2 size={17} /></button>
              <button className={`spine-btn ${tool === "pan" ? "is-on" : ""}`} data-tip="平移 · 也可按住空格" aria-label="平移" onClick={() => setTool("pan")}><Expand size={17} /></button>
            </div>
            {single?.type === "group" ? (
              <button className="spine-btn" data-tip="解散分组 Ctrl+Shift+G" aria-label="解散分组" onClick={ungroupSelection} disabled={!canUngroupSelection}><Ungroup size={17} /></button>
            ) : (
              <button className="spine-btn" data-tip="创建分组 Ctrl+G" aria-label="创建分组" onClick={groupSelection} disabled={!selected.length}><Group size={17} /></button>
            )}
            <button className="spine-btn" data-tip="撤销 Ctrl+Z" aria-label="撤销" onClick={undo} disabled={!history.current.past.length}><Undo2 size={17} /></button>
            <button className="spine-btn" data-tip="重做 Ctrl+Shift+Z" aria-label="重做" onClick={redo} disabled={!history.current.future.length}><Redo2 size={17} /></button>
          </div>

          {/* 视窗仪 · view kit: zoom, fit, search, minimap */}
          <div className="canvas-viewkit nodrag nopan" onPointerDown={event => event.stopPropagation()}>
            {minimapVisible && (
              <MiniMap<CanvasNode> className="canvas-minimap" pannable zoomable ariaLabel="画布缩略图" nodeBorderRadius={6}
                nodeClassName={minimapNodeClass} />
            )}
            <div className="viewkit-bar" role="toolbar" aria-label="视图">
              <button className="spine-btn" data-tip="搜索画布节点" aria-label="搜索画布节点" aria-expanded={showNavigator} onClick={() => setShowNavigator(value => !value)}><Search size={16} /></button>
              <button className={`spine-btn ${showMinimap ? "is-on" : ""}`} data-tip="缩略图" aria-label="缩略图" aria-pressed={showMinimap} onClick={() => setShowMinimap(value => !value)}><MapIcon size={16} /></button>
              <span className="viewkit-sep" />
              <button className="spine-btn" data-tip="缩小" aria-label="缩小" onClick={() => void flow.zoomOut({ duration: 160 })}><Minus size={16} /></button>
              <button className="viewkit-zoom" data-tip="适应全部内容" aria-label={`缩放 ${Math.round(zoom * 100)}%，适应全部内容`} onClick={() => void flow.fitView({ padding: 0.18, duration: 280, maxZoom: 1.2 })}>
                <b>{Math.round(zoom * 100)}</b>%<Maximize size={12} />
              </button>
              <button className="spine-btn" data-tip="放大" aria-label="放大" onClick={() => void flow.zoomIn({ duration: 160 })}><Plus size={16} /></button>
            </div>
          </div>

          {/* 环形创作 · double-click empty table to bloom a ring of makers at the cursor */}
          {radial && (
            <div className="radial-shade nodrag nopan" onPointerDown={event => { event.stopPropagation(); if (event.target === event.currentTarget) setRadial(null); }}
              onKeyDown={event => { if (event.key === "Escape") setRadial(null); }}>
              <div className="radial" ref={radialRef} style={{ left: radial.x, top: radial.y } as React.CSSProperties} role="menu" aria-label="在此处创建">
                <span className="radial-core" aria-hidden="true"><Plus size={18} /></span>
                {radialItems.map((item, index) => (
                  <button key={item.id} role="menuitem" className="radial-item" autoFocus={index === 0}
                    style={{ "--a": `${(360 / radialItems.length) * index - 90}deg`, "--i": index } as React.CSSProperties}
                    onClick={() => { const at = radial.flow; setRadial(null); item.run(at); }}>
                    <span className="radial-icon">{item.icon}</span><span className="radial-label">{item.label}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          {!showInspector && (
            <button className="panel-reopen nodrag nopan" onClick={() => setShowInspector(true)} title="打开结果与属性面板"><PanelRight size={15} /><span>结果 · 属性</span></button>
          )}
          {showNavigator && <section ref={navigatorRef} className="canvas-node-navigator nodrag nopan nowheel" aria-label="画布节点导航"><header><Search size={15}/><input autoFocus aria-label="搜索节点名称和内容" placeholder="搜索节点、角色或台词" value={nodeSearch} onChange={event=>setNodeSearch(event.target.value)}/><button title="关闭节点导航" onClick={()=>setShowNavigator(false)}><X size={16}/></button></header><div>{workbenchNodes.filter(node=>!node.data.production_settings && [node.data.title,node.data.text,node.data.subject?.name,node.data.generation?.prompt].some(value=>String(value||"").toLowerCase().includes(nodeSearch.toLowerCase()))).slice(0,100).map(node=><button key={node.id} onClick={()=>locateNode(node.id)}><span>{node.data.title||node.data.subject?.name||node.type||"节点"}</span><small>{node.data.shot?"分镜":node.data.kind||node.type}</small></button>)}</div><footer>选择条目定位节点 · 最多显示 100 个匹配项</footer></section>}
          <div className="canvas-stage-status">
            <span className="canvas-status-dot" />
            {workbenchNodes.length} 个元素
            <span className="canvas-keyboard-hint">双击空白处 · 环形创作 · 空格拖动 · 滚轮缩放</span>
          </div>
        </main>

        <aside className="canvas-panel" ref={panelRef} hidden={!showInspector} inert={!showInspector} data-tab={panelTab} aria-label="结果与属性">
          <header className="panel-head">
            <div className="panel-title">
              <h2 title={resultsNode?.data.title || undefined}>{panelTab === "results" ? (resultsNode?.data.title || "画布") : selected.length ? (single?.data.title || `已选择 ${selected.length} 个元素`) : selectedEdge ? "连线" : "画布"}</h2>
            </div>
            <button className="icon-button" title="收起面板" aria-label="收起结果与属性面板" onClick={() => setShowInspector(false)}><X size={15} /></button>
            <div className="panel-tabs" role="tablist" aria-label="面板内容">
              <button role="tab" aria-selected={panelTab === "results"} onClick={() => setPanelTab("results")}>结果</button>
              <button role="tab" aria-selected={panelTab === "props"} onClick={() => setPanelTab("props")}>属性{selected.length > 1 ? ` · ${selected.length}` : ""}</button>
            </div>
          </header>
          {panelTab === "results" && (resultsNode ? (
            <GenerationRounds
              key={resultsNode.id}
              embedded
              projectId={project.id}
              node={{
                id: resultsNode.id, title: resultsNode.data.title || "生成卡片", kind: resultsNode.data.kind as "image" | "video" | "audio",
                locked: !!resultsNode.data.locked, adoptedVersion: resultsNode.data.asset_version_id, history: resultsNode.data.image_history || [],
                refillOf: resultsNode.data.generation?.refill_of?.job_id, roundLinks: resultsNode.data.generation?.round_links,
              }}
              highlightVersion={rounds?.nodeId === resultsNode.id ? rounds.version : undefined}
              nodeTitles={roundNodeTitles}
              onRefill={(job, seed) => void refillRound(job, seed)}
              onAdopt={(versionId) => adoptVersion(resultsNode.id, versionId, resultsNode.data.image_history?.find(item => item.version_id === versionId)?.job_id)}
              onUseAsReference={(versionId) => useVersionAsReference(resultsNode.id, versionId)}
              onToVideo={(versionId) => void versionToVideo(resultsNode.id, versionId)}
              onLocate={locateFromRound}
              onPreview={versionId => openMedia(resultsNode.id, versionId)}
              onClose={() => setRounds(null)}
            />
          ) : (
            <div className="panel-empty">
              <span className="panel-empty-word">Select</span>
              <p>选中一张生成卡片，<br />这里按轮次列出它每一次提交和候选结果。</p>
              <div className="panel-empty-list">
                {suggestedRoundNodes.map(node => (
                  <button key={node.id} className="chip" onClick={() => { locateNode(node.id); openRounds(node.id); }}>{node.data.title || "未命名卡片"}</button>
                ))}
              </div>
            </div>
          ))}
          <div className="panel-props" hidden={panelTab !== "props"}>
          {selected.length > 0 ? (
            <>
              <div className="canvas-inspector-section">
                <span className="canvas-section-caption">
                  {single
                    ? {
                        media: "媒体素材",
                        subject: "主体卡片",
                        text: "文字备注",
                        group: "分组",
                        frame: "画框",
                      }[single.type || ""] || "元素"
                    : `已选择 ${selected.length} 个元素`}
                </span>
                {single && (
                  <>
                    <label className="canvas-field">
                      节点名称
                      <input
                        aria-label="节点名称"
                        value={single.data.title || ""}
                        maxLength={250}
                        disabled={!!single.data.locked}
                        onFocus={remember}
                        onChange={(event) =>
                          updateData(single.id, { title: event.target.value })
                        }
                      />
                    </label>
                    {(single.type==="media" || single.type==="text") && <label className="canvas-field">合成不透明度<input type="number" aria-label="合成不透明度" min={0} max={1} step={.05} value={Number(single.data.opacity??1)} disabled={!!single.data.locked} onFocus={remember} onChange={event=>{const opacity=Number(event.target.value);if(Number.isFinite(opacity)&&opacity>=0&&opacity<=1)updateData(single.id,{opacity});}}/></label>}
                    {single.type==="frame" && <button className="canvas-small-button" disabled={renderingFrame} onClick={()=>void renderFrame(single.id)}><Download size={14}/>{renderingFrame?"合成中…":"合成画框图片"}<small>图片与文字</small></button>}
                    <div className="canvas-field-grid">
                      {(["width", "height"] as const).map((key) => (
                        <label className="canvas-field" key={key}>
                          {key === "width" ? "宽度" : "高度"}
                          <input
                            type="number"
                            min={90}
                            value={Math.round(dimensions(single)[key])}
                            disabled={!!single.data.locked}
                            onFocus={remember}
                            onChange={(event) => {
                              const size = Number(event.target.value);
                              if (!Number.isFinite(size) || size < 90) return;
                              replace(
                                nodesRef.current.map((node) =>
                                  node.id === single.id
                                    ? {
                                        ...node,
                                        [key]: size,
                                        style: { ...node.style, [key]: size },
                                      }
                                    : node,
                                ),
                              );
                              changed();
                            }}
                          />
                        </label>
                      ))}
                    </div>
                  </>
                )}
              </div>
              <div className="canvas-inspector-section">
                <span className="canvas-section-caption">排列</span>
                <div className="canvas-align-tools">
                  {[
                    { mode: "left", Icon: AlignLeft, title: "左对齐" },
                    {
                      mode: "center-x",
                      Icon: AlignCenterHorizontal,
                      title: "水平居中",
                    },
                    { mode: "right", Icon: AlignRight, title: "右对齐" },
                    {
                      mode: "top",
                      Icon: AlignStartVertical,
                      title: "顶部对齐",
                    },
                    {
                      mode: "center-y",
                      Icon: AlignCenterVertical,
                      title: "垂直居中",
                    },
                    {
                      mode: "bottom",
                      Icon: AlignEndVertical,
                      title: "底部对齐",
                    },
                    {
                      mode: "distribute-x",
                      Icon: BetweenHorizontalStart,
                      title: "水平等距",
                    },
                    {
                      mode: "distribute-y",
                      Icon: BetweenVerticalStart,
                      title: "垂直等距",
                    },
                  ].map(({ mode, Icon, title }) => (
                    <button
                      key={mode}
                      title={title}
                      disabled={
                        selected.length <
                        (mode.startsWith("distribute") ? 3 : 2)
                      }
                      onClick={() => alignSelection(mode)}
                    >
                      <Icon size={16} />
                    </button>
                  ))}
                </div>
                <div className="canvas-property-actions">
                  <button onClick={() => setLayer(true)}>
                    <ArrowUp size={14} />
                    置于顶层
                  </button>
                  <button onClick={() => setLayer(false)}>
                    <ArrowDown size={14} />
                    置于底层
                  </button>
                  <button
                    onClick={() =>
                      changeSelectionData({
                        locked: !selected.every((node) => node.data.locked),
                      })
                    }
                  >
                    {selected.every((node) => node.data.locked) ? (
                      <Unlock size={14} />
                    ) : (
                      <Lock size={14} />
                    )}
                    {selected.every((node) => node.data.locked)
                      ? "解锁"
                      : "锁定"}
                  </button>
                  <button
                    onClick={() => {
                      copySelection();
                      if (clipboard.current) pasteSnapshot(clipboard.current);
                    }}
                  >
                    <Copy size={14} />
                    复制
                  </button>
                  <button onClick={groupSelection}>
                    <Group size={14} />
                    创建分组
                  </button>
                  <button
                    disabled={!canUngroupSelection}
                    onClick={ungroupSelection}
                  >
                    <Ungroup size={14} />
                    解散分组
                  </button>
                </div>
              </div>
              {single && (
                <div className="canvas-inspector-section">
                  {single.type === "media" &&
                    single.data.asset_version_id &&
                    selectedAsset && (
                      <label className="canvas-field">
                        选用版本
                        <StudioSelect
                          value={single.data.asset_version_id}
                          onChange={(event) => {
                            remember();
                            updateData(single.id, {
                              asset_version_id: event.target.value,
                              ...(single.data.kind === "image" && event.target.value !== single.data.asset_version_id && {
                                previous_image_version_id: single.data.asset_version_id,
                              }),
                              generation_id: single.data.image_history?.find(
                                (item) =>
                                  item.version_id === event.target.value,
                              )?.job_id,
                              image_history:
                                single.data.image_history?.length &&
                                !single.data.image_history.some(
                                  (item) =>
                                    item.version_id === event.target.value,
                                )
                                  ? [
                                      ...single.data.image_history,
                                      { version_id: event.target.value },
                                    ]
                                  : single.data.image_history,
                            });
                          }}
                          disabled={!!single.data.locked}
                        >
                          {(
                            selectedAsset.versions || [selectedAsset.version]
                          ).map((version, index, versions) => (
                            <option key={version.id} value={version.id}>
                              版本 {versions.length - index} ·{" "}
                              {version.filename}
                            </option>
                          ))}
                        </StudioSelect>
                      </label>
                    )}
                  {selectedAsset && (
                    <div className="canvas-asset-name-editor">
                      <label className="canvas-field">
                        资产显示名
                        <input
                          aria-label="资产显示名"
                          value={assetDisplayName}
                          maxLength={250}
                          disabled={renamingAsset}
                          onChange={(event) =>
                            setAssetDisplayName(event.target.value)
                          }
                          onKeyDown={(event) => {
                            if (
                              event.key === "Enter" &&
                              !event.nativeEvent.isComposing
                            ) {
                              event.preventDefault();
                              void renameSelectedAsset();
                            }
                          }}
                        />
                      </label>
                      <button
                        className="canvas-wide-button"
                        disabled={
                          renamingAsset ||
                          !assetDisplayName.trim() ||
                          assetDisplayName.trim() === selectedAsset.name
                        }
                        onClick={() => void renameSelectedAsset()}
                      >
                        {renamingAsset ? (
                          <Loader2 size={13} className="spin" />
                        ) : (
                          <Check size={13} />
                        )}
                        保存资产名称
                      </button>
                      <small>修改资产库中的名称，不改变节点名称。</small>
                    </div>
                  )}
                  {single.type !== "subject" && (
                    <label className="canvas-field">
                      备注
                      <textarea
                        placeholder="添加素材说明…"
                        value={single.data.note || ""}
                        onFocus={remember}
                        onChange={(event) =>
                          updateData(single.id, { note: event.target.value })
                        }
                      />
                    </label>
                  )}
                  {single.data.asset_version_id && (
                    <button
                      className="canvas-wide-button"
                      onClick={() => onPreview(single.data.asset_version_id!)}
                    >
                      <Expand size={14} />
                      打开素材预览
                    </button>
                  )}
                </div>
              )}
              <div className="canvas-inspector-bottom">
                <button
                  className="canvas-delete-button"
                  onClick={deleteSelection}
                >
                  <Trash2 size={14} />
                  移除选中元素
                </button>
                <span>素材仍保留在资产库</span>
              </div>
            </>
          ) : selectedEdge ? (
            <div className="canvas-inspector-section">
              <p className="canvas-section-caption">拖动连线两端的圆点重接，或在下方选择节点。</p>
              {(["source","target"] as const).map(endpoint=><label className="canvas-field" key={endpoint}>{endpoint==="source"?"连接来源":"连接目标"}<StudioSelect aria-label={endpoint==="source"?"连接来源":"连接目标"} disabled={edgeLocked(selectedEdge,nodes)} value={selectedEdge[endpoint]} onChange={event=>reconnectCanvasEdge(selectedEdge,{source:selectedEdge.source,target:selectedEdge.target,sourceHandle:selectedEdge.sourceHandle||"out",targetHandle:selectedEdge.targetHandle||"in",[endpoint]:event.target.value})}>{nodes.filter(node=>!node.data.production_settings && canConnectCanvasNodes(endpoint==="source"?node:nodes.find(item=>item.id===selectedEdge.source),endpoint==="target"?node:nodes.find(item=>item.id===selectedEdge.target),edges,nodes,selectedEdge)).map(node=><option key={node.id} value={node.id}>{node.data.title||node.data.subject?.name||node.type||node.id}</option>)}</StudioSelect></label>)}
              <label className="canvas-field">连线用途<StudioSelect aria-label="连线用途" disabled={edgeLocked(selectedEdge,nodes) || edgeRole(selectedEdge) === cameraMotionRole} value={edgeRole(selectedEdge)} onChange={event=>changeEdgeRole(selectedEdge.id,event.target.value)}><option value="pending" disabled>用途待确认</option><option value={cameraMotionRole} disabled>运镜</option><option value="relation">故事关系</option><option value="reference">图片参考</option></StudioSelect></label>
              <label className="canvas-field">
                连线文字
                <input
                  disabled={edgeLocked(selectedEdge,nodes)}
                  value={String(selectedEdge.label || "")}
                  placeholder="填写关系说明"
                  onFocus={remember}
                  onChange={(event) => {
                    replace(
                      nodesRef.current,
                      edgesRef.current.map((edge) =>
                        edge.id === selectedEdge.id
                          ? { ...edge, label: event.target.value }
                          : edge,
                      ),
                    );
                    changed();
                  }}
                />
              </label>
              <button
                className="canvas-delete-button"
                onClick={deleteSelection}
              >
                <Trash2 size={14} />
                删除连线
              </button>
            </div>
          ) : (
            <>
              <div className="canvas-inspector-section">
                <span className="canvas-section-caption">项目设置</span>
                <div className="canvas-project-info">
                  <span>画幅</span>
                  <strong>{project.aspect_ratio || "16:9"}</strong>
                </div>
                <div className="canvas-project-info">
                  <span>元素</span>
                  <strong>{workbenchNodes.length}</strong>
                </div>
              </div>
              <div className="canvas-inspector-empty">
                <MousePointer2 size={24} strokeWidth={1.2} />
                <p>选择元素以查看和编辑属性</p>
              </div>
              <div className="canvas-shortcuts">
                <span>快捷操作</span>
                <div>
                  <span>文字</span>
                  <kbd>T</kbd>
                </div>
                <div>
                  <span>创建分组</span>
                  <kbd>Ctrl G</kbd>
                </div>
                <div>
                  <span>撤销</span>
                  <kbd>Ctrl Z</kbd>
                </div>
                <div>
                  <span>多选</span>
                  <kbd>Shift</kbd>
                </div>
              </div>
            </>
          )}
          </div>
        </aside>
      </div>
      {saveState === "conflict" && (
        <div className="canvas-conflict-banner">
          <AlertCircle size={18} />
          <span>服务端已有新版本，当前修改已保存在本机草稿。</span>
          <button onClick={exportDraft}>下载草稿</button>
          <button onClick={reloadAfterConflict}>备份草稿并加载最新</button>
        </div>
      )}
      {recoverableDraft && saveState === "saved" && (
        <div className="canvas-conflict-banner canvas-recovery-banner">
          <FolderOpen size={17} />
          <span>发现未完成草稿或冲突备份，可以预览并恢复。</span>
          <button onClick={()=>setShowDrafts(true)}>查看恢复草稿</button>
          <button onClick={() => setRecoverableDraft(null)}>暂不恢复</button>
        </div>
      )}
      {notice && (
        <div className="canvas-notice">
          <AlertCircle size={16} />
          <span>{notice}</span>
          <button title="关闭提示" onClick={() => setNotice("")}>
            <X size={14} />
          </button>
        </div>
      )}
      {uploadProgress !== null && (
        <div className="canvas-upload-progress">
          <Loader2 size={17} className="spin" />
          <span>导入素材 {uploadProgress}%</span>
          <progress value={uploadProgress} max={100} />
        </div>
      )}
      {failedUploads.length > 0 && uploadProgress === null && (
        <div className="canvas-upload-progress">
          <AlertCircle size={17} />
          <span>{failedUploads.length} 个素材导入失败</span>
          <button
            className="canvas-small-button"
            onClick={async () => {
              const failures = failedUploads;
              setFailedUploads([]);
              for (const failed of failures)
                await importFiles([failed.file], failed.position);
            }}
          >
            重试
          </button>
          <button
            className="canvas-icon-button"
            title="关闭失败提示"
            onClick={() => setFailedUploads([])}
          >
            <X size={14} />
          </button>
        </div>
      )}
      {removeAsset && (
        <Confirm
          title="从项目移除素材"
          description={`将从本项目移除「${removeAsset.name}」及画布中的相关卡片，之后可以从全局资产库再次添加。`}
          onClose={() => {
            if (!removingAsset) setRemoveAsset(null);
          }}
          onConfirm={() => void removeProjectAsset()}
          busy={removingAsset}
        />
      )}
      {canvasPick && <div className="canvas-pick-banner" role="status">点击画布中的{canvasPick.kind==="image"?"图片或主体":"音频或人物音色"} · Esc 取消 <button onClick={()=>{setCanvasPick(null);setPickOptions([]);}}>取消选择</button>{pickOptions.length>0 && <div className="canvas-pick-options">{pickOptions.map(item=><button key={item.version_id} onClick={()=>{canvasPick.onChoose(item);setCanvasPick(null);setPickOptions([]);}}>{item.kind==="image" && <img src={mediaUrl(item.version_id)} />}{item.title}</button>)}</div>}</div>}
      {cameraPicker && <CameraMotionPicker onChoose={addCameraMotion} onClose={() => setCameraPicker(null)} />}
      {connectionDrop && <CanvasContextMenu position={connectionDrop} onClose={()=>setConnectionDrop(null)} items={connectionDropSource?.type === cameraMotionRole ? [
        {id:"video",label:"新建并连接视频创作",onSelect:()=>addVideoGeneration(flow.screenToFlowPosition(connectionDrop),connectionDrop.source)},
      ] : [
        ...(connectionDropSource?.type === "media" && connectionDropSource.data.kind === "video" && (connectionDropSource.data.asset_version_id || connectionDropSource.data.generation)
          ? videoEnhanceTools.map(({ workflowId, Icon }) => ({
            id: workflowId,
            label: `新建并连接${videoEnhanceLabels[workflowId]}`,
            icon: <Icon />,
            onSelect: () => addVideoEnhance(workflowId, flow.screenToFlowPosition(connectionDrop), connectionDrop.source),
          })) : []),
        {id:"image",label:"新建图片创作卡",disabled:!connectionDropSource?.data.asset_version_id,onSelect:()=>createFromConnection("media")},
        {id:"text",label:"新建文字关系卡",onSelect:()=>createFromConnection("text")},
      ]} />}
        {edgeMenu && edges.some(edge=>edge.id===edgeMenu.id) && <CanvasContextMenu position={edgeMenu} onClose={()=>setEdgeMenu(null)} items={[
        {id:"reference",label:"作为素材参考",disabled:edges.some(edge=>edge.id===edgeMenu.id && (edgeRole(edge)===cameraMotionRole || edgeLocked(edge,nodes))),onSelect:()=>changeEdgeRole(edgeMenu.id,"reference")},
        {id:"relation",label:"作为故事关系",disabled:edges.some(edge=>edge.id===edgeMenu.id && (edgeRole(edge)===cameraMotionRole || edgeLocked(edge,nodes))),onSelect:()=>changeEdgeRole(edgeMenu.id,"relation")},
        {id:"delete",label:"删除连线",disabled:edgeLocked(edges.find(edge=>edge.id===edgeMenu.id)!,nodes),onSelect:()=>edit(nodesRef.current,edgesRef.current.filter(edge=>edge.id!==edgeMenu.id))},
      ]} />}
      {contextMenu && (
        <CanvasContextMenu
          position={contextMenu}
          items={menuItems}
          onClose={closeContextMenu}
        />
      )}
      {mediaPreview && activePreviewNode && (activePreviewNode.data.kind === "video" || activePreviewNode.data.kind === "audio" ? (
        <VideoViewer key={mediaPreview.versionId} kind={activePreviewNode.data.kind} versionId={mediaPreview.versionId}
          versions={previewVersions} onClose={() => setMediaPreview(null)} returnTo={() => previewTrigger.current} />
      ) : (
        <ImageViewer key={mediaPreview.versionId} versionId={mediaPreview.versionId} versions={previewVersions}
          onClose={() => setMediaPreview(null)} returnTo={() => previewTrigger.current} review={{
            adopted: activePreviewNode.data.asset_version_id,
            history: previewHistory,
            locked: activePreviewNode.data.locked,
            onAdopt: id => adoptVersion(activePreviewNode.id, id),
            onContinue: id => {
              if (activePreviewNode.data.locked) return;
              remember();
              updateData(activePreviewNode.id, {
                generation: { ...defaultGenerationDraft(true), ...activePreviewNode.data.generation, mode: "edit", workflow_id: undefined, edit_base_version_id: id },
              });
              replace(nodesRef.current.map(node => ({ ...node, selected: node.id === activePreviewNode.id })),
                edgesRef.current.map(edge => ({ ...edge, selected: false })));
              setEditorOpen({ id: activePreviewNode.id, value: true });
              setMediaPreview(null);
            },
            onDiscard: id => {
              if (activePreviewNode.data.locked) return;
              const remaining = previewHistory.filter(item => item.version_id !== id);
              remember();
              updateData(activePreviewNode.id, { image_history: remaining });
              if (id === mediaPreview.versionId) {
                const next = activePreviewNode.data.asset_version_id || remaining[0]?.version_id;
                setMediaPreview(next ? { ...mediaPreview, versionId: next } : null);
              }
            },
          }} />
      ))}
      {showDrafts && <DraftRecovery projectId={project.id} draftPrefix={draftPrefix} onClose={()=>setShowDrafts(false)} onRestore={restoreDraft}/>}
      {view === "script" && <ScreenplayWorkspace projectId={project.id} page onClose={onCloseView}/>}
      {showShare && <SharePanel project={project} onFlush={flushCanvas} getViewport={()=>flow.getViewport()} onClose={()=>setShowShare(false)} onNotice={setNotice}/>}
      {showProduction && <ProductionPanel projectId={project.id} onClose={()=>setShowProduction(false)} onChanged={()=>{void loadCanvas(false);void reloadAssets();onAssetsChange();}} onLocate={(id:string)=>{setShowProduction(false);locateNode(id);}}/>}
      {showCanvasRun && <CanvasRunPanel projectId={project.id} selectedNodeIds={selected.map(node=>node.id)} onClose={()=>setShowCanvasRun(false)} onChanged={()=>{void loadCanvas(false);void reloadAssets();onAssetsChange();}} onLocate={(id:string)=>{setShowCanvasRun(false);locateNode(id);}}/>}
      {view === "timeline" && <TimelineEditor projectId={project.id} page onClose={onCloseView} onChanged={()=>{void loadCanvas(false);void reloadAssets();onAssetsChange();}}/>}
      {showLipSync && <LipSyncPanel projectId={project.id} initialVideoNodeId={lipSyncNodeId} onClose={()=>setShowLipSync(false)} onChanged={()=>{void loadCanvas(false);void reloadAssets();onAssetsChange();}}/>}
      {subjectDraft && (
        <SaveSubjectDialog
          snapshot={subjectDraft}
          projectId={project.id}
          canvasMedia={getCanvasMedia()}
          onClose={() => setSubjectDraft(null)}
          onSaved={(subject) => {
            setSubjectDraft(null);
            setSubjectRefresh((value) => value + 1);
            setShowLibrary(true);
            setAssetScope("subjects");
            setNotice(`已保存到主体库：${subject.name}`);
            onAssetsChange();
          }}
        />
      )}
      {saveSelection && (
        <SaveToCanvasDialog
          sourceProjectId={project.id}
          snapshot={saveSelection}
          onClose={() => setSaveSelection(null)}
          onSaved={(target) => {
            setSaveSelection(null);
            setNotice(`已保存到画布：${target.name}`);
          }}
        />
      )}
      <input
        ref={fileInput}
        type="file"
        multiple
        accept="image/*,video/*,audio/*"
        hidden
        onChange={(event) => {
          void importFiles(
            Array.from(event.target.files || []),
            importPosition.current,
          );
          importPosition.current = undefined;
          event.target.value = "";
        }}
      />
    </div>
  );
}
