import assert from "node:assert/strict";
import { test } from "node:test";
import {
  exercise,
  playerFixture,
  watch,
  type Session,
} from "./audio-fixture.ts";

const desktop = "www.youtube.com";

function positionVideo(s: Session, height = 529, playerHeight = 529) {
  const { media, player } = s;
  const rect = {
    left: 0,
    top: Math.floor((playerHeight - height) / 2),
    width: 941,
    height,
  };
  Object.assign(player, { getVideoContentRect: () => rect });
  Object.defineProperty(player, "clientHeight", { value: playerHeight });
  Object.assign(media.style, {
    top: "-" + String(height) + "px",
    height: String(height) + "px",
    width: "941px",
    left: "0px",
  });
  Object.defineProperties(media, {
    offsetTop: { get: () => Number.parseFloat(media.style.top) },
    offsetHeight: { value: height },
    offsetWidth: { value: 941 },
    videoHeight: { get: () => (s.clock.videoWidth > 0 ? 1080 : 0) },
  });
  return rect;
}

function watchPage(s: Session) {
  const { player, f } = s;
  const doc = f.document;
  const style = doc.createElement("style");
  style.textContent =
    ".ytp-hide-controls .ytp-chrome-bottom,.ytp-hide-controls .ytp-gradient-bottom{display:none}.ytp-autohide .ytp-chrome-bottom{opacity:0}";
  doc.head.append(style);
  const page = doc.createElement("ytd-watch-flexy");
  const host = doc.createElement("ytd-player");
  const bar = doc.createElement("div");
  bar.className = "ytp-chrome-bottom";
  const gradient = doc.createElement("div");
  gradient.className = "ytp-gradient-bottom";
  const seek = doc.createElement("input");
  seek.type = "range";
  seek.className = "ytp-progress-bar";
  bar.append(seek, f.element(".ytp-right-controls"));
  player.append(gradient, bar);
  host.append(player);
  page.append(host);
  f.element("ytd-app").append(page);
  const calls: string[] = [];
  Object.assign(player, {
    isInline: () => false,
    showControls() {
      calls.push("show");
      bar.style.removeProperty("display");
    },
    wakeUpControls() {
      calls.push("wake");
      player.classList.remove("ytp-autohide");
    },
  });
  player.className = "html5-video-player playing-mode";
  function assertUsable() {
    for (const selector of [
      ".ytp-progress-bar",
      ".ytp-settings-button",
      ".ytt-audio-toggle",
      ".ytp-gradient-bottom",
    ]) {
      assert.ok(f.visible(selector), "Hidden watch player control " + selector);
    }
    assert.notEqual(f.window.getComputedStyle(bar).opacity, "0");
    assert.equal(player.querySelectorAll(".ytt-audio-toggle").length, 1);
  }
  return { page, host, bar, calls, assertUsable };
}

