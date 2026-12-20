import assert from "node:assert/strict";
import { test } from "node:test";
import { exercise, id, type Session, watch } from "./audio-fixture.ts";

const desktop = "www.youtube.com";

function seekableWatch(s: Session, paused: boolean) {
  const { f, player, media, native, clock, formats } = s;
  const page = f.document.createElement("ytd-watch-flexy");
  const host = f.document.createElement("ytd-player");
  const bar = f.document.createElement("div");
  bar.className = "ytp-chrome-bottom";
  const container = f.document.createElement("div");
  container.className = "ytp-progress-bar-container";
  const slider = f.document.createElement("div");
  slider.className = "ytp-progress-bar";
  container.append(slider);
  const app = f.document.querySelector("ytd-app");
  if (app !== null) {
    bar.append(container, f.element(".ytp-right-controls"));
    player.append(bar);
    host.append(player);
    page.append(host);
    app.append(page);
  } else f.element("#player-container-id").append(container);
  player.classList.add("ad-created");
  clock.duration = 5762.621;
  clock.paused = paused;
  native.mode = paused ? 2 : 1;
  const response = {
    videoDetails: { videoId: id },
    playabilityStatus: { status: "OK" },
    streamingData: {},
    adPlacements: [{}],
  };
  const next = { playerOverlays: {} };
  let allowed = true;
  let connected = true;
  const loads: unknown[][] = [];
  const changes: string[] = [];
  player.addEventListener("keydown", (event) => {
    if (!allowed || event.defaultPrevented) return;
    if (event.key === "ArrowRight") clock.currentTime += 5;
    if (event.key === "ArrowLeft") clock.currentTime -= 5;
  });
  slider.addEventListener("click", (event) => {
    if (!connected || event.defaultPrevented) return;
    clock.currentTime = 408.25;
    if (formats.fmt === "0" && clock.videoWidth !== 0) {
      clock.seeking = true;
      clock.readyState = 1;
    }
  });
  Object.assign(player, {
    isInline: () => false,
    getPlayerResponse: () => response,
    getWatchNextResponse: () => next,
    getPresentingPlayerType: () => 1,
    getProgressState: () => ({ allowSeeking: allowed }),
    updateVideoData(mode: { audio_only: boolean }) {
      changes.push("reinitialize");
      if (app === null || response.adPlacements.length === 0) {
        formats.fmt = mode.audio_only ? "0" : "396";
        return;
      }
      allowed = false;
      connected = false;
      player.classList.add("ytp-hide-controls");
      container.setAttribute("aria-disabled", "true");
    },
    loadVideoByPlayerVars(this: unknown, ...args: unknown[]) {
      if (this !== player) changes.push("wrong receiver");
      changes.push("load");
      loads.push(args);
      const { start, raw_player_response } = readParameters(args[0]);
      const { playerConfig } = readParameters(raw_player_response);
      const { playbackStartConfig } = readParameters(playerConfig);
      const { startSeconds: resume, startPosition } =
        readParameters(playbackStartConfig);
      const { streamTimeMillis } = readParameters(startPosition);
      if (typeof streamTimeMillis === "string")
        clock.currentTime = Number(streamTimeMillis) / 1000;
      else if (typeof resume === "number") clock.currentTime = resume;
      else if (typeof start === "number") clock.currentTime = start;
      clock.paused = false;
      native.mode = 1;
      s.signal("emptied");
      return true;
    },
    playVideo() {
      changes.push("play");
      clock.paused = false;
      clock.videoWidth = formats.fmt === "0" ? 0 : 480;
    },
    pauseVideo() {
      changes.push("pause");
      clock.paused = true;
      native.mode = loads.length > 0 ? -1 : 2;
      player.classList.add("paused-mode");
      player.classList.toggle("unstarted-mode", native.mode === -1);
      if (app === null) container.hidden = native.mode === -1;
      s.signal("pause");
    },
  });
  function key(key: string) {
    const event = new f.window.KeyboardEvent("keydown", {
      key,
      bubbles: true,
      cancelable: true,
    });
    assert.ok(media.dispatchEvent(event));
  }
  function verifyInputs() {
    if (paused) {
      allowed = true;
      slider.click();
      assert.equal(clock.currentTime, 408.25, "Timeline click after metadata");
    }
    const time = clock.currentTime;
    key("ArrowRight");
    assert.equal(clock.currentTime, time + 5, "Right arrow");
    key("ArrowLeft");
    assert.equal(clock.currentTime, time, "Left arrow");
    allowed = true;
    slider.click();
    assert.equal(clock.currentTime, 408.25, "Timeline click");
    assert.notEqual(container.getAttribute("aria-disabled"), "true");
  }
  function finish(audio: boolean) {
    formats.fmt = audio ? "0" : "399";
    clock.videoWidth = audio ? 0 : 1920;
    s.signal("loadeddata");
    if (!paused) s.signal("playing");
    s.tick();
  }
  return {
    player,
    slider,
    changes,
    response,
    next,
    loads,
    verifyInputs,
    finish,
  };
}

