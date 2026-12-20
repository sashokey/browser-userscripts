import assert from "node:assert/strict";
import { test } from "node:test";
import { hosts } from "./fixture-dom.ts";
import { exercise, id, type Session } from "./audio-fixture.ts";

function pausedAudio(s: Session, position: number) {
  s.clock.currentTime = position;
  s.clock.paused = true;
  s.native.mode = 2;
  const calls: string[] = [];
  Object.assign(s.player, {
    updateVideoData(data: unknown, refresh: unknown) {
      assert.deepEqual(structuredClone(data), {
        video_id: id,
        audio_only: false,
      });
      assert.equal(refresh, true);
      calls.push("video");
      s.formats.fmt = "399";
    },
    playVideo() {
      calls.push("play");
      s.clock.paused = false;
      s.clock.videoWidth = 1920;
      s.signal("resize");
    },
    pauseVideo() {
      calls.push("pause");
      s.clock.paused = true;
      s.signal("pause");
    },
  });
  return calls;
}

function prepareCued(s: Session) {
  s.native.mode = 5;
  Object.assign(s.clock, {
    paused: true,
    currentTime: 0,
    readyState: 0,
    duration: NaN,
    videoWidth: 0,
  });
  s.formats.fmt = "";
  s.formats.afmt = "";
}