for (const audio of [true, false]) {
  const mode = audio ? "audio" : "video";
  for (const state of [1, 2, 3]) {
    for (const fullscreen of [true, false]) {
      void test(
        mode +
          " watch restores a hidden toolbar without a switch, state " +
          String(state) +
          " fullscreen=" +
          String(fullscreen),
        () =>
          exercise(desktop, audio, async (s) => {
            const c = watchPage(s);
            s.native.mode = state;
            s.clock.paused = state === 2;
            s.player.className =
              "html5-video-player ytp-hide-controls ytp-autohide " +
              (state === 2 ? "paused-mode" : "playing-mode");
            if (state === 3) s.player.classList.add("buffering-mode");
            if (fullscreen) {
              s.player.classList.add("ytp-fullscreen");
              Object.defineProperty(s.f.document, "fullscreenElement", {
                value: s.player,
              });
            }
            const before = { ...s.clock };
            s.f.navigate(watch);
            await s.f.settle();
            c.assertUsable();
            assert.deepEqual(s.clock, before);
            assert.equal(s.button.getAttribute("aria-checked"), String(audio));
            assert.equal(s.f.storage.values.get("audioOnly"), audio);
            s.check();
            s.player.classList.add("ytp-autohide");
            await s.f.settle();
            assert.equal(
              s.f.window.getComputedStyle(c.bar).opacity,
              "0",
              "Native autohide still works",
            );
          }),
      );
    }
  }
  void test(
    mode + " watch releases a stale class when the hidden Home player starts",
    () =>
      exercise(desktop, audio, async (s) => {
        const c = watchPage(s);
        s.f.navigate("/");
        c.page.hidden = true;
        s.native.mode = 5;
        s.player.className = "unstarted-mode ytp-hide-controls";
        await s.f.settle();
        assert.ok(s.player.classList.contains("ytp-hide-controls"));
        c.page.hidden = false;
        s.f.navigate(watch);
        await s.f.settle();
        assert.ok(s.player.classList.contains("ytp-hide-controls"));
        s.native.mode = 1;
        s.player.classList.replace("unstarted-mode", "playing-mode");
        await s.f.settle();
        c.assertUsable();
        s.check();
      }),
  );
  void test(
    mode + " watch recovers when playback becomes ready without a class change",
    () =>
      exercise(desktop, audio, async (s) => {
        const c = watchPage(s);
        s.native.mode = 5;
        s.player.classList.add("ytp-hide-controls");
        s.f.navigate(watch);
        await s.f.settle();
        assert.ok(s.player.classList.contains("ytp-hide-controls"));
        s.native.mode = 1;
        s.signal("playing");
        await s.f.settle();
        c.assertUsable();
        s.check();
      }),
  );
  void test(
    mode +
      " watch recovers repeated late hiding after the transition has ended",
    (t) =>
      exercise(desktop, audio, async (s) => {
        const c = watchPage(s);
        s.f.navigate(watch);
        await s.f.settle();
        t.mock.timers.enable({ apis: ["setTimeout"] });
        s.f.frameClock = t.mock.timers;
        s.click();
        s.tick();
        s.formats.fmt = audio ? "399" : "0";
        s.signal("loadeddata");
        s.signal("playing");
        t.mock.timers.tick(90000);
        for (const inlineStyle of [false, true]) {
          if (inlineStyle) c.bar.style.display = "none";
          s.player.classList.add("ytp-hide-controls", "ytp-autohide");
          await s.f.settle();
          c.assertUsable();
        }
        assert.ok(c.calls.length <= 4);
        s.check(!audio);
      }),
  );
}

for (const [label, exclude] of [
  [
    "inline preview",
    (s: Session) => Object.assign(s.player, { isInline: () => true }),
  ],
  [
    "missing inline state",
    (s: Session) => Object.assign(s.player, { isInline: undefined }),
  ],
  [
    "unavailable player API",
    (s: Session) =>
      Object.assign(s.player, {
        isInline() {
          throw new Error("not ready");
        },
      }),
  ],
  [
    "ad break",
    (s: Session) => {
      s.native.ad = 1;
    },
  ],
  [
    "ad overlay",
    (s: Session) => {
      s.player.classList.add("ad-showing");
    },
  ],
  [
    "unstarted video",
    (s: Session) => {
      s.player.classList.add("unstarted-mode");
    },
  ],
  [
    "ended video",
    (s: Session) => {
      s.native.mode = 0;
    },
  ],
  [
    "different video",
    (s: Session) => {
      s.data.video_id = "otherClip01";
    },
  ],
  [
    "hidden watch page",
    (s: Session) => {
      s.f.element("ytd-watch-flexy").hidden = true;
    },
  ],
  [
    "miniplayer",
    (s: Session) => {
      s.player.classList.add("ytp-player-minimized");
    },
  ],
  [
    "picture-in-picture",
    (s: Session) => {
      Object.defineProperty(s.f.document, "pictureInPictureElement", {
        value: s.media,
      });
    },
  ],
] as const) {
  void test("keeps intentional control hiding for " + label, () =>
    exercise(desktop, true, async (s) => {
      const c = watchPage(s);
      exclude(s);
      s.player.classList.add("ytp-hide-controls");
      s.f.navigate(watch);
      s.signal("playing");
      await s.f.settle();
      assert.ok(s.player.classList.contains("ytp-hide-controls"));
      assert.deepEqual(c.calls, []);
      s.check();
    }),
  );
}

