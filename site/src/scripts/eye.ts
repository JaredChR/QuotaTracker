// The same eight segments as the app icon. Render only the eye, inside its own dial.
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DirectionalLight,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  Matrix4,
  Mesh,
  MeshDepthMaterial,
  MeshPhysicalMaterial,
  NeutralToneMapping,
  PCFShadowMap,
  PerspectiveCamera,
  PMREMGenerator,
  Scene,
  Shape,
  SphereGeometry,
  WebGLRenderer,
  type Material,
} from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import type { EyeState } from "./start";

const OPEN = 0.66;
/** A closed eye is a line that hangs, as a sleeping one. */
const CLOSED = 0.13;
const DOME = 0.16;
const LID = { width: 0.055, depth: 0.17 };
const FOV = 26;
const TURN = Math.PI * 2;

const clamp = (x: number, low = 0, high = 1) => Math.min(high, Math.max(low, x));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (t: number) => t * t * (3 - 2 * t);

/** A value that follows its target, the same at any frame rate. */
class Follow {
  target: number;
  constructor(
    public value: number,
    private speed: number,
  ) {
    this.target = value;
  }
  /** Whether it still moves. */
  step(dt: number): boolean {
    const gap = this.target - this.value;
    if (Math.abs(gap) < 0.0004) {
      this.value = this.target;
      return false;
    }
    this.value += gap * (1 - Math.exp(-this.speed * dt));
    return true;
  }
}

/** A tube with an oval section along one lid. `shape` moves its points without making new ones. */
class Lid {
  static readonly ALONG = 72;
  static readonly AROUND = 20;
  private static readonly ring = Array.from({ length: Lid.AROUND + 1 }, (_, j) => {
    const angle = (j / Lid.AROUND) * TURN;
    const c = Math.cos(angle), s = Math.sin(angle);
    const u = c / LID.width, v = s / LID.depth;
    const length = Math.hypot(u, v);
    return { radius: c * LID.width, z: s * LID.depth, u: u / length, v: v / length };
  });
  readonly geometry = new BufferGeometry();
  private readonly points = new Float32Array((Lid.ALONG + 1) * (Lid.AROUND + 1) * 3);
  private readonly normals = new Float32Array(this.points.length);

  constructor() {
    const index: number[] = [];
    const ring = Lid.AROUND + 1;
    for (let i = 0; i < Lid.ALONG; i++)
      for (let j = 0; j < Lid.AROUND; j++) {
        const a = i * ring + j;
        index.push(a, a + 1, a + ring, a + 1, a + ring + 1, a + ring);
      }
    this.geometry.setIndex(index);
    this.geometry.setAttribute("position", new BufferAttribute(this.points, 3));
    this.geometry.setAttribute("normal", new BufferAttribute(this.normals, 3));
  }

  shape(height: number) {
    let n = 0;
    for (let i = 0; i <= Lid.ALONG; i++) {
      const x = -Math.cos((i / Lid.ALONG) * Math.PI);
      const slope = -2 * height * x;
      const size = Math.hypot(1, slope);
      const [nx, ny] = [-slope / size, 1 / size];
      const y = height * (1 - x * x);
      for (const { radius, z, u, v } of Lid.ring) {
        this.points[n] = x + nx * radius;
        this.points[n + 1] = y + ny * radius;
        this.points[n + 2] = z;
        this.normals[n] = nx * u;
        this.normals[n + 1] = ny * u;
        this.normals[n + 2] = v;
        n += 3;
      }
    }
    for (const name of ["position", "normal"]) this.geometry.getAttribute(name).needsUpdate = true;
  }
}

/** The white of the eye: a low dome between both lids. */
class White {
  static readonly ALONG = 48;
  static readonly ACROSS = 20;
  readonly geometry = new BufferGeometry();
  private readonly points = new Float32Array((White.ALONG + 1) * (White.ACROSS + 1) * 3);

  constructor() {
    const index: number[] = [];
    const line = White.ACROSS + 1;
    for (let i = 0; i < White.ALONG; i++)
      for (let j = 0; j < White.ACROSS; j++) {
        const a = i * line + j;
        index.push(a, a + line, a + 1, a + 1, a + line, a + line + 1);
      }
    this.geometry.setIndex(index);
    this.geometry.setAttribute("position", new BufferAttribute(this.points, 3));
  }