for (const host of hosts) {
  for (const audio of [true, false]) {
    void test(
      host +
        " sets the stream before the first media request from audio=" +
        String(audio),
      () =>
        exercise(host, audio, async (s) => {
          prepareCued(s);
          s.click();
          s.check(!audio);
          s.formats.fmt = audio ? "396" : "0";
          s.formats.afmt = "251";
          s.f.signal(s.player, "onPlaybackQualityChange");
          await s.f.settle();
          assert.ok(s.clock.paused);
          assert.equal(s.clock.currentTime, 0);
          s.native.mode = 1;
          Object.assign(s.clock, {
            readyState: 4,
            duration: 1070,
            paused: false,
            videoWidth: audio ? 640 : 0,
          });
          s.signal("playing");
          s.tick();
          s.check(!audio);
        }),
    );
    void test(
      host +
        " supports changing the initial choice twice before play from audio=" +
        String(audio),
      () =>
        exercise(host, audio, async (s) => {
          prepareCued(s);
          s.click();
          s.click();
          await s.f.settle();
          assert.equal(s.button.getAttribute("aria-checked"), String(audio));
          s.check(!audio, audio);
        }),
    );
  }
  for (const [name, invalidate] of [
    [
      "ad",
      (s: Session) => {
        s.native.ad = 1;
      },
    ],
    [
      "stream",
      (s: Session) => {
        s.data.isLive = true;
      },
    ],
    [
      "preview",
      (s: Session) => {
        s.data.video_id = "otherClip01";
      },
    ],
    [
      "unavailable clip",
      (s: Session) => {
        s.data.isPlayable = false;
      },
    ],
    [
      "old position",
      (s: Session) => {
        s.clock.currentTime = 20;
      },
    ],
    [
      "media with a frame",
      (s: Session) => {
        s.clock.videoWidth = 640;
      },
    ],
    [
      "active seek",
      (s: Session) => {
        s.clock.seeking = true;
      },
    ],
    [
      "playing element",
      (s: Session) => {
        s.clock.paused = false;
      },
    ],
  ] as const) {
    void test(host + " skips pre-play changes on " + name, () =>
      exercise(host, false, async (s) => {
        prepareCued(s);
        invalidate(s);
        s.click();
        await s.f.settle();
        s.check();
      }),
    );
  }
  for (const delay of [94, 1700, 4600, 7390, 12500]) {
    void test(
      host +
        " restores a paused frame on the quality event after " +
        String(delay) +
        " ms",
      (t) =>
        exercise(host, true, async (s) => {
          t.mock.timers.enable({ apis: ["setTimeout"] });
          s.f.frameClock = t.mock.timers;
          const calls = pausedAudio(s, 35.958694);
          s.click();
          s.formats.fmt = "0";
          await s.f.settle();
          t.mock.timers.tick(delay);
          assert.deepEqual(calls, ["video"]);
          s.formats.fmt = "400";
          s.f.signal(s.player, "onPlaybackQualityChange");
          await Promise.resolve();
          assert.deepEqual(calls, ["video", "play", "pause"]);
          assert.ok(s.clock.paused);
          assert.equal(s.clock.currentTime, 35.958694);
        }),
    );
  }
  void test(
    host + " never polls the paused player while waiting for a format",
    (t) =>
      exercise(host, true, async (s) => {
        t.mock.timers.enable({ apis: ["setTimeout"] });
        s.f.frameClock = t.mock.timers;
        const calls = pausedAudio(s, 10);
        let reads = 0;
        Object.assign(s.player, {
          getVideoStats() {
            reads++;
            return s.formats;
          },
        });
        s.click();
        s.formats.fmt = "0";
        await s.f.settle();
        const initial = reads;
        for (let ms = 0; ms < 16000; ms += 200) t.mock.timers.tick(200);
        assert.equal(reads, initial);
        s.formats.fmt = "399";
        s.f.signal(s.player, "onPlaybackQualityChange");
        s.f.signal(s.player, "onPlaybackQualityChange");
        await Promise.resolve();
        assert.deepEqual(calls, ["video", "play", "pause"]);
      }),
  );
  for (const first of [true, false]) {
    void test(
      host +
        " defers work until quality and pause agree, quality first=" +
        String(first),
      () =>
        exercise(host, true, async (s) => {
          const calls = pausedAudio(s, 22);
          s.click();
          s.formats.fmt = "0";
          s.native.mode = 3;
          await s.f.settle();
          const signals = first
            ? ["onPlaybackQualityChange", "onStateChange"]
            : ["onStateChange", "onPlaybackQualityChange"];
          for (const name of signals) {
            assert.deepEqual(calls, ["video"]);
            if (name === "onStateChange") s.native.mode = 2;
            else s.formats.fmt = "396";
            s.f.signal(s.player, name);
            await Promise.resolve();
          }
          assert.deepEqual(calls, ["video", "play", "pause"]);
        }),
    );
  }
  for (const startAudio of [true, false]) {
    void test(
      host +
        " respects a delayed reversal on pause from audio=" +
        String(startAudio),
      (t) =>
        exercise(host, startAudio, async (s) => {
          t.mock.timers.enable({ apis: ["setTimeout"] });
          s.f.frameClock = t.mock.timers;
          s.clock.paused = true;
          s.native.mode = 2;
          s.click();
          t.mock.timers.tick(1500);
          s.click();
          await s.f.settle();
          t.mock.timers.tick(7500);
          s.check(!startAudio);
          s.formats.fmt = startAudio ? "399" : "0";
          s.f.signal(s.player, "onPlaybackQualityChange");
          await Promise.resolve();
          s.check(!startAudio, startAudio);
        }),
    );
  }
  for (const [name, exit] of [
    [
      "navigation",
      (s: Session) => {
        s.f.navigate("/");
      },
    ],
    [
      "resuming",
      (s: Session) => {
        s.clock.paused = false;
        s.native.mode = 1;
        s.signal("playing");
      },
    ],
    [
      "a remote switch",
      (s: Session) => {
        s.f.change("audioOnly", true, true);
      },
    ],
    [
      "changing videos",
      (s: Session) => {
        s.data.video_id = "otherClip01";
      },
    ],
    [
      "finishing",
      (s: Session) => {
        s.signal("ended");
      },
    ],
    [
      "an ad",
      (s: Session) => {
        s.native.ad = 1;
      },
    ],
  ] as const) {
    void test(host + " cancels pending frame work after " + name, (t) =>
      exercise(host, true, async (s) => {
        t.mock.timers.enable({ apis: ["setTimeout"] });
        s.f.frameClock = t.mock.timers;
        const calls = pausedAudio(s, 35.958694);
        s.click();
        s.formats.fmt = "0";
        await s.f.settle();
        t.mock.timers.tick(500);
        exit(s);
        s.formats.fmt = "400";
        s.f.signal(s.player, "onPlaybackQualityChange");
        await Promise.resolve();
        t.mock.timers.tick(1000);
        s.tick();
        assert.deepEqual(calls, ["video"]);
      }),
    );
  }
  void test(
    host + " preserves pause if the native pause method silently does nothing",
    () =>
      exercise(host, true, async (s) => {
        const calls = pausedAudio(s, 11);
        Object.assign(s.player, {
          pauseVideo() {
            calls.push("ignored pause");
          },
        });
        Object.assign(s.media, {
          pause() {
            calls.push("media pause");
            s.clock.paused = true;
          },
        });
        s.click();
        await s.f.settle();
        assert.deepEqual(calls, [
          "video",
          "play",
          "ignored pause",
          "media pause",
        ]);
        assert.equal(s.clock.paused, true);
      }),
  );
  for (const muted of [false, true]) {
    for (const position of [0, 0.619215, 41.786874, 1343.25]) {
      void test(
        host +
          " restores the paused video frame at " +
          String(position) +
          " muted=" +
          String(muted),
        () =>
          exercise(host, true, async (s) => {
            s.clock.muted = muted;
            const calls = pausedAudio(s, position);
            s.click();
            await s.f.settle();
            assert.ok(
              s.clock.videoWidth > 0,
              "A format ID alone is not a decoded frame",
            );
            assert.deepEqual(calls, ["video", "play", "pause"]);
            assert.equal(s.clock.paused, true);
            assert.equal(s.clock.currentTime, position);
            assert.equal(s.clock.muted, muted);
            assert.equal(s.button.getAttribute("aria-checked"), "false");
            s.tick();
            s.signal("loadeddata");
            assert.equal(calls.length, 3);
            s.check();
          }),
      );
    }
  }
  for (const [name, change] of [
    [
      "frame already present",
      (s: Session) => {
        s.clock.videoWidth = 1920;
      },
    ],
    [
      "media replacement",
      (s: Session) => {
        s.media.replaceWith(s.media.cloneNode());
      },
    ],
    [
      "ended video",
      (s: Session) => {
        s.clock.ended = true;
      },
    ],
    [
      "no pause API",
      (s: Session) => Object.assign(s.player, { pauseVideo: undefined }),
    ],
    [
      "no play API",
      (s: Session) => Object.assign(s.player, { playVideo: undefined }),
    ],
    [
      "format still audio",
      (s: Session) => {
        s.formats.fmt = "0";
      },
    ],
    [
      "media reset",
      (s: Session) => {
        s.clock.readyState = 0;
      },
    ],
    [
      "player ad",
      (s: Session) => {
        s.native.ad = 1;
      },
    ],
    [
      "new route",
      (s: Session) => {
        s.f.navigate("/");
      },
    ],
    [
      "new video",
      (s: Session) => {
        s.data.video_id = "otherClip01";
      },
    ],
    [
      "a seek",
      (s: Session) => {
        s.clock.seeking = true;
      },
    ],
    [
      "playback underway",
      (s: Session) => {
        s.native.mode = 1;
        s.clock.paused = false;
      },
    ],
  ] as const) {
    void test(
      host + " leaves the native player alone after switching with " + name,
      () =>
        exercise(host, true, async (s) => {
          const calls = pausedAudio(s, 15);
          Object.assign(s.player, {
            updateVideoData() {
              calls.push("video");
              s.formats.fmt = "399";
              change(s);
            },
          });
          s.click();
          await s.f.settle();
          assert.deepEqual(calls, ["video"]);
          s.check();
        }),
    );
  }
  void test(
    host + " does not leave playback running after a rejected pause",
    () =>
      exercise(host, true, async (s) => {
        const calls = pausedAudio(s, 12);
        Object.assign(s.player, {
          pauseVideo() {
            throw new Error("api disappeared");
          },
        });
        Object.assign(s.media, {
          pause() {
            calls.push("media pause");
            s.clock.paused = true;
          },
        });
        s.click();
        await s.f.settle();
        assert.deepEqual(calls, ["video", "play", "media pause"]);
        assert.equal(s.clock.paused, true);
      }),
  );
  void test(
    host + " does not refresh a playing video with an early format ID",
    () =>
      exercise(host, true, async (s) => {
        const calls = pausedAudio(s, 70);
        s.clock.paused = false;
        s.native.mode = 1;
        s.click();
        s.tick();
        await s.f.settle();
        assert.deepEqual(calls, ["video"]);
        assert.equal(s.clock.paused, false);
      }),
  );
  for (const state of [-1, 3]) {
    for (const audio of [false, true]) {
      void test(
        host +
          " applies an early request once when the first media starts in state " +
          String(state) +
          " audio=" +
          String(audio),
        () =>
          exercise(host, audio, (s) => {
            s.native.mode = state;
            Object.assign(s.clock, {
              paused: true,
              currentTime: 0,
              readyState: 0,
              duration: NaN,
            });
            s.click();
            s.check();
            Object.assign(s.clock, {
              paused: false,
              readyState: 4,
              duration: 1070,
            });
            s.native.mode = 1;
            s.signal("playing");
            s.tick();
            s.tick();
            s.check(!audio);
          }),
      );
      void test(
        host +
          " forgets an early request after navigation in state " +
          String(state) +
          " audio=" +
          String(audio),
        () =>
          exercise(host, audio, (s) => {
            s.native.mode = state;
            Object.assign(s.clock, {
              paused: true,
              currentTime: 0,
              readyState: 0,
              duration: NaN,
            });
            s.click();
            s.f.navigate("/");
            s.f.navigate("/watch?v=" + id);
            Object.assign(s.clock, {
              paused: false,
              readyState: 4,
              duration: 1070,
            });
            s.native.mode = 1;
            s.signal("playing");
            s.tick();
            s.check();
          }),
      );
    }
  }
}