void test("watch restoration follows replacement and releases the previous player", () =>
  exercise(desktop, true, async (s) => {
    const c = watchPage(s);
    s.f.navigate(watch);
    await s.f.settle();
    const replacement = s.player.cloneNode(true);
    c.host.replaceChildren(replacement);
    const current = playerFixture(s.f, true);
    Object.assign(current.player, { isInline: () => false });
    s.player.classList.add("ytp-hide-controls");
    current.player.classList.add("ytp-hide-controls");
    await s.f.settle();
    assert.ok(s.f.visible(".ytp-settings-button"));
    assert.ok(s.player.classList.contains("ytp-hide-controls"));
    s.f.navigate("/");
    current.player.classList.add("ytp-hide-controls");
    current.signal("playing");
    await s.f.settle();
    assert.ok(current.player.classList.contains("ytp-hide-controls"));
    current.check();
  }));

for (const paused of [true, false]) {
  for (const height of [529, 471]) {
    void test(
      "decoded video returns inside the player on audio exit, paused=" +
        String(paused) +
        " height=" +
        String(height),
      () =>
        exercise(desktop, true, async (s) => {
          const c = watchPage(s);
          positionVideo(s, height);
          s.f.navigate(watch);
          await s.f.settle();
          assert.equal(
            s.media.offsetTop,
            -height,
            "Keep the audio-only element parked",
          );
          s.native.mode = paused ? 2 : 1;
          s.clock.paused = paused;
          const time = s.clock.currentTime;
          s.click();
          s.tick();
          s.check(false);
          s.formats.fmt = "399";
          s.clock.videoWidth = 1920;
          s.player.classList.add("ytp-hide-controls");
          s.signal("loadeddata");
          if (!paused) s.signal("playing");
          await s.f.settle();
          assert.equal(
            s.media.offsetTop,
            height === 529 ? 0 : 29,
            "Video remains above the player",
          );
          assert.ok(s.media.offsetTop + s.media.offsetHeight <= 529);
          c.assertUsable();
          assert.equal(s.clock.currentTime, time);
          assert.equal(s.clock.paused, paused);
          s.check(false);
        }),
    );
  }
}

for (const paused of [true, false]) {
  void test(
    "return to a fractional content rect on the first video, paused=" +
      String(paused),
    () =>
      exercise(desktop, true, async (s) => {
        const c = watchPage(s);
        const rect = positionVideo(s, 471, 471);
        Object.assign(rect, { top: 0.25, height: 470.5 });
        s.f.navigate(watch);
        await s.f.settle();
        s.native.mode = paused ? 2 : 1;
        s.clock.paused = paused;
        s.click();
        s.tick();
        s.check(false);
        s.formats.fmt = "399";
        s.clock.videoWidth = 1920;
        s.signal("loadeddata");
        await s.f.settle();
        assert.equal(s.media.style.top, "0.25px");
        c.assertUsable();
        assert.equal(s.clock.paused, paused);
        s.check(false);
      }),
  );
}

for (const event of ["loadeddata", "playing", "resize"]) {
  void test(
    event + " restores offscreen video when metadata arrives last",
    () =>
      exercise(desktop, false, async (s) => {
        watchPage(s);
        positionVideo(s);
        s.clock.videoWidth = 0;
        s.f.navigate(watch);
        await s.f.settle();
        assert.equal(s.media.offsetTop, -529);
        s.clock.videoWidth = 1920;
        s.signal(event);
        await s.f.settle();
        assert.equal(s.media.offsetTop, 0);
        s.check();
      }),
  );
}

void test("a later offscreen write is repaired without another player event or change to crop", () =>
  exercise(desktop, false, async (s) => {
    watchPage(s);
    positionVideo(s);
    s.media.style.top = "-20px";
    s.f.navigate(watch);
    await s.f.settle();
    assert.equal(s.media.offsetTop, -20);
    s.media.style.top = "-529px";
    await s.f.settle();
    assert.equal(s.media.offsetTop, 0);
    s.media.style.top = "-12px";
    await s.f.settle();
    assert.equal(s.media.offsetTop, -12);
    s.check();
  }));

