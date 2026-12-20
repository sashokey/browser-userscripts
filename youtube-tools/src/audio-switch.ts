import { mobile, read } from "./dom.ts";
import { message } from "./language.ts";
import { enabled, listen } from "./state.ts";

const switchDeadlineMs = 1200;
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

function sourceState(player: HTMLElement, video: HTMLVideoElement) {
  const state = call(player, "getPlayerState");
  if (state !== 1 && state !== 2 && state !== 3) return;
  if (video.ended || video.error !== null) return;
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

function activeRecording() {
  if (
    location.pathname !== "/watch" ||
    document.pictureInPictureElement != null
  )
    return;
  const ids = new URLSearchParams(location.search).getAll("v");
  const [id] = ids;
  if (ids.length !== 1 || id === undefined || !/^[\w-]{11}$/.test(id)) return;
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
    const mediaEvents = ["timeupdate", "seeked", "pause"];
    let deadline = 0;
    let timer: number | undefined;
    let pausedCheck: number | undefined;
    let dismissNotice: (() => void) | undefined;
    function clearTimers(): void {
      window.clearTimeout(timer);
      window.clearTimeout(pausedCheck);
      pausedCheck = undefined;
    }
    signal.addEventListener(
      "abort",
      () => {
        clearTimers();
        dismissNotice?.();
        if (pending === action) pending = undefined;
      },
      { once: true },
    );
    listen("audioOnly", cancel, signal);

    function waitForOutput(): void {
      clearTimers();
      dismissNotice = showPendingNotice();
      for (const type of mediaEvents) video.removeEventListener(type, advance);
      video.addEventListener("volumechange", resumeWhenAudible, { signal });
    }

    function resumeWhenAudible(): void {
      if (signal.aborted || silent()) return;
      dismissNotice?.();
      dismissNotice = undefined;
      video.removeEventListener("volumechange", resumeWhenAudible);
      deadline = performance.now() + switchDeadlineMs;
      timer = window.setTimeout(cancel, switchDeadlineMs);
      for (const type of mediaEvents)
        video.addEventListener(type, advance, { signal });
      if (video.paused) advance();
    }

    function recheckPause(): void {
      pausedCheck = undefined;
      advance();
    }

    function advance(): void {
      if (signal.aborted) return;
      const current = activeRecording();
      if (
        performance.now() >= deadline ||
        (location.href !== url && location.href !== closedUrl) ||
        current?.player !== player ||
        current.id !== id ||
        current.video !== video ||
        enabled("audioOnly") !== audioOnly
      ) {
        cancel();
        return;
      }
      if (silent()) {
        waitForOutput();
        return;
      }
      if (
        current.mode === "pending" ||
        (reversing && current.mode === desired)
      ) {
        if (video.paused && pausedCheck === undefined)
          pausedCheck = window.setTimeout(recheckPause, 100);
        return;
      }
      cancel();
      if (current.mode === desired) return;
      try {
        recent.set(video, {
          id,
          audioOnly,
          until: performance.now() + switchDeadlineMs,
        });
        call(
          player,
          "updateVideoData",
          { video_id: id, audio_only: audioOnly },
          true,
        );
      } catch {
        recent.delete(video);
      }
    }

    if (!reversing) {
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
