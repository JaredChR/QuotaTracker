import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { gzipSync } from "node:zlib";

const read = (name) => readFileSync(new URL(`../dist/${name}`, import.meta.url), "utf8");
const site = process.env.SITE_URL ? new URL(process.env.SITE_URL) : undefined;
const base = site?.pathname.replace(/\/$/, "") ?? "";
const release = "https://github.com/JaredChR/QuotaTracker/releases";
// Verified on 2027-01-01 against https://github.com/JaredChR/QuotaTracker/releases/tag/v0.2.0
const versions = ["0.2.0", "0.1.2", "0.1.1", "0.1.0"];
const [current] = versions;
const installer = `${release}/download/v${current}/Argos_${current}_x64-setup.exe`;

for (const [lang, path] of [["es", "/"], ["en", "/en/"]]) {
  const html = read(`${path.slice(1)}index.html`);
  test(`${lang}: both download links use the current installer and every release tag is linked`, () => {
    assert.equal(html.split(`href="${installer}"`).length - 1, 2);
    for (const version of versions) {
      assert.ok(html.includes(`href="${release}/tag/v${version}"`), version);
    }
    assert.ok(html.includes('href="#demo"'));
    assert.ok(html.includes(`href="${base}${lang === "es" ? "/en/" : "/"}"`));
  });
  test(`${lang}: the versions are the ones of the changelog, and the first one is the download`, () => {
    const listed = [...html.matchAll(/releases\/tag\/v([\d.]+)"[\s\S]*?<time datetime="([\d-]+)"/g)]
      .map((m) => `${m[1]} ${m[2]}`);
    const changelog = readFileSync(new URL("../../CHANGELOG.md", import.meta.url), "utf8");
    const written = [...changelog.matchAll(/^## \[([\d.]+)\] - ([\d-]+)/gm)].map((m) => `${m[1]} ${m[2]}`);
    // A new version is in the changelog before it is published and listed here.
    assert.ok(written.includes(listed[0]));
    assert.deepEqual(listed, written.slice(written.indexOf(listed[0])));
    assert.ok(installer.includes(`/v${listed[0].split(" ")[0]}/`));
  });
  test(`${lang}: canonical and language links require a known site address`, () => {
    assert.ok(html.includes(`<html lang="${lang}"`));
    const links = html.match(/<link [^>]*rel="(?:canonical|alternate)"[^>]*>/g) ?? [];
    assert.equal(links.length, site ? 4 : 0);
    if (!site) return;
    const full = (p) => site.origin + base + p;
    assert.ok(links.some((link) => link.includes(`rel="canonical" href="${full(path)}"`)));
    for (const locale of ["es", "en", "x-default"]) {
      assert.ok(links.some((link) => link.includes(`hreflang="${locale}" href="${full(locale === "en" ? "/en/" : "/")}"`)));
    }
    assert.ok(html.includes(`property="og:url" content="${full(path)}"`));
  });
  test(`${lang}: a shared link shows a picture in its language`, () => {
    const image = html.match(/property="og:image" content="([^"]+)"/)?.[1];
    // Only full addresses work here.
    assert.equal(image, site ? `${site.origin}${base}/social-${lang}.jpg` : undefined);
    assert.equal(html.includes('name="twitter:card" content="summary_large_image"'), !!site);
    const file = readFileSync(new URL(`../dist/social-${lang}.jpg`, import.meta.url));
    assert.deepEqual([...file.subarray(0, 3)], [0xff, 0xd8, 0xff]);
    assert.ok(file.length < 300_000, `${file.length} bytes`);
  });
  test(`${lang}: scripts and styles work with a self-only policy, including in a subdirectory`, () => {
    assert.equal(/<style\b| style=|<script(?![^>]* src=)/i.test(html), false);
    const assets = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1])
      .filter((url) => !url.startsWith("#") && !url.startsWith("https://github.com/")
        && !(site && url.startsWith(`${site.origin}/`)));
    let initial = 0;
    for (const url of new Set(assets)) {
      assert.ok(url.startsWith(`${base}/`), url);
      if (url.endsWith("/")) continue;
      const file = readFileSync(new URL(`../dist/${url.slice(base.length + 1)}`, import.meta.url));
      if (url.endsWith(".js")) initial += gzipSync(file).length;
    }
    assert.ok(initial > 0 && initial < 30_000, `Initial scripts: ${initial} gzip bytes`);
  });
}

test("a wrong address has its own page, which search engines ignore", () => {
  const html = read("404.html");
  assert.ok(html.includes('name="robots" content="noindex"'));
  assert.equal(/rel="(?:canonical|alternate)"|property="og:/.test(html), false);
  for (const path of ["/", "/en/"]) assert.ok(html.includes(`href="${base}${path}"`), path);
  assert.equal(/<style\b| style=|<script/i.test(html), false);
});

test("static hosts receive restrictive headers", () => {
  const headers = read("_headers");
  for (const part of ["default-src 'none'", "frame-ancestors 'none'", "worker-src 'self'",
    "X-Content-Type-Options: nosniff", "Referrer-Policy: no-referrer", "Permissions-Policy:"]) {
    assert.ok(headers.includes(part), part);
  }
  assert.doesNotMatch(headers, /unsafe-|https?:/);
});

test("Vercel, which does not read _headers, sends the same ones", () => {
  const blocks = read("_headers").trim().split(/\r?\n\r?\n/).map((block) => {
    const [path, ...lines] = block.split(/\r?\n/);
    return {
      source: path.replace("*", "(.*)"),
      headers: lines.map((line) => {
        const [, key, value] = line.match(/^\s+([\w-]+): (.+)$/);
        return { key, value };
      }),
    };
  });
  const vercel = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8"));
  assert.deepEqual(vercel.headers, blocks);
});

test("Astro's SVG optimizer can still match selectors and inline a rule", () => {
  const require = createRequire(import.meta.url);
  const { optimize } = createRequire(require.resolve("astro"))("svgo");
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"><style>.leaf {fill:red}</style><path class="leaf" d="M0 0h1v1z"/></svg>';
  const result = optimize(svg).data;
  assert.match(result, /<path [^>]*style="fill:red"/);
});
