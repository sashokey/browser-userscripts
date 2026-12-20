import { read } from "./dom.ts";

const controlsAttribute = "data-ytt-show-controls";

export function watchPlayerChanges(
  player: HTMLElement,
  signal: AbortSignal,
  changed: () => void,
): () => void {
  const events = [
    "onPlaybackQualityChange",
    "onStateChange",
    "onVideoDataChange",
  ];
  let listening = !signal.aborted;
  let queued = false;
  function notify(): void {
    if (!listening || queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      if (listening) changed();
    });
  }
  function stop(): void {
    if (!listening) return;
    listening = false;
    signal.removeEventListener("abort", stop);
    for (const type of events) {
      try {
        player.removeEventListener(type, notify);
      } catch {
        continue;
      }
    }
  }
  if (listening) {
    signal.addEventListener("abort", stop, { once: true });
    for (const type of events) {
      try {
        player.addEventListener(type, notify);
      } catch {
        continue;
      }
    }
    notify();
  }
  return stop;
}

export function requestControls(
  player: HTMLElement,
  method: "showControls" | "wakeUpControls",
) {
  const control = read(player, method);
  if (typeof control !== "function") return;
  try {
    Reflect.apply(control, player, []);
  } catch {
    return;
  }
}

function revealControls(player: HTMLElement, bar: HTMLElement): void {
  if (
    bar.style.display === "none" ||
    player.classList.contains("ytp-hide-controls")
  )
    requestControls(player, "showControls");
  if (player.classList.contains("ytp-autohide"))
    requestControls(player, "wakeUpControls");
}

export function restoreWatchBar(
  player: HTMLElement,
  bar: HTMLElement | null,
): void {
  if (bar === null) return;
  player.classList.remove("ytp-hide-controls");
  revealControls(player, bar);
  if (bar.style.display === "none") bar.style.removeProperty("display");
}

export function restoreVideoPosition(
  player: HTMLElement,
  video: HTMLVideoElement,
): void {
  if (video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0)
    return;
  const height = video.offsetHeight;
  if (height <= 0 || video.offsetTop !== -height) return;
  const stats = read(player, "getVideoStats");
  const contentRect = read(player, "getVideoContentRect");
  if (typeof stats !== "function" || typeof contentRect !== "function") return;
  try {
    const format = read(Reflect.apply(stats, player, []), "fmt");
    if (typeof format !== "string" || !/^[1-9]\d*$/.test(format)) return;
    const rect: unknown = Reflect.apply(contentRect, player, []);
    const top = read(rect, "top");
    const nativeHeight = read(rect, "height");
    const nativeWidth = read(rect, "width");
    if (
      typeof top === "number" &&
      Number.isFinite(top) &&
      top >= 0 &&
      typeof nativeHeight === "number" &&
      typeof nativeWidth === "number" &&
      Math.round(nativeHeight) === height &&
      Math.round(nativeWidth) === video.offsetWidth &&
      Math.round(top + nativeHeight) <= player.clientHeight
    )
      video.style.top = String(top) + "px";
  } catch {
    return;
  }
}

export function returnToPlayer(
  button: HTMLButtonElement,
  target: EventTarget | null,
): void {
  const player = button.closest("#movie_player");
  if (
    !(player instanceof HTMLElement) ||
    !(target instanceof Node) ||
    !player.contains(target)
  )
    return;
  const url = location.href;
  window.requestAnimationFrame(() => {
    if (
      location.href !== url ||
      !button.isConnected ||
      !player.contains(button) ||
      player.classList.contains("ad-showing")
    )
      return;
    const bar = button.closest(".ytp-chrome-bottom");
    if (bar instanceof HTMLElement) revealControls(player, bar);
  });
}

export function keepControlsAvailable(
  player: HTMLElement,
  video: HTMLVideoElement,
  signal: AbortSignal,
  active: () => boolean,
): void {
  if (signal.aborted) return;
  const observer = new MutationObserver(restore);
  let bar: HTMLElement | null = null;
  function restore(): void {
    if (signal.aborted || !active()) {
      player.removeAttribute(controlsAttribute);
      return;
    }
    if (bar === null || !player.contains(bar)) {
      bar = player.querySelector(".ytp-chrome-bottom");
      observer.disconnect();
      observer.observe(player, {
        childList: true,
        attributes: true,
        attributeFilter: ["class"],
      });
      if (bar === null) return;
      observer.observe(bar, { attributes: true, attributeFilter: ["style"] });
    }
    if (!player.hasAttribute(controlsAttribute)) revealControls(player, bar);
    if (bar.style.display === "none") bar.style.removeProperty("display");
    player.toggleAttribute(
      controlsAttribute,
      player.classList.contains("ytp-autohide") ||
        player.classList.contains("ytp-hide-controls"),
    );
  }
  signal.addEventListener(
    "abort",
    () => {
      observer.disconnect();
      player.removeAttribute(controlsAttribute);
    },
    { once: true },
  );
  for (const type of ["loadeddata", "playing"])
    video.addEventListener(type, restore, { signal });
  restore();
}

export function preservePause(video: HTMLVideoElement): void {
  if (!video.paused) video.pause();
}

export function restorePausedSource(
  player: HTMLElement,
  video: HTMLVideoElement,
  signal: AbortSignal,
  audioOnly: boolean,
  ready: () => boolean,
): void {
  if (signal.aborted) return;
  const stop = watchPlayerChanges(player, signal, restore);
  video.addEventListener("play", stop, { signal, once: true });
  function restore(): void {
    if (!video.paused || (video.videoWidth === 0) === audioOnly) {
      stop();
      return;
    }
    if (!ready()) return;
    stop();
    const play = read(player, "playVideo");
    const pause = read(player, "pauseVideo");
    if (typeof play !== "function" || typeof pause !== "function") return;
    try {
      try {
        Reflect.apply(play, player, []);
      } finally {
        Reflect.apply(pause, player, []);
      }
    } catch {
      return;
    } finally {
      preservePause(video);
    }
  }
}
