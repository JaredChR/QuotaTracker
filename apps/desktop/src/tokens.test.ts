// @vitest-environment node
import { expect, it } from "vitest";

import css from "./styles.css?raw";

const tokens = [...css.matchAll(/--([\w-]+): light-dark\((#\w{6}), (#\w{6})\)/g)];

function luminance(hex: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [low = 0, high = 0] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

it.each([
  ["light", 2],
  ["dark", 3],
] as const)("every colour of the %s theme can be read", (_, column) => {
  const theme = new Map(tokens.map((match) => [match[1], match[column]]));
  const color = (name: string) => {
    const value = theme.get(name);
    if (value === undefined) throw new Error(`Missing token ${name}`);
    return value;
  };
  const text = [
    "text",
    "muted",
    "accent",
    ...[...theme.keys()].filter((k) => k?.startsWith("quota-")),
  ];
  expect(text).toHaveLength(8);
  const failures: string[] = [];
  for (const background of ["side", "bg", "card", "raised"]) {
    for (const name of text)
      if (contrast(color(name ?? ""), color(background)) < 4.5)
        failures.push(`${name ?? ""} on ${background}`);
    if (contrast(color("iris"), color(background)) < 3) failures.push(`iris on ${background}`);
    // Outlines of inputs and of the unknown bar.
    if (contrast(color("line-strong"), color(background)) < 3)
      failures.push(`line-strong on ${background}`);
  }
  for (const button of ["accent", "accent-strong", "iris"])
    if (contrast(color("on-accent"), color(button)) < 4.5) failures.push(`text of ${button}`);
  expect(failures).toEqual([]);
});
