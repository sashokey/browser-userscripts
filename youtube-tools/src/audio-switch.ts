import { mobile, read } from "./dom.ts";
import { record } from "./audio-transport.ts";
import { message } from "./language.ts";
import { enabled, listen } from "./state.ts";
import {
  keepControlsAvailable,
  preservePause,
  restorePausedSource,
  watchPlayerChanges,
} from "./audio-output.ts";

const switchDeadlineMs = 1200;
const loadDeadlineMs = 60000;
const controlsDeadlineMs = 2500;
const endMarginSeconds = 0.5;
const mobileSheet = "#bottom-sheet";
type RecentChoice = {
  player: HTMLElement;
  id: string;
  audioOnly: boolean;
  until: number;
};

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

function beforePlayback(
  state: number,
  video: HTMLVideoElement,
  loadingSameRecording: boolean,
) {
  if (
    state === -1 &&
    loadingSameRecording &&
    video.paused &&
    video.readyState < 2
  )
    return "starting";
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

function playbackState(player: HTMLElement, video: HTMLVideoElement | null) {
  const state = call(player, "getPlayerState");
  if (
    state === -1 &&
    video?.paused === true &&
    (video.readyState >= 2 || video.seeking) &&
    player.classList.contains("paused-mode")
  )
    return 2;
  return state;
}

function sourceState(
  player: HTMLElement,
  video: HTMLVideoElement,
  loadingSameRecording: boolean,
) {
  if (video.ended || video.error !== null) return;
  const state = playbackState(player, video);
  if (state === -1 || state === 5)
    return beforePlayback(state, video, loadingSameRecording);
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

export function isWatchPlayback(
  player: HTMLElement,
  video: HTMLVideoElement | null,
): boolean {
  const id = watchId();
  if (id === undefined) return false;
  try {
    const state = playbackState(player, video);
    return (
      (state === 1 || state === 2 || state === 3) &&
      call(player, "isInline") === false &&
      playingRecording(player, id)
    );
  } catch {
    return false;
  }
}

function activeRecording(
  recent: WeakMap<HTMLVideoElement, RecentChoice>,
  audioOnly: boolean,
) {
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
    const previous = recent.get(video);
    const sameRecording =
      previous?.player === player &&
      previous.id === id &&
      previous.until > performance.now();
    const reversing = sameRecording && previous.audioOnly !== audioOnly;
    const mode = sourceState(player, video, sameRecording);
    if (mode === undefined) return;
    const inline = call(player, "isInline");
    if (inline === true) return;
    return { player, video, id, mode, reversing, standalone: inline === false };
  } catch {
    return undefined;
  }
}

type Recording = NonNullable<ReturnType<typeof activeRecording>>;
type SwitchRequest = {
  action: AbortController;
  recording: Recording;
  pausedAt?: number;
};

function resumeAt(
  response: Record<string, unknown>,
  startSeconds: number,
  startPaused: boolean,
) {
  const config = read(response, "playerConfig");
  const start = read(config, "playbackStartConfig");
  if (!record(config) || (start !== undefined && !record(start)))
    return response;
  const playbackStartConfig: Record<string, unknown> = {
    ...start,
    startSeconds,
    startPaused,
  };
  delete playbackStartConfig["startPosition"];
  return {
    ...response,
    playerConfig: { ...config, playbackStartConfig },
  };
}

function stillCurrent({ player, video, id }: Recording): boolean {
  return (
    watchId() === id &&
    player.isConnected &&
    player.querySelector("video.html5-main-video") === video &&
    call(player, "isInline") === false &&
    playingRecording(player, id)
  );
}

function pauseLoadedStream(current: Recording): void {
  const { player, video } = current;
  if (!stillCurrent(current)) return;
  try {
    call(player, "pauseVideo");
  } catch {
    if (video.paused) return;
  }
  if (!video.paused && stillCurrent(current)) preservePause(video);
}

function keepsPauseIntent(event: Event, player: HTMLElement): boolean {
  const key = event instanceof KeyboardEvent ? event.key : "";
  if (["m", "arrowup", "arrowdown", "tab", "shift"].includes(key.toLowerCase()))
    return true;
  const target = event.target;
  if (!(target instanceof Element) || !player.contains(target))
    return event.type === "pointerdown";
  if (
    target.closest(
      ".ytp-volume-panel,.ytp-volume-slider,.ytp-volume-icon,.ytp-mute-button",
    ) !== null
  )
    return true;
  return (
    target.closest("button.ytt-audio-toggle") !== null &&
    (event.type === "pointerdown" || key === "Enter" || key === " ")
  );
}

function rememberPause(request: SwitchRequest, time: number): void {
  if (request.pausedAt !== undefined) return;
  request.pausedAt = time;
  const { action, recording } = request;
  const onInput = (event: Event) => {
    if (!keepsPauseIntent(event, recording.player)) delete request.pausedAt;
  };
  for (const type of ["pointerdown", "keydown"]) {
    document.addEventListener(type, onInput, {
      capture: true,
      passive: true,
      signal: action.signal,
    });
  }
}

function interruptedPosition(
  previous: SwitchRequest | undefined,
  current: Recording,
) {
  if (
    previous?.recording.player === current.player &&
    previous.recording.video === current.video &&
    previous.recording.id === current.id
  )
    return previous.pausedAt;
  return;
}

function restorePausedPosition(request: SwitchRequest): void {
  const { recording: current, pausedAt } = request;
  if (pausedAt === undefined) return;
  const { player, video } = current;
  try {
    if (video.ended || video.error !== null || !stillCurrent(current)) return;
    if (!video.paused) pauseLoadedStream(current);
    if (
      pausedAt > 0 &&
      video.currentTime < pausedAt &&
      !video.seeking &&
      stillCurrent(current) &&
      read(call(player, "getProgressState"), "allowSeeking") === true
    )
      call(player, "seekTo", pausedAt, true);
  } catch {
    return;
  }
}

function settlePausedLoad(request: SwitchRequest, start: number): void {
  rememberPause(request, start);
  const { recording, action } = request;
  recording.video.addEventListener(
    "loadeddata",
    () => {
      action.abort();
      restorePausedPosition(request);
    },
    { once: true, signal: action.signal },
  );
}

function loadCurrentStream(
  current: Recording,
  audioOnly: boolean,
  request: SwitchRequest,
): boolean {
  if (mobile || !current.standalone || current.mode === "cued") return false;
  const { player, video, id } = current;
  const response = call(player, "getPlayerResponse");
  const paused = request.pausedAt !== undefined || video.paused;
  if (
    !record(response) ||
    read(response, "videoDetails", "videoId") !== id ||
    read(response, "playabilityStatus", "status") !== "OK" ||
    !record(read(response, "streamingData")) ||
    call(player, "getPresentingPlayerType") !== 1 ||
    typeof read(player, "loadVideoByPlayerVars") !== "function" ||
    (paused && typeof read(player, "pauseVideo") !== "function")
  )
    return false;
  const next = call(player, "getWatchNextResponse");
  const start = request.pausedAt ?? video.currentTime;
  call(
    player,
    "loadVideoByPlayerVars",
    {
      video_id: id,
      audio_only: audioOnly,
      start,
      raw_player_response: resumeAt(response, start, paused),
      raw_watch_next_response: next,
    },
    true,
  );
  if (paused) {
    pauseLoadedStream(current);
    settlePausedLoad(request, start);
  } else request.action.abort();
  return true;
}

function needsPausedSource(current: Recording, audioOnly: boolean): boolean {
  const { player, video, standalone } = current;
  if (!video.paused) return false;
  if (!audioOnly) return video.videoWidth === 0;
  return (
    mobile &&
    video.videoWidth > 0 &&
    standalone &&
    call(player, "getPresentingPlayerType") === 1
  );
}

export function createAudioSwitch() {
  const recent = new WeakMap<HTMLVideoElement, RecentChoice>();
  let pending: SwitchRequest | undefined;

  return function switchCurrentRecording(): void {
    const interrupted = pending;
    interrupted?.action.abort();
    const audioOnly = enabled("audioOnly");
    const initial = activeRecording(recent, audioOnly);
    if (initial === undefined) return;
    const { player, video, id, reversing } = initial;
    const desired = audioOnly ? "audio" : "video";
    const pausedAt = interruptedPosition(interrupted, initial);
    if (initial.mode === desired && !reversing && pausedAt === undefined)
      return;

    const url = location.href;
    const fromSheet = mobile && location.hash === mobileSheet;
    const closedUrl = fromSheet ? url.slice(0, -mobileSheet.length) : undefined;
    let dismissed = false;
    const action = new AbortController();
    const { signal } = action;
    const request: SwitchRequest = { action, recording: initial };
    pending = request;
    const cancel = () => {
      action.abort();
    };
    const silent = () => audioOnly && (video.muted || video.volume === 0);
    const mediaEvents = ["timeupdate", "seeked", "pause", "playing"];
    if (reversing) mediaEvents.push("loadeddata");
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
        if (pending === request) pending = undefined;
      },
      { once: true },
    );
    listen(
      "audioOnly",
      () => {
        if (request.pausedAt === undefined) cancel();
      },
      signal,
    );

    function settleWhileSilent(): void {
      restorePausedPosition(request);
    }

    function waitForOutput(): void {
      stopWaitingForMedia();
      dismissNotice = showPendingNotice();
      for (const type of mediaEvents) video.removeEventListener(type, advance);
      if (request.pausedAt !== undefined)
        video.addEventListener("loadeddata", settleWhileSilent, {
          signal,
          once: true,
        });
      video.addEventListener("volumechange", resumeWhenAudible, { signal });
    }

    function resumeWhenAudible(): void {
      if (signal.aborted || silent()) return;
      dismissNotice?.();
      dismissNotice = undefined;
      video.removeEventListener("volumechange", resumeWhenAudible);
      video.removeEventListener("loadeddata", settleWhileSilent);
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
      const current = activeRecording(recent, audioOnly);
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
      let needsSource: boolean;
      try {
        recent.set(video, {
          player,
          id,
          audioOnly,
          until: performance.now() + loadDeadlineMs,
        });
        if (loadCurrentStream(current, audioOnly, request)) return;
        needsSource = needsPausedSource(current, audioOnly);
        const settle = () => {
          window.clearTimeout(timer);
          timer = window.setTimeout(cancel, controlsDeadlineMs);
        };
        if (video.paused && !needsSource) settle();
        else {
          timer = window.setTimeout(cancel, loadDeadlineMs);
          for (const type of ["loadeddata", "playing"])
            video.addEventListener(type, settle, { signal, once: true });
        }
        call(
          player,
          "updateVideoData",
          {
            video_id: id,
            audio_only: audioOnly,
            ...(needsSource && audioOnly ? { start: video.currentTime } : {}),
          },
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
      if (needsSource)
        restorePausedSource(
          player,
          video,
          signal,
          audioOnly,
          () => currentRecording()?.mode === desired,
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
    if (pausedAt !== undefined) {
      if (!reversing) {
        settlePausedLoad(request, pausedAt);
        return;
      }
      rememberPause(request, pausedAt);
    }
    if (silent()) waitForOutput();
    else resumeWhenAudible();
  };
}
