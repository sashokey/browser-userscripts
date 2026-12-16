import {
  allowsQueueTrack,
  decidePlayback,
  playbackMethods,
  type PlaybackMethod,
  type Selection,
  type Track,
} from "./music-playback.ts";
import { navigation, observeAppTree, read } from "./dom.ts";
import { libraryItem, libraryMutation, musicLibrary } from "./music-library.ts";
import { musicLyrics } from "./music-lyrics.ts";

const audioTracks = new Set([
  "MUSIC_VIDEO_TYPE_ATV",
  "MUSIC_VIDEO_TYPE_PRIVATELY_OWNED_TRACK",
]);
const appSelector = "ytmusic-app";
const musicRows =
  "ytmusic-two-row-item-renderer,ytmusic-responsive-list-item-renderer,ytmusic-card-shelf-renderer,ytmusic-player-queue-item";
const filtered = "data-youtube-tools-video";
const blocked = "data-youtube-tools-blocked";
const queueSelector = "ytmusic-player-queue,ytmusic-player-queue-item";
const queueTimeout = 8000;

type Refill = {
  tokens: Set<string>;
  request: unknown;
  timeout: ReturnType<typeof setTimeout>;
};
type Pending = {
  queue: object;
  player: object;
  id: string;
  index: number;
  previous?: string;
  origin?: Selection;
  list?: string;
  requestedList?: string;
  initialUrl: string;
  refill?: Refill;
  recoverClip?: boolean;
  step: 1 | -1;
};
type Guard = {
  owner: object;
  original: unknown;
  wrapper: unknown;
  get?: () => unknown;
};
type Load = { list: string | undefined; replay?: () => void };

function ownProperty(
  owner: object,
  key: string,
): PropertyDescriptor | undefined {
  try {
    return Object.getOwnPropertyDescriptor(owner, key);
  } catch {}
  return undefined;
}

function observeAssignment(
  owner: object,
  key: string,
  property: PropertyDescriptor | undefined,
  get: () => unknown,
  update: (value: unknown) => void,
): boolean {
  if (property?.configurable !== true || property.writable !== true)
    return false;
  try {
    return Reflect.defineProperty(owner, key, {
      configurable: true,
      enumerable: property.enumerable ?? false,
      get,
      set(this: object, value: unknown) {
        if (this === owner) update(value);
        else
          Object.defineProperty(this, key, {
            value,
            configurable: true,
            enumerable: true,
            writable: true,
          });
      },
    });
  } catch {
    return false;
  }
}

function object(value: unknown): value is object {
  return value !== null && typeof value === "object";
}

function invoke(owner: unknown, key: string, ...args: unknown[]): unknown {
  const method = read(owner, key);
  if (typeof method !== "function") return;
  try {
    return Reflect.apply(method, owner, args);
  } catch {}
  return undefined;
}

function id(value: unknown): string | undefined {
  if (typeof value === "string" && value.length > 0) return value;
  return undefined;
}

function videoArgument(value: unknown): string | undefined {
  return id(read(value, "video_id")) ?? id(read(value, "videoId"));
}

function playlistArgument(value: unknown): string | undefined {
  return (
    id(read(value, "playlist_id")) ??
    id(read(value, "playlistId")) ??
    id(read(value, "list"))
  );
}

function savedTrack(data: unknown): boolean {
  return libraryItem(read(data, "menu", "menuRenderer")) !== undefined;
}

function track(data: unknown): Track | undefined {
  const endpoints = [
    read(data, "navigationEndpoint", "watchEndpoint"),
    read(data, "onTap", "watchEndpoint"),
    read(
      data,
      "flexColumns",
      "0",
      "musicResponsiveListItemFlexColumnRenderer",
      "text",
      "runs",
      "0",
      "navigationEndpoint",
      "watchEndpoint",
    ),
  ];
  const videoId =
    id(read(data, "videoId")) ??
    id(read(data, "playlistItemData", "videoId")) ??
    endpoints.map((endpoint) => id(read(endpoint, "videoId"))).find(Boolean);
  if (videoId === undefined) return;
  for (const endpoint of endpoints) {
    if (read(endpoint, "videoId") !== videoId) continue;
    const kind = read(
      endpoint,
      "watchEndpointMusicSupportedConfigs",
      "watchEndpointMusicConfig",
      "musicVideoType",
    );
    if (typeof kind === "string")
      return { id: videoId, allowed: audioTracks.has(kind) };
  }
  return { id: videoId, allowed: savedTrack(data) || undefined };
}

