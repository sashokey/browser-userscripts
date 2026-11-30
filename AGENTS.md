# Repository maintenance

## Environment

- Use Node.js 24.11 or later with npm. GitHub Actions uses Node.js 24 on Ubuntu.
- Test each userscript with Node's test runner, local HTML fixtures, and jsdom. Mock site APIs, media, storage, layout, and network responses. Use synthetic data. Disable fixture script loading and real network requests.

## Build and local tests

Run commands from each affected script directory. Each has its own npm lockfile and uses esbuild and Terser.

```sh
npm ci --ignore-scripts
npm run check
```

After script source changes, rebuild with `npm run build`. Rerun `npm run check`.

## CI

Use per-script workflows in [`.github/workflows/`](.github/workflows/) for current runner setup, commands, and coverage.

## Maintenance

- Treat each `*.src.ts` and its imports as source of truth. Commit generated `*.user.js` for direct installation.
- Point each script's README installation link, `@updateURL`, and `@downloadURL` to same raw file on `master`. Git tags can advance independently of update URLs. Keep `@name` and `@namespace` stable to preserve installed identity.
- Apply root GPL-3.0 `LICENSE` to project code. Preserve mandatory third-party notices. Keep `README.md` and `AGENTS.md` in root as repo's only Markdown files.
- Ozon uses Navigation API events to reset filters on URL changes. Test Back and Forward. Test SPA transitions that render listings without Navigation API.
- Twitch uses committed recording ID from page-context player and seekbar when available. Test media and new seekbar arriving at different times. Apply muted ranges only when both refer to new recording.

## Required automated feature coverage

Use local fixtures and deterministic mocks for errors, timing, layout, playback, and network races.

- **Ozon.** Check rating and review count ranges below native price filter apply to existing and newly loaded cards. In Ozon Fresh, check **За 30 минут** keeps only marked cards in both ranges. Check resets after search or category changes. Preserve native cart delivery controls.
- **Twitch.** Test `/videos/ID` and `/CHANNEL/video/ID`. Seek into muted range while paused. Check position holds. Resume and check playback skips that range and adjacent muted segments. Check seeks outside muted ranges hold requested position.
- **YouTube.** Check thumbnail feedback shows YouTube confirmation with **Undo** on desktop and mobile. Test **Watched videos** for fully and partially watched videos on Home and channel pages. Check **Audio only** requests audio-only playback on next load. Disable it and check native video request parameters return. Test playlist end and navigation via **Next**, **Previous**, and playlist item.
- **YouTube Music playback.** Check search keeps songs and filters official videos. Test mixed playlists from Home and playlist page. Test initial playback after queue fill, **Next**, auto-advance, and repeat across tail video. Check direct official video links stay stopped. For recommendations ending in clips, expect one native continuation. Check next song selection after load and current song retention if continuation exhausts or fails. Leave and return to named playlist during pending continuation. Check it retains selected song when playable entries arrive.
- **YouTube Music library.** Check bookmark between rating and action menu on desktop and beside title in mobile full player. Test save and remove via shortcut and native menu.
- **YouTube Music lyrics.** On desktop and mobile, check eight-second load deadline and switch between synced and plain lyrics. Test safe track and tab changes during load and persistence through native lyrics refresh. Check timed lyrics requests to `music.youtube.com` omit credentials. Check plain text starts at active synced-line height. Keep text white at synced font size. Check smooth scroll without scrollbar. After scroll input, check following resumes four seconds later. Check control just before desktop volume toggles filling without interrupting synced lyrics. Check active lines change without flash. Check inactive seekable line hover animates to intermediate brightness.
- **YouTube Music lyrics navigation.** Check synced lyrics follow forward and backward seeks. Keep active line above center and spacing at both ends. Check source attribution and two-second follow delay after scroll input. Check mouse, touch, and keyboard seeks preserve playback state. Test fallback to **Up next** without lyrics and restoration of **Lyrics** when available. If user selects **Up next** during fallback, check it stays selected.

## Release

1. Require all three workflows to pass on same `master` commit.
2. Use checked `.user.js` distributions as release assets. Each userscript has its own `@version` sequence.
