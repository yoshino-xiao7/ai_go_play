import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  AlertCircle, ArchiveRestore, ArrowDownToLine, ArrowLeft, BookOpen, Check, Cloud, CircuitBoard, ExternalLink, FolderKanban, GitBranch,
  Images, Info, LoaderCircle, LogOut, MoreHorizontal, PanelLeft, PanelLeftClose, RefreshCw, Search, Settings2, Share2, Sparkles, Spline,
  User, UsersRound, X, Film,
} from "lucide-react";
import Ambience from "./Ambience";
import BootIris from "./BootIris";
import CommandPalette, { useCommandPaletteHotkey } from "./CommandPalette";
import { installFx, withViewTransition } from "./fx";
import { api, uploadAsset } from "../api";
import type { Project, SetuUser, ShareStatus } from "../types";
import { EmptyState, Loading, Modal } from "../ui";
import ExitApplication from "../ExitApplication";
import { AssetInspector, Library, Projects, StorageSettings, Trash } from "../Pages";
import EnginePill from "./EnginePill";
import Tray from "./Tray";
import { flushOpenCanvas, forgetProject, lastProject, rememberProject, sendCanvasCommand } from "./canvasBridge";
import { useLayer } from "./layers";
import { ShellSlotsContext } from "./slots";

const Canvas = lazy(() => import("../Canvas"));
const ComfyPanel = lazy(() => import("../ComfyPanel"));
const Workflows = lazy(() => import("../Workflows"));
const About = lazy(() => import("../About"));

type Notify = (message: string, error?: boolean) => void;
type UploadItem = { id: string; file: File; progress: number; status: "uploading" | "done" | "failed"; error?: string };
export type CanvasView = "canvas" | "guide" | "script" | "subjects" | "timeline";

const readRoute = () => location.hash.slice(1) || "/projects";

