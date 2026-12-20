import { mobile, read } from "./dom.ts";
import { message } from "./language.ts";
import { enabled, listen } from "./state.ts";
import {
  keepControlsAvailable,
  restorePausedFrame,
  watchPlayerChanges,
} from "./audio-output.ts";

const switchDeadlineMs = 1200;
const loadDeadlineMs = 60000;
const controlsDeadlineMs = 2500;
const endMarginSeconds = 0.5;
const mobileSheet = "#bottom-sheet";
type RecentChoice = { id: string; audioOnly: boolean; until: number };

function showPendingNotice(): () => void {
  const notice = document.createElement("div");
  notice.className = "ytt-audio-notice";
  if (mobile) notice.classList.add("ytt-audio-notice-mobile");
  notice.setAttribute("role", "status");
  notice.setAttribute("aria-live", "polite");
  (document.fullscreenElement ?? document.body).append(notice);
  notice.textContent = message("awaitingSound");
  const timer = window.setTimeout(dismiss, 3000);
  function dismiss(): void {
    window.clearTimeout(timer);
    notice.remove();
  }
  return dismiss;
}

function call(player: HTMLElement, name: string, ...args: unknown[]): unknown {
  const method: unknown = Reflect.get(player, name);
  if (typeof method !== "function") return undefined;
  return Reflect.apply(method, player, args);
}

function playingRecording(player: HTMLElement, id: string): boolean {
  if (
    player.classList.contains("ad-showing") ||
    call(player, "getAdState") !== -1
  )
    return false;
  const data = call(player, "getVideoData");
  return (
    read(data, "video_id") === id &&
    read(data, "isPlayable") === true &&
    read(data, "isLive") === false &&
    read(data, "isWindowedLive") !== true &&
    read(data, "allowLiveDvr") !== true &&
    read(data, "isPremiere") !== true
  );
}

function beforePlayback(state: number, video: HTMLVideoElement) {
  if (video.currentTime !== 0) return;
  if (state === -1) return "starting";
  if (
    video.paused &&
    !video.seeking &&
    video.readyState === 0 &&
    video.videoWidth === 0
  )
    return "cued";
  return;
}

function sourceState(player: HTMLElement, video: HTMLVideoElement) {
  const state = call(player, "getPlayerState");
  if (video.ended || video.error !== null) return;
  if (state === -1 || state === 5) return beforePlayback(state, video);
  if (state !== 1 && state !== 2 && state !== 3) return;
  if (video.readyState === 0 && Number.isNaN(video.duration)) return "pending";
  if (
    !Number.isFinite(video.duration) ||
    !Number.isFinite(video.currentTime) ||
    video.currentTime < 0 ||
    video.duration - video.currentTime <= endMarginSeconds
  )
    return;
  if (
    video.seeking ||
    video.readyState < 2 ||
    (video.paused ? state !== 2 : state !== 1)
  )
    return "pending";
  const stats = call(player, "getVideoStats");
  const format = read(stats, "fmt");
  const audio = read(stats, "afmt");
  if (
    typeof format !== "string" ||
    !/^(?:0|[1-9]\d*)$/.test(format) ||
    typeof audio !== "string" ||
    !/^[1-9]\d*$/.test(audio)
  )
    return;
  return format === "0" ? "audio" : "video";
}

function watchId() {
  if (
    location.pathname !== "/watch" ||
    document.pictureInPictureElement != null
  )
    return;
  const ids = new URLSearchParams(location.search).getAll("v");
  const [id] = ids;
  if (ids.length !== 1 || id === undefined || !/^[\w-]{11}$/.test(id)) return;
  return id;
}

export function isWatchPlayback(player: HTMLElement): boolean {
  const id = watchId();
  if (id === undefined) return false;
  try {
    const state = call(player, "getPlayerState");
    return (
      (state === 1 || state === 2 || state === 3) &&
      call(player, "isInline") === false &&
      playingRecording(player, id)
    );
  } catch {
    return false;
  }
}

function activeRecording() {
  const id = watchId();
  if (id === undefined) return;
  const players = document.querySelectorAll("#movie_player");
  const player = players[0];
  if (
    players.length !== 1 ||
    !(player instanceof HTMLElement) ||
    typeof read(player, "updateVideoData") !== "function"
  )
    return;
  const elements = player.querySelectorAll("video.html5-main-video");
  const video = elements[0];
  if (elements.length !== 1 || !(video instanceof HTMLVideoElement)) return;
  try {
    if (!playingRecording(player, id)) return;
    const mode = sourceState(player, video);
    if (mode === undefined) return;
    return { player, video, id, mode };
  } catch {
    return undefined;
  }
}

