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

  function deferLoad(
    owner: object,
    player: object,
    target: string,
    requestedList: string | undefined,
    replay: () => void,
    waitingForRelease?: () => boolean,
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

    function readyToReplay(
      routeList: string | undefined,
      expired: boolean,
    ): boolean {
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
        (expired ||
          track.allowed !== undefined ||
          confirmedTracks.has(target) ||
          playerTrack(player, target) !== undefined)
      );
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
      if (
        onTarget ||
        (waitingForRelease !== undefined && location.href === initialUrl)
      ) {
        if (onTarget) {
          committedList ??= routeList;
          pauseDisplacedSong();
        }

        if (
          readyToReplay(routeList, expired) &&
          waitingForRelease?.() !== true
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
          } catch {
            return;
          }
        }
      },
    };
    pauseDisplacedSong();
  }

  return {
    deferLoad,
    stopDeferredLoad,
    retry: () => {
      deferredLoad?.retry();
    },
  };
}
