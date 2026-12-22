// @vitest-environment node
import { describe, expect, it } from "vitest";

import en from "./en.json";
import es from "./es.json";
import { pickLocale } from ".";

type Tree = { [key: string]: string | Tree };

function flatten(tree: Tree, prefix = ""): [string, string][] {
  return Object.entries(tree).flatMap(([key, value]) =>
    typeof value === "string" ? [[prefix + key, value]] : flatten(value, `${prefix}${key}.`),
  );
}

const placeholders = (text: string) => (text.match(/{{\w+}}/g) ?? []).sort();

describe("locales", () => {
  it("have the same keys and placeholders", () => {
    const shape = (tree: Tree) =>
      flatten(tree)
        .map(([key, text]) => [key, placeholders(text)] as const)
        .sort(([a], [b]) => a.localeCompare(b));
    expect(shape(es)).toEqual(shape(en));
  });

  it("have no empty text", () => {
    expect([...flatten(en), ...flatten(es)].filter(([, text]) => !text.trim())).toEqual([]);
  });

  it("follow the system language and fall back to English", () => {
    expect(pickLocale(["fr-FR", "es-MX", "en-US"])).toBe("es");
    expect(pickLocale(["de-DE"])).toBe("en");
  });
});
