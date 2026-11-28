# Repository maintenance

## Environment

- Use Node.js 24.11 or later with npm. GitHub Actions uses Node.js 24, Ubuntu and each package lockfile's Playwright Chromium revision.
- Use Violentmonkey for installed-script checks. On user's computer, use only Codex in-app browser (`iab`). Keep test tabs hidden and mute media before playback. Run Playwright browser tests in a separate authorized environment such as GitHub Actions.

## Build and local tests

Run commands from affected script directory. Each directory owns its npm lockfile and uses strict TypeScript, esbuild and Terser.

```sh
npm ci --ignore-scripts
npm run typecheck
npm run lint
npm run check:build
```

After script source changes, regenerate distribution with `npm run build`, then rerun `npm run check:build`.

Cover each changed behavior and regression with automated unit and feature tests locally and in CI. Run tests that do not launch a browser from affected package directory. For browser-facing behavior, run development feature tests in `iab` with exact built `.user.js` installed through Violentmonkey. Verify injection and assert observable outcomes. Automate all development and release verification. Interactive use is production use.

In browser-test environment, run `npx playwright install chromium` and `npm run check` from each script directory. Use `npx playwright install --with-deps chromium` on Linux runners needing system libraries. Also run YouTube's `npm run test:stock` and `npm run test:live` there. Set `SPONSORBLOCK_EXTENSION` to directory with verified extension manifest. YouTube workflow specifies official archive and checksum. Run `npm run test:music` separately when runner has guest access to YouTube Music search.

## CI

- `.github/workflows/ozon-search.yml` checks syntax, lint, types, reproducibility, product filtering, cart and listing lifecycle, and sensitivity to rating and delivery regressions.
- `.github/workflows/skip-twitch-muted-segments.yml` checks syntax, lint, types, reproducibility, seekbar and playback behavior, and sensitivity to paused playback and channel recording regressions.
- `.github/workflows/youtube-tools.yml` checks types, lint, reproducibility, desktop/mobile behavior and YouTube Music playback guard. Integration checks live desktop/mobile YouTube, including SponsorBlock. Report stock guest-playback challenges and confirmed Google unusual-traffic redirects as skipped coverage. Blocked stock playlist also skips dependent playback tests for that host.

Each workflow runs on pushes and pull requests and supports `workflow_dispatch`. Run commands from script directory and use its lockfile for caching. Verify every workflow for published commit SHA.

## Maintenance

- Each `*.src.ts` and its imports are source of truth. Regenerate corresponding `*.user.js` with `npm run build`. Keep single classic script, matching metadata and reproducible bytes. Commit generated file for direct installation.
- Use single positive integer `@version` (`1`, `2`, `3`, …). Start each new script at `1` and increment by one whenever distributed code or metadata changes.
- Point each script's README installation link, `@updateURL` and `@downloadURL` to same raw file in `master` so published Git tags can advance independently of update URLs. Keep `@name` and `@namespace` stable to preserve installed identity.
- Use root GPL-3.0 `LICENSE` for project code and preserve mandatory third-party notices. Keep root `README.md` and `AGENTS.md` as only repository Markdown files. Update guide when project rules, behavior or verification procedures change.
- Ozon uses Navigation API events to reset filters on URL changes. Cover back/forward navigation and SPA transitions rendering a listing in browsers without the API.
- Twitch uses committed recording identifier from player and seekbar in page context when available. Cover transitions where media and new seekbar arrive at different times. Apply muted ranges only once both refer to new recording.

## Required automated feature coverage

Assert these behaviors in feature suites. Use deterministic fixtures for errors, timing and network races. Exercise affected live-page flows in `iab` during development.

- **Installation and updates.** Verify README link installs single enabled Violentmonkey entry with distributed version, both update URLs resolve to identical distribution bytes, and exact artifact injects after target-page reload.
- **Ozon.** Verify rating and review-count ranges below native price filter apply to existing and newly loaded cards. In Ozon Fresh, verify **За 30 минут** keeps only marked cards within both ranges. Cover resets after search/category changes and preserve native cart delivery controls.
- **Twitch.** Cover `/videos/ID` and `/CHANNEL/video/ID`. Verify seeking into muted range preserves position while paused, resume skips that range and adjacent muted segments, and seeks outside muted ranges preserve requested position.
- **YouTube.** On desktop and mobile, verify thumbnail feedback shows YouTube confirmation with **Undo**. Cover **Watched videos** for fully and partially watched videos on Home and channel pages. With sound muted, verify **Audio only** advances playback without rendering frames after reload and navigation, and disabling restores frames. Cover playlist end and navigation by **Next**, **Previous** and playlist item.
- **YouTube Music playback.** Verify search keeps songs and filters official videos. Cover mixed playlists from Home and playlist page, initial playback after queue fill, **Next**, auto-advance and repeat across tail video. Verify direct official video links stay stopped. Cover single native continuation for recommendations queue ending in clips, next song selection after load, and current song retention if continuation exhausts or fails. Cover leaving and returning to named playlist during pending continuation and retaining selected song when playable entries arrive.
- **YouTube Music library.** Verify bookmark between rating and action menu on desktop and beside title in mobile full player. Cover save and remove via shortcut and native menu. Restore original library state after live-track test.
- **YouTube Music lyrics.** On desktop and mobile, verify eight-second load deadline, switch to synced/plain lyrics, safe track/tab changes during load and persistence through native lyrics refresh. Verify timed lyrics requests to `music.youtube.com` omit credentials. Verify plain text starts at active synced-line height, stays white at synced font size, scrolls smoothly without scrollbar, accepts scroll input and resumes following four seconds later. Verify control immediately before desktop volume toggles filling without interrupting synced lyrics, active lines transition without flash, and inactive seekable line hover animates to intermediate brightness.
- **YouTube Music lyrics navigation.** Verify synced lyrics follow forward/backward seeks with active line above center and spacing at both ends. Cover source attribution and two-second follow delay after scroll input. Verify mouse, touch and keyboard seeks preserve playback state. Cover fallback to **Up next** without lyrics, **Lyrics** restoration when available, and retention of **Up next** when explicitly chosen during fallback.

## Release

1. Verify all three workflows passed for published `master` commit and automated installation/update tests passed for release files.
2. Use `v1` for first GitHub release and tag. Increment `N` by one each subsequent release, including fixes and prereleases. Use same `vN` for title and tag. Each userscript has its own `@version` sequence.
3. Tag verified commit. Describe changes since previous release. For installable assets, use verified userscript bytes and include `vN` in filenames. Verify tag, publication status and asset links on GitHub.
