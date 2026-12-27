import type { EyeState } from "./start";

type Render = (state: EyeState) => void;
let state: EyeState | undefined;
let surface: OffscreenCanvas | undefined;
let render: Render | undefined;
let loading = false;

// Test WebGL on the actual surface, then reuse that context. Browsers without
// WebGL2 never download Three.js. A scroll during the import can pause setup.
async function update() {
  if (!surface || !state) return;
  if (render) return render(state);
  if (!state.active || !state.width || !state.height || loading) return;
  loading = true;
  const context = surface.getContext("webgl2", { alpha: true, antialias: true });
  if (!context) return postMessage("fallback");
  const { startEye } = await import("./eye");
  loading = false;
  if (!state.active) return;
  surface.addEventListener("webglcontextlost", () => postMessage("fallback"));
  render = startEye(surface, context);
  render(state);
}

self.onmessage = ({ data }: MessageEvent<{ surface: OffscreenCanvas } | EyeState>) => {
  if ("surface" in data) surface = data.surface;
  else state = data;
  void update().catch(() => postMessage("fallback"));
};
