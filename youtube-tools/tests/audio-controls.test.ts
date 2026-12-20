import assert from "node:assert/strict";
import { test } from "node:test";
import {
  exercise,
  resetSource,
  settleSource,
  type Session,
} from "./audio-fixture.ts";

const desktop = "www.youtube.com";

function controls(s: Session) {
  const { f, player } = s;
  const style = f.document.createElement("style");
  style.textContent =
    ".ytp-autohide .ytp-chrome-bottom{opacity:0;pointer-events:none}";
  f.document.head.append(style);
  const timeline = f.document.createElement("input");
  timeline.type = "range";
  timeline.className = "ytp-progress-bar";
  const gear = f.element(".ytp-settings-button");
  const bar = f.document.createElement("div");
  bar.className = "ytp-chrome-bottom";
  bar.append(timeline, f.element(".ytp-right-controls"));
  player.append(bar);
  const hide = () => {
    bar.style.display = "none";
    player.classList.add("ytp-autohide");
  };
  const calls: string[] = [];
  Object.assign(player, {
    showControls() {
      calls.push("show");
      bar.style.removeProperty("display");
    },
    wakeUpControls() {
      calls.push("wake");
      player.classList.remove("ytp-autohide");
    },
  });
  function reachable() {
    for (const element of [timeline, gear, s.button]) {
      assert.ok(
        element.isConnected && element.getClientRects().length > 0,
        element.className,
      );
      for (
        let node: Element | null = element;
        node !== null;
        node = node.parentElement
      ) {
        const computed = f.window.getComputedStyle(node);
        assert.notEqual(computed.opacity, "0", "Invisible native controls");
        assert.notEqual(
          computed.pointerEvents,
          "none",
          "Unreachable native controls",
        );
        assert.notEqual(computed.visibility, "hidden");
      }
    }
    assert.equal(player.querySelectorAll(".ytt-audio-toggle").length, 1);
    assert.equal(s.button.nextElementSibling, gear);
  }
  const reattach = () => {
    const replacement = f.document.createElement("div");
    replacement.className = "ytp-chrome-bottom";
    replacement.style.display = "none";
    replacement.append(...bar.childNodes);
    bar.replaceWith(replacement);
    Object.assign(player, {
      showControls() {
        calls.push("show");
        replacement.style.removeProperty("display");
      },
    });
  };
  return { bar, hide, calls, reachable, reattach };
}