export function createAudioSwitch() {
  const recent = new WeakMap<HTMLVideoElement, RecentChoice>();
  let pending: AbortController | undefined;

  return function switchCurrentRecording(): void {
    pending?.abort();
    const initial = activeRecording();
    if (initial === undefined) return;
    const { player, video, id } = initial;
    const audioOnly = enabled("audioOnly");
    const desired = audioOnly ? "audio" : "video";
    const previous = recent.get(video);
    const reversing =
      previous?.id === id &&
      previous.until > performance.now() &&
      previous.audioOnly !== audioOnly;
    if (initial.mode === desired && !reversing) return;

    const url = location.href;
    const fromSheet = mobile && location.hash === mobileSheet;
    const closedUrl = fromSheet ? url.slice(0, -mobileSheet.length) : undefined;
    let dismissed = false;
    const action = new AbortController();
    const { signal } = action;
    pending = action;
    const cancel = () => {
      action.abort();
    };
    const silent = () => audioOnly && (video.muted || video.volume === 0);
    const mediaEvents = ["timeupdate", "seeked", "pause", "playing"];
    const starting =
      initial.mode === "starting" ||
      (initial.mode === "pending" && video.currentTime === 0);
    let deadline = 0;
    let timer: number | undefined;
    let stopWaiting: (() => void) | undefined;
    let dismissNotice: (() => void) | undefined;
    function stopWaitingForMedia(): void {
      window.clearTimeout(timer);
      stopWaiting?.();
      stopWaiting = undefined;
    }
    signal.addEventListener(
      "abort",
      () => {
        stopWaitingForMedia();
        dismissNotice?.();
        if (pending === action) pending = undefined;
      },
      { once: true },
    );
    listen("audioOnly", cancel, signal);

    function waitForOutput(): void {
      stopWaitingForMedia();
      dismissNotice = showPendingNotice();
      for (const type of mediaEvents) video.removeEventListener(type, advance);
      video.addEventListener("volumechange", resumeWhenAudible, { signal });
    }

    function resumeWhenAudible(): void {
      if (signal.aborted || silent()) return;
      dismissNotice?.();
      dismissNotice = undefined;
      video.removeEventListener("volumechange", resumeWhenAudible);
      const delay = starting || reversing ? loadDeadlineMs : switchDeadlineMs;
      deadline = performance.now() + delay;
      timer = window.setTimeout(cancel, delay);
      for (const type of mediaEvents)
        video.addEventListener(type, advance, { signal });
      if (starting || reversing || video.paused)
        stopWaiting = watchPlayerChanges(player, signal, advance);
      if (video.paused) advance();
    }

    function currentRecording() {
      if (
        signal.aborted ||
        (location.href !== url && location.href !== closedUrl) ||
        enabled("audioOnly") !== audioOnly
      )
        return;
      const current = activeRecording();
      return current?.player === player &&
        current.id === id &&
        current.video === video
        ? current
        : undefined;
    }

    function advance(): void {
      if (signal.aborted) return;
      const current = currentRecording();
      if (performance.now() >= deadline || current === undefined) {
        cancel();
        return;
      }
      if (silent()) {
        waitForOutput();
        return;
      }
      if (current.mode === "starting") return;
      if (
        current.mode === "pending" ||
        (reversing && current.mode === desired)
      ) {
        return;
      }
      if (current.mode === desired) {
        cancel();
        return;
      }
      stopWaitingForMedia();
      for (const type of mediaEvents) video.removeEventListener(type, advance);
      video.removeEventListener("abort", cancel);
      video.removeEventListener("emptied", cancel);
      const needsFrame =
        current.mode === "audio" && video.paused && video.videoWidth === 0;
      const settle = () => {
        window.clearTimeout(timer);
        timer = window.setTimeout(cancel, controlsDeadlineMs);
      };
      if (video.paused && !needsFrame) settle();
      else {
        timer = window.setTimeout(cancel, loadDeadlineMs);
        for (const type of ["loadeddata", "playing"])
          video.addEventListener(type, settle, { signal, once: true });
      }
      try {
        recent.set(video, {
          id,
          audioOnly,
          until: performance.now() + loadDeadlineMs,
        });
        call(
          player,
          "updateVideoData",
          { video_id: id, audio_only: audioOnly },
          true,
        );
      } catch {
        recent.delete(video);
        cancel();
        return;
      }
      if (current.mode === "cued") {
        recent.delete(video);
        cancel();
        return;
      }
      if (!mobile)
        keepControlsAvailable(
          player,
          video,
          signal,
          () => currentRecording() !== undefined,
        );
      if (needsFrame)
        restorePausedFrame(
          player,
          video,
          signal,
          () => currentRecording()?.mode === "video",
        );
    }

    if (!reversing && !starting) {
      video.addEventListener("abort", cancel, { signal });
      video.addEventListener("emptied", cancel, { signal });
    }
    for (const type of ["ended", "error"])
      video.addEventListener(type, cancel, { signal });
    for (const type of ["yt-navigate-start", "yt-navigate-finish"]) {
      document.addEventListener(type, cancel, { capture: true, signal });
      window.addEventListener(type, cancel, { capture: true, signal });
    }
    window.addEventListener(
      "popstate",
      () => {
        if (
          closedUrl === location.href &&
          (!dismissed ||
            document.querySelector(
              "ytm-app > bottom-sheet-container[role=dialog]",
            ) !== null)
        ) {
          dismissed = true;
          return;
        }
        cancel();
      },
      { signal },
    );
    for (const type of ["pagehide", "state-navigateend"])
      window.addEventListener(type, cancel, { signal });
    if (silent()) waitForOutput();
    else resumeWhenAudible();
  };
}
