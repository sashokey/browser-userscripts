import { read } from "./dom.ts";
import {
  type ActivePlayer,
  currentIndex,
  currentList,
  id,
  invoke,
  items,
  playerTrack,
  queueList,
  queueTimeout,
  queueTrack,
  watchId,
  watchList,
} from "./music-tracks.ts";
export type Load = { list: string | undefined; replay?: () => void };
type DeferredLoad = {
  owner: object;
  player: object;
  target: string;
  manual: boolean;
  requestedList: string | undefined;
  replay: () => void;
  waitingForRelease: (() => boolean) | undefined;
};

export function deferredPlayback(
  stillActive: ActivePlayer,
  confirmedTracks: ReadonlyMap<string, boolean>,
  restorePlayback: () => void,
) {
  let deferredLoad: { retry: () => void; cancel: () => void } | undefined;
  function stopDeferredLoad(): void {
    const current = deferredLoad;
    deferredLoad = undefined;
    current?.cancel();
  }

  function deferLoad({
    owner,
    player,
    target,
    manual,
    requestedList,
    replay,
    waitingForRelease,
  }: DeferredLoad): void {
    const list = requestedList ?? currentList();
    const initialUrl = location.href;
    let pausedPrevious = false;
    let selecting = manual;
    let queueExpired = false;
    let committedList: string | undefined;
    function pauseDisplacedSong(): void {
      if (
        (manual &&
          queueTrack(items(owner)[currentIndex(owner)])?.id === target) ||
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

    function readyToReplay(routeList: string | undefined): boolean {
      const row = items(owner)[currentIndex(owner)];
      const track = queueTrack(row);
      const rowList = queueList(row);
      const expectedList = requestedList ?? routeList;

      return (
        track?.id === target &&
        (expectedList === undefined ||
          rowList === expectedList ||
          (rowList === undefined &&
            routeList === expectedList &&
            list === expectedList)) &&
        (queueExpired ||
          track.allowed !== undefined ||
          confirmedTracks.has(target) ||
          playerTrack(player, target) !== undefined)
      );
    }
    function retry(): void {
      if (selecting || deferredLoad?.retry !== retry) return;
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
      if (
        onTarget ||
        (waitingForRelease !== undefined && location.href === initialUrl)
      ) {
        if (onTarget) {
          committedList ??= routeList;
          pauseDisplacedSong();
        }

        if (readyToReplay(routeList)) {
          if (waitingForRelease?.() === true) return;
          stopDeferredLoad();
          replay();
          return;
        }
      }
      if (queueExpired) discard();
    }
    const timeout = setTimeout(() => {
      queueExpired = true;
      retry();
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
          } catch {
            return;
          }
        }
      },
    };
    if (selecting) {
      queueMicrotask(() => {
        selecting = false;
        retry();
      });
    } else pauseDisplacedSong();
  }

  return {
    deferLoad,
    stopDeferredLoad,
    retry: () => {
      deferredLoad?.retry();
    },
  };
}
