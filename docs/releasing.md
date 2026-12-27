# Releasing

Only the owner makes releases. Every step that publishes or uses the key needs their click.

## Once: protect the key

On GitHub, in Settings → Environments:

1. Create the environment `release`.
2. Turn on **Required reviewers** and add the owner. Under **Deployment branches and tags**, allow only tags `v*`.
3. Add two secrets to the environment, not to the repository:
   - `TAURI_SIGNING_PRIVATE_KEY`: the whole text of `argos.key`.
   - `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`: its password.

Keep an offline copy of `argos.key`, apart from the password. Without them, the installed apps can never update again.

## Each version

1. Set the version in `Cargo.toml`, `apps/desktop/package.json` and `apps/desktop/src-tauri/tauri.conf.json`, and move
   the notes in `CHANGELOG.md`. Merge with every check green. The first time, also take "no release yet" out of
   `README.md` and `SECURITY.md`. `scripts/build-installer.mjs` stops if the versions are not the same.
2. Run the complete local checks: `scripts/smoke-packaged.mjs`, `scripts/smoke-shell.ps1`, and a trial installation.
3. Tag the commit on `main`: `git tag v0.1.0` and `git push origin v0.1.0`.
4. The workflow builds without secrets and then waits. Approve the environment `release` to sign.
5. It leaves a **draft** with the installer, its signature, its SHA-256 and `latest.json`. Download the installer and try it.
6. Publish the draft, not as a pre-release. From then on the installed apps offer it.
7. Add the version to `RELEASES` in `site/src/i18n/index.ts` and what it brings to both languages, and change the address in `site/test/site.test.mjs`, so that the website
   downloads the new installer. Do it after publishing: before that the link does not exist.

`scripts/update-manifest.mjs` stops the release if the tag is not the version of the app, or if the installed apps would
refuse the signature.

## If something goes wrong

- **A bad version**: publish a higher one. The app never goes back to a lower version. Deleting the release stops new
  downloads.
- **The key may have leaked**: delete the secrets and the latest release at once, and tell the users to install by hand a
  version with a new key.
