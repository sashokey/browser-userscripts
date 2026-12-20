import { read } from "./dom.ts";
import { radioDuplicates } from "./music-duplicates.ts";
import {
  decidePlayback,
  type PlaybackMethod,
  type Selection,
} from "./music-playback.ts";
import {
  block,
  blocked,
  documentRoot,
  id,
  invoke,
  object,
  playerTrack,
  watchId,
  watchList,
  items,
  currentIndex,
  queueTrack,
  queueEntryId,
  queueList,
  isDirectWatch,
} from "./music-tracks.ts";
import { playerHooks } from "./music-player.ts";
import {
  autoplayItems,
  createQueue,
  type Pending,
  skipDirection,
  repeatAll,
  matchesWatch,
} from "./music-queue.ts";
import { deferredPlayback, type Load } from "./music-load.ts";
import type { ReleaseStatus } from "./music-release.ts";

function targetIndex(
  rows: readonly unknown[],
  current: number,
  target: string,
  requestList: string | undefined,
): number {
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
  return matchesTarget(rows[current]) ? current : rows.findIndex(matchesTarget);
}

type QueueTarget = {
  owner: object;
  rows: readonly unknown[];
  next: number;
  routeList: string | undefined;
};

function previousIndex(
  song: Selection,
  { owner, rows, next, routeList }: QueueTarget,
): number | undefined {
  const retained = rows.indexOf(song.item);
  const row = rows[song.index];
  const sameSong = queueTrack(row)?.id === song.id;
  if (routeList === undefined || song.list === routeList) {
    if (retained >= 0) return retained;
    return sameSong ? song.index : -1;
  }
  if (song.list === undefined && retained >= 0) return retained;
  if (
    sameSong &&
    next === rows.length - 1 &&
    next === song.index + 1 &&
    queueList(row) === queueList(song.item) &&
    queueEntryId(row) === queueEntryId(song.item) &&
    autoplayItems(read(owner, "store")) !== undefined
  )
    return song.index;
  return undefined;
}

export function playbackSession(
  currentApp: () => Element | null,
  recordTrackType: (target: string, confirmed: boolean | undefined) => void,
  confirmedTracks: ReadonlyMap<string, boolean>,
  release: (videoId: string) => ReleaseStatus,
) {
  let queue: object | undefined;
  let currentPlayer: object | undefined;
  let previous: Selection | undefined;
  let prior: Selection | undefined;

  const { deferLoad, stopDeferredLoad, retry } = deferredPlayback(
    stillActive,
    confirmedTracks,
    restorePlayback,
  );
  const { guard, watchPlayer, preserveSelection } = playerHooks({
    stillActive,
    stopDeferredLoad,
    playerChanged(owner) {
      const app = currentApp();
      if (app?.isConnected === true && read(app, "queue") === owner)
        updateQueue();
    },
    allow(owner, player, target, method, load) {
      const plan = planPlayback(owner, player, target, method, undefined, load);
      applyPlayback(plan);
      return plan.forward;
    },
  });
  const skips = createQueue(
    stillActive,
    confirmedTracks,
    preserveSelection,
    release,
  );
  const { stopPending, stopDirectClip } = skips;
  function stillActive(owner: object, player: object): boolean {
    const app = currentApp();
    return (
      app?.isConnected === true &&
      queue === owner &&
      currentPlayer === player &&
      read(app, "queue") === owner &&
      read(owner, "playerApi") === player
    );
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
    if (
      (confirmed ?? previous?.id === playing) &&
      release(playing) === "allowed"
    )
      block(false);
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
    const next = targetIndex(rows, current, target, requestList);
    const result = queueTrack(rows[next]);
    const routeList = requestList ?? queueList(rows[next]) ?? watchList();
    const confirmed = verified ?? playerTrack(player, target);
    const known = confirmed ?? confirmedTracks.get(target);
    const duplicate =
      previous !== undefined &&
      previous.list === routeList &&
      previous.item !== rows[next] &&
      next >= 0 &&
      radioDuplicates(owner, rows, confirmedTracks, previous.index)?.has(
        next,
      ) === true;
    const year =
      duplicate || (known ?? result?.allowed) === false
        ? "blocked"
        : release(target);
    const action =
      year === "pending"
        ? load?.replay !== undefined
          ? "defer"
          : "reject"
        : decidePlayback({
            method,
            track: result,
            index: next,
            list: routeList,
            previous,
            confirmed: year === "blocked" ? false : known,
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
      year,
      action,
      forward: action === "play" || action === "prepare",
    } as const;
  }

  type PlaybackPlan = ReturnType<typeof planPlayback>;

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
          deferLoad(
            owner,
            player,
            target,
            load.list,
            load.replay,
            plan.year === "pending"
              ? () => release(target) === "pending"
              : undefined,
          );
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
    const active = skips.current();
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

  function excluded(target: string) {
    return (
      confirmedTracks.get(target) === false || release(target) === "blocked"
    );
  }

  function restorePrevious(plan: PlaybackPlan) {
    const { target, routeList } = plan;
    if (previous?.id === target && excluded(target)) {
      previous = prior !== undefined && !excluded(prior.id) ? prior : undefined;
      prior = undefined;
    }
    const list = routeList ?? previous?.list;
    const old =
      previous === undefined ? undefined : previousIndex(previous, plan);
    if (old === undefined) {
      previous = undefined;
      prior = undefined;
    } else if (previous !== undefined && old >= 0 && old !== previous.index)
      previous = { ...previous, index: old };
    if (previous === undefined || previous.id === target) block(true);
    return { old, list };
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
      requestList,
      verified,
      confirmed,
    } = plan;
    const { old, list } = restorePrevious(plan);
    if (next < 0) {
      stopPending();
      return;
    }
    const step = skipDirection(old, next, rows.length, repeatAll());
    const recoverClip =
      verified === false || (confirmed === false && method === "playVideo");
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

    skips.enqueue(request);
  }
  function updateQueue(): void {
    const value = read(currentApp(), "queue");
    const owner = object(value) ? value : undefined;
    if (owner !== undefined) watchPlayer(owner);
    const playerValue = read(owner, "playerApi");
    const player = object(playerValue) ? playerValue : undefined;
    if (queue !== owner || currentPlayer !== player) {
      queue = owner;
      currentPlayer = player;
      previous = undefined;
      prior = undefined;

      skips.reset();
      stopDeferredLoad();
    }
    if (owner !== undefined && player !== undefined) guard(owner, player);
    retry();
    restorePlayback();
  }

  function allowVideo(player: Element, target: string): boolean {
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
    const allowed =
      plan?.forward ?? (verified === true && release(target) === "allowed");

    return allowed;
  }
  function navigate() {
    skips.navigate();
    retry();
    restorePlayback();
  }
  return {
    updateQueue,
    navigate,
    allowVideo,
    refresh: () => {
      retry();
      skips.refresh();
    },
    stopDeferredLoad,
  };
}
