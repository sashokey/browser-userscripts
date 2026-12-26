import { activation, app, mobile, navigation, observeAppTree } from "./dom.ts";
import { enabled, flip, listen } from "./state.ts";
import { message } from "./language.ts";
import { createAudioSwitch, isWatchPlayback } from "./audio-switch.ts";
import { audioTooltip } from "./audio-tooltip.ts";
import {
  requestControls,
  restoreVideoPosition,
  restoreWatchBar,
  returnToPlayer,
} from "./audio-output.ts";

const styles = `
  .ytt-audio-notice{position:fixed;z-index:20001;inset-inline-start:24px;bottom:24px;box-sizing:border-box;max-inline-size:min(480px,calc(100% - 48px));padding:14px 16px;border-radius:12px;background:var(--yt-sys-color-baseline--inverted-background,var(--yt-spec-inverted-background,#212121));color:var(--yt-sys-color-baseline--text-primary-inverse,var(--yt-spec-text-primary-inverse,#fff));font:400 14px/20px Roboto,Arial,sans-serif;pointer-events:none;overflow-wrap:anywhere;box-shadow:0 2px 6px #0002}
  .ytt-audio-notice-mobile{inset-inline:12px;top:calc(8px + env(safe-area-inset-top,0px));bottom:auto;margin-inline:auto;inline-size:fit-content;max-inline-size:min(440px,calc(100% - 24px));padding:10px 16px;text-align:center}
  button.ytt-audio-toggle{position:relative;display:inline-flex;align-items:center;justify-content:center;flex:none;box-sizing:border-box;width:48px;height:40px;padding:0;border:0;border-radius:20px;background:transparent;color:#fff;cursor:pointer;vertical-align:middle;touch-action:manipulation}
  .player-controls-top button.ytt-audio-toggle:hover{background-color:rgba(255,255,255,.14)}
  #movie_player[data-ytt-show-controls]:not(.ad-showing) .ytp-chrome-bottom{display:block!important;visibility:visible!important;opacity:1!important;pointer-events:auto!important}
  button.ytt-audio-toggle:focus-visible{outline:2px solid currentColor;outline-offset:-3px}
  button.ytt-audio-toggle[aria-checked=true]::after{content:"";position:absolute;bottom:3px;left:calc(50% - 9px);width:18px;height:3px;border-radius:2px;background:#ff0033}
  button.ytt-audio-toggle svg{width:24px;height:24px;pointer-events:none;filter:drop-shadow(0 1px 2px #0006)}
  #movie_player > [data-ytt-audio-hint] .ytp-tooltip-keyboard-shortcut{display:none!important}
  .player-controls-top button.ytt-audio-toggle{width:44px;height:48px}
  button.ytt-audio-floating{position:absolute;inset-inline-end:12px;top:8px;z-index:4;width:44px;height:44px;border-radius:50%;background:#0009}
  button.ytt-audio-floating:hover{background:#000b}
`;

function headphones(): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const icon = document.createElementNS(ns, "svg");
  icon.setAttribute("viewBox", "0 0 24 24");
  icon.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(ns, "path");
  path.setAttribute("fill", "none");
  path.setAttribute("stroke", "currentColor");
  path.setAttribute("stroke-width", "2");
  path.setAttribute("stroke-linejoin", "round");
  path.setAttribute(
    "d",
    "M3 16v-4a9 9 0 0 1 18 0v4M3 16a3 3 0 0 1 3-3h2v7H6a3 3 0 0 1-3-3zM21 16a3 3 0 0 0-3-3h-2v7h2a3 3 0 0 0 3-3z",
  );
  icon.append(path);
  return icon;
}

function position(
  button: HTMLButtonElement,
  container: Element,
): Element | null {
  for (const other of container.querySelectorAll("button.ytt-audio-toggle")) {
    if (other !== button) other.remove();
  }
  const gear = container.querySelector(
    mobile
      ? ".player-controls-top button.player-settings-icon"
      : ".ytp-right-controls button.ytp-settings-button",
  );
  const before = mobile ? gear?.parentElement : gear;
  if (before?.parentElement != null) {
    button.className = mobile
      ? "ytt-audio-toggle"
      : "ytp-button ytt-audio-toggle";
    if (button.nextElementSibling !== before) before.before(button);
    return gear;
  } else if (
    mobile &&
    container.querySelector("ytm-watch-player-controls") !== null
  ) {
    button.className = "ytt-audio-toggle ytt-audio-floating";
    if (button.parentElement !== container) container.append(button);
  } else button.remove();
  return null;
}

function createButton(
  signal: AbortSignal,
  switchRecording: () => void,
): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.setAttribute("role", "switch");
  button.setAttribute("aria-label", message("audio"));
  if (mobile) button.title = message("audio");
  button.append(headphones());
  const reflect = () => {
    button.setAttribute("aria-checked", String(enabled("audioOnly")));
  };
  reflect();
  listen("audioOnly", reflect, signal);
  let switchedOn: string | undefined;
  if (!mobile)
    button.addEventListener(
      "mouseleave",
      (event) => {
        const switchedHere = switchedOn === location.href;
        switchedOn = undefined;
        if (switchedHere) returnToPlayer(button, event.relatedTarget);
      },
      { signal },
    );
  activation(button, () => {
    if (signal.aborted || !button.isConnected || location.pathname !== "/watch")
      return;
    const before = enabled("audioOnly");
    flip("audioOnly");
    if (enabled("audioOnly") === before) return;
    switchedOn = location.href;
    switchRecording();
  });
  return button;
}

