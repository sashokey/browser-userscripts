import assert from "node:assert/strict";
import {
  preferences,
  withFixture,
  type Fixture,
  type Host,
  type Preferences,
} from "./fixture-dom.ts";

export const id = "videoTest01";
export const watch = "/watch?v=" + id;
export const panel = watch + "#bottom-sheet";
export const mobileMenu =
  '<bottom-sheet-container role="dialog"><bottom-sheet-layout><div class="bottom-sheet-menu-item"><ytm-menu-item><a href="/select_site">Settings</a></ytm-menu-item><ytm-menu-item>Help</ytm-menu-item></div></bottom-sheet-layout></bottom-sheet-container>';
const desktopMenu =
  '<ytd-popup-container><tp-yt-iron-dropdown aria-hidden="false" opened><ytd-multi-page-menu-renderer><ytd-compact-link-renderer></ytd-compact-link-renderer></ytd-multi-page-menu-renderer></tp-yt-iron-dropdown></ytd-popup-container>';
export const mobileBar =
  '<player-top-controls><div class="player-controls-top"><div><button class="player-settings-icon">Quality</button></div></div></player-top-controls>';
export const desktopBar =
  '<div class="ytp-right-controls"><div class="ytp-right-controls-left"><button class="ytp-settings-button">Quality</button></div></div>';
export function playerMarkup(host: Host): string {
  const media = '<video class="video-stream html5-main-video"></video>';
  if (host === "www.youtube.com")
    return '<div id="movie_player">' + media + desktopBar + "</div>";
  return (
    '<div id="player-container-id"><div id="player"><div id="movie_player">' +
    media +
    '</div></div><div id="player-control-container"><ytm-custom-control><ytm-watch-player-controls>' +
    mobileBar +
    "</ytm-watch-player-controls></ytm-custom-control></div></div>"
  );
}

export function audioButton(f: Fixture): HTMLButtonElement {
  const result = [
    ...f.document.querySelectorAll(
      'button[role=switch][aria-label="Audio only"]',
    ),
  ];
  assert.equal(
    result.length,
    1,
    "Expose exactly one audio switch in the player",
  );
  const button = result[0];
  assert.ok(button instanceof f.window.HTMLButtonElement);
  return button;
}

export function playerTooltip(f: Fixture) {
  const box = f.document.createElement("div");
  box.setAttribute("data-layer", "4");
  box.setAttribute("aria-live", "polite");
  box.style.display = "none";
  box.innerHTML =
    '<div class="ytp-tooltip-text-wrapper"><div class="ytp-tooltip-bottom-text"><span class="ytp-tooltip-text">Settings</span><span class="ytp-tooltip-keyboard-shortcut"></span></div></div>';
  f.element("#movie_player").append(box);
  return box;
}

export function playerFixture(f: Fixture, audio: boolean) {
  const player = f.element("#movie_player");
  const media = f.element("video.html5-main-video");
  const data = {
    video_id: id,
    isLive: false,
    isPremiere: false,
    isWindowedLive: false,
    allowLiveDvr: false,
    isPlayable: true,
  };
  const native = { mode: 1, ad: -1 };
  const formats = { fmt: audio ? "0" : "396", afmt: "251" };
  const clock = {
    duration: audio ? 1344 : 1343.661,
    currentTime: 231.256832,
    ended: false,
    paused: false,
    readyState: 4,
    seeking: false,
    muted: false,
    volume: 0.6,
    playbackRate: 1,
    error: null,
    videoWidth: audio ? 0 : 640,
  };
  const commands: unknown[][] = [];
  const unwanted: string[] = [];
  for (const key of Object.keys(clock)) {
    Object.defineProperty(media, key, {
      configurable: true,
      get: (): unknown => Reflect.get(clock, key),
      set() {
        unwanted.push(key);
      },
    });
  }
  for (const target of [player, media]) {
    for (const key of [
      "load",
      "play",
      "pause",
      "loadVideoByPlayerVars",
      "loadVideoById",
      "cueVideoByPlayerVars",
      "stopVideo",
      "seekTo",
      "playVideo",
      "pauseVideo",
      "mute",
      "unMute",
      "setVolume",
      "setPlaybackRate",
      "setPlaybackQualityRange",
    ]) {
      Object.assign(target, {
        [key]() {
          unwanted.push(key);
        },
      });
    }
  }
  Object.assign(player, {
    getVideoData: () => data,
    getVideoStats: () => formats,
    getAdState: () => native.ad,
    getPlayerState: () => native.mode,
    getCurrentTime: () => clock.currentTime,
    updateVideoData(this: unknown, ...args: unknown[]) {
      if (this !== player) unwanted.push("receiver");
      commands.push(structuredClone(args));
    },
  });
  const signal = (event: string) => {
    f.signal(media, event);
  };
  const tick = () => {
    signal("timeupdate");
  };
  const check = (...modes: boolean[]) => {
    assert.deepEqual(unwanted, [], "Never interrupt playback to change modes");
    assert.deepEqual(
      commands,
      modes.map((value) => [{ video_id: id, audio_only: value }, true]),
      "Apply the requested mode exactly once to the active recording",
    );
  };
  return {
    f,
    player,
    media,
    data,
    native,
    formats,
    clock,
    signal,
    tick,
    check,
    calls: () => commands.length,
  };
}

function session(f: Fixture, audio: boolean) {
  const button = audioButton(f);
  const click = () => {
    button.click();
  };
  const key = (value: string, repeat = false) => {
    button.dispatchEvent(
      new f.window.KeyboardEvent("keydown", {
        key: value,
        repeat,
        bubbles: true,
        cancelable: true,
      }),
    );
  };
  return { ...playerFixture(f, audio), button, click, key };
}

export type Session = ReturnType<typeof session>;
export function exercise(
  host: Host,
  audio: boolean,
  run: (s: Session) => void | Promise<void>,
  path = watch,
  storage: Preferences = preferences({ audioOnly: audio }),
) {
  const desktop = host === "www.youtube.com";
  const html =
    playerMarkup(host) +
    (desktop
      ? "<ytd-app>" + desktopMenu + "</ytd-app>"
      : "<ytm-app>" + mobileMenu + "</ytm-app>");
  return withFixture(
    {
      host,
      html,
      path,
      storage,
      prepare(f) {
        if (desktop)
          Object.assign(f.element("ytd-compact-link-renderer"), {
            data: { icon: { iconType: "KEYBOARD" } },
          });
      },
    },
    async (f) => {
      await run(session(f, audio));
    },
  );
}

export function resetSource(s: Session, mode: number) {
  s.native.mode = mode;
  Object.assign(s.clock, { currentTime: 0, duration: NaN, readyState: 0 });
  s.signal("abort");
  s.signal("emptied");
}

export function settleSource(s: Session, audio: boolean) {
  s.tick();
  s.native.mode = 3;
  s.signal("loadstart");
  s.formats.fmt = audio ? "0" : "396";
  Object.assign(s.clock, {
    duration: audio ? 1344 : 1343.661,
    currentTime: 231.256832,
    readyState: 1,
    seeking: true,
    videoWidth: audio ? 0 : 640,
  });
  s.signal("loadedmetadata");
  s.tick();
  s.clock.seeking = false;
  s.clock.readyState = 4;
  s.signal("seeked");
  s.signal("playing");
  s.native.mode = 1;
  s.tick();
  s.tick();
}