  shape(upper: number, lower: number) {
    let n = 0;
    for (let i = 0; i <= White.ALONG; i++) {
      const x = -Math.cos((i / White.ALONG) * Math.PI);
      const k = 1 - x * x;
      for (let j = 0; j <= White.ACROSS; j++, n += 3) {
        const y = mix(-lower, upper, j / White.ACROSS) * k;
        const z = DOME * Math.cos((x * Math.PI) / 2) * Math.cos((y / OPEN) * 1.3);
        this.points[n] = x;
        this.points[n + 1] = y;
        this.points[n + 2] = z;
      }
    }
    this.geometry.getAttribute("position").needsUpdate = true;
    this.geometry.computeVertexNormals();
  }
}

/** One of the eight blocks. The first one starts at the top and they go clockwise. */
function block(): ExtrudeGeometry {
  const gap = 0.022;
  const bevel = 0.014;
  const [inner, outer] = [0.235 + bevel, 0.43 - bevel];
  const middle = Math.PI / 2 - TURN / 16;
  // The gap has the same width near the pupil and far from it.
  const half = (r: number) => TURN / 16 - Math.asin((gap + bevel) / r);
  const shape = new Shape();
  shape.absarc(0, 0, outer, middle - half(outer), middle + half(outer), false);
  shape.absarc(0, 0, inner, middle + half(inner), middle - half(inner), true);
  shape.closePath();
  return new ExtrudeGeometry(shape, {
    depth: 0.2,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 4,
    curveSegments: 12,
  });
}