void test("watch can receive its video element after the controls are ready", () =>
  exercise(desktop, false, async (s) => {
    watchPage(s);
    const container = s.f.document.createElement("div");
    container.className = "html5-video-container";
    s.media.replaceWith(container);
    s.f.navigate(watch);
    await s.f.settle();
    positionVideo(s);
    container.append(s.media);
    s.signal("loadeddata");
    await s.f.settle();
    assert.equal(s.media.offsetTop, 0);
    s.media.style.top = "-529px";
    await s.f.settle();
    assert.equal(s.media.offsetTop, 0);
    s.check();
  }));

void test("watch recovery does not follow a displaced video into another container", () =>
  exercise(desktop, false, async (s) => {
    watchPage(s);
    positionVideo(s);
    s.f.navigate(watch);
    await s.f.settle();
    s.f.document.body.append(s.media);
    s.media.style.top = "-529px";
    s.signal("loadeddata");
    await s.f.settle();
    assert.equal(s.media.offsetTop, -529);
    s.check();
  }));

for (const [label, exclude] of [
  [
    "audio format",
    (s: Session) => {
      s.formats.fmt = "0";
    },
  ],
  [
    "missing frame",
    (s: Session) => {
      s.clock.videoWidth = 0;
    },
  ],
  [
    "empty buffer",
    (s: Session) => {
      s.clock.readyState = 0;
    },
  ],
  [
    "preview",
    (s: Session) => Object.assign(s.player, { isInline: () => true }),
  ],
  [
    "ad break",
    (s: Session) => {
      s.native.ad = 1;
    },
  ],
  [
    "other video",
    (s: Session) => {
      s.data.video_id = "otherClip01";
    },
  ],
  [
    "missing rect",
    (s: Session) => Object.assign(s.player, { getVideoContentRect: undefined }),
  ],
  [
    "throwing rect",
    (s: Session) =>
      Object.assign(s.player, {
        getVideoContentRect() {
          throw new Error("not ready");
        },
      }),
  ],
  ["nonfinite top", { top: NaN }],
  ["outside target", { top: 529 }],
  ["different width", { width: 500 }],
  ["different height", { height: 600 }],
  ["fractional height outside the pixel", { height: 528.49 }],
  ["fractional bottom outside the player", { height: 528.75, top: 1 }],
  ["string height", { height: "529" }],
] as const) {
  void test("leaves video geometry intact for " + label, () =>
    exercise(desktop, false, async (s) => {
      watchPage(s);
      const r = positionVideo(s);
      if (typeof exclude === "function") exclude(s);
      else Object.assign(r, exclude);
      s.f.navigate(watch);
      s.signal("loadeddata");
      await s.f.settle();
      assert.equal(s.media.offsetTop, -529);
      s.check();
    }),
  );
}

void test("mobile preserves its native hidden desktop controls", () =>
  exercise("m.youtube.com", true, async (s) => {
    Object.assign(s.player, { isInline: () => false });
    s.player.classList.add("playing-mode", "ytp-hide-controls");
    s.f.navigate(watch);
    s.signal("playing");
    await s.f.settle();
    assert.ok(s.player.classList.contains("ytp-hide-controls"));
    assert.ok(s.button.closest(".player-controls-top") !== null);
    s.check();
  }));

void test("watch restores controls when YouTube unhides a running page without another play event", () =>
  exercise(desktop, true, async (s) => {
    const c = watchPage(s);
    c.page.hidden = true;
    s.player.classList.add("ytp-hide-controls");
    s.f.navigate(watch);
    await s.f.settle();
    assert.ok(s.player.classList.contains("ytp-hide-controls"));
    c.page.hidden = false;
    await s.f.settle();
    c.assertUsable();
    s.check();
  }));