for (const [label, change] of [
  [
    "the next video",
    (s: Session) => {
      s.data.video_id = "anotherTest";
    },
  ],
  [
    "a live stream",
    (s: Session) => {
      s.data.isLive = true;
    },
  ],
  [
    "an active ad",
    (s: Session) => {
      s.native.ad = 1;
    },
  ],
  [
    "an ad overlay",
    (s: Session) => {
      s.player.classList.add("ad-showing");
    },
  ],
] as const) {
  void test("no switch during " + label, () =>
    exercise(desktop, false, async (s) => {
      const c = seekableWatch(s, false);
      s.f.navigate(watch);
      await s.f.settle();
      s.click();
      change(s);
      s.tick();
      await s.f.settle();
      assert.deepEqual(c.changes, []);
      s.check();
    }),
  );
}

type Watch = ReturnType<typeof seekableWatch>;
function readParameters(data: unknown): Record<string, unknown> {
  if (typeof data !== "object" || data === null) return {};
  return { ...data };
}

for (const audio of [true, false]) {
  for (const paused of [true, false]) {
    for (const position of [7514.939393, 0]) {
      void test(
        "use the current position over watch history, audio=" +
          String(audio) +
          " paused=" +
          String(paused) +
          " position=" +
          String(position),
        () =>
          exercise(desktop, audio, async (s) => {
            const c = seekableWatch(s, paused);
            const history = Object.freeze({
              startSeconds: 5218,
              startPosition: Object.freeze({ streamTimeMillis: "5218000" }),
              startPaused: false,
            });
            const config = Object.freeze({
              playbackStartConfig: history,
              audioConfig: { muteOnStart: false },
            });
            Object.freeze(Object.assign(c.response, { playerConfig: config }));
            s.clock.duration = 12936.681;
            s.clock.currentTime = position;
            s.f.navigate(watch);
            await s.f.settle();
            s.click();
            s.tick();
            await s.f.settle();
            assert.equal(s.clock.currentTime, position);
            assert.equal(s.clock.paused, paused);
            assert.equal(c.loads.length, 1);
            const vars = readParameters(c.loads[0]?.[0]);
            assert.deepEqual(structuredClone(vars["raw_player_response"]), {
              ...c.response,
              playerConfig: {
                ...config,
                playbackStartConfig: {
                  startPaused: false,
                  startSeconds: position,
                },
              },
            });
            assert.equal(history.startSeconds, 5218);
            assert.equal(history.startPosition.streamTimeMillis, "5218000");
            s.check();
          }),
      );
    }
  }
}
for (const [label, change] of [
  [
    "stale response",
    (c: Watch) => {
      c.response.videoDetails.videoId = "anotherTest";
    },
  ],
  [
    "blocked response",
    (c: Watch) => {
      c.response.playabilityStatus.status = "ERROR";
    },
  ],
  [
    "no media",
    (c: Watch) => {
      Object.assign(c.response, { streamingData: null });
    },
  ],
  [
    "cast",
    (s: Watch) => Object.assign(s.player, { getPresentingPlayerType: () => 3 }),
  ],
  [
    "no pause API",
    (s: Watch) => Object.assign(s.player, { pauseVideo: undefined }),
  ],
  [
    "no load API",
    (s: Watch) => Object.assign(s.player, { loadVideoByPlayerVars: undefined }),
  ],
  [
    "inline preview",
    (s: Watch) => Object.assign(s.player, { isInline: () => true }),
  ],
] as const) {
  void test("never reloads the player with " + label, () =>
    exercise(desktop, false, async (s) => {
      const c = seekableWatch(s, true);
      change(c);
      s.f.navigate(watch);
      await s.f.settle();
      s.click();
      s.tick();
      await s.f.settle();
      assert.deepEqual(c.loads, []);
      assert.equal(s.clock.paused, true);
      s.check();
    }),
  );
}

void test("slot metadata keeps native seeking without placement metadata", () =>
  exercise(desktop, false, async (s) => {
    const c = seekableWatch(s, false);
    Object.assign(c.response, { adPlacements: undefined, adSlots: [{}] });
    s.f.navigate(watch);
    await s.f.settle();
    s.click();
    s.tick();
    c.finish(true);
    await s.f.settle();
    c.verifyInputs();
    assert.deepEqual(c.changes, ["load"]);
    s.check();
  }));

