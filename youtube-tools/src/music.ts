import { navigation, observeAppTree, read } from "./dom.ts";
import { libraryMutation, musicLibrary } from "./music-library.ts";
import { musicLyrics } from "./music-lyrics.ts";
import { duplicateAttribute, updateDuplicates } from "./music-duplicates.ts";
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
import { savedYear, yearSelector } from "./music-year.ts";
import { albumDetail, releaseFilter } from "./music-release.ts";
const appSelector = "ytmusic-app";
const musicRows =
  "ytmusic-two-row-item-renderer,ytmusic-responsive-list-item-renderer,ytmusic-card-shelf-renderer,ytmusic-player-queue-item";
const albumRows = `:is(${musicRows})[${albumDetail}]`;
const filtered = "data-youtube-tools-video";
const queueSelector = "ytmusic-player-queue,ytmusic-player-queue-item";
export function music(): void {
  const version = () =>
    id(invoke(read(unsafeWindow, "ytcfg"), "get", "INNERTUBE_CLIENT_VERSION"));
  const syncLibrary = musicLibrary();
  const syncLyrics = musicLyrics((video) => {
    const player = video.closest("#movie_player");
    const playing = id(read(invoke(player, "getVideoData"), "video_id"));
    const route = watchId();
    if (route !== undefined && playing !== undefined && route !== playing)
      return;
    return route ?? playing;
  }, version);
  let app: Element | null = null;
  let appLifetime: AbortController | undefined;
  const confirmedTracks = new Map<string, boolean>();
  const years = releaseFilter(version, update, () => {
    refresh();
  });
  const initialYear = savedYear();
  years.select(initialYear);
  const syncYear = yearSelector(initialYear, (year) => {
    years.select(year);
    app?.querySelectorAll(musicRows).forEach(update);
    refresh();
  });

  GM_addStyle(`[${filtered}],[${duplicateAttribute}]{display:none!important}
    :root[${blocked}] ytmusic-player,
    :root[${blocked}] ytmusic-player-bar .content-info-wrapper,
    :root[${blocked}] ytmusic-player-bar .thumbnail-image-wrapper{visibility:hidden!important}`);

  const { updateQueue, navigate, allowVideo, refresh, stopDeferredLoad } =
    playbackSession(() => app, recordTrackType, confirmedTracks, years.status);
  function recordTrackType(
    target: string,
    confirmed: boolean | undefined,
  ): void {
    if (confirmed !== undefined && confirmedTracks.get(target) !== confirmed) {
      confirmedTracks.set(target, confirmed);
      const root = app;
      queueMicrotask(() => {
        if (root?.isConnected === true && root === app) {
          root.querySelectorAll(musicRows).forEach(update);
          updateDuplicates(root, confirmedTracks);
        }
      });
    }
  }

  function update(row: Element): void {
    const candidate = track(read(row, "data"));
    row.toggleAttribute(
      filtered,
      candidate !== undefined &&
        ((confirmedTracks.get(candidate.id) ?? candidate.allowed) !== true ||
          years.status(candidate.id, row) !== "allowed"),
    );
  }

  function collect(node: Node, changed: Set<Element>): void {
    if (!(node instanceof Element)) return;
    if (node.matches(musicRows)) changed.add(node);
    for (const row of node.querySelectorAll(musicRows)) changed.add(row);
  }

  function changedRows(records: readonly MutationRecord[]) {
    const changed = new Set<Element>();
    let albums: Set<Element> | undefined;
    let queueChanged = false;
    for (const record of records) {
      if (record.attributeName === albumDetail && !years.filtering()) continue;
      const element =
        record.target instanceof Element
          ? record.target
          : record.target.parentElement;
      const row = element?.closest(musicRows);
      if (row != null) changed.add(row);
      else if (element !== null) {
        const album = years.changedAlbum(element, record);
        if (album !== undefined) (albums ??= new Set<Element>()).add(album);
      }
      queueChanged ||= Boolean(element?.closest(queueSelector));
      for (const node of record.addedNodes) {
        collect(node, changed);
        if (node instanceof Element)
          queueChanged ||=
            node.matches(queueSelector) ||
            Boolean(node.querySelector(queueSelector));
      }
    }
    if (albums !== undefined)
      for (const album of albums)
        for (const row of album.querySelectorAll(albumRows)) changed.add(row);
    return { changed, queueChanged };
  }

  const observer = new MutationObserver((records) => {
    if (app?.isConnected !== true) return;
    updateQueue();
    syncLyrics(app);
    if (records.some(libraryMutation)) syncLibrary(app);
    if (
      records.some(
        ({ target, addedNodes }) =>
          target instanceof Element &&
          (target.closest("ytmusic-nav-bar") !== null ||
            Array.from(addedNodes).some(
              (node) =>
                node instanceof Element &&
                (node.matches("ytmusic-nav-bar") ||
                  node.querySelector("ytmusic-nav-bar") !== null),
            )),
      )
    )
      syncYear(app);
    const { changed, queueChanged } = changedRows(records);
    for (const row of changed) update(row);

    if (queueChanged) {
      updateDuplicates(app, confirmedTracks);
      refresh();
    }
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
      years.cancel();
      stopDeferredLoad();
    }
    app = root;
    observer.disconnect();
    observeAppTree(lifecycle, app);
    updateQueue();
    syncYear(app);
    syncLyrics(app);
    if (app === null) {
      syncLibrary(null);
      return;
    }
    if (appLifetime === undefined) {
      appLifetime = new AbortController();

      navigation(() => {
        if (years.navigate()) app?.querySelectorAll(musicRows).forEach(update);
        if (app !== null) updateDuplicates(app, confirmedTracks);
        navigate();
      }, appLifetime.signal);
    }
    observer.observe(app, {
      subtree: true,
      childList: true,
      characterData: true,
      attributeFilter: ["href", "selected", albumDetail],
    });
    syncLibrary(app);
    for (const row of app.querySelectorAll(musicRows)) update(row);
    updateDuplicates(app, confirmedTracks);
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
