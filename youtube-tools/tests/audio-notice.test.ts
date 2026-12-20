import assert from "node:assert/strict";
import { test } from "node:test";
import { hosts, preferences, withFixture } from "./fixture-dom.ts";
import {
  audioButton,
  exercise,
  id,
  mobileMenu,
  panel,
  watch,
  type Session,
} from "./audio-fixture.ts";

function notices(s: Session) {
  return [...s.f.document.querySelectorAll('[role="status"]')];
}
function pending(s: Session): Element {
  const elements = notices(s);
  assert.equal(elements.length, 1, "Show one pending audio notice");
  const toast = elements[0];
  assert.ok(toast !== undefined);
  assert.equal(
    toast.textContent,
    "Audio only will start when you turn on sound",
  );
  assert.equal(toast.getAttribute("aria-live"), "polite");
  return toast;
}

for (const host of hosts) {
  for (const initial of [false, true]) {
    void test(
      host +
        " reload applies the saved " +
        (initial ? "video" : "audio") +
        " choice without replaying a pending request",
      async () => {
        const storage = preferences({ audioOnly: initial });
        await exercise(
          host,
          initial,
          (s) => {
            s.clock.muted = true;
            s.click();
            s.f.signal(s.f.window, "pagehide");
            assert.deepEqual(notices(s), []);
            s.tick();
            s.check();
          },
          watch,
          storage,
        );
        await withFixture(
          {
            host,
            storage,
            path: watch,
            html:
              host === "m.youtube.com"
                ? "<ytm-app></ytm-app>"
                : "<ytd-app></ytd-app>",
          },
          (f) => {
            const calls: unknown[] = [];
            const app = {
              create(...[, options]: [unknown, { args: unknown }]) {
                calls.push(structuredClone(options.args));
                return {};
              },
            };
            Reflect.set(f.window, "yt", { player: { Application: app } });
            app.create({}, { args: { video_id: id } });
            assert.deepEqual(
              calls,
              initial
                ? [{ video_id: id }]
                : [{ video_id: id, audio_only: true }],
            );
            assert.equal(
              f.document.querySelectorAll('[role="status"]').length,
              0,
            );
          },
        );
      },
    );
  }
  void test(
    host +
      " keeps a non-blocking notice for three seconds when the menu closes",
    () =>
      exercise(
        host,
        false,
        (s) => {
          const w = s.f.window;
          const original = w.setTimeout;
          let expire: (() => void) | undefined;
          w.setTimeout = (fn, ms) => {
            if (ms === 3000 && typeof fn === "function")
              expire = () => {
                Reflect.apply(fn, w, []);
              };
            return 101;
          };
          s.button.focus();
          s.clock.muted = true;
          try {
            s.click();
          } finally {
            w.setTimeout = original;
          }
          const toast = pending(s);
          assert.equal(s.f.document.activeElement, s.button);
          assert.equal(w.getComputedStyle(toast).pointerEvents, "none");
          if (host === "m.youtube.com") {
            w.history.replaceState({}, "", watch);
            s.f.signal(w, "popstate");
            s.f.element("bottom-sheet-container").remove();
          } else s.f.element("ytd-popup-container").remove();
          assert.equal(pending(s), toast);
          assert.ok(expire !== undefined, "Three second notice deadline");
          expire();
          s.tick();
          assert.deepEqual(notices(s), []);
          s.check();
          s.clock.muted = false;
          s.signal("volumechange");
          s.tick();
          s.check(true);
        },
        host === "m.youtube.com" ? panel : watch,
      ),
  );
  for (const action of [
    "cancel",
    "unmute",
    "navigation",
    "source change",
    "remote reversal",
  ]) {
    void test(host + " dismisses the notice on " + action, () =>
      exercise(host, false, (s) => {
        s.clock.volume = 0;
        s.click();
        pending(s);
        if (action === "cancel") s.click();
        if (action === "navigation") s.f.navigate("/feed/library");
        if (action === "source change") s.signal("emptied");
        if (action === "remote reversal") s.f.change("audioOnly", false, true);
        if (action === "unmute") {
          s.clock.volume = 0.3;
          s.signal("volumechange");
        }
        assert.deepEqual(notices(s), []);
        s.tick();
        if (action === "unmute") s.check(true);
        else s.check();
      }),
    );
  }
  void test(host + " avoids repeated alerts while sound is still off", () =>
    exercise(host, false, (s) => {
      s.clock.muted = true;
      s.clock.volume = 0;
      s.click();
      const first = pending(s);
      s.clock.muted = false;
      s.signal("volumechange");
      s.tick();
      assert.equal(pending(s), first);
      s.click();
      s.click();
      const second = pending(s);
      assert.notEqual(first, second);
      assert.equal(first.isConnected, false);
      s.clock.volume = 0.25;
      s.signal("volumechange");
      s.tick();
      s.check(true);
      assert.deepEqual(notices(s), []);
    }),
  );
  void test(
    host + " avoids notices for immediate changes and remote choices",
    () =>
      exercise(host, false, (s) => {
        s.click();
        s.tick();
        s.check(true);
        assert.deepEqual(notices(s), []);
        s.clock.muted = true;
        s.f.change("audioOnly", false, true);
        s.f.change("audioOnly", true, true);
        assert.deepEqual(notices(s), []);
      }),
  );
  void test(host + " keeps the current language when waiting for sound", () =>
    exercise(host, false, (s) => {
      s.f.document.documentElement.lang = "ru-RU";
      s.clock.muted = true;
      s.click();
      assert.equal(
        notices(s)[0]?.textContent,
        "Только аудио включится, когда вернёте звук",
      );
    }),
  );
}
void test("opening and closing mobile settings twice while muted preserves the wait for sound", () =>
  exercise(
    "m.youtube.com",
    false,
    async (s) => {
      const { f } = s;
      s.clock.muted = true;
      s.click();
      for (let turn = 0; turn < 2; turn++) {
        f.window.history.replaceState({}, "", watch);
        f.signal(f.window, "popstate");
        f.element("bottom-sheet-container").remove();
        f.signal(f.window, "hashchange");
        await f.settle();
        if (turn === 0) {
          f.window.history.pushState({}, "", panel);
          f.element("ytm-app").insertAdjacentHTML("beforeend", mobileMenu);
          await f.settle();
          assert.equal(audioButton(f).getAttribute("aria-checked"), "true");
        }
      }
      s.clock.muted = false;
      s.signal("volumechange");
      s.tick();
      s.check(true);
    },
    panel,
  ));