export function startEye(canvas: OffscreenCanvas, context: WebGL2RenderingContext) {
  const renderer = new WebGLRenderer({ canvas, context, alpha: true, antialias: true });
  renderer.toneMapping = NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;

  const scene = new Scene();
  const room = new PMREMGenerator(renderer);
  const environment = new RoomEnvironment();
  scene.environment = room.fromScene(environment, 0.04).texture;
  environment.dispose();
  scene.environmentIntensity = 0.55;
  room.dispose();
  const camera = new PerspectiveCamera(FOV, 1, 0.5, 200);

  const sun = new DirectionalLight(0xffffff, 2);
  sun.position.set(-2.8, 3.6, 5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(512, 512);
  sun.shadow.radius = 4;
  sun.shadow.normalBias = 0.012;
  Object.assign(sun.shadow.camera, { left: -2, right: 2, top: 2, bottom: -2, near: 1, far: 12 });
  scene.add(sun);

  const eye = new Group();
  scene.add(eye);
  const solid = <T extends Mesh>(mesh: T, parent: Group): T => {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };

  const ink = new MeshPhysicalMaterial({
    color: 0x0b1c16,
    roughness: 0.24,
    clearcoat: 1,
    clearcoatRoughness: 0.12,
    side: DoubleSide,
  });
  const upper = new Lid();
  const lower = new Lid();
  const white = new White();
  solid(new Mesh(upper.geometry, ink), eye);
  solid(new Mesh(lower.geometry, ink), eye);
  for (const x of [-1, 1]) {
    const corner = solid(new Mesh(new SphereGeometry(1, 32, 20), ink), eye);
    corner.position.x = x;
    corner.scale.set(LID.width, LID.width, LID.depth);
  }
  solid(
    new Mesh(white.geometry, new MeshPhysicalMaterial({ color: 0xf5fcfa, roughness: 0.42, side: DoubleSide })),
    eye,
  );

  // The iris and the pupil end where the lids are, also when they move under them.
  const lids = { toEye: { value: new Matrix4() }, upper: { value: OPEN }, lower: { value: OPEN } };
  const cutByLids = <T extends Material>(material: T): T => {
    material.side = DoubleSide;
    material.onBeforeCompile = (shader) => {
      shader.uniforms["toEye"] = lids.toEye;
      shader.uniforms["upperLid"] = lids.upper;
      shader.uniforms["lowerLid"] = lids.lower;
      shader.vertexShader = shader.vertexShader
        .replace("void main() {", "uniform mat4 toEye;\nvarying vec2 inEye;\nvoid main() {")
        .replace(
          "#include <project_vertex>",
          "#include <project_vertex>\ninEye = (toEye * modelMatrix * vec4(transformed, 1.0)).xy;",
        );
      shader.fragmentShader = shader.fragmentShader.replace(
        "void main() {",
        `uniform float upperLid;
uniform float lowerLid;
varying vec2 inEye;
void main() {
  float open = 1.0 - inEye.x * inEye.x;
  if (inEye.y > upperLid * open || inEye.y < -lowerLid * open) discard;`,
      );
    };
    return material;
  };
  const shadow = cutByLids(new MeshDepthMaterial());

  const iris = new Group();
  eye.add(iris);
  const segment = block();
  const blocks = Array.from({ length: 8 }, (_, i) => {
    const material = cutByLids(new MeshPhysicalMaterial({ roughness: 0.3, clearcoat: 0.7, clearcoatRoughness: 0.2 }));
    const mesh = solid(new Mesh(segment, material), iris);
    mesh.rotation.z = -i * TURN / 8;
    mesh.customDepthMaterial = shadow;
    return { mesh, material };
  });
  const pupil = solid(
    new Mesh(
      new RoundedBoxGeometry(0.17, 0.3, 0.3, 5, 0.022),
      cutByLids(new MeshPhysicalMaterial({ color: 0x070a08, roughness: 0.22, clearcoat: 1 })),
    ),
    iris,
  );
  pupil.customDepthMaterial = shadow;
  pupil.position.z = 0;

  const yaw = new Follow(-0.18, 7);
  const pitch = new Follow(0.12, 7);
  const mint = new Color(0x27df99);
  const empty = new Color(0xc0d6cf);
  let frame = 0;
  let last = 0;
  let started = 0;
  let previousLift = -1;
  let active = false;
  let blink = 0;
  let timer = 0;
  let ratio = 0;
  let width = 0, height = 0;
  let settled = false;

  function wake() {
    if (active && !frame) frame = requestAnimationFrame(draw);
  }

  function scheduleBlink() {
    if (timer || !active) return;
    timer = self.setTimeout(() => {
      timer = 0;
      blink = performance.now();
      wake();
    }, 5200 + Math.random() * 4000);
  }

  function draw(now: number) {
    frame = 0;
    if (!active) return;
    const first = !started;
    if (first) started = now;
    const dt = clamp((now - last) / 1000, 0, 0.05);
    last = now;
    const age = (now - started) / 1000;
    const elapsed = blink ? now - blink : Infinity;
    const lift = elapsed < 90 ? 1 - ease(elapsed / 90) : ease(clamp((elapsed - 90) / 175));
    if (lift !== previousLift) {
      const top = mix(-CLOSED, OPEN, lift);
      const bottom = mix(CLOSED, OPEN, lift);
      upper.shape(top);
      lower.shape(-bottom);
      white.shape(top, bottom);
      lids.upper.value = top;
      lids.lower.value = bottom;
      previousLift = lift;
    }
    const turning = yaw.step(dt);
    const moving = pitch.step(dt);
    // Lift the green segments in order as the dial settles into place.
    if (!settled) {
      blocks.forEach(({ mesh, material }, i) => {
        const raised = i < 6 ? ease(clamp((age - i * 0.075) / 0.52)) : 0;
        mesh.position.z = -0.16 + raised * 0.115;
        material.color.copy(empty).lerp(mint, raised);
      });
      settled = age >= 1;
    }
    iris.visible = lift > 0.1;
    iris.position.set(yaw.value * 0.5, -pitch.value * 0.42, DOME - (1 - lift) * 0.14);
    iris.rotation.set(pitch.value * 0.2, yaw.value * 0.2, 0);
    eye.rotation.set(pitch.value * 0.7, yaw.value, 0);
    eye.updateMatrixWorld();
    lids.toEye.value.copy(eye.matrixWorld).invert();
    renderer.render(scene, camera);
    if (first) postMessage("ready");
    if (moving || turning || !settled || elapsed < 265) wake();
    scheduleBlink();
  }

  return (state: EyeState) => {
    active = state.active && state.width > 0 && state.height > 0;
    if (!active) {
      cancelAnimationFrame(frame);
      frame = 0;
      clearTimeout(timer);
      timer = 0;
      return;
    }
    if (width !== state.width || height !== state.height || ratio !== state.ratio) {
      ({ width, height, ratio } = state);
      renderer.setDrawingBufferSize(width, height, ratio);
      camera.aspect = width / height;
      camera.position.z = (1.2 * (1 + LID.width)) / camera.aspect / Math.tan((FOV * Math.PI) / 360);
      camera.updateProjectionMatrix();
    }
    yaw.target = state.yaw;
    pitch.target = state.pitch;
    wake();
  };
}
