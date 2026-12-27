// Keep the SVG in place until the worker has rendered a frame. The page never
// creates a WebGL context or waits for shader compilation.
export interface EyeState {
  active: boolean;
  width: number;
  height: number;
  ratio: number;
  yaw: number;
  pitch: number;
}

function observe(canvas: HTMLCanvasElement) {
  const network = (navigator as { connection?: EventTarget & { saveData?: boolean } }).connection;
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  const state: EyeState = { active: false, width: 0, height: 0, ratio: 1, yaw: -0.18, pitch: 0.12 };
  let visible = false;
  let worker: Worker | undefined;
  let cancel: (() => void) | undefined;
  let ready = false;
  let pointerFrame = 0;
  const events = new AbortController();
  const options = { passive: true, signal: events.signal };

  const allowed = () => !document.hidden && visible && !network?.saveData && !calm.matches;
  const reveal = () => canvas.classList.toggle("ready", ready && !calm.matches && !network?.saveData);
  const resize = new ResizeObserver(([entry]) => {
    if (!entry) return;
    state.width = entry.contentRect.width;
    state.height = entry.contentRect.height;
    state.ratio = Math.min(devicePixelRatio, 1.5);
    worker?.postMessage(state);
  });
  const watch = new IntersectionObserver(([entry]) => {
    visible = !!entry?.isIntersecting;
    update();
  });

  function fallback() {
    events.abort();
    watch.disconnect();
    resize.disconnect();
    worker?.terminate();
    worker = undefined;
    ready = false;
    reveal();
  }

  function start() {
    cancel = undefined;
    if (!allowed()) return;
    try {
      worker = new Worker(new URL("./eye.worker.ts", import.meta.url), { type: "module" });
      worker.onerror = fallback;
      worker.onmessage = ({ data }) => {
        if (data !== "ready") return fallback();
        ready = true;
        reveal();
      };
      const surface = canvas.transferControlToOffscreen();
      worker.postMessage({ surface }, [surface]);
      worker.postMessage(state);
      resize.observe(canvas);
    } catch {
      fallback();
    }
  }

  function update() {
    state.active = allowed();
    reveal();
    if (!state.active) {
      cancel?.();
      cancel = undefined;
    }
    if (worker) worker.postMessage(state);
    else if (state.active && !cancel) {
      if (typeof requestIdleCallback === "function") {
        const id = requestIdleCallback(start, { timeout: 1500 });
        cancel = () => cancelIdleCallback(id);
      } else {
        const id = setTimeout(start, 200);
        cancel = () => clearTimeout(id);
      }
    }
  }

  // A high-frequency pointer can send many events between two frames.
  let x = 0, y = 0;
  document.addEventListener("pointermove", (event) => {
    if (!worker || !state.active || event.pointerType === "touch") return;
    x = event.clientX;
    y = event.clientY;
    if (pointerFrame) return;
    pointerFrame = requestAnimationFrame(() => {
      pointerFrame = 0;
      if (!state.active || !state.width) return;
      const box = canvas.getBoundingClientRect();
      const dx = x - box.left - box.width / 2;
      const dy = y - box.top - box.height / 2;
      const distance = Math.hypot(dx, dy) + state.width * 0.45;
      state.yaw = (dx / distance) * 0.42;
      state.pitch = (dy / distance) * 0.3;
      worker?.postMessage(state);
    });
  }, options);
  document.documentElement.addEventListener("pointerleave", () => {
    if (!worker) return;
    cancelAnimationFrame(pointerFrame);
    pointerFrame = 0;
    state.yaw = -0.18;
    state.pitch = 0.12;
    worker.postMessage(state);
  }, options);
  document.addEventListener("visibilitychange", update, options);
  calm.addEventListener("change", update, options);
  network?.addEventListener("change", update, options);
  watch.observe(canvas);
}

const later = () => {
  const canvas = document.getElementById("eye");
  if (canvas instanceof HTMLCanvasElement && typeof canvas.transferControlToOffscreen === "function"
      && typeof Worker === "function" && typeof IntersectionObserver === "function" && typeof ResizeObserver === "function")
    observe(canvas);
};
// The load event can come before the first frame, and compiling shaders then would delay the text.
const painted = () => requestAnimationFrame(() => requestAnimationFrame(later));
if (document.readyState === "complete") later();
else addEventListener("load", painted, { once: true });
