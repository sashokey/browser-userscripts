# Repository maintenance

## Environment

- Use Node.js 24.11 or later with npm. GitHub Actions uses Node.js 24 on Ubuntu.
- Test each userscript with Node's test runner, local HTML fixtures, jsdom and mocks for site APIs, media, storage, layout and network responses. Use synthetic test data. Keep fixture script loading and real network requests disabled.

## Build and local tests

Run commands from each affected script directory. Each directory owns its npm lockfile and uses strict TypeScript, esbuild and Terser.

```sh
npm ci --ignore-scripts
npm run check
```

After script source changes, regenerate the distribution with `npm run build`, then rerun `npm run check`. Exercise the readable and distributed builds with the same fixtures.

## CI

- `.github/workflows/ozon-search.yml` checks syntax, lint, types, reproducibility, product filtering, cart and listing lifecycle, and sensitivity to rating and delivery regressions.
- `.github/workflows/skip-twitch-muted-segments.yml` checks syntax, lint, types, reproducibility, seekbar and playback behavior, and sensitivity to paused playback and channel recording regressions.
- `.github/workflows/youtube-tools.yml` checks types, lint, reproducibility, desktop and mobile YouTube behavior, and YouTube Music playback, library and lyrics. Each workflow runs its package’s fixture-based suite.

Each workflow runs on pushes and pull requests and supports `workflow_dispatch`. Run commands from script directory and use its lockfile for caching. Verify every workflow for published commit SHA.

## Maintenance

- Each `*.src.ts` and its imports are source of truth. Regenerate corresponding `*.user.js` with `npm run build`. Keep single classic script, matching metadata and reproducible bytes. Commit generated file for direct installation.
- Use single positive integer `@version` (`1`, `2`, `3`, …). Start each new script at `1` and increment by one whenever distributed code or metadata changes.
- Point each script's README installation link, `@updateURL` and `@downloadURL` to same raw file in `master` so published Git tags can advance independently of update URLs. Keep `@name` and `@namespace` stable to preserve installed identity.
- Use root GPL-3.0 `LICENSE` for project code and preserve mandatory third-party notices. Keep root `README.md` and `AGENTS.md` as only repository Markdown files. Update guide when project rules, behavior or verification procedures change.
- Ozon uses Navigation API events to reset filters on URL changes. Cover back/forward navigation and SPA transitions rendering a listing in browsers without the API.
- Twitch uses committed recording identifier from player and seekbar in page context when available. Cover transitions where media and new seekbar arrive at different times. Apply muted ranges only once both refer to new recording.

## Required automated feature coverage

Assert these behaviors using local fixtures and deterministic mocks for errors, timing, layout, playback and network races.

- **Distribution.** Check that source and distribution metadata match and the committed distribution is byte-reproducible.
- **Ozon.** Verify rating and review-count ranges below native price filter apply to existing and newly loaded cards. In Ozon Fresh, verify **За 30 минут** keeps only marked cards within both ranges. Cover resets after search/category changes and preserve native cart delivery controls.
- **Twitch.** Cover `/videos/ID` and `/CHANNEL/video/ID`. Verify seeking into muted range preserves position while paused, resume skips that range and adjacent muted segments, and seeks outside muted ranges preserve requested position.
- **YouTube.** On desktop and mobile, verify thumbnail feedback shows YouTube confirmation with **Undo**. Cover **Watched videos** for fully and partially watched videos on Home and channel pages. Verify **Audio only** requests audio-only playback on the next load and disabling restores native video request parameters. Cover playlist end and navigation by **Next**, **Previous** and playlist item.
- **YouTube Music playback.** Verify search keeps songs and filters official videos. Cover mixed playlists from Home and playlist page, initial playback after queue fill, **Next**, auto-advance and repeat across tail video. Verify direct official video links stay stopped. Cover single native continuation for recommendations queue ending in clips, next song selection after load, and current song retention if continuation exhausts or fails. Cover leaving and returning to named playlist during pending continuation and retaining selected song when playable entries arrive.
- **YouTube Music library.** Verify bookmark between rating and action menu on desktop and beside title in mobile full player. Cover save and remove via shortcut and native menu.
- **YouTube Music lyrics.** On desktop and mobile, verify eight-second load deadline, switch to synced/plain lyrics, safe track/tab changes during load and persistence through native lyrics refresh. Verify timed lyrics requests to `music.youtube.com` omit credentials. Verify plain text starts at active synced-line height, stays white at synced font size, scrolls smoothly without scrollbar, accepts scroll input and resumes following four seconds later. Verify control immediately before desktop volume toggles filling without interrupting synced lyrics, active lines transition without flash, and inactive seekable line hover animates to intermediate brightness.
- **YouTube Music lyrics navigation.** Verify synced lyrics follow forward/backward seeks with active line above center and spacing at both ends. Cover source attribution and two-second follow delay after scroll input. Verify mouse, touch and keyboard seeks preserve playback state. Cover fallback to **Up next** without lyrics, **Lyrics** restoration when available, and retention of **Up next** when explicitly chosen during fallback.

## Release

1. Verify all three workflows passed for published `master` commit and release files match the checked distributions.
2. Use `v1` for first GitHub release and tag. Increment `N` by one each subsequent release, including fixes and prereleases. Use same `vN` for title and tag. Each userscript has its own `@version` sequence.
3. Tag verified commit. Describe changes since previous release. For installable assets, use verified userscript bytes and include `vN` in filenames. Verify tag, publication status and asset links on GitHub.
