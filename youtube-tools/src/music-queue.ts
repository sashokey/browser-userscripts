import { read } from "./dom.ts";
import {
  autoplayDuplicates,
  infiniteQueue,
  isRecommendation,
  queueDuplicates,
} from "./music-duplicates.ts";
import { allowsQueueTrack, type Selection } from "./music-playback.ts";
import type { ReleaseStatus } from "./music-release.ts";
import {
  type ActivePlayer,
  block,
  currentIndex,
  currentList,
  id,
  invoke,
  isDirectWatch,
  items,
  queueList,
  queueRenderer,
  queueTimeout,
  queueTrack,
  track,
  watchId,
  watchList,
} from "./music-tracks.ts";
type Refill = {
  tokens: Set<string>;
  request: unknown;
  timeout?: ReturnType<typeof setTimeout>;
};
export type Pending = {
  queue: object;
  player: object;
  id: string;
  index: number;
  manual: boolean;
  previous?: string;
  origin?: Selection;
  list?: string;
  requestedList?: string;
  initialUrl: string;
  refill?: Refill;
  recoverClip?: boolean;
  step: 1 | -1;
};

function matchesListlessStart(request: Pending): boolean {
  if (!isDirectWatch(request.id)) return false;
  if (request.manual) {
    const current = currentIndex(request.queue);
    return (
      current === request.index &&
      queueTrack(items(request.queue)[current])?.id === request.id
    );
  }
  const list = request.list;
  if (list === undefined) return false;
  const from = new URL(request.initialUrl);
  const fromList = from.searchParams.get("list");
  return (
    ((from.pathname === "/playlist" && fromList === list) ||
      (request.requestedList === list &&
        (from.pathname !== "/watch" || fromList !== list))) &&
    queueList(items(request.queue)[currentIndex(request.queue)]) === list
  );
}

