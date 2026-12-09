// Lightweight pointer origin tracker for palette view transitions.
// Avoids per-frame pointermove layout reads (getBoundingClientRect) so canvas pan/zoom stays fluid.
import { motionReduced } from "../design/appearance";

let installed = false;

export function installFx() {
  if (installed || typeof window === "undefined") return () => undefined;
  installed = true;
  const root = document.documentElement;

  const rememberOrigin = (event: PointerEvent) => {
    if (!window.innerWidth || !window.innerHeight) return;
    root.style.setProperty("--cx", (event.clientX / window.innerWidth).toFixed(4));
    root.style.setProperty("--cy", (event.clientY / window.innerHeight).toFixed(4));
  };

  document.addEventListener("pointerdown", rememberOrigin, { passive: true });
  return () => {
    installed = false;
    document.removeEventListener("pointerdown", rememberOrigin);
  };
}

export function withViewTransition(action: () => void, animate = true) {
  type Transition = { ready: Promise<void>; finished: Promise<void>; updateCallbackDone: Promise<void> };
  const doc = document as Document & { startViewTransition?: (cb: () => void) => Transition };
  if (!animate || !doc.startViewTransition || motionReduced()) {
    action();
    return;
  }
  const transition = doc.startViewTransition(action);
  for (const done of [transition.ready, transition.finished, transition.updateCallbackDone]) {
    done.catch(() => undefined);
  }
}
