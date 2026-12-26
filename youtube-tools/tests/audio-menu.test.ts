import assert from "node:assert/strict";
import { test } from "node:test";
import { hosts, withFixture } from "./fixture-dom.ts";
import {
  audioButton,
  exercise,
  id,
  desktopBar,
  mobileBar,
  mobileMenu,
  panel,
  playerMarkup,
  resetSource,
  settleSource,
  watch,
  type Session,
} from "./audio-fixture.ts";

const host = "m.youtube.com";
const buttonSelector = 'button[aria-label="Audio only"]';

function closePanel(s: Session, path = watch) {
  const { f } = s;
  f.window.history.replaceState({}, "", path);
  f.signal(f.window, "popstate");
  f.element("bottom-sheet-container").remove();
  f.signal(f.window, "hashchange");
}

for (const audio of [false, true]) {
  const name = audio ? "Return to video" : "Audio only";
  const run = (
    description: string,
    action: (s: Session) => void | Promise<void>,
    path = panel,
  ) => {
    void test(name + " " + description, () =>
      exercise(host, audio, action, path),
    );
  };
  run("has no duplicate in the mobile menu", (s) => {
    assert.equal(
      s.f.element("bottom-sheet-container").querySelectorAll(".ytt-setting")
        .length,
      0,
    );
    assert.equal(s.button.getAttribute("aria-checked"), String(audio));
    assert.ok(s.button.closest(".player-controls-top") !== null);
  });
  run("survives immediate mobile sheet dismissal before the next tick", (s) => {
    s.click();
    closePanel(s);
    s.check();
    s.tick();
    s.tick();
    s.check(!audio);
  });
  run("keeps a reversal when dismissing a resetting player", (s) => {
    s.click();
    s.tick();
    resetSource(s, 1);
    s.click();
    closePanel(s);
    settleSource(s, !audio);
    s.check(!audio, audio);
  });
  run("keeps pause when closing the sheet", (s) => {
    s.native.mode = 2;
    s.clock.paused = true;
    s.click();
    closePanel(s);
    s.tick();
    s.check(!audio);
  });
  run("respects undo before closing the sheet", (s) => {
    s.click();
    s.click();
    closePanel(s);
    s.tick();
    s.check();
  });
  run(
    "preserves playlist context when closing the panel",
    (s) => {
      s.click();
      closePanel(s, watch + "&list=PLdemo&index=1");
      s.tick();
      s.check(!audio);
    },
    watch + "&list=PLdemo&index=1#bottom-sheet",
  );
  for (const destination of [
    "/feed/library",
    "/watch?v=otherClip01",
    watch + "&list=changed",
    watch + "#unrelated",
    panel,
  ]) {
    run("discards history traversal to " + destination, (s) => {
      s.click();
      closePanel(s, destination);
      s.f.window.history.replaceState({}, "", watch);
      s.tick();
      s.check();
    });
  }
  run("cancels a second history change", (s) => {
    s.click();
    closePanel(s);
    s.f.signal(s.f.window, "popstate");
    s.tick();
    s.check();
  });
  run("rechecks the ad after dismissal", (s) => {
    s.click();
    closePanel(s);
    s.native.ad = 1;
    s.tick();
    s.check();
  });
  run("stops when navigation completes with the same URL", (s) => {
    s.click();
    s.f.signal(s.f.window, "state-navigateend");
    s.tick();
    s.check();
  });
  run("carries the choice across menu replacement", async (s) => {
    s.click();
    closePanel(s);
    s.f.window.history.pushState({}, "", panel);
    s.f.element("ytm-app").insertAdjacentHTML("beforeend", mobileMenu);
    await s.f.settle();
    const replacement = audioButton(s.f);
    assert.equal(replacement, s.button);
    assert.equal(replacement.getAttribute("aria-checked"), String(!audio));
    replacement.click();
    s.tick();
    s.check();
  });
  run("does not accept stale detached buttons", async (s) => {
    closePanel(s);
    s.f.navigate("/feed/library");
    await s.f.settle();
    s.click();
    s.tick();
    s.check();
    assert.equal(s.f.storage.values.get("audioOnly"), audio);
  });
  run(
    "keeps a pending choice on rapid reopening without another click",
    async (s) => {
      s.click();
      closePanel(s);
      s.f.window.history.pushState({}, "", panel);
      s.f.element("ytm-app").insertAdjacentHTML("beforeend", mobileMenu);
      await s.f.settle();
      assert.equal(
        audioButton(s.f).getAttribute("aria-checked"),
        String(!audio),
      );
      s.tick();
      s.check(!audio);
    },
  );
  run("preserves selection if the panel disappears during a repaint", (s) => {
    s.click();
    s.f.element("bottom-sheet-container").remove();
    s.tick();
    s.check(!audio);
  });
}
for (const site of hosts) {
  const mobile = site === "m.youtube.com";
  const root = mobile ? "ytm-app" : "ytd-app";
  const base = "<" + root + "></" + root + ">";
  const markup = playerMarkup(site);
  const buttonSlot = mobile ? ".player-controls-top" : ".ytp-right-controls";
  void test(
    site + " replaces cloned controls without duplicates or inert copies",
    () =>
      exercise(site, false, async (s) => {
        const bar = s.f.element(buttonSlot);
        bar.replaceWith(bar.cloneNode(true));
        await s.f.settle();
        const current = audioButton(s.f);
        current.click();
        s.tick();
        s.check(true);
      }),
  );
  void test(
    site + " restores a removed button without touching neighboring controls",
    () =>
      exercise(site, false, async (s) => {
        const gear = s.f.element(
          mobile ? ".player-settings-icon" : ".ytp-settings-button",
        );
        s.button.remove();
        await s.f.settle();
        assert.ok(gear.isConnected);
        assert.ok(audioButton(s.f).closest(buttonSlot) !== null);
      }),
  );
  void test(site + " attaches one audio switch to a late player", () =>
    withFixture({ host: site, html: base, path: watch }, async (f) => {
      assert.equal(f.document.querySelectorAll(buttonSelector).length, 0);
      f.document.body.insertAdjacentHTML("beforeend", markup);
      await f.settle();
      const button = audioButton(f);
      assert.ok(button.closest(buttonSlot) !== null);
      assert.equal(button.getAttribute("role"), "switch");
      assert.equal(button.getAttribute("aria-label"), "Audio only");
      assert.equal(button.getAttribute("title"), mobile ? "Audio only" : null);
      f.navigate(watch);
      await f.settle();
      assert.equal(audioButton(f), button);
    }),
  );
  void test(
    site + " recovers after a native controls redraw and a player replacement",
    () =>
      exercise(site, false, async (s) => {
        const bar = s.f.element(
          mobile ? "ytm-watch-player-controls" : "#movie_player",
        );
        const controls = s.f.element(
          mobile ? "player-top-controls" : ".ytp-right-controls",
        );
        controls.remove();
        bar.insertAdjacentHTML("beforeend", mobile ? mobileBar : desktopBar);
        await s.f.settle();
        assert.ok(audioButton(s.f).closest(buttonSlot) !== null);
        const item = s.f.element(
          mobile ? "#player-container-id" : "#movie_player",
        );
        item.insertAdjacentHTML("afterend", markup);
        item.remove();
        await s.f.settle();
        const active = audioButton(s.f);
        assert.ok(active.closest(buttonSlot) !== null);
        s.f.change("audioOnly", true, true);
        assert.equal(active.getAttribute("aria-checked"), "true");
      }),
  );
  void test(
    site + " removes the control on SPA navigation and remounts on return",
    () =>
      exercise(site, false, async (s) => {
        s.f.navigate("/feed/library");
        await s.f.settle();
        assert.equal(s.f.document.querySelectorAll(buttonSelector).length, 0);
        s.f.navigate(watch);
        await s.f.settle();
        assert.ok(audioButton(s.f).closest(buttonSlot) !== null);
      }),
  );
  for (const path of [
    "/",
    "/feed/library",
    "/shorts/" + id,
    "/live/" + id,
    "/select_site",
  ]) {
    void test(
      site + " leaves the controls alone outside watch at " + path,
      () =>
        withFixture({ host: site, html: base + markup, path }, (f) => {
          assert.equal(f.document.querySelectorAll(buttonSelector).length, 0);
        }),
    );
  }
}
void test("mobile keeps one reachable switch while native mute removes all controls", () =>
  exercise(host, false, async (s) => {
    const bar = s.f.element("ytm-watch-player-controls");
    s.clock.muted = true;
    bar.replaceChildren();
    await s.f.settle();
    const button = audioButton(s.f);
    assert.equal(button.parentElement, s.f.element("#player-container-id"));
    button.click();
    s.tick();
    s.check();
    assert.equal(button.getAttribute("aria-checked"), "true");
    bar.innerHTML = mobileBar;
    await s.f.settle();
    assert.equal(
      audioButton(s.f).closest(".player-controls-top"),
      s.f.element(".player-controls-top"),
    );
    s.clock.muted = false;
    s.signal("volumechange");
    s.tick();
    s.check(true);
  }));
void test("a mobile app root replacement never duplicates the player button", () =>
  exercise(host, false, async (s) => {
    const root = s.f.element("ytm-app");
    const next = s.f.document.createElement("ytm-app");
    next.innerHTML = mobileMenu;
    root.replaceWith(next);
    await s.f.settle();
    assert.ok(s.f.element("#player-container-id").contains(audioButton(s.f)));
  }));