for (const audio of [false, true]) {
  const direction = audio ? "return to video" : "switch to audio";
  for (const mode of ["autohide", "hidden bar", "native handled"]) {
    void test(
      direction +
        " needs only one movement off the switch after settling with " +
        mode,
      (t) =>
        exercise(desktop, audio, async (s) => {
          t.mock.timers.enable({ apis: ["setTimeout"] });
          s.f.frameClock = t.mock.timers;
          const c = controls(s);
          s.click();
          s.tick();
          settleSource(s, !audio);
          t.mock.timers.tick(8500);
          s.player.classList.add("ytp-autohide");
          if (mode === "hidden bar") c.bar.style.display = "none";
          const initial = c.calls.length;
          s.button.dispatchEvent(
            new s.f.window.MouseEvent("mouseleave", { relatedTarget: s.media }),
          );
          s.signal("mousemove");
          if (mode === "native handled")
            s.player.classList.remove("ytp-autohide");
          await s.f.settle();
          c.reachable();
          if (mode === "native handled") assert.equal(c.calls.length, initial);
          s.player.classList.add("ytp-autohide");
          await s.f.settle();
          assert.equal(s.f.window.getComputedStyle(c.bar).opacity, "0");
          s.check(!audio);
        }),
    );
  }
  for (const reason of [
    "outside the player",
    "other item",
    "ad",
    "no switch",
    "detached player",
  ]) {
    void test(
      direction + " does not reopen controls on mouse leave for " + reason,
      (t) =>
        exercise(desktop, audio, async (s) => {
          t.mock.timers.enable({ apis: ["setTimeout"] });
          s.f.frameClock = t.mock.timers;
          const c = controls(s);
          if (reason !== "no switch") {
            s.click();
            s.tick();
            settleSource(s, !audio);
          }
          t.mock.timers.tick(8500);
          c.hide();
          const count = c.calls.length;
          const relatedTarget =
            reason === "outside the player" ? s.f.document.body : s.media;
          s.button.dispatchEvent(
            new s.f.window.MouseEvent("mouseleave", { relatedTarget }),
          );
          if (reason === "other item") s.f.navigate("/watch?v=otherClip01");
          if (reason === "ad") s.player.classList.add("ad-showing");
          if (reason === "detached player") s.player.remove();
          await s.f.settle();
          assert.equal(c.calls.length, count);
        }),
    );
  }
  void test(
    direction +
      " avoids a feedback loop when the player rewrites its hidden class",
    () =>
      exercise(desktop, audio, async (s) => {
        const c = controls(s);
        let wakeups = 0;
        Object.assign(s.player, {
          wakeUpControls() {
            wakeups++;
            if (wakeups < 6) s.player.classList.add("ytp-autohide");
          },
        });
        s.click();
        s.tick();
        s.player.classList.add("ytp-autohide");
        await s.f.settle();
        c.reachable();
        assert.equal(wakeups, 1);
      }),
  );
  void test(
    direction +
      " keeps the controls usable when the stream arrives late, then restores native hiding",
    (t) =>
      exercise(desktop, audio, async (s) => {
        t.mock.timers.enable({ apis: ["setTimeout"] });
        s.f.frameClock = t.mock.timers;
        const c = controls(s);
        s.click();
        s.tick();
        resetSource(s, 3);
        t.mock.timers.tick(4500);
        c.hide();
        settleSource(s, !audio);
        await s.f.settle();
        c.reachable();
        t.mock.timers.tick(4000);
        s.player.classList.add("ytp-autohide");
        await s.f.settle();
        assert.equal(s.f.window.getComputedStyle(c.bar).opacity, "0");
        s.check(!audio);
      }),
  );
  for (const fullscreen of [false, true]) {
    const title = (fullscreen ? "fullscreen " : "windowed ") + direction;
    for (const hidden of ["autohide", "display", "both"]) {
      void test(
        title +
          " restores native controls after " +
          hidden +
          " without pointer movement",
        () =>
          exercise(desktop, audio, async (s) => {
            if (fullscreen) {
              s.player.classList.add("ytp-fullscreen");
              Object.defineProperty(s.f.document, "fullscreenElement", {
                value: s.player,
              });
            }
            const c = controls(s);
            s.click();
            s.tick();
            resetSource(s, 3);
            if (hidden !== "display") s.player.classList.add("ytp-autohide");
            if (hidden !== "autohide") c.bar.style.display = "none";
            settleSource(s, !audio);
            await s.f.settle();
            c.reachable();
            if (hidden !== "autohide") assert.ok(c.calls.includes("show"));
            s.check(!audio);
            if (fullscreen)
              assert.equal(s.f.document.fullscreenElement, s.player);
          }),
      );
    }
    void test(
      title + " keeps the timeline available while the new stream loads",
      () =>
        exercise(desktop, audio, async (s) => {
          const c = controls(s);
          s.click();
          s.tick();
          resetSource(s, 3);
          c.hide();
          await s.f.settle();
          c.reachable();
          s.check(!audio);
        }),
    );
    void test(title + " restores a replaced, hidden native toolbar", () =>
      exercise(desktop, audio, async (s) => {
        const c = controls(s);
        s.click();
        s.tick();
        c.reattach();
        settleSource(s, !audio);
        await s.f.settle();
        c.reachable();
        s.check(!audio);
      }),
    );
    void test(
      title + " recovers when the player hides the bar after playing",
      () =>
        exercise(desktop, audio, async (s) => {
          const c = controls(s);
          s.click();
          s.tick();
          settleSource(s, !audio);
          await s.f.settle();
          c.hide();
          await s.f.settle();
          c.reachable();
          s.check(!audio);
        }),
    );
  }
  for (const api of ["throw", "missing", "ineffective"]) {
    void test(
      direction +
        " keeps the controls reachable during a " +
        api +
        " panel API",
      () =>
        exercise(desktop, audio, async (s) => {
          const c = controls(s);
          const broken =
            api === "missing"
              ? undefined
              : () => {
                  if (api === "throw") throw new Error("Missing UI");
                };
          Object.assign(s.player, {
            showControls: broken,
            wakeUpControls: broken,
          });
          s.click();
          s.tick();
          c.hide();
          settleSource(s, !audio);
          await s.f.settle();
          c.reachable();
          s.check(!audio);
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
      "replacement",
      (s: Session) => {
        s.media.replaceWith(s.media.cloneNode());
      },
    ],
    [
      "a new recording",
      (s: Session) => {
        s.data.video_id = "otherClip01";
      },
    ],
    [
      "ads",
      (s: Session) => {
        s.native.ad = 1;
      },
    ],
    [
      "ending",
      (s: Session) => {
        s.signal("ended");
      },
    ],
    [
      "page exit",
      (s: Session) => {
        s.f.signal(s.f.window, "pagehide");
      },
    ],
    [
      "remote changes",
      (s: Session) => {
        s.f.change("audioOnly", audio, true);
      },
    ],
  ] as const) {
    void test(
      direction + " releases the original native panel on " + name,
      () =>
        exercise(desktop, audio, async (s) => {
          const c = controls(s);
          s.click();
          s.tick();
          exit(s);
          const count = c.calls.length;
          c.hide();
          s.signal("loadeddata");
          s.signal("playing");
          await s.f.settle();
          assert.equal(c.calls.length, count);
          assert.equal(s.f.window.getComputedStyle(c.bar).display, "none");
          s.check(!audio);
        }),
    );
  }
  void test(
    direction + " leaves mobile control visibility to the mobile player",
    () =>
      exercise("m.youtube.com", audio, async (s) => {
        let touches = 0;
        Object.assign(s.player, {
          showControls() {
            touches++;
          },
          wakeUpControls() {
            touches++;
          },
        });
        s.click();
        s.tick();
        resetSource(s, 3);
        settleSource(s, !audio);
        await s.f.settle();
        s.check(!audio);
        assert.equal(touches, 0);
        assert.ok(s.button.closest(".player-controls-top") !== null);
      }),
  );
}
