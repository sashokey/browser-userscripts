import { navigation, observeAppTree, read } from "./dom.ts";
import { libraryMutation, musicLibrary } from "./music-library.ts";
import { musicLyrics } from "./music-lyrics.ts";
import {
  block,
  blocked,
  id,
  invoke,
  watchId,
  track,
  playbackVideo,
} from "./music-tracks.ts";
import { playbackSession } from "./music-session.ts";
const appSelector = "ytmusic-app";
const musicRows =
  "ytmusic-two-row-item-renderer,ytmusic-responsive-list-item-renderer,ytmusic-card-shelf-renderer,ytmusic-player-queue-item";
const filtered = "data-youtube-tools-video";
const queueSelector = "ytmusic-player-queue,ytmusic-player-queue-item";
export function music(): void {
  const syncLibrary = musicLibrary();
  const syncLyrics = musicLyrics(
    (video) => {
      const player = video.closest("#movie_player");
      const playing = id(read(invoke(player, "getVideoData"), "video_id"));
      const route = watchId();
      if (route !== undefined && playing !== undefined && route !== playing)
        return;
      return route ?? playing;
    },
    () =>
      id(
        invoke(read(unsafeWindow, "ytcfg"), "get", "INNERTUBE_CLIENT_VERSION"),
      ),
  );
  let app: Element | null = null;
  let appLifetime: AbortController | undefined;
  const confirmedTracks = new Map<string, boolean>();

  GM_addStyle(`[${filtered}]{display:none!important}
    :root[${blocked}] ytmusic-player,
    :root[${blocked}] ytmusic-player-bar .content-info-wrapper,
    :root[${blocked}] ytmusic-player-bar .thumbnail-image-wrapper{visibility:hidden!important}`);

  const { updateQueue, navigate, allowVideo, refresh, stopDeferredLoad } =
    playbackSession(() => app, recordTrackType, confirmedTracks);
  function recordTrackType(
    target: string,
    confirmed: boolean | undefined,
  ): void {
    if (confirmed !== undefined && confirmedTracks.get(target) !== confirmed) {
      confirmedTracks.set(target, confirmed);
      const root = app;
      queueMicrotask(() => {
        if (root?.isConnected === true && root === app)
          root.querySelectorAll(musicRows).forEach(update);
      });
    }
  }

  function update(row: Element): void {
    const candidate = track(read(row, "data"));
    row.toggleAttribute(
      filtered,
      candidate !== undefined &&
        (confirmedTracks.get(candidate.id) ?? candidate.allowed) !== true,
    );
  }

  function collect(node: Node, changed: Set<Element>): void {
    if (!(node instanceof Element)) return;
    if (node.matches(musicRows)) changed.add(node);
    for (const row of node.querySelectorAll(musicRows)) changed.add(row);
  }

  const observer = new MutationObserver((records) => {
    if (app?.isConnected !== true) return;
    updateQueue();
    syncLyrics(app);
    if (records.some(libraryMutation)) syncLibrary(app);
    const changed = new Set<Element>();
    let queueChanged = false;
    for (const record of records) {
      const element =
        record.target instanceof Element
          ? record.target
          : record.target.parentElement;
      const row = element?.closest(musicRows);
      if (row != null) changed.add(row);
      queueChanged ||= Boolean(element?.closest(queueSelector));
      for (const node of record.addedNodes) {
        collect(node, changed);
        if (node instanceof Element)
          queueChanged ||=
            node.matches(queueSelector) ||
            Boolean(node.querySelector(queueSelector));
      }
    }
    for (const row of changed) update(row);

    if (queueChanged) refresh();
  });
  const lifecycle = new MutationObserver(() => {
    if (app?.isConnected !== true) attach();
    else observeAppTree(lifecycle, app);
  });

  function attach(): void {
    const root = document.querySelector(appSelector);
    if (root !== app) {
      appLifetime?.abort();
      appLifetime = undefined;
      confirmedTracks.clear();
      stopDeferredLoad();
    }
    app = root;
    observer.disconnect();
    observeAppTree(lifecycle, app);
    updateQueue();
    syncLyrics(app);
    if (app === null) {
      syncLibrary(null);
      return;
    }
    if (appLifetime === undefined) {
      appLifetime = new AbortController();

      navigation(navigate, appLifetime.signal);
    }
    observer.observe(app, {
      subtree: true,
      childList: true,
      characterData: true,
    });
    syncLibrary(app);
    for (const row of app.querySelectorAll(musicRows)) update(row);
  }

  block(watchId() !== undefined);
  attach();
  document.addEventListener(
    "play",
    (event) => {
      const video = event.target;
      if (!(video instanceof HTMLVideoElement)) return;
      const player = video.closest("#movie_player");
      if (player === null || player.classList.contains("ad-showing")) return;
      updateQueue();
      const playing = playbackVideo(player);
      if (playing === null) {
        video.pause();
        return;
      }
      const target = playing ?? watchId();
      if (target === undefined) return;

      const allowed = allowVideo(player, target);
      block(!allowed);
      if (!allowed) video.pause();
    },
    true,
  );
}
