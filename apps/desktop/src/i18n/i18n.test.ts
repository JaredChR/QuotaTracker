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
    // Spanish has one plural form more than English.
    const shape = (tree: Tree) =>
      new Map(
        flatten(tree)
          .map(
            ([key, text]) => [key.replace(/_(one|many|other)$/, ""), placeholders(text)] as const,
          )
          .sort(([a], [b]) => a.localeCompare(b)),
      );
    expect(shape(es)).toEqual(shape(en));
  });

  it("have every plural form of their language", () => {
    for (const [locale, tree] of Object.entries({ en, es })) {
      const keys = flatten(tree).map(([key]) => key);
      const forms = new Intl.PluralRules(locale).resolvedOptions().pluralCategories;
      for (const key of keys.filter((k) => k.endsWith("_other")))
        for (const form of forms) expect(keys).toContain(key.replace(/other$/, form));
    }
  });

  it("have no empty text", () => {
    expect([...flatten(en), ...flatten(es)].filter(([, text]) => !text.trim())).toEqual([]);
  });

  it("follow the system language and fall back to English", () => {
    expect(pickLocale(["fr-FR", "es-MX", "en-US"])).toBe("es");
    expect(pickLocale(["de-DE"])).toBe("en");
  });
});
