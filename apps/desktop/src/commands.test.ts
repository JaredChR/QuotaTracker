// @vitest-environment node
import { expect, it } from "vitest";

import isolation from "../isolation/index.js?raw";
import build from "../src-tauri/build.rs?raw";

// The isolation frame drops any other command without an answer, so the page would wait for ever.
it("lets the isolation frame pass every command of the app, and no other", () => {
  const names = (text: string) => [...text.matchAll(/^\s+"([a-z_]+)",$/gm)].map(([, name]) => name);
  expect(names(build).length).toBeGreaterThan(30);
  expect(names(isolation)).toEqual(names(build));
});
