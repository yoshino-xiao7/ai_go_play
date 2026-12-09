import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useStoreApi, type Node } from "@xyflow/react";
import { nearbyCanvasPosters } from "./nearbyCanvasPosters";

const maxRequests = 6;
const Previews = createContext<ReadonlyMap<string, HTMLImageElement> | null>(null);

/** Keep nearby posters decoded while React Flow mounts only the visible cards. */
export function CanvasNearbyPreviews({ projectId, enabled, contentNodes, revisions, children }: {
  projectId: string; enabled: boolean; contentNodes: readonly Node[]; revisions: Record<string, number>; children: ReactNode;
}) {
  const store = useStoreApi();
  const images = useMemo(() => new Map<string, HTMLImageElement>(), [projectId]);
  const latestRevisions = useRef(revisions);
  latestRevisions.current = revisions;
  const refresh = useRef<(() => void) | undefined>(undefined);

  useEffect(() => {
    if (!enabled) return;
    let disposed = false;
    let wanted: string[] = [];
    let active = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let lastWindow = "";
    function loadNext() {
      for (const url of wanted) {
        if (disposed || active >= maxRequests) return;
        if (images.has(url)) continue;
        const image = new Image();
        image.fetchPriority = "low";
        images.set(url, image);
        active++;
        image.src = url;
        void image.decode().catch(() => {}).finally(() => {
          active--;
          loadNext();
        });
      }
    }
    function update() {
      timer = undefined;
      wanted = nearbyCanvasPosters(store.getState(), latestRevisions.current);
      const keep = new Set(wanted);
      for (const [url, image] of images) {
        if (keep.has(url)) continue;
        image.removeAttribute("src");
        images.delete(url);
      }
      loadNext();
    }
    function schedule() {
      if (timer === undefined) timer = setTimeout(update, 40);
    }
    function checkWindow() {
      const { transform: [x, y, zoom], width, height, nodeLookup } = store.getState();
      const key = [Math.floor(x / 256), Math.floor(y / 256), Math.round(Math.log2(zoom) * 4), width, height, nodeLookup.size].join("/");
      if (key === lastWindow) return;
      lastWindow = key;
      schedule();
    }
    checkWindow();
    refresh.current = schedule;
    const unsubscribe = store.subscribe(checkWindow);
    return () => {
      disposed = true;
      unsubscribe();
      clearTimeout(timer);
      refresh.current = undefined;
      for (const image of images.values()) image.removeAttribute("src");
      images.clear();
    };
  }, [enabled, images, store]);
  useEffect(() => refresh.current?.(), [contentNodes, revisions]);
  return <Previews.Provider value={enabled ? images : null}>{children}</Previews.Provider>;
}

export function CanvasPosterImage({ src, poster, alt, className, onError }: {
  src: string; poster: string; alt: string; className?: string; onError: () => void;
}) {
  const cached = useContext(Previews)?.get(poster);
  const warm = !!cached?.complete && cached.naturalWidth > 0;
  const [result, setResult] = useState<{ src: string; loaded: boolean }>();
  useEffect(() => setResult(previous => previous?.src === src ? previous : undefined), [src]);
  const settled = result?.src === src;
  const fallbackOnly = settled && !result.loaded;
  const showPoster = fallbackOnly || (warm && src !== poster && !settled);
  return <>
    {showPoster && <img key="poster" aria-hidden={fallbackOnly ? undefined : true} alt={fallbackOnly ? alt : ""}
      src={poster} decoding="sync" draggable={false} style={{ gridArea: "1 / 1" }} onError={fallbackOnly ? onError : undefined} />}
    {!fallbackOnly && <img key="asset" src={src} alt={alt} className={className} draggable={false}
      loading={warm ? "eager" : "lazy"} decoding={warm ? "sync" : "async"}
      style={showPoster ? { gridArea: "1 / 1", opacity: 0 } : undefined}
      onLoad={showPoster ? () => setResult({ src, loaded: true }) : undefined}
      onError={() => { if (showPoster) setResult({ src, loaded: false }); else onError(); }} />}
  </>;
}