function queueRenderer(item: unknown): unknown {
  return (
    read(item, "playlistPanelVideoRenderer") ??
    read(
      item,
      "playlistPanelVideoWrapperRenderer",
      "primaryRenderer",
      "playlistPanelVideoRenderer",
    )
  );
}

function queueTrack(item: unknown): Track | undefined {
  return track(queueRenderer(item));
}

function queueList(item: unknown): string | undefined {
  return id(
    read(
      queueRenderer(item),
      "navigationEndpoint",
      "watchEndpoint",
      "playlistId",
    ),
  );
}

function items(queue: object): unknown[] {
  const list = invoke(queue, "getItems");
  return Array.isArray(list) ? list : [];
}

function currentIndex(queue: object): number {
  const index = invoke(queue, "getCurrentItemIndex");
  return typeof index === "number" && Number.isSafeInteger(index) ? index : -1;
}

function playerTrack(player: unknown, candidate: string): boolean | undefined {
  try {
    const details = read(invoke(player, "getPlayerResponse"), "videoDetails");
    if (read(details, "videoId") !== candidate) return;
    const kind = read(details, "musicVideoType");
    if (typeof kind === "string") return audioTracks.has(kind);
  } catch {}
  return undefined;
}

function watchId(): string | undefined {
  if (location.pathname !== "/watch") return;
  return id(new URLSearchParams(location.search).get("v"));
}

function currentList(): string | undefined {
  if (location.pathname !== "/watch" && location.pathname !== "/playlist")
    return;
  return id(new URLSearchParams(location.search).get("list"));
}

function watchList(): string | undefined {
  if (location.pathname === "/watch") return currentList();
  return undefined;
}

function documentRoot(): Element | null {
  return document.documentElement;
}

function playbackVideo(player: unknown): string | null | undefined {
  const playing = id(read(invoke(player, "getVideoData"), "video_id"));
  const direct =
    documentRoot()?.hasAttribute(blocked) === true && watchList() === undefined
      ? watchId()
      : undefined;
  if (direct === undefined) return playing;
  if (playing !== undefined && playing !== direct) return null;
  const response = id(
    read(invoke(player, "getPlayerResponse"), "videoDetails", "videoId"),
  );
  return response !== undefined && response !== direct ? null : direct;
}

function matchesListlessStart(request: Pending): boolean {
  const list = request.list;
  if (
    list === undefined ||
    watchId() !== request.id ||
    watchList() !== undefined
  )
    return false;
  const from = new URL(request.initialUrl);
  const fromList = from.searchParams.get("list");
  return (
    ((from.pathname === "/playlist" && fromList === list) ||
      (request.requestedList === list &&
        (from.pathname !== "/watch" || fromList !== list))) &&
    queueList(items(request.queue)[currentIndex(request.queue)]) === list
  );
}

function matchesWatch(request: Pending): boolean {
  const video = watchId();
  const list = currentList();
  return (
    location.href === request.initialUrl ||
    (video === undefined
      ? list === undefined || list === request.list
      : list === request.list &&
        (video === request.origin?.id || video === request.id))
  );
}

function infiniteQueue(store: unknown): boolean {
  return read(invoke(store, "getState"), "queue", "isInfinite") === true;
}

function repeatAll(): boolean {
  return (
    read(document.querySelector("ytmusic-player-bar"), "repeatMode") === "ALL"
  );
}

