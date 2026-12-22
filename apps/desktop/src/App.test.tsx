import { cleanup, render, screen } from "@testing-library/react";
import axe from "axe-core";
import { afterEach, describe, expect, it, vi } from "vitest";

import { App } from "./App";
import { initI18n } from "./i18n";
import { getAppInfo } from "./ipc";

vi.mock("./ipc", () => ({ getAppInfo: vi.fn() }));

afterEach(cleanup);

describe("App", () => {
  it("shows the empty state in Spanish with the version", async () => {
    vi.mocked(getAppInfo).mockResolvedValue({ version: "1.2.3" });
    await initI18n("es");
    render(<App />);
    expect(screen.getByRole("heading", { name: "Mira cuánta cuota te queda" })).toBeDefined();
    expect(await screen.findByText("Versión 1.2.3")).toBeDefined();
  });

  it("stays usable when the core does not answer", async () => {
    vi.mocked(getAppInfo).mockRejectedValue(new Error("offline"));
    await initI18n("en");
    render(<App />);
    expect(screen.getByRole("heading")).toBeDefined();
    expect(screen.queryByText(/Version/)).toBeNull();
  });

  it("has no detectable accessibility problems", async () => {
    vi.mocked(getAppInfo).mockResolvedValue({ version: "1.2.3" });
    await initI18n("en");
    const { container } = render(<App />);
    await screen.findByText("Version 1.2.3");
    // jsdom has no layout, so contrast is checked separately on the design tokens.
    const result = await axe.run(container, { rules: { "color-contrast": { enabled: false } } });
    expect(result.violations).toEqual([]);
  });
});
