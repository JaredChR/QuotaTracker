import assert from "node:assert/strict";
import test from "node:test";

test("only a visible, active eye starts a worker; stopping motion cancels pending work", async (t) => {
  const events = new EventTarget();
  const calm = Object.assign(new EventTarget(), { matches: false });
  const network = Object.assign(new EventTarget(), { saveData: false });
  const workers = [];
  let intersection, idle;
  let transfers = 0;
  class Canvas extends EventTarget {
    classList = { toggle() {}, remove() {}, add() {} };
    transferControlToOffscreen() { transfers++; return {}; }
    getContext() { assert.fail("The page must not create a WebGL context"); }
  }
  const canvas = new Canvas();
  const doc = Object.assign(new EventTarget(), {
    readyState: "complete", hidden: false, documentElement: events, getElementById: () => canvas,
  });
  const globals = {
    window: globalThis, document: doc, navigator: { connection: network }, HTMLCanvasElement: Canvas,
    matchMedia: () => calm, requestIdleCallback: (action) => { idle = action; return 1; },
    cancelIdleCallback: () => { idle = undefined; },
    IntersectionObserver: class {
      constructor(callback) { intersection = (isIntersecting) => callback([{ isIntersecting }]); }
      observe() {} disconnect() {}
    },
    ResizeObserver: class { observe() {} disconnect() {} },
    Worker: class extends EventTarget {
      messages = [];
      constructor() { super(); workers.push(this); }
      postMessage(message) { this.messages.push(message); }
      terminate() {}
    },
  };
  for (const [key, value] of Object.entries(globals)) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => old ? Object.defineProperty(globalThis, key, old) : Reflect.deleteProperty(globalThis, key));
  }
  await import("../src/scripts/start.ts");
  intersection(true);
  assert.ok(idle);
  intersection(false);
  assert.equal(idle, undefined);
  calm.matches = true;
  intersection(true);
  assert.equal(idle, undefined);
  network.saveData = true;
  calm.matches = false;
  calm.dispatchEvent(new Event("change"));
  assert.equal(idle, undefined);
  network.saveData = false;
  network.dispatchEvent(new Event("change"));
  doc.hidden = true;
  doc.dispatchEvent(new Event("visibilitychange"));
  assert.equal(idle, undefined);
  doc.hidden = false;
  doc.dispatchEvent(new Event("visibilitychange"));
  idle();
  assert.equal(workers.length, 1);
  assert.equal(transfers, 1);
  intersection(false);
  assert.equal(workers[0].messages.at(-1).active, false);
  intersection(true);
  assert.equal(workers[0].messages.at(-1).active, true);
  assert.equal(workers.length, 1);
});