function useRoute() {
  const [route, setRoute] = useState(readRoute);
  useEffect(() => {
    let previous = readRoute();
    const change = () => {
      const next = readRoute();
      const animate = !previous.startsWith("/canvas/") && !next.startsWith("/canvas/");
      previous = next;
      withViewTransition(() => {
        if (readRoute() === next) flushSync(() => setRoute(next));
      }, animate);
    };
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);
  return route;
}
const go = (target: string) => { window.location.hash = target; };

const sectionTitles: Record<string, string> = {
  projects: "项目", assets: "素材库", workflows: "工作流", settings: "设置", trash: "回收站", about: "关于",
  canvas: "画布", guide: "新手引导", script: "剧本", subjects: "主体设定", timeline: "时间线",
};

/** The studio shell: dual-mode sidebar, top bar, view stage and docked status tray. */
export default function Studio() {
  const route = useRoute();
  const [refresh, setRefresh] = useState(0);
  const [connected, setConnected] = useState(false);
  const [toast, setToast] = useState<{ text: string; error: boolean; key: number } | null>(null);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [project, setProject] = useState<Project | null>(null);
  const [projectError, setProjectError] = useState("");
  const [uploads, setUploads] = useState<UploadItem[]>([]);
  const [comfyOpen, setComfyOpen] = useState(false);
  const [trayOpen, setTrayOpen] = useState(false);
  const [activeJobs, setActiveJobs] = useState(0);
  const [moreOpen, setMoreOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [sidebarExpanded, setSidebarExpanded] = useState(() => {
    try { return localStorage.getItem("manju:shell:sidebar-expanded") === "true"; }
    catch { return false; }
  });
  const moreRef = useRef<HTMLDivElement>(null);
  const openPalette = useCallback(() => setPaletteOpen(true), []);
  useCommandPaletteHotkey(openPalette);
  useEffect(() => installFx(), []);

  const toggleSidebar = useCallback(() => {
    setSidebarExpanded(prev => {
      const next = !prev;
      try { localStorage.setItem("manju:shell:sidebar-expanded", String(next)); } catch { /* ignore */ }
      return next;
    });
  }, []);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === "b" || e.key === "B")) {
        const target = e.target as HTMLElement;
        if (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable) return;
        e.preventDefault();
        toggleSidebar();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [toggleSidebar]);

  // Portal hosts in the top bar: always mounted at the same place (see shell/slots.ts).
  const [projectSlot, setProjectSlot] = useState<HTMLElement | null>(null);
  const [statusSlot, setStatusSlot] = useState<HTMLElement | null>(null);
  const slots = useMemo(() => ({ project: projectSlot, status: statusSlot }), [projectSlot, statusSlot]);
  const notify = useCallback<Notify>((text, error = false) => setToast({ text, error, key: Date.now() }), []);
  const changed = useCallback(() => setRefresh(value => value + 1), []);
  const openComfy = useCallback(() => setComfyOpen(true), []);
  const closeComfy = useCallback(() => setComfyOpen(false), []);

  const parts = route.split("/");
  const projectId = parts[1] === "canvas" ? decodeURIComponent(parts[2] || "") || null : null;
  const canvasView = (projectId ? (["guide", "script", "subjects", "timeline"].includes(parts[3]) ? parts[3] : "canvas") : null) as CanvasView | null;
  const section = projectId ? canvasView! : parts[1] || "projects";
  const remembered = projectId || lastProject();

  // ---------------------------------------------------------------- account (亦可) binding
  const [shareStatus, setShareStatus] = useState<ShareStatus | null>(null);
  const [shareBusy, setShareBusy] = useState(false);
  const [connectingYike, setConnectingYike] = useState<{ requestId: string; url: string } | null>(null);
  const refreshShareStatus = useCallback(async () => {
    try { setShareStatus(await api<ShareStatus>("/api/share/status")); } catch { /* optional account */ }
  }, []);
  useEffect(() => {
    void refreshShareStatus();
    const update = () => void refreshShareStatus();
    window.addEventListener("focus", update);
    window.addEventListener("manju:reconnected", update);
    return () => { window.removeEventListener("focus", update); window.removeEventListener("manju:reconnected", update); };
  }, [refreshShareStatus]);
  useEffect(() => {
    if (!connectingYike) return;
    let cancelled = false;
    const tick = async () => {
      try {
        const result = await api<{ state: "pending" | "approved" | "failed" | "expired"; user?: SetuUser | null; error?: string | null }>(`/api/share/connect/${connectingYike.requestId}`);
        if (cancelled) return;
        if (result.state === "approved") { setConnectingYike(null); await refreshShareStatus(); notify("已成功连接亦可账号！"); }
        else if (result.state !== "pending") { setConnectingYike(null); notify(result.error || "授权已超时，请重新发起连接。", true); }
      } catch (error) {
        if (!cancelled) { setConnectingYike(null); notify(error instanceof Error ? error.message : String(error), true); }
      }
    };
    void tick();
    const timer = window.setInterval(() => void tick(), 2000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [connectingYike, notify, refreshShareStatus]);
  const connectYike = async () => {
    setShareBusy(true);
    try {
      const result = await api<{ request_id: string; authorize_url: string }>("/api/share/connect", { method: "POST" });
      setConnectingYike({ requestId: result.request_id, url: result.authorize_url });
      window.open(result.authorize_url, "_blank");
    } catch (error) { notify(error instanceof Error ? error.message : String(error), true); }
    finally { setShareBusy(false); }
  };
  const disconnectYike = async () => {
    setShareBusy(true);
    try { await api("/api/share/disconnect", { method: "POST" }); await refreshShareStatus(); setMoreOpen(false); notify("已解除亦可账号绑定"); }
    catch (error) { notify(error instanceof Error ? error.message : String(error), true); }
    finally { setShareBusy(false); }
  };

  // ---------------------------------------------------------------- service events
  useEffect(() => {
    if (!toast) return;
    const timeout = setTimeout(() => setToast(null), toast.error ? 8500 : 3500);
    return () => clearTimeout(timeout);
  }, [toast]);
  useEffect(() => {
    const source = new EventSource("/api/events");
    source.onopen = () => { setConnected(true); changed(); window.dispatchEvent(new CustomEvent("manju:reconnected")); };
    source.onerror = () => setConnected(false);
    source.onmessage = event => {
      try {
        const payload = JSON.parse(event.data);
        window.dispatchEvent(new CustomEvent("manju:event", { detail: payload }));
        if (payload.type !== "generation.updated") changed();
      } catch { /* keepalive frames */ }
    };
    return () => source.close();
  }, [changed]);
  useEffect(() => {
    if (!projectId) { setProject(null); return; }
    let active = true;
    setProjectError("");
    api<Project>(`/api/projects/${projectId}`)
      .then(value => { if (active) { setProject(value); rememberProject(value.id); } })
      .catch(error => { if (active) { setProjectError(error.message); forgetProject(projectId); } });
    return () => { active = false; };
  }, [projectId]);
  useLayer(moreOpen, () => setMoreOpen(false), { ref: moreRef, outside: true });

  // ---------------------------------------------------------------- uploads (素材库)
  const uploadOne = async (item: UploadItem) => {
    setUploads(current => current.map(value => value.id === item.id ? { ...value, status: "uploading", error: undefined, progress: 0 } : value));
    try {
      await uploadAsset(item.file, { onProgress: progress => setUploads(current => current.map(value => value.id === item.id ? { ...value, progress } : value)) });
      setUploads(current => current.map(value => value.id === item.id ? { ...value, status: "done", progress: 100 } : value));
      changed();
    } catch (error) {
      setUploads(current => current.map(value => value.id === item.id ? { ...value, status: "failed", error: (error as Error).message } : value));
    }
  };
  const uploadFiles = async (files: FileList | File[]) => {
    const incoming: UploadItem[] = Array.from(files).map(file => ({ id: crypto.randomUUID(), file, progress: 0, status: "uploading" }));
    setUploads(current => [...current, ...incoming]);
    for (const item of incoming) await uploadOne(item);
  };

  /** Leaving the canvas through the rail saves first; a failed save keeps the user where they are. */
  const navigate = async (target: string) => {
    if (projectId && !target.startsWith(`/canvas/${projectId}`)) {
      try { await flushOpenCanvas(); } catch (error) { notify(error instanceof Error ? error.message : String(error), true); return; }
    }
    go(target);
  };
  const projectRoute = (view = "") => remembered ? `/canvas/${encodeURIComponent(remembered)}${view ? "/" + view : ""}` : "/projects";
  const railItems: { id: string; label: string; icon: React.ReactNode; to: string; needsProject?: boolean }[] = [
    { id: "canvas", label: "画布", icon: <Spline size={18} />, to: projectRoute(), needsProject: true },
    { id: "script", label: "剧本", icon: <BookOpen size={18} />, to: projectRoute("script"), needsProject: true },
    { id: "subjects", label: "主体", icon: <UsersRound size={18} />, to: projectRoute("subjects"), needsProject: true },
    { id: "timeline", label: "时间线", icon: <Film size={18} />, to: projectRoute("timeline"), needsProject: true },
  ];
  const railTools = [
    { id: "assets", label: "素材库", icon: <Images size={18} />, to: "/assets" },
    { id: "workflows", label: "工作流", icon: <GitBranch size={18} />, to: "/workflows" },
  ];
  const isActive = (id: string) => id === "canvas" ? section === "canvas" || section === "guide" : section === id;

  const newProject = () => {
    try { sessionStorage.setItem("manju:intent", "new-project"); } catch { /* optional */ }
    if (section === "projects") window.dispatchEvent(new CustomEvent("manju:new-project"));
    else void navigate("/projects");
  };

  const view = projectId ? (
    projectError ? (
      <div className="page"><EmptyState icon={<AlertCircle />} title="无法打开项目" description={projectError}
        action={<button className="button secondary" onClick={() => go("/projects")}>返回项目</button>} /></div>
    ) : project?.id === projectId ? (
      <Suspense fallback={<Loading canvas />}>
        <Canvas key={projectId} project={project} view={canvasView!} onBack={() => go("/projects")} onProjectChange={setProject}
          onPreview={setPreviewId} assetsRefresh={refresh} onAssetsChange={changed} onOpenComfy={openComfy}
          onOpenTasks={() => setTrayOpen(true)} onCloseView={() => go(`/canvas/${encodeURIComponent(project.id)}`)} />
      </Suspense>
    ) : <Loading canvas />
  ) : section === "assets" ? <Library refresh={refresh} onChanged={changed} onPreview={setPreviewId} notify={notify} uploadFiles={uploadFiles} />
    : section === "workflows" ? <Suspense fallback={<Loading />}><Workflows refresh={refresh} onChanged={changed} onOpenComfy={openComfy} /></Suspense>
    : section === "about" ? <Suspense fallback={<Loading />}><About notify={notify} /></Suspense>
    : section === "settings" ? <StorageSettings refresh={refresh} onChanged={changed} notify={notify} />
    : section === "trash" ? <Trash refresh={refresh} onChanged={changed} notify={notify} />
    : <Projects refresh={refresh} onChanged={changed} notify={notify} shareSite={shareStatus?.siteBase} />;

  return (
    <div
      className="studio"
      data-section={section}
      data-tray={trayOpen ? "open" : "closed"}
      data-mode={projectId ? "canvas" : "page"}
      data-sidebar={sidebarExpanded ? "expanded" : "collapsed"}
      style={{ "--sidebar-w": sidebarExpanded ? "240px" : "56px" } as React.CSSProperties}
    >
      <Ambience calm={!!projectId} />
      <BootIris />

      <aside className={`studio-sidebar ${sidebarExpanded ? "is-expanded" : "is-collapsed"}`} aria-label="工作台主导航">
        <div className="sidebar-header">
          <a className="sidebar-logo" href="#/projects" title="ai-go-play 首页">
            <svg viewBox="0 0 40 40" aria-hidden="true">
              <circle cx="20" cy="20" r="17" fill="none" stroke="currentColor" strokeWidth="2.2" />
              <circle cx="20" cy="20" r="6" fill="currentColor" />
            </svg>
            {sidebarExpanded && <span>ai_go_play</span>}
          </a>
          <button
            className="sidebar-toggle-btn"
            onClick={toggleSidebar}
            title={sidebarExpanded ? "收起侧栏 (Ctrl+B)" : "展开侧栏 (Ctrl+B)"}
            aria-label={sidebarExpanded ? "收起侧栏" : "展开侧栏"}
          >
            {sidebarExpanded ? <PanelLeftClose size={15} /> : <PanelLeft size={15} />}
          </button>
        </div>

        <div className="sidebar-body">
          {projectId && project && sidebarExpanded && (
            <div className="sidebar-project-header">
              <button className="sidebar-project-back" onClick={() => void navigate("/projects")} title="返回项目列表">
                <ArrowLeft size={12} />
                <span>返回项目列表</span>
              </button>
              <span className="sidebar-project-name" title={project.name}>{project.name || "未命名项目"}</span>
            </div>
          )}

          {projectId && (
            <div className="sidebar-group">
              {sidebarExpanded && <span className="sidebar-group-title">创作视图</span>}
              {railItems.map(item => (
                <button
                  key={item.id}
                  className={`sidebar-item ${isActive(item.id) ? "is-active" : ""}`}
                  aria-current={isActive(item.id) ? "page" : undefined}
                  onClick={() => void navigate(item.to)}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              ))}
            </div>
          )}

          {projectId && <div className="sidebar-divider" />}

          <div className="sidebar-group">
            {sidebarExpanded && <span className="sidebar-group-title">工作空间</span>}
            <button
              className={`sidebar-item ${isActive("projects") ? "is-active" : ""}`}
              aria-current={isActive("projects") ? "page" : undefined}
              onClick={() => void navigate("/projects")}
            >
              <FolderKanban size={18} />
              <span>所有项目</span>
            </button>
            {railTools.map(item => (
              <button
                key={item.id}
                className={`sidebar-item ${isActive(item.id) ? "is-active" : ""}`}
                aria-current={isActive(item.id) ? "page" : undefined}
                onClick={() => void navigate(item.to)}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}
            <button
              className={`sidebar-item ${comfyOpen ? "is-active" : ""}`}
              onClick={openComfy}
              aria-expanded={comfyOpen}
            >
              <CircuitBoard size={18} />
              <span>ComfyUI 引擎</span>
            </button>
          </div>
        </div>

        <div className="sidebar-footer">
          <button
            className={`sidebar-item ${isActive("settings") ? "is-active" : ""}`}
            onClick={() => void navigate("/settings")}
          >
            <Settings2 size={18} />
            <span>系统设置</span>
          </button>
          <div className="sidebar-more" ref={moreRef}>
            <button
              className={`sidebar-item ${moreOpen ? "is-active" : ""}`}
              onClick={() => setMoreOpen(v => !v)}
              aria-expanded={moreOpen}
            >
              <MoreHorizontal size={18} />
              <span>更多选项</span>
            </button>
            {moreOpen && (
              <div className="sidebar-more-popover" role="menu">
                {shareStatus?.connected && shareStatus.user ? (
                  <div className="dock-account">
                    <span className="dock-avatar">{shareStatus.user.avatarUrl ? <img src={shareStatus.user.avatarUrl} alt="" /> : (shareStatus.user.nickname || "YK").slice(0, 1).toUpperCase()}</span>
                    <span><b>{shareStatus.user.nickname || "亦可用户"}</b><small>亦可账号 · UID {shareStatus.user.id}</small></span>
                  </div>
                ) : (
                  <button role="menuitem" onClick={() => void connectYike()} disabled={shareBusy}><Cloud size={15} />绑定亦可账号<small>一键分享画布</small></button>
                )}
                {shareStatus?.connected && <>
                  <button role="menuitem" onClick={() => { window.open(`${shareStatus.siteBase}/canvas`, "_blank"); setMoreOpen(false); }}><Sparkles size={15} />亦可画布广场<ExternalLink size={12} /></button>
                  <button role="menuitem" onClick={() => { window.open(`${shareStatus.siteBase}/app/profile`, "_blank"); setMoreOpen(false); }}><User size={15} />个人中心 · 我的分享<ExternalLink size={12} /></button>
                  <button role="menuitem" className="is-danger" disabled={shareBusy} onClick={() => void disconnectYike()}><LogOut size={15} />解除绑定</button>
                </>}
                <span className="sidebar-more-div" />
                <a role="menuitem" href="#/setup" onClick={() => setMoreOpen(false)}><ArrowDownToLine size={15} />安装向导</a>
                <button role="menuitem" onClick={() => { setMoreOpen(false); void navigate("/trash"); }}><ArchiveRestore size={15} />回收站</button>
                <button role="menuitem" onClick={() => { setMoreOpen(false); void navigate("/about"); }}><Info size={15} />关于</button>
                <span className="sidebar-more-div" />
                <ExitApplication className="dock-popover-exit" beforeExit={flushOpenCanvas} />
              </div>
            )}
          </div>
          <span className={`sidebar-status-pill ${connected ? "is-online" : ""}`} title={connected ? "本机服务已连接" : "正在连接本机服务"}>
            <i />
            <span>{connected ? "本机已连接" : "正在连接"}</span>
          </span>
        </div>
      </aside>

      <header className="topbar">
        <div className="crumb">
          <span className="crumb-brand">{projectId && project ? project.name : "ai_go_play"}</span>
          <span ref={setProjectSlot} className="crumb-slot" hidden={!projectId} />
          <span className="crumb-sep">/</span>
          <span className="crumb-view" key={section}>{sectionTitles[section] || "工作台"}</span>
        </div>
        <div ref={setStatusSlot} className="top-status" />
        <div className="top-right">
          <button className="cmdk-trigger" onClick={openPalette} aria-label="打开命令面板" title="搜索项目、视图或命令">
            <Search size={14} /><span>搜索或执行…</span><kbd>Ctrl K</kbd>
          </button>
          <EnginePill onOpen={openComfy} />
          <button className={`top-tray ${activeJobs ? "is-live" : ""}`} onClick={() => setTrayOpen(value => !value)} aria-expanded={trayOpen}>
            显影槽 <b className="count">{activeJobs}</b>
          </button>
          {projectId && project && (
            <button className="button primary top-share" onClick={() => sendCanvasCommand("share")}><Share2 size={14} />导出 / 分享</button>
          )}
        </div>
      </header>

      <main className={`stage ${projectId ? "is-canvas" : "is-page"}`}>
        <ShellSlotsContext.Provider value={slots}>
          <div className="stage-view" key={projectId ? `canvas:${projectId}` : section}>{view}</div>
        </ShellSlotsContext.Provider>
      </main>

      <Tray open={trayOpen} onToggle={setTrayOpen} currentProjectId={projectId} refresh={refresh} notify={notify} onActiveChange={setActiveJobs} />

      {paletteOpen && (
        <CommandPalette onClose={() => setPaletteOpen(false)} navigate={to => void navigate(to)} projectId={projectId}
          openComfy={openComfy} toggleTray={() => setTrayOpen(value => !value)} newProject={newProject} />
      )}
      {comfyOpen && <Suspense fallback={<Modal title="ComfyUI 本地服务" onClose={closeComfy}><Loading /></Modal>}><ComfyPanel onClose={closeComfy} /></Suspense>}
      {previewId && <AssetInspector versionId={previewId} onClose={() => setPreviewId(null)} notify={notify} onChanged={changed} />}
      {toast && (
        <div key={toast.key} className={`toast ${toast.error ? "error" : ""}`} role="status" style={{ "--life": toast.error ? "8.5s" : "3.5s" } as React.CSSProperties}>
          <span className="toast-icon">{toast.error ? <AlertCircle size={15} /> : <Check size={15} />}</span>
          <span>{toast.text}</span>
          <button className="icon-button" onClick={() => setToast(null)} aria-label="关闭消息"><X size={14} /></button>
        </div>
      )}
      {uploads.length > 0 && (
        <aside className="upload-panel" aria-label="导入素材">
          <header>
            <span>导入素材 <small>{uploads.filter(item => item.status === "done").length}/{uploads.length}</small></span>
            <button className="icon-button" title="收起已完成" onClick={() => setUploads(current => current.filter(item => item.status === "uploading"))}><X size={15} /></button>
          </header>
          <div className="upload-list">
            {uploads.map(item => (
              <div className={`upload-item is-${item.status}`} key={item.id}>
                <span className="upload-icon">{item.status === "done" ? <Check size={15} /> : item.status === "failed" ? <AlertCircle size={15} /> : <LoaderCircle className="spin" size={15} />}</span>
                <div className="upload-info">
                  <span>{item.file.name}</span>
                  <small>{item.error || (item.status === "done" ? "已保存到本地素材库" : `${item.progress}%`)}</small>
                  {item.status === "uploading" && <progress value={item.progress} max={100} />}
                </div>
                {item.status === "failed" && <button className="icon-button" title="重试导入" onClick={() => void uploadOne(item)}><RefreshCw size={14} /></button>}
              </div>
            ))}
          </div>
        </aside>
      )}
      {connectingYike && (
        <Modal title="连接亦可账号" onClose={() => setConnectingYike(null)} className="yike-connect-modal">
          <div className="modal-body yike-connect">
            <span className="yike-connect-orb"><Cloud size={28} /><LoaderCircle size={18} className="spin" /></span>
            <h3>正在等待浏览器授权…</h3>
            <p>已在默认浏览器打开亦可授权页面。请登录并点击<strong>「授权连接」</strong>。</p>
          </div>
          <footer className="modal-footer">
            <button className="button secondary" onClick={() => window.open(connectingYike.url, "_blank")}><ExternalLink size={15} />重新打开授权页</button>
            <button className="button secondary" onClick={() => setConnectingYike(null)}>取消</button>
          </footer>
        </Modal>
      )}
    </div>
  );
}
