# ADR-0021: Website with Astro and Three.js

- Status: accepted by the owner, 2026-12-26
- Scope: `site/` only. The app keeps its own stack and rules.

## Context

Argos needs a page that shows what it does and where to download it. The owner chose Astro, a light editorial design, a
3D scene, an interactive replica of the app, and Spanish first with English in `/en/`.

## Decision

- `site/` is a separate pnpm project with its own lockfile. It shares no code with `apps/desktop`, and nothing in the app
  imports from it.
- Astro makes static HTML. There is no backend, no form, no analytics and no cookie. The page asks no other server for
  anything: the font (Geologica, OFL) and the logos are part of the build.
- Three.js draws one object, the eye of the logo, in a worker with an `OffscreenCanvas`. It loads after the first frame
  and only once it is in sight, so compiling shaders does not block the page. The drawn eye stays in its place until the
  worker has a frame, and for good without WebGL 2, with reduced motion or when the browser asks to save data.
- `site/public/_headers` has the security headers, with a policy that only allows files of the site. `pnpm preview` sends
  the same ones. Netlify and Cloudflare Pages read that file. Vercel does not, so `site/vercel.json`
  repeats them and a test compares both. GitHub Pages has no equivalent, so there the headers would be lost.
- `SITE_URL` at build time gives the public address, or `VERCEL_PROJECT_PRODUCTION_URL` when it is missing. With it the pages get their canonical and language links. Without it
  they have none, because search engines only accept full addresses. The picture of a shared link needs it too. It is a
  photo of the top of the page, which `site/scripts/social.mjs` takes again after a change.
- The download buttons go to the installer of one version, the first of `RELEASES` in `site/src/i18n/index.ts`.
- The replica is HTML with made-up data. It copies the tokens and texts of the app, so a change of the look of the app
  has to be repeated in `site/src/components/Demo.astro`. Its accounts are in `site/src/demo-accounts.ts`.
- Every claim of the page comes from `README.md` or the user guides.

## Consequences

- A second set of npm dependencies to keep up to date. The `site` job of CI audits, builds and tests it.
- `site/pnpm-workspace.yaml` forces fixed versions of two packages that SVGO uses to build. Remove them when SVGO does it.
- Three.js is about 146 KB compressed, far over the 30 KB of scripts that suit a page like this. The owner chose the 3D
  scene, so it loads when everything else is done, and never when the browser asks to save data. Without it the page
  needs about 2 KB of scripts.
- The site is at https://argos-quota.vercel.app since 2026-12-27, on the Hobby plan of Vercel, which is only for personal,
  non-commercial use. The project `argos-app` builds `site/` and publishes every change that reaches `main`. A change of
  address or hosting needs the approval of the owner.
