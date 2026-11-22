// Studio interaction layer: subtle hairline light tracking without rubber-band or bouncy tilt.
// Everything is rAF-batched and honours reduced motion.
import { motionReduced } from "../design/appearance";

const GLOW = "[data-glow], .ui-button, .button, .btn, .chip, .card, .reel, .tool-btn, .gr-take, .settings-card, .workflow-card, .asset-card, .cmdk-item";

let installed = false;

export function installFx() {
  if (installed || typeof window === "undefined") return () => undefined;
  installed = true;
  const root = document.documentElement;
  let frame = 0;
  let last: PointerEvent | null = null;

  const paint = () => {
    frame = 0;
    const event = last;
    if (!event) return;
    root.style.setProperty("--cx", (event.clientX / window.innerWidth).toFixed(4));
    root.style.setProperty("--cy", (event.clientY / window.innerHeight).toFixed(4));
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    const glow = target.closest<HTMLElement>(GLOW);
    if (glow) {
      const box = glow.getBoundingClientRect();
      glow.style.setProperty("--px", `${(event.clientX - box.left).toFixed(1)}px`);
      glow.style.setProperty("--py", `${(event.clientY - box.top).toFixed(1)}px`);
    }
  };

  const move = (event: PointerEvent) => {
    if (event.pointerType === "touch") return;
    if (event.target instanceof Element && event.target.closest(".react-flow")) {
      last = null;
      return;
    }
    last = event;
    if (!frame) frame = requestAnimationFrame(paint);
  };

  document.addEventListener("pointermove", move, { passive: true });
  return () => {
    installed = false;
    cancelAnimationFrame(frame);
    document.removeEventListener("pointermove", move);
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
