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
    bar,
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

for (const failure of ["throws", "ignores"]) {
  void test("desktop load keeps pause when pauseVideo " + failure, () =>
    exercise(desktop, false, async (s) => {
      const c = seekableWatch(s, true);
      s.f.navigate(watch);
      await s.f.settle();
      const time = s.clock.currentTime;
      Object.assign(s.player, {
        pauseVideo() {
          if (failure === "throws") throw new Error("pause unavailable");
        },
      });
      Object.assign(s.media, {
        pause() {
          s.clock.paused = true;
        },
      });
      s.click();
      await s.f.settle();
      assert.equal(c.loads.length, 1);
      assert.ok(s.clock.paused);
      assert.equal(s.clock.currentTime, time);
      s.check();
    }),
  );
}

void test("a load cannot pause a different recording that took over the player", () =>
  exercise(desktop, true, async (s) => {
    const c = seekableWatch(s, true);
    s.f.navigate(watch);
    await s.f.settle();
    s.media.addEventListener("emptied", () => {
      s.data.video_id = "anotherTest";
    });
    s.click();
    assert.deepEqual(c.changes, ["load"]);
    assert.equal(s.clock.paused, false);
    s.check();
  }));

void test("a rejected native pause keeps the pending choice for an immediate reversal", () =>
  exercise(desktop, false, async (s) => {
    const c = seekableWatch(s, true);
    s.f.navigate(watch);
    await s.f.settle();
    const start = s.clock.currentTime;
    Object.assign(s.player, {
      pauseVideo() {
        throw new Error("pause unavailable");
      },
    });
    Object.assign(s.media, {
      pause() {
        s.clock.paused = true;
        s.native.mode = -1;
        s.player.classList.add("paused-mode");
      },
    });
    s.click();
    assert.ok(s.clock.paused);
    s.clock.readyState = 1;
    s.click();
    await s.f.settle();
    s.clock.readyState = 4;
    s.formats.fmt = "0";
    s.signal("loadeddata");
    await s.f.settle();
    assert.deepEqual(
      c.loads.map((args) => readParameters(args[0])["audio_only"]),
      [true, false],
    );
    assert.equal(s.clock.currentTime, start);
    assert.ok(s.clock.paused);
    s.check();
  }));

void test("a preview taking over while the format is read blocks both player commands", () =>
  exercise(desktop, false, async (s) => {
    const c = seekableWatch(s, false);
    s.f.navigate(watch);
    await s.f.settle();
    let inline = false;
    s.click();
    Object.assign(s.player, {
      isInline: () => inline,
      getVideoStats() {
        inline = true;
        return s.formats;
      },
    });
    s.tick();
    assert.deepEqual(c.changes, []);
    s.check();
  }));

for (const fromAudio of [false, true]) {
  void test(
    "reversing a paused desktop load before the first frame from audio=" +
      String(fromAudio),
    () =>
      exercise(desktop, fromAudio, async (s) => {
        const c = seekableWatch(s, true);
        s.f.navigate(watch);
        await s.f.settle();
        const time = s.clock.currentTime;
        s.click();
        s.clock.readyState = 1;
        s.click();
        await s.f.settle();
        assert.equal(c.loads.length, 1);
        s.formats.fmt = fromAudio ? "399" : "0";
        s.clock.readyState = 4;
        s.signal("loadeddata");
        await s.f.settle();
        assert.deepEqual(
          c.loads.map((args) => readParameters(args[0])["audio_only"]),
          [!fromAudio, fromAudio],
        );
        assert.equal(s.clock.currentTime, time);
        assert.ok(s.clock.paused);
        s.check();
      }),
  );
}

for (const activation of ["pointerdown", "keydown"]) {
  void test(
    "a " +
      activation +
      " reversal keeps the paused playhead across a zero-time reset",
    () =>
      exercise(desktop, true, async (s) => {
        const c = seekableWatch(s, true);
        s.clock.currentTime = 150.25;
        s.f.navigate(watch);
        await s.f.settle();
        s.click();
        Object.assign(s.clock, { readyState: 1, currentTime: 0 });
        if (activation === "keydown")
          s.button.dispatchEvent(
            new s.f.window.KeyboardEvent("keydown", {
              key: "Enter",
              bubbles: true,
            }),
          );
        else {
          s.f.signal(s.button, "pointerdown");
          s.click();
        }
        await s.f.settle();
        assert.equal(c.loads.length, 1);
        Object.assign(s.clock, { readyState: 4, paused: false });
        s.native.mode = 1;
        c.finish(false);
        await s.f.settle();
        assert.equal(c.loads.length, 2);
        const request = readParameters(c.loads[1]?.[0]);
        assert.equal(request["audio_only"], true);
        assert.equal(request["start"], 150.25);
        assert.ok(s.clock.paused);
        assert.equal(s.clock.currentTime, 150.25);
        s.check();
      }),
  );
}

