// Liquid Glass Specular Tracking layer:
// Reflects light across floating glass slabs, dock capsules, cards and buttons as the cursor moves.
import { motionReduced } from "../design/appearance";

const GLASS_ELEMENTS = "[data-glow], .dock, .dock-btn, .topbar, .tray, .canvas-node, .card-control-editor, .button, .btn, .chip, .cmdk-trigger, .engine-pill, .settings-card";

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

    // Viewport relative coordinates (0..1)
    root.style.setProperty("--cx", (event.clientX / window.innerWidth).toFixed(4));
    root.style.setProperty("--cy", (event.clientY / window.innerHeight).toFixed(4));

    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;

    // Specular highlight on active glass surface
    const glass = target.closest<HTMLElement>(GLASS_ELEMENTS);
    if (glass) {
      const box = glass.getBoundingClientRect();
      glass.style.setProperty("--px", `${(event.clientX - box.left).toFixed(1)}px`);
      glass.style.setProperty("--py", `${(event.clientY - box.top).toFixed(1)}px`);
    }
  };

  const move = (event: PointerEvent) => {
    if (event.pointerType === "touch") return;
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