function skipDirection(
  from: number | undefined,
  to: number,
  count: number,
  repeat: boolean,
): 1 | -1 {
  if (repeat && from === count - 1 && to === 0) return 1;
  if (repeat && from === 0 && to === count - 1) return -1;
  return from !== undefined && to < from ? -1 : 1;
}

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
  let queue: object | undefined;
  let currentPlayer: object | undefined;
  let previous: Selection | undefined;
  let prior: Selection | undefined;
  let pending: Pending | undefined;
  let deferredLoad: { retry: () => void; cancel: () => void } | undefined;
  let preservingPlayer: object | undefined;
  let mediaRestore: { request: Pending; song: string } | undefined;
  let completed:
    { list: string; origin: string; tokens: Set<string> } | undefined;
  const patched = new WeakMap<object, Map<string, Guard>>();
  const watchedPlayers = new WeakMap<object, () => unknown>();
  const confirmedTracks = new Map<string, boolean>();

  GM_addStyle(`[${filtered}]{display:none!important}
    :root[${blocked}] ytmusic-player,
    :root[${blocked}] ytmusic-player-bar .content-info-wrapper,
    :root[${blocked}] ytmusic-player-bar .thumbnail-image-wrapper{visibility:hidden!important}`);

  function block(value: boolean): void {
    documentRoot()?.toggleAttribute(blocked, value);
  }

  function stillActive(owner: object, player: object): boolean {
    return (
      app?.isConnected === true &&
      queue === owner &&
      currentPlayer === player &&
      read(app, "queue") === owner &&
      read(owner, "playerApi") === player
    );
  }

  function stopPending(): void {
    if (pending?.refill !== undefined) clearTimeout(pending.refill.timeout);
    pending = undefined;
  }

  function stopDeferredLoad(): void {
    const current = deferredLoad;
    deferredLoad = undefined;
    current?.cancel();
  }

  function restorePlayback(): void {
    if (
      documentRoot()?.hasAttribute(blocked) !== true ||
      queue === undefined ||
      currentPlayer === undefined ||
      !stillActive(queue, currentPlayer)
    )
      return;
    const watching = watchId();
    const playing = id(read(invoke(currentPlayer, "getVideoData"), "video_id"));
    if (
      playing === undefined ||
      (watching !== undefined && watching !== playing)
    )
      return;
    const confirmed =
      confirmedTracks.get(playing) ?? playerTrack(currentPlayer, playing);
    if (confirmed ?? previous?.id === playing) block(false);
  }

  function deferLoad(
    owner: object,
    player: object,
    target: string,
    requestedList: string | undefined,
    replay: () => void,
  ): void {
    const list = requestedList ?? currentList();
    const initialUrl = location.href;
    let pausedPrevious = false;
    let committedList: string | undefined;
    const retry = () => {
      resume(false);
    };
    function pauseDisplacedSong(): void {
      if (
        pausedPrevious ||
        requestedList !== undefined ||
        watchList() !== undefined ||
        watchId() !== target
      )
        return;
      const playing = id(read(invoke(player, "getVideoData"), "video_id"));
      if (playing === undefined || playing === target) return;
      pausedPrevious = true;
      invoke(player, "pauseVideo");
    }
    function discard(): void {
      stopDeferredLoad();
      restorePlayback();
    }
    function resume(expired: boolean): void {
      if (deferredLoad?.retry !== retry) return;
      const routeList = watchList();
      const onTarget =
        watchId() === target &&
        (committedList !== undefined
          ? routeList === committedList
          : requestedList === undefined ||
            routeList === undefined ||
            routeList === requestedList);
      const opening =
        location.pathname === "/playlist" &&
        list !== undefined &&
        currentList() === list;
      if (
        !stillActive(owner, player) ||
        (!onTarget &&
          !opening &&
          (committedList !== undefined || location.href !== initialUrl))
      ) {
        discard();
        return;
      }
      if (onTarget) {
        committedList ??= routeList;
        pauseDisplacedSong();
        const row = items(owner)[currentIndex(owner)];
        const track = queueTrack(row);
        const rowList = queueList(row);
        const expectedList = requestedList ?? routeList;
        if (
          track?.id === target &&
          (expectedList === undefined ||
            rowList === expectedList ||
            (rowList === undefined &&
              routeList === expectedList &&
              list === expectedList)) &&
          (expired ||
            track.allowed !== undefined ||
            confirmedTracks.has(target) ||
            playerTrack(player, target) !== undefined)
        ) {
          stopDeferredLoad();
          replay();
          return;
        }
      }
      if (expired) discard();
    }
    const timeout = setTimeout(() => {
      resume(true);
    }, queueTimeout);
    const unsubscribe = invoke(read(owner, "store"), "subscribe", () => {
      queueMicrotask(retry);
    });
    deferredLoad = {
      retry,
      cancel() {
        clearTimeout(timeout);
        if (typeof unsubscribe === "function") {
          try {
            Reflect.apply(unsubscribe, undefined, []);
          } catch {}
        }
      },
    };
    pauseDisplacedSong();
  }

  function isDirectWatch(target: string): boolean {
    return watchId() === target && watchList() === undefined;
  }

  function stopDirectClip(player: object): void {
    stopPending();
    block(true);
    invoke(player, "pauseVideo");
  }

  function hasPendingFetch(owner: object): boolean {
    return Boolean(read(owner, "pendingFetchItemsRequest"));
  }

  function preserveSelection(
    request: Pending,
    store: unknown,
    origin: number,
    fetchAt: number | undefined,
  ): boolean {
    const { queue: owner, player } = request;
    const current = currentIndex(owner);
    const song = request.origin?.id;
    const recover =
      request.recoverClip === true &&
      song !== undefined &&
      read(invoke(player, "getVideoData"), "video_id") !== song;
    if (fetchAt === undefined && current === origin && !recover) return true;
    const dispatch = read(store, "dispatch");
    const guards = patched.get(player);
    if (
      typeof dispatch !== "function" ||
      guards?.has("loadVideoByPlayerVars") !== true ||
      playbackMethods.some((name) => {
        const method = read(player, name);
        return (
          typeof method === "function" && method !== guards.get(name)?.wrapper
        );
      })
    )
      return false;
    const select = (index: number) => {
      Reflect.apply(dispatch, store, [{ type: "SET_INDEX", payload: index }]);
    };
    preservingPlayer = player;
    try {
      try {
        if (fetchAt !== undefined) {
          if (current === fetchAt) select(origin);
          if (!hasPendingFetch(owner)) select(fetchAt);
        } else if (recover && current === origin) {
          select(request.index);
        }
      } finally {
        if (stillActive(owner, player) && currentIndex(owner) !== origin) {
          if (recover) mediaRestore = { request, song };
          select(origin);
        }
      }
      return currentIndex(owner) === origin;
    } catch {
      return false;
    } finally {
      preservingPlayer = undefined;
      mediaRestore = undefined;
    }
  }

  function finishQueueBoundary(request: Pending, rows: unknown[]): void {
    const { queue: owner, origin, list } = request;
    if (
      origin === undefined ||
      !matchesWatch(request) ||
      Math.sign(request.index - origin.index) !== request.step ||
      queueTrack(rows[origin.index])?.id !== origin.id
    ) {
      if (request.refill !== undefined) stopPending();
      return;
    }
    const store = read(owner, "store");
    const token = id(read(owner, "continuation"));
    const finished =
      completed !== undefined &&
      completed.list === list &&
      completed.origin === origin.id
        ? completed
        : undefined;
    const shouldFetch =
      request.step === 1 &&
      list !== undefined &&
      infiniteQueue(store) &&
      token !== undefined &&
      finished?.tokens.has(token) !== true &&
      request.refill?.tokens.has(token) !== true &&
      !hasPendingFetch(owner);
    if (
      !preserveSelection(
        request,
        store,
        origin.index,
        shouldFetch ? rows.length - 1 : undefined,
      )
    ) {
      stopPending();
      return;
    }
    const native =
      request.step === 1 ? read(owner, "pendingFetchItemsRequest") : undefined;
    if (typeof read(native, "then") !== "function") {
      stopPending();
      return;
    }
    const refill = (request.refill ??= {
      tokens: new Set(),
      request: undefined,
      timeout: setTimeout(() => {
        if (pending === request) stopPending();
      }, queueTimeout),
    });
    if (refill.request === native) return;
    refill.request = native;
    if (token !== undefined) refill.tokens.add(token);
    void Promise.resolve(native)
      .then(() => {
        if (pending !== request || refill.request !== native) return;
        if (
          token !== undefined &&
          list !== undefined &&
          matchesWatch(request)
        ) {
          if (completed?.list !== list || completed.origin !== origin.id)
            completed = { list, origin: origin.id, tokens: new Set() };
          completed.tokens.add(token);
        }
        advance(request);
      })
      .catch(() => {
        if (pending === request && refill.request === native) stopPending();
      });
  }

  function advance(request: Pending): void {
    if (pending !== request) return;
    const owner = request.queue;
    if (!stillActive(owner, request.player)) {
      stopPending();
      return;
    }
    const listlessStart = matchesListlessStart(request);
    if (
      !listlessStart &&
      (request.list === undefined || location.href !== request.initialUrl) &&
      isDirectWatch(request.id)
    ) {
      stopDirectClip(request.player);
      return;
    }
    if (!listlessStart && !matchesWatch(request)) {
      stopPending();
      return;
    }
    const rows = items(owner);
    const current = currentIndex(owner);
    const selected = queueTrack(rows[current])?.id;
    const origin = request.refill !== undefined ? request.origin : undefined;
    const atOrigin = current === origin?.index && selected === origin.id;
    const atRejected = current === request.index && selected === request.id;
    if (request.refill !== undefined && !atOrigin && !atRejected) {
      stopPending();
      return;
    }
    if (selected !== request.id && selected !== request.previous && !atOrigin)
      return;
    const rejected =
      selected === request.id || atOrigin
        ? current
        : queueTrack(rows[request.index])?.id === request.id
          ? request.index
          : rows.findIndex((item) => queueTrack(item)?.id === request.id);
    if (rejected < 0) {
      if (request.refill !== undefined) stopPending();
      return;
    }
    const rejectedList = queueList(rows[rejected]);
    if (
      request.list !== undefined &&
      rejectedList !== undefined &&
      request.list !== rejectedList
    ) {
      stopPending();
      return;
    }
    const repeat = repeatAll();
    if (request.refill === undefined && rejected !== request.index) {
      request.index = rejected;
      request.step = skipDirection(
        request.origin?.index,
        rejected,
        rows.length,
        repeat,
      );
    }
    const routeList = watchList();
    for (let count = 1; count < rows.length; count++) {
      const next = rejected + count * request.step;
      if (!repeat && (next < 0 || next >= rows.length)) break;
      const index = (next + rows.length) % rows.length;
      const item = rows[index];
      const candidate = queueTrack(item);
      const candidateList = queueList(item);
      if (
        candidate === undefined ||
        (request.list !== undefined &&
          candidateList !== undefined &&
          request.list !== candidateList) ||
        !(
          confirmedTracks.get(candidate.id) ??
          allowsQueueTrack(
            candidate,
            index,
            candidateList ?? routeList,
            request.origin,
          )
        )
      )
        continue;
      const select = read(owner, "selectQueueItem");
      stopPending();
      if (typeof select === "function" && stillActive(owner, request.player))
        Reflect.apply(select, owner, [item]);
      return;
    }
    if (!repeat) finishQueueBoundary(request, rows);
  }

  function planPlayback(
    owner: object,
    player: object,
    target: string,
    method: PlaybackMethod,
    verified?: boolean,
    load?: Load,
  ) {
    const rows = items(owner);
    const current = currentIndex(owner);
    const selected = queueTrack(rows[current]);
    const requestList = load?.list;
    const matchesTarget = (row: unknown) => {
      if (queueTrack(row)?.id !== target) return false;
      const list = queueList(row);
      return (
        requestList === undefined ||
        requestList === list ||
        (list === undefined &&
          watchId() === target &&
          watchList() === requestList)
      );
    };
    const next = matchesTarget(rows[current])
      ? current
      : rows.findIndex(matchesTarget);
    const result = queueTrack(rows[next]);
    const routeList = requestList ?? queueList(rows[next]) ?? watchList();
    const confirmed = verified ?? playerTrack(player, target);
    const action = decidePlayback({
      method,
      track: result,
      index: next,
      list: routeList,
      previous,
      confirmed: confirmed ?? confirmedTracks.get(target),
      direct: requestList === undefined && isDirectWatch(target),
      canReplay: load?.replay !== undefined,
    });
    return {
      owner,
      player,
      target,
      method,
      load,
      verified,
      confirmed,
      rows,
      current,
      selected,
      next,
      routeList,
      requestList,
      action,
      forward: action === "play" || action === "prepare",
    } as const;
  }

  type PlaybackPlan = ReturnType<typeof planPlayback>;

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

  function applyPlayback(plan: PlaybackPlan): void {
    const { owner, player, target, load } = plan;
    recordTrackType(target, plan.confirmed);
    switch (plan.action) {
      case "prepare":
      case "reject":
        return;
      case "play":
        acceptSong(plan);
        return;
      case "pause":
        stopDirectClip(player);
        return;
      case "defer":
        if (load?.replay !== undefined)
          deferLoad(owner, player, target, load.list, load.replay);
        stopPending();
        if (
          previous === undefined ||
          previous.id === target ||
          watchId() === target
        )
          block(true);
        return;
      case "skip":
        skipClip(plan);
    }
  }

  function acceptSong(plan: PlaybackPlan): void {
    const { method, target, current, routeList, rows, next } = plan;
    block(false);
    const active = pending;
    if (
      method === "playVideo" &&
      active?.origin?.id === target &&
      (current === active.origin.index || current === active.index) &&
      matchesWatch(active)
    )
      return;
    stopPending();
    if (previous?.list !== routeList) prior = undefined;
    else if (previous?.id !== target) prior = previous;
    previous = {
      id: target,
      index: next,
      item: rows[next],
      ...(routeList !== undefined ? { list: routeList } : {}),
    };
  }

  function skipClip(plan: PlaybackPlan): void {
    const {
      owner,
      player,
      target,
      method,
      rows,
      selected,
      next,
      routeList,
      requestList,
      verified,
      confirmed,
    } = plan;
    if (confirmedTracks.get(target) === false && previous?.id === target) {
      previous =
        prior !== undefined && confirmedTracks.get(prior.id) !== false
          ? prior
          : undefined;
      prior = undefined;
    }
    const list = routeList ?? previous?.list;
    const retained = previous !== undefined ? rows.indexOf(previous.item) : -1;
    if (
      previous !== undefined &&
      list !== undefined &&
      previous.list !== list &&
      (previous.list !== undefined || retained < 0)
    ) {
      previous = undefined;
      prior = undefined;
    }
    if (previous === undefined || previous.id === target) block(true);
    const old =
      previous === undefined
        ? undefined
        : retained >= 0
          ? retained
          : queueTrack(rows[previous.index])?.id === previous.id
            ? previous.index
            : -1;
    if (
      previous !== undefined &&
      old !== undefined &&
      old >= 0 &&
      old !== previous.index
    )
      previous = { ...previous, index: old };
    if (next < 0) {
      stopPending();
      return;
    }
    const step = skipDirection(old, next, rows.length, repeatAll());
    const recoverClip =
      verified === false || (confirmed === false && method === "playVideo");
    const active = pending;
    if (
      active?.refill !== undefined &&
      active.queue === owner &&
      active.player === player &&
      active.id === target &&
      active.index === next &&
      active.step === step &&
      active.list === list &&
      active.origin === previous
    ) {
      if (recoverClip) active.recoverClip = true;
      queueMicrotask(() => {
        advance(active);
      });
      return;
    }
    stopPending();
    const request: Pending = {
      queue: owner,
      player,
      id: target,
      index: next,
      ...(selected !== undefined ? { previous: selected.id } : {}),
      ...(previous !== undefined ? { origin: previous } : {}),
      ...(list !== undefined ? { list } : {}),
      ...(requestList !== undefined ? { requestedList: requestList } : {}),
      initialUrl: location.href,
      ...(recoverClip ? { recoverClip: true } : {}),
      step,
    };
    pending = request;
    queueMicrotask(() => {
      advance(request);
    });
  }

  function guard(owner: object, player: object): void {
    let methods = patched.get(player);
    if (methods === undefined) {
      methods = new Map();
      patched.set(player, methods);
    }
    for (const name of playbackMethods) {
      const descriptor = ownProperty(player, name);
      const last = methods.get(name);
      if (last?.get !== undefined && descriptor?.get === last.get) {
        last.owner = owner;
        continue;
      }
      if (descriptor !== undefined && descriptor.writable !== true) continue;
      const current = read(player, name);
      if (last !== undefined && last.wrapper === current) {
        last.owner = owner;
        continue;
      }
      if (typeof current !== "function") continue;
      const entry: Guard = { owner, original: undefined, wrapper: undefined };
      function wrap(value: unknown): unknown {
        entry.original = value;
        if (typeof value !== "function") return value;
        return new Proxy(value, {
          apply(method, receiver: unknown, args: unknown[]) {
            const owner = entry.owner;
            if (stillActive(owner, player)) {
              const playing =
                name === "playVideo" ? playbackVideo(player) : undefined;
              if (playing === null) return;
              const target =
                name === "playVideo"
                  ? (playing ??
                    queueTrack(items(owner)[currentIndex(owner)])?.id ??
                    watchId())
                  : videoArgument(args[0]);
              if (preservingPlayer === player) {
                const restore = mediaRestore;
                if (
                  name !== "loadVideoByPlayerVars" ||
                  restore === undefined ||
                  target !== restore.song
                )
                  return;
                mediaRestore = undefined;
                const result: unknown = Reflect.apply(method, receiver, args);
                restore.request.recoverClip = false;
                block(false);
                return result;
              }
              let load: Load | undefined;
              if (name === "loadVideoByPlayerVars") {
                stopDeferredLoad();
                if (target !== undefined) {
                  const suppliedList = playlistArgument(args[0]);
                  const list =
                    suppliedList ??
                    (location.pathname === "/playlist"
                      ? currentList()
                      : undefined);
                  const replay = () => {
                    if (
                      videoArgument(args[0]) !== target ||
                      playlistArgument(args[0]) !== suppliedList
                    )
                      return;
                    guard(owner, player);
                    const current = patched.get(player)?.get(name);
                    const original = current?.original;
                    if (
                      typeof original !== "function" ||
                      read(player, name) !== current?.wrapper
                    )
                      return;
                    const retry = planPlayback(
                      owner,
                      player,
                      target,
                      name,
                      undefined,
                      { list },
                    );
                    applyPlayback(retry);
                    if (retry.forward) Reflect.apply(original, receiver, args);
                  };
                  load = { list, replay };
                }
              }
              if (target !== undefined) {
                const plan = planPlayback(
                  owner,
                  player,
                  target,
                  name,
                  undefined,
                  load,
                );
                applyPlayback(plan);
                if (!plan.forward) return;
              }
            }
            const result: unknown = Reflect.apply(method, receiver, args);
            return result;
          },
        });
      }
      entry.wrapper = wrap(current);
      const get = () => entry.wrapper;
      if (
        observeAssignment(player, name, descriptor, get, (replacement) => {
          if (replacement !== entry.wrapper) entry.wrapper = wrap(replacement);
        })
      ) {
        entry.get = get;
        methods.set(name, entry);
        continue;
      }
      try {
        if (Reflect.set(player, name, entry.wrapper)) methods.set(name, entry);
      } catch {}
    }
  }

  function watchPlayer(owner: object): void {
    const property = ownProperty(owner, "playerApi");
    const installed = watchedPlayers.get(owner);
    if (installed !== undefined && property?.get === installed) return;
    let value = read(owner, "playerApi");
    const get = () => value;
    if (
      observeAssignment(owner, "playerApi", property, get, (replacement) => {
        if (replacement === value) return;
        value = replacement;
        if (app?.isConnected === true && read(app, "queue") === owner)
          updateQueue();
      })
    )
      watchedPlayers.set(owner, get);
  }

  function updateQueue(): void {
    const value = read(app, "queue");
    const owner = object(value) ? value : undefined;
    if (owner !== undefined) watchPlayer(owner);
    const playerValue = read(owner, "playerApi");
    const player = object(playerValue) ? playerValue : undefined;
    if (queue !== owner || currentPlayer !== player) {
      queue = owner;
      currentPlayer = player;
      previous = undefined;
      prior = undefined;
      completed = undefined;
      stopPending();
      stopDeferredLoad();
    }
    if (owner !== undefined && player !== undefined) guard(owner, player);
    deferredLoad?.retry();
    restorePlayback();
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
    if (pending !== undefined && queueChanged) advance(pending);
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
      navigation(() => {
        if (
          pending !== undefined &&
          !matchesWatch(pending) &&
          !matchesListlessStart(pending)
        ) {
          if (isDirectWatch(pending.id)) stopDirectClip(pending.player);
          else stopPending();
        }
        deferredLoad?.retry();
        restorePlayback();
      }, appLifetime.signal);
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
      const verified = playerTrack(player, target);
      const plan =
        queue !== undefined
          ? planPlayback(
              queue,
              currentPlayer ?? player,
              target,
              "playVideo",
              verified,
            )
          : undefined;
      if (plan !== undefined) applyPlayback(plan);
      const allowed = plan?.forward ?? verified ?? false;
      block(!allowed);
      if (!allowed) video.pause();
    },
    true,
  );
}