void test("a paused redo at zero keeps the original position without starting a third load", () =>
  exercise(desktop, true, async (s) => {
    const c = seekableWatch(s, true);
    s.clock.currentTime = 150.25;
    Object.assign(s.player, {
      seekTo(time: number) {
        s.clock.currentTime = time;
      },
    });
    s.f.navigate(watch);
    await s.f.settle();
    s.click();
    Object.assign(s.clock, { readyState: 1, currentTime: 0 });
    s.click();
    s.click();
    s.clock.readyState = 4;
    c.finish(false);
    await s.f.settle();
    assert.equal(s.clock.currentTime, 150.25);
    assert.ok(s.clock.paused);
    assert.equal(c.loads.length, 1);
    s.check();
  }));

for (const input of ["mute key", "volume slider"]) {
  for (const timing of ["before data", "after data"]) {
    void test(
      "unmute by " + input + " " + timing + " retains the paused reversal",
      () =>
        exercise(desktop, true, async (s) => {
          const c = seekableWatch(s, true);
          const volume = s.f.document.createElement("div");
          volume.className = "ytp-volume-slider";
          c.bar.append(volume);
          s.f.navigate(watch);
          await s.f.settle();
          s.clock.currentTime = 150.25;
          s.clock.muted = input === "mute key";
          if (!s.clock.muted) s.clock.volume = 0;
          Object.assign(s.player, {
            seekTo(time: number) {
              s.clock.currentTime = time;
            },
          });
          s.click();
          Object.assign(s.clock, { readyState: 1, currentTime: 0 });
          s.click();
          const unmute = () => {
            if (input === "mute key")
              s.media.dispatchEvent(
                new s.f.window.KeyboardEvent("keydown", {
                  key: "m",
                  bubbles: true,
                }),
              );
            else s.f.signal(volume, "pointerdown");
            s.clock.muted = false;
            s.clock.volume = 0.6;
            s.signal("volumechange");
          };
          if (timing === "before data") unmute();
          assert.equal(c.loads.length, 1);
          if (input === "mute key") s.clock.currentTime = 0.001365;
          Object.assign(s.clock, { readyState: 4, paused: false });
          s.native.mode = 1;
          c.finish(false);
          await s.f.settle();
          if (timing === "after data") {
            assert.ok(s.clock.paused);
            assert.equal(s.clock.currentTime, 150.25);
            assert.equal(c.loads.length, 1);
            unmute();
          }
          await s.f.settle();
          assert.deepEqual(
            c.loads.map((args) => readParameters(args[0])["audio_only"]),
            [false, true],
          );
          assert.equal(s.clock.currentTime, 150.25);
          assert.ok(s.clock.paused);
          s.check();
        }),
    );
  }
}

for (const reason of [
  "unrelated metadata",
  "navigation",
  "another recording",
]) {
  void test(
    "paused metadata never resumes the previous choice after " + reason,
    () =>
      exercise(desktop, false, async (s) => {
        const c = seekableWatch(s, true);
        s.f.navigate(watch);
        await s.f.settle();
        const unrelated = reason === "unrelated metadata";
        if (!unrelated) s.click();
        s.native.mode = -1;
        s.player.classList.add("paused-mode", "unstarted-mode");
        s.clock.readyState = 1;
        s.click();
        if (reason === "navigation") s.f.navigate("/");
        if (reason === "another recording") s.data.video_id = "anotherTest";
        s.formats.fmt = unrelated ? "399" : "0";
        s.clock.readyState = 4;
        s.signal("loadeddata");
        s.tick();
        await s.f.settle();
        assert.equal(c.loads.length, unrelated ? 0 : 1);
        s.check();
      }),
  );
}

for (const phase of ["at click", "before dispatch"]) {
  void test(
    "inline preview " + phase + " prevents both switching methods",
    () =>
      exercise(desktop, false, async (s) => {
        const c = seekableWatch(s, false);
        s.f.navigate(watch);
        await s.f.settle();
        let inline = phase === "at click";
        Object.assign(s.player, { isInline: () => inline });
        s.click();
        inline = !inline;
        s.tick();
        await s.f.settle();
        assert.deepEqual(c.changes, []);
        c.verifyInputs();
        s.check();
      }),
  );
}

for (const replace of [false, true]) {
  void test(
    "native load restores an inline-hidden watch bar, replaced=" +
      String(replace),
    () =>
      exercise(desktop, false, async (s) => {
        const c = seekableWatch(s, true);
        s.f.navigate(watch);
        await s.f.settle();
        s.click();
        c.finish(true);
        await s.f.settle();
        assert.equal(c.loads.length, 1);
        const bar = replace ? s.f.document.createElement("div") : c.bar;
        if (replace) {
          bar.className = "ytp-chrome-bottom";
          bar.append(...c.bar.childNodes);
          c.bar.replaceWith(bar);
          await s.f.settle();
        }
        bar.style.display = "none";
        await s.f.settle();
        assert.ok(s.f.visible(".ytp-progress-bar"));
        assert.ok(s.f.visible(".ytp-settings-button"));
        assert.ok(s.f.visible(".ytt-audio-toggle"));
        assert.equal(bar.style.display, "");
        c.verifyInputs();
        s.player.classList.add("ytp-autohide");
        await s.f.settle();
        assert.ok(s.player.classList.contains("ytp-autohide"));
        assert.ok(!s.player.hasAttribute("data-ytt-show-controls"));
        s.check();
      }),
  );
}