void test("one pointer entry restores the panel after the player leaves preview silently", () =>
  exercise(desktop, true, async (s) => {
    const c = watchPage(s);
    let preview = true;
    Object.assign(s.player, { isInline: () => preview });
    const overlay = s.f.document.createElement("div");
    overlay.className = "ytp-player-content";
    s.player.append(overlay);
    s.player.classList.add("ytp-hide-controls");
    s.f.navigate(watch);
    await s.f.settle();
    assert.ok(s.player.classList.contains("ytp-hide-controls"));
    preview = false;
    s.f.signal(s.f.document.body, "pointerover");
    await s.f.settle();
    assert.ok(s.player.classList.contains("ytp-hide-controls"));
    s.f.signal(overlay, "pointerover");
    await s.f.settle();
    c.assertUsable();
    s.check();
  }));

for (const event of [
  "mousemove",
  "pointerover",
  "playing",
  "loadeddata",
  "resize",
  "pause",
]) {
  void test(
    event + " follows the original player into its watch container",
    () =>
      exercise(desktop, true, async (s) => {
        const c = watchPage(s);
        let inline = true;
        Object.assign(s.player, { isInline: () => inline });
        s.f.navigate(watch);
        await s.f.settle();
        const host = s.f.document.createElement("div");
        c.host.replaceWith(host);
        host.append(s.player);
        s.player.classList.add(
          event === "mousemove" ? "ytp-autohide" : "ytp-hide-controls",
        );
        await s.f.settle();
        inline = false;
        s.f.signal(c.host, event);
        await s.f.settle();
        assert.equal(
          s.f.window.getComputedStyle(c.bar)[
            event === "mousemove" ? "opacity" : "display"
          ],
          event === "mousemove" ? "0" : "none",
        );
        s.signal(event);
        await s.f.settle();
        c.assertUsable();
        s.check();
      }),
  );
}

void test("watch visibility follows the host when the entire subtree moves", () =>
  exercise(desktop, true, async (s) => {
    const c = watchPage(s);
    s.f.navigate(watch);
    await s.f.settle();
    const page = s.f.document.createElement("ytd-watch-flexy");
    page.hidden = true;
    c.page.replaceWith(page);
    page.append(c.host);
    s.player.classList.add("ytp-hide-controls");
    await s.f.settle();
    assert.ok(s.player.classList.contains("ytp-hide-controls"));
    page.hidden = false;
    await s.f.settle();
    c.assertUsable();
    s.check();
  }));

for (const state of [1, 2, -1]) {
  void test(
    "one movement from the timeline wakes native controls in state " +
      String(state),
    () =>
      exercise(desktop, true, async (s) => {
        const c = watchPage(s);
        s.native.mode = state;
        s.clock.paused = state !== 1;
        if (state === -1)
          s.player.classList.add("paused-mode", "unstarted-mode");
        s.f.navigate(watch);
        await s.f.settle();
        s.player.classList.add("ytp-autohide");
        await s.f.settle();
        assert.deepEqual(c.calls, []);
        s.signal("mousemove");
        await s.f.settle();
        c.assertUsable();
        assert.deepEqual(c.calls, ["wake"]);
        s.player.classList.add("ytp-autohide");
        await s.f.settle();
        assert.equal(s.f.window.getComputedStyle(c.bar).opacity, "0");
        s.check();
      }),
  );
}

for (const reason of [
  "native wake",
  "outside",
  "ad",
  "left watch",
  "preview",
]) {
  void test("no extra mouse wake for " + reason, () =>
    exercise(desktop, true, async (s) => {
      const c = watchPage(s);
      s.f.navigate(watch);
      await s.f.settle();
      s.player.classList.add("ytp-autohide");
      if (reason === "preview")
        Object.assign(s.player, { isInline: () => true });
      if (reason === "ad") s.native.ad = 1;
      s.f.signal(reason === "outside" ? c.host : s.media, "mousemove");
      if (reason === "native wake") s.player.classList.remove("ytp-autohide");
      if (reason === "left watch") s.f.navigate("/");
      await s.f.settle();
      assert.deepEqual(c.calls, []);
      s.check();
    }),
  );
}