function needsBarRestore(
  player: HTMLElement,
  bar: HTMLElement | null,
  wake: boolean,
): boolean {
  if (bar === null || !player.contains(bar)) return false;
  return (
    player.classList.contains("ytp-hide-controls") ||
    (bar.style.display === "none" &&
      (wake || !player.classList.contains("ytp-autohide")))
  );
}

export function audioControl(): void {
  GM_addStyle(styles);
  const switchRecording = createAudioSwitch();
  app((root, signal) => {
    let button: HTMLButtonElement | undefined;
    let gear: Element | null = null;
    let desktopPlayer: HTMLElement | null = null;
    let desktopHost: HTMLElement | null = null;
    let desktopPage: Element | null = null;
    let desktopBar: HTMLElement | null = null;
    let desktopVideo: HTMLVideoElement | null = null;
    let playerEvents: AbortController | undefined;
    let wakeFrame: number | undefined;
    function moved(event: Event): void {
      const player = desktopPlayer;
      if (
        wakeFrame !== undefined ||
        player === null ||
        !player.classList.contains("ytp-autohide") ||
        !(event.target instanceof Node) ||
        !player.contains(event.target)
      )
        return;
      wakeFrame = window.requestAnimationFrame(() => {
        wakeFrame = undefined;
        if (
          desktopPlayer === player &&
          player.classList.contains("ytp-autohide")
        )
          recover(undefined, true);
      });
    }
    function recover(event?: Event, wake = false): void {
      const player = desktopPlayer;
      if (player === null) return;
      const video = desktopVideo;
      if (
        event?.target instanceof HTMLVideoElement &&
        event.target !== video &&
        event.target.matches(".html5-main-video") &&
        player.contains(event.target)
      ) {
        sync();
        return;
      }
      const hidden = needsBarRestore(player, desktopBar, wake);
      const displaced =
        video?.style.top.startsWith("-") === true && video.videoWidth > 0;
      if (!hidden && !displaced && !wake) return;
      if (
        !player.isConnected ||
        player.matches(
          ".unstarted-mode:not(.paused-mode),.ytp-player-minimized,.ad-interrupting",
        ) ||
        player.closest("ytd-watch-flexy:not([hidden])") === null ||
        !isWatchPlayback(player, video)
      )
        return;
      if (hidden) restoreWatchBar(player, desktopBar);
      else if (wake) requestControls(player, "wakeUpControls");
      if (displaced && player.contains(video))
        restoreVideoPosition(player, video);
    }
    const observer = new MutationObserver(() => {
      if (
        gear?.isConnected === true &&
        (desktopPlayer === null ||
          (desktopPlayer.parentElement === desktopHost &&
            gear.closest(".ytp-chrome-bottom") === desktopBar &&
            desktopPlayer.closest("ytd-watch-flexy") === desktopPage)) &&
        (desktopVideo === null ||
          desktopPlayer?.contains(desktopVideo) === true) &&
        button?.isConnected === true &&
        button.nextElementSibling === (mobile ? gear.parentElement : gear)
      ) {
        recover();
        return;
      }
      sync();
    });
    function listenForControls(host: HTMLElement | null): void {
      if (host === null) return;
      playerEvents = new AbortController();
      if (button !== undefined) audioTooltip(button, playerEvents.signal);
      const options = {
        capture: true,
        passive: true,
        signal: playerEvents.signal,
      };
      options.signal.addEventListener(
        "abort",
        () => {
          if (wakeFrame !== undefined) window.cancelAnimationFrame(wakeFrame);
          wakeFrame = undefined;
        },
        { once: true },
      );
      host.addEventListener("mousemove", moved, options);
      for (const type of [
        "playing",
        "pause",
        "pointerover",
        "loadeddata",
        "resize",
      ])
        host.addEventListener(type, recover, options);
    }
    function sync(): void {
      observer.disconnect();
      playerEvents?.abort();
      gear = null;
      desktopPlayer = null;
      desktopHost = null;
      desktopPage = null;
      desktopBar = null;
      desktopVideo = null;
      if (
        location.pathname !== "/watch" ||
        signal.aborted ||
        !root.isConnected
      ) {
        button?.remove();
        return;
      }
      const player = document.querySelector("#movie_player");
      const container = mobile
        ? (player?.closest("#player-container-id") ?? null)
        : player;
      if (container === null) button?.remove();
      else {
        button ??= createButton(signal, switchRecording);
        gear = position(button, container);
      }
      observeAppTree(observer, gear ?? container);
      if (gear === null && container !== null)
        observer.observe(container, { childList: true, subtree: true });
      if (!mobile && gear !== null && player instanceof HTMLElement) {
        desktopPlayer = player;
        desktopBar = gear.closest(".ytp-chrome-bottom");
        if (desktopBar !== null)
          observer.observe(desktopBar, {
            childList: true,
            attributeFilter: ["style"],
          });
        observer.observe(player, {
          childList: true,
          attributeFilter: ["class"],
        });
        desktopPage = player.closest("ytd-watch-flexy");
        if (desktopPage !== null)
          observer.observe(desktopPage, {
            childList: true,
            attributeFilter: ["hidden"],
          });
        const video = player.querySelector("video.html5-main-video");
        if (video instanceof HTMLVideoElement) {
          desktopVideo = video;
          observer.observe(video, { attributeFilter: ["style"] });
          if (video.parentElement !== null && video.parentElement !== player)
            observer.observe(video.parentElement, { childList: true });
        }
        desktopHost = player.parentElement;
        listenForControls(desktopHost);
        recover();
      }
    }
    navigation(sync, signal);
    signal.addEventListener(
      "abort",
      () => {
        observer.disconnect();
        playerEvents?.abort();
        button?.remove();
      },
      { once: true },
    );
    sync();
  });
}