export function matchesWatch(request: Pending): boolean {
  if (request.manual && isDirectWatch(request.id))
    return matchesListlessStart(request);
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

export function repeatAll(): boolean {
  return (
    read(document.querySelector("ytmusic-player-bar"), "repeatMode") === "ALL"
  );
}

export function skipDirection(
  from: number | undefined,
  to: number,
  count: number,
  repeat: boolean,
): 1 | -1 {
  if (repeat && from === count - 1 && to === 0) return 1;
  if (repeat && from === 0 && to === count - 1) return -1;
  return from !== undefined && to < from ? -1 : 1;
}

export function hasPendingFetch(owner: object): boolean {
  return Boolean(read(owner, "pendingFetchItemsRequest"));
}

function locateRejected(request: Pending, rows: unknown[]) {
  const owner = request.queue;
  const current = currentIndex(owner);
  const selected = queueTrack(rows[current])?.id;
  const origin = request.refill !== undefined ? request.origin : undefined;
  const atOrigin = current === origin?.index && selected === origin.id;
  const atRejected = current === request.index && selected === request.id;

  if (request.refill !== undefined && !atOrigin && !atRejected) return "cancel";
  if (selected !== request.id && selected !== request.previous && !atOrigin)
    return "wait";
  const rejected =
    selected === request.id || atOrigin
      ? current
      : queueTrack(rows[request.index])?.id === request.id
        ? request.index
        : rows.findIndex((item) => queueTrack(item)?.id === request.id);

  if (rejected < 0) return request.refill !== undefined ? "cancel" : "wait";
  const rejectedList = queueList(rows[rejected]);
  if (
    request.list !== undefined &&
    rejectedList !== undefined &&
    request.list !== rejectedList
  ) {
    return "cancel";
  }
  return rejected;
}
type CheckRelease = (videoId: string) => ReleaseStatus;
type NextTrack = number | "pending" | undefined;

function nextTrack(
  request: Pending,
  rows: unknown[],
  rejected: number,
  repeat: boolean,
  confirmedTracks: ReadonlyMap<string, boolean>,
  release: CheckRelease,
): NextTrack {
  const routeList = watchList();
  const returning =
    request.step === -1 && isRecommendation(request.queue, rows[rejected]);
  const duplicates = queueDuplicates(
    request.queue,
    rows,
    confirmedTracks,
    request.origin?.index ?? -1,
  );
  for (let count = 1; count < rows.length; count++) {
    const next = rejected + count * request.step;
    if (!repeat && (next < 0 || next >= rows.length)) break;
    const index = (next + rows.length) % rows.length;
    const item = rows[index];
    const candidate = queueTrack(item);
    const candidateList = queueList(item);
    if (
      candidate === undefined ||
      duplicates?.has(index) === true ||
      (!returning &&
        request.list !== undefined &&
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

    const status = release(candidate.id);
    if (status === "pending") return "pending";
    if (status === "allowed") return index;
  }
  return undefined;
}

export function queueIndexSetter(store: unknown) {
  const dispatch = read(store, "dispatch");
  if (typeof dispatch !== "function") return;
  return (index: number) => {
    Reflect.apply(dispatch, store, [{ type: "SET_INDEX", payload: index }]);
  };
}

function endpointIndex(item: unknown) {
  return read(
    queueRenderer(item),
    "navigationEndpoint",
    "watchEndpoint",
    "index",
  );
}

function selectTrack(owner: object, rows: readonly unknown[], index: number) {
  const item = rows[index];
  const endpoint = endpointIndex(item);
  if (
    typeof endpoint === "number" &&
    rows.findIndex((row) => endpointIndex(row) === endpoint) !== index
  ) {
    queueIndexSetter(read(owner, "store"))?.(index);
    return;
  }
  invoke(owner, "selectQueueItem", item);
}

function autoplayItems(store: unknown): readonly unknown[] | undefined {
  const state = read(invoke(store, "getState"), "queue");
  if (read(state, "isInfinite") !== false || read(state, "autoplay") !== true)
    return;
  const entries = read(state, "automixItems");
  return Array.isArray(entries) ? entries : undefined;
}

function recommendation(
  store: unknown,
  main: readonly unknown[],
  confirmedTracks: ReadonlyMap<string, boolean>,
  release: CheckRelease,
): HTMLElement | "pending" | undefined {
  const entries = autoplayItems(store);
  if (entries === undefined) return;
  const duplicates = autoplayDuplicates(main, entries, confirmedTracks);
  for (const [index, entry] of entries.entries()) {
    const candidate = queueTrack(entry);
    if (
      candidate === undefined ||
      duplicates.has(main.length + index) ||
      (confirmedTracks.get(candidate.id) ?? candidate.allowed) !== true
    )
      continue;
    const status = release(candidate.id);
    if (status === "pending") return status;
    if (status !== "allowed") continue;
    const rows = document.querySelectorAll(
      "ytmusic-player-queue#queue #automix-contents > ytmusic-player-queue-item",
    );
    for (const row of rows) {
      if (track(read(row, "data"))?.id !== candidate.id) continue;
      return row.querySelector<HTMLElement>("#play-button") ?? undefined;
    }
    return;
  }
  return;
}

type SelectionGuard = (
  request: Pending,
  store: unknown,
  origin: number,
  fetchAt: number | undefined,
) => boolean;
export function createQueue(
  stillActive: ActivePlayer,
  confirmedTracks: ReadonlyMap<string, boolean>,
  preserveSelection: SelectionGuard,
  release: CheckRelease,
) {
  let pending: Pending | undefined;
  let completed:
    { list: string; origin: string; tokens: Set<string> } | undefined;
  function stopPending(): void {
    if (pending?.refill !== undefined) clearTimeout(pending.refill.timeout);
    pending = undefined;
  }

  function stopDirectClip(player: object): void {
    stopPending();
    block(true);
    invoke(player, "pauseVideo");
  }

  function completedTokens(list: string | undefined, origin: Selection) {
    return completed !== undefined &&
      completed.list === list &&
      completed.origin === origin.id
      ? completed.tokens
      : undefined;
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
    const autoplay =
      request.step === 1
        ? recommendation(store, rows, confirmedTracks, release)
        : undefined;
    if (autoplay === "pending") return;
    if (autoplay !== undefined) {
      stopPending();
      if (autoplay.isConnected && stillActive(owner, request.player))
        autoplay.click();
      return;
    }
    const token = id(read(owner, "continuation"));

    const finished = completedTokens(list, origin);
    const shouldFetch =
      request.step === 1 &&
      list !== undefined &&
      infiniteQueue(store) &&
      token !== undefined &&
      finished?.has(token) !== true &&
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
    waitForContinuation(request, origin, token);
  }

  function waitForContinuation(
    request: Pending,
    origin: Selection,
    token: string | undefined,
  ) {
    const { queue: owner, list } = request;
    const native =
      request.step === 1 ? read(owner, "pendingFetchItemsRequest") : undefined;
    if (typeof read(native, "then") !== "function") {
      stopPending();
      return;
    }
    const refill = (request.refill ??= {
      tokens: new Set(),
      request: undefined,
    });
    refill.timeout ??= setTimeout(() => {
      if (pending === request) stopPending();
    }, queueTimeout);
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
      (request.manual ||
        request.list === undefined ||
        location.href !== request.initialUrl) &&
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

    const rejected = locateRejected(request, rows);
    if (rejected === "cancel") {
      stopPending();
      return;
    }
    if (rejected === "wait") return;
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

    const selection = nextTrack(
      request,
      rows,
      rejected,
      repeat,
      confirmedTracks,
      release,
    );
    if (selection === "pending") {
      if (request.refill !== undefined) {
        clearTimeout(request.refill.timeout);
        delete request.refill.timeout;
      }
      return;
    }
    if (selection !== undefined) {
      stopPending();
      if (stillActive(owner, request.player))
        selectTrack(owner, rows, selection);
      return;
    }
    if (!repeat) finishQueueBoundary(request, rows);
  }

  function enqueue(request: Pending) {
    const active = pending;
    if (
      active?.refill !== undefined &&
      active.queue === request.queue &&
      active.player === request.player &&
      active.id === request.id &&
      active.index === request.index &&
      active.step === request.step &&
      active.list === request.list &&
      active.origin === request.origin
    ) {
      if (request.recoverClip === true) active.recoverClip = true;
      queueMicrotask(() => {
        advance(active);
      });
      return;
    }
    stopPending();
    pending = request;
    queueMicrotask(() => {
      advance(request);
    });
  }

  function navigate() {
    if (pending?.manual === true && isDirectWatch(pending.id)) return;
    if (
      pending !== undefined &&
      !matchesWatch(pending) &&
      !matchesListlessStart(pending)
    ) {
      if (isDirectWatch(pending.id)) stopDirectClip(pending.player);
      else stopPending();
    }
  }
  return {
    enqueue,
    stopPending,
    stopDirectClip,
    navigate,
    current: () => pending,
    reset() {
      completed = undefined;
      stopPending();
    },
    refresh: () => {
      if (pending !== undefined) advance(pending);
    },
  };
}
