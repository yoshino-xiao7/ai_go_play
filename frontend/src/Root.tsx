import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "./api";
import type { SetupState } from "./setup/types";
import Onboarding from "./setup/Onboarding";
import { ErrorBoundary } from "./ui";

const loadStudio = () => import("./shell/Studio");
const App = lazy(loadStudio);

function StudioSplash({
  title,
  subtitle,
  error,
  onRetry,
  children,
}: {
  title: string;
  subtitle?: string;
  error?: string;
  onRetry?: () => void;
  children?: React.ReactNode;
}) {
  return (
    <main className="setup-loading setup-shell">
      <div className="studio-splash-card">
        <div className="studio-splash-mark" aria-hidden="true">
          <img src="/icon.svg" alt="" width="40" height="40" />
        </div>
        <small className="studio-splash-kicker">AI-GO-PLAY · LOCAL STUDIO</small>
        <h1>{title}</h1>
        {subtitle && !error && <p className="studio-splash-sub">{subtitle}</p>}
        {!error && !children && (
          <div className="studio-splash-bar" role="progressbar" aria-label={title}>
            <span />
          </div>
        )}
        {error && (
          <>
            <p className="studio-splash-error" role="alert">{error}</p>
            {onRetry && (
              <button className="btn setup-primary" onClick={onRetry}>
                重新连接
              </button>
            )}
          </>
        )}
        {children}
      </div>
    </main>
  );
}

export default function Root() {
  const [state, setState] = useState<SetupState | null>(null);
  const [error, setError] = useState("");
  const [retrying, setRetrying] = useState(false);
  const [legacy, setLegacy] = useState(false);
  const [route, setRoute] = useState(location.hash);
  const retries = useRef(0);
  const retryTimer = useRef<number | undefined>(undefined);

  const refresh = useCallback(async (manual = false) => {
    window.clearTimeout(retryTimer.current);
    if (manual) {
      retries.current = 0;
      setError("");
    }
    setLegacy(false);
    try {
      const next = await api<SetupState>("/api/setup");
      retries.current = 0;
      setRetrying(false);
      setError("");
      setState(next);
      setLegacy(false);
    } catch (e) {
      // An existing server may still be running the release before onboarding.
      // Do not strand its canvas (or restart its active generation jobs) when
      // an updated frontend is built into the same local source checkout.
      if (e instanceof ApiError && e.status === 404) {
        try {
          const health = await api<{ ok: boolean; version: string; root: string }>("/api/health");
          if (health.ok && health.version && health.root) {
            retries.current = 0;
            setRetrying(false);
            setError("");
            setLegacy(true);
            return;
          }
        } catch {
          // An unrelated server or unavailable API must not bypass setup.
        }
        setRetrying(false);
        setError("当前地址没有安装引导接口。请确认使用项目 start.cmd 启动的地址。");
        return;
      }
      // During cold boot handoff, the local server may still be finishing its socket bind.
      if (!manual && !(e instanceof ApiError) && retries.current < 5) {
        retries.current += 1;
        setRetrying(true);
        retryTimer.current = window.setTimeout(() => void refresh(false), 600);
        return;
      }
      setRetrying(false);
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    // Preload the main studio bundle in parallel with /api/setup so handoff is instantaneous.
    void loadStudio();
    void refresh(false);
    const changed = () => setRoute(location.hash);
    window.addEventListener("hashchange", changed);
    return () => {
      window.clearTimeout(retryTimer.current);
      window.removeEventListener("hashchange", changed);
    };
  }, [refresh]);

  if (!state && !legacy) {
    return (
      <StudioSplash
        title={error ? "暂时无法连接本机服务" : "正在进入创作空间"}
        subtitle={retrying ? "本机服务正在就绪，自动连接中…" : "连接本机资料库与工作台组件"}
        error={error}
        onRetry={() => void refresh(true)}
      />
    );
  }
  // An existing library can predate onboarding. Keep it accessible on upgrade
  // without fabricating consent; explicitly opening #/setup still runs the guide.
  if (
    state && ((!state.existing_library_installation && (!state.completed ||
    state.consent?.privacy !== state.policy_version)) ||
    route.startsWith("#/setup"))
  ) {
    return (
      <ErrorBoundary title="安装引导界面出现异常">
        <Onboarding
          initial={state}
          onComplete={(next, target) => {
            setState(next);
            location.hash = target;
            setRoute("#" + target);
          }}
        />
      </ErrorBoundary>
    );
  }
  if (legacy && route.startsWith("#/setup")) {
    return (
      <StudioSplash title="安装引导需要更新本机服务">
        <p className="studio-splash-sub">
          画布仍可正常使用。请等当前生成任务结束后，重新启动本机画布后端，再打开此页。重复双击 start.cmd 会继续复用现有服务。
        </p>
        <div className="studio-splash-actions">
          <a className="btn setup-primary" href="#/">返回工作台</a>
          <button className="btn setup-secondary" onClick={() => void refresh(true)}>重新检查</button>
        </div>
      </StudioSplash>
    );
  }
  return (
    <ErrorBoundary title="工作台发生未预期的界面异常">
      <Suspense
        fallback={
          <StudioSplash
            title="正在进入创作空间"
            subtitle="载入画布与工具栏"
          />
        }
      >
        <App />
      </Suspense>
    </ErrorBoundary>
  );
}