void test("mobile passes the paused position before the first seek", () =>
  exercise("m.youtube.com", false, async (s) => {
    const c = seekableWatch(s, true);
    s.clock.currentTime = 4.075366;
    Object.assign(s.player, {
      updateVideoData(data: unknown) {
        const { start } = readParameters(data);
        s.formats.fmt = "0";
        s.clock.currentTime = typeof start === "number" ? start : 0;
      },
    });
    s.click();
    await s.f.settle();
    assert.equal(s.clock.currentTime, 4.075366);
    assert.equal(s.clock.paused, true);
    assert.equal(s.clock.videoWidth, 0);
    assert.equal(c.slider.closest("[hidden]"), null);
    s.check();
  }));

for (const host of [desktop, "m.youtube.com"] as const) {
  void test(host + " drops the paused video stream before seeking audio", () =>
    exercise(host, false, async (s) => {
      const c = seekableWatch(s, true);
      c.response.adPlacements.length = 0;
      s.player.classList.remove("ad-created");
      s.f.navigate(watch);
      await s.f.settle();
      s.click();
      s.tick();
      if (c.loads.length > 0) c.finish(true);
      await s.f.settle();
      assert.equal(
        c.slider.closest("[hidden]"),
        null,
        "Mobile seek bar hidden",
      );
      c.slider.click();
      assert.equal(s.clock.currentTime, 408.25);
      assert.equal(s.clock.seeking, false);
      assert.equal(s.clock.readyState, 4);
      assert.equal(s.clock.videoWidth, 0);
      assert.equal(s.clock.paused, true);
      s.click();
      s.tick();
      if (c.loads.length > 1) c.finish(false);
      await s.f.settle();
      assert.equal(s.clock.paused, true);
      assert.equal(s.clock.videoWidth, host === desktop ? 1920 : 480);
      assert.equal(c.slider.closest("[hidden]"), null);
      assert.equal(s.clock.currentTime, 408.25);
      s.check();
    }),
  );
  void test(host + " applies a paused return when the seek completes", () =>
    exercise(host, true, async (s) => {
      const c = seekableWatch(s, true);
      s.native.mode = -1;
      s.player.classList.add("paused-mode", "unstarted-mode");
      Object.assign(s.clock, { seeking: true, readyState: 1 });
      s.f.navigate(watch);
      await s.f.settle();
      s.click();
      s.tick();
      assert.deepEqual(c.changes, []);
      Object.assign(s.clock, {
        seeking: false,
        readyState: 4,
        currentTime: 408.25,
      });
      s.signal("seeked");
      await s.f.settle();
      if (c.loads.length > 0) c.finish(false);
      assert.equal(s.clock.paused, true);
      assert.ok(s.clock.videoWidth > 0);
      assert.equal(c.slider.closest("[hidden]"), null);
      assert.equal(s.clock.currentTime, 408.25);
      s.check();
    }),
  );
}

for (const audio of [true, false]) {
  for (const position of [0, 3323.285714]) {
    void test(
      "repeated paused switch after a native load, audio=" +
        String(audio) +
        " at " +
        String(position),
      () =>
        exercise(desktop, audio, async (s) => {
          const c = seekableWatch(s, true);
          s.clock.currentTime = position;
          s.f.navigate(watch);
          await s.f.settle();
          for (const target of [!audio, audio, !audio]) {
            s.click();
            s.tick();
            assert.deepEqual(c.changes.splice(0), ["load", "pause"]);
            c.finish(target);
            await s.f.settle();
            assert.equal(s.clock.paused, true);
            assert.equal(s.clock.currentTime, position);
            assert.equal(s.button.getAttribute("aria-checked"), String(target));
          }
          c.verifyInputs();
          s.check();
        }),
    );
  }
  for (const paused of [true, false]) {
    void test(
      "first watch keeps native arrow and timeline seeking, audio=" +
        String(audio) +
        " paused=" +
        String(paused),
      () =>
        exercise(desktop, audio, async (s) => {
          const c = seekableWatch(s, paused);
          s.f.navigate(watch);
          await s.f.settle();
          const time = s.clock.currentTime;
          s.click();
          s.tick();
          c.finish(!audio);
          await s.f.settle();
          assert.equal(s.clock.currentTime, time);
          assert.equal(s.clock.paused, paused);
          c.verifyInputs();
          assert.deepEqual(c.changes, paused ? ["load", "pause"] : ["load"]);
          assert.deepEqual(structuredClone(c.loads), [
            [
              {
                video_id: id,
                audio_only: !audio,
                start: time,
                raw_player_response: c.response,
                raw_watch_next_response: c.next,
              },
              true,
            ],
          ]);
          s.check();
        }),
    );
  }
}