void test("native load restores the bar on movement without fighting normal autohide", () =>
  exercise(desktop, true, async (s) => {
    const c = seekableWatch(s, true);
    s.f.navigate(watch);
    await s.f.settle();
    s.click();
    c.finish(false);
    await s.f.settle();
    const requests: string[] = [];
    Object.assign(s.player, {
      showControls() {
        requests.push("show");
        c.bar.style.removeProperty("display");
      },
      wakeUpControls() {
        requests.push("wake");
        s.player.classList.remove("ytp-autohide");
      },
    });
    s.player.classList.add("ytp-autohide");
    c.bar.style.display = "none";
    await s.f.settle();
    assert.deepEqual(requests, []);
    s.signal("mousemove");
    await s.f.settle();
    assert.deepEqual(requests, ["show", "wake"]);
    assert.ok(s.f.visible(".ytp-progress-bar"));
    s.check();
  }));

for (const state of ["ad", "preview", "miniplayer"]) {
  void test("hidden bar is left alone during " + state, () =>
    exercise(desktop, false, async (s) => {
      const c = seekableWatch(s, true);
      s.f.navigate(watch);
      await s.f.settle();
      s.click();
      c.finish(true);
      if (state === "ad") s.native.ad = 1;
      if (state === "preview")
        Object.assign(s.player, { isInline: () => true });
      if (state === "miniplayer")
        s.player.classList.add("ytp-player-minimized");
      c.bar.style.display = "none";
      s.signal("mousemove");
      await s.f.settle();
      assert.equal(c.bar.style.display, "none");
      s.check();
    }),
  );
}

void test("the first paused audio exit supplies a start position without any saved history", () =>
  exercise(desktop, true, async (s) => {
    const c = seekableWatch(s, true);
    const config = Object.freeze({ audioConfig: { muteOnStart: false } });
    Object.freeze(Object.assign(c.response, { playerConfig: config }));
    s.clock.currentTime = 150.272085;
    s.f.navigate(watch);
    await s.f.settle();
    s.click();
    const vars = readParameters(c.loads[0]?.[0]);
    assert.deepEqual(structuredClone(vars["raw_player_response"]), {
      ...c.response,
      playerConfig: {
        ...config,
        playbackStartConfig: { startSeconds: 150.272085, startPaused: true },
      },
    });
    assert.equal(s.clock.paused, true);
    assert.equal(s.clock.currentTime, 150.272085);
    s.check();
  }));

for (const outcome of [
  "reset",
  "focus navigation",
  "fractional reset",
  "forward jump",
  "resumed",
  "manual seek",
  "manual play",
  "new recording",
  "new player",
  "not seekable",
]) {
  void test("settle a cold paused video load after " + outcome, () =>
    exercise(desktop, true, async (s) => {
      const c = seekableWatch(s, true);
      s.clock.currentTime = 150.029411;
      s.f.navigate(watch);
      await s.f.settle();
      const seeks: number[] = [];
      Object.assign(s.player, {
        getProgressState: () => ({ allowSeeking: outcome !== "not seekable" }),
        seekTo(time: number) {
          seeks.push(time);
          s.clock.currentTime = time;
        },
      });
      s.click();
      assert.equal(c.loads.length, 1);
      s.clock.readyState = 0;
      s.clock.currentTime = 0;
      s.signal("loadstart");
      if (outcome === "fractional reset") s.clock.currentTime = 0.001365;
      if (outcome === "forward jump") s.clock.currentTime = 181;
      if (outcome === "focus navigation")
        s.button.dispatchEvent(
          new s.f.window.KeyboardEvent("keydown", {
            key: "Tab",
            bubbles: true,
          }),
        );
      if (outcome === "manual play") s.f.signal(s.media, "pointerdown");
      if (outcome === "manual seek") s.f.signal(c.slider, "keydown");
      if (outcome === "new recording") s.data.video_id = "otherClip01";
      if (outcome === "new player") s.player.remove();
      const plays =
        outcome === "resumed" ||
        outcome === "manual play" ||
        outcome === "new recording" ||
        outcome === "new player";
      s.clock.paused = !plays;
      s.native.mode = plays ? 1 : 2;
      s.clock.readyState = 4;
      c.finish(false);
      s.signal("loadeddata");
      await s.f.settle();
      const recover = [
        "reset",
        "fractional reset",
        "resumed",
        "focus navigation",
      ].includes(outcome);
      assert.deepEqual(seeks, recover ? [150.029411] : []);
      assert.equal(s.clock.paused, recover || !plays);
      if (outcome === "manual seek") assert.equal(s.clock.currentTime, 0);
      if (outcome === "forward jump") assert.equal(s.clock.currentTime, 181);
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
                  startPaused: paused,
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
      if (label === "inline preview") assert.deepEqual(c.changes, []);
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
