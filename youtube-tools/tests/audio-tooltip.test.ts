import assert from "node:assert/strict";
import { test } from "node:test";
import {
  audioButton,
  exercise,
  playerTooltip,
  type Session,
} from "./audio-fixture.ts";
import { rectangle } from "./fixture-dom.ts";

const host = "www.youtube.com";
const selector = ".ytp-tooltip";
const settings = ".ytp-settings-button";

function nativeTooltip({ f, player, button }: Session) {
  const box = playerTooltip(f);
  box.style.top = "240px";
  box.style.left = "422px";
  const bar = f.document.createElement("div");
  bar.className = "ytp-progress-bar";
  player.append(bar);
  const text = f.element(".ytp-tooltip-text");
  const events: string[] = [];
  f.geometry.set(player, rectangle(50, 0, 800, 360));
  f.geometry.set(bar, rectangle(50, 273, 800, 5));
  f.geometry.set(button, rectangle(450, 300, 48, 40));
  f.geometry.set(box, rectangle(0, 240, 100, 25));
  Object.defineProperty(player, "clientWidth", { value: 800 });
  Object.defineProperty(player, "clientHeight", { value: 360 });

  function bind() {
    const gear = f.element(settings);
    gear.setAttribute("aria-label", "Settings");
    gear.setAttribute("data-tooltip-title", "Settings");
    gear.addEventListener("mouseover", () => {
      events.push("over");
      if (!box.isConnected) player.append(box);
      box.className = "ytp-tooltip ytp-bottom";
      text.textContent = "Settings";
      box.style.cssText = "top:240px;left:422px";
      gear.removeAttribute("data-tooltip-title");
    });
    gear.addEventListener("mouseout", () => {
      events.push("out");
      box.setAttribute("aria-hidden", "true");
      box.style.display = "none";
      gear.setAttribute("data-tooltip-title", "Settings");
    });
    return gear;
  }
  return { box, text, gear: bind(), bind, events, bar };
}

function enter(s: Session) {
  s.button.dispatchEvent(new s.f.window.MouseEvent("mouseenter"));
}

function leave(s: Session) {
  s.button.dispatchEvent(new s.f.window.MouseEvent("mouseleave"));
}

for (const checked of [false, true]) {
  void test(
    "desktop audio uses the player's tooltip on first hover, checked " +
      String(checked),
    () =>
      exercise(host, checked, (s) => {
        const { f, button } = s;
        const { box, text, gear, events } = nativeTooltip(s);
        assert.equal(f.document.querySelector(selector), null);
        enter(s);
        assert.equal(f.document.querySelector(selector), box);
        assert.equal(f.document.querySelectorAll(selector).length, 1);
        assert.equal(f.visible(selector), true);
        assert.deepEqual(events, []);
        assert.equal(box.hasAttribute("aria-hidden"), false);
        assert.equal(text.textContent, "Audio only");
        assert.equal(box.style.top, "240px");
        assert.equal(box.style.left, "374px");
        assert.equal(button.hasAttribute("title"), false);
        assert.equal(button.hasAttribute("aria-keyshortcuts"), false);
        assert.equal(button.getAttribute("role"), "switch");
        assert.equal(button.getAttribute("aria-checked"), String(checked));
        assert.equal(gear.getAttribute("aria-label"), "Settings");
        leave(s);
        assert.equal(f.visible(selector), false);
        assert.equal(text.textContent, "Settings");
        assert.equal(gear.getAttribute("data-tooltip-title"), "Settings");
        assert.equal(box.style.left, "422px");
        assert.deepEqual(events, []);
        s.check();
      }),
  );
}

void test("keyboard focus opens the audio hint and Escape and blur dismiss it", () =>
  exercise(host, false, (s) => {
    const { box, text, events } = nativeTooltip(s);
    s.button.focus();
    assert.equal(s.f.document.activeElement, s.button);
    assert.equal(text.textContent, "Audio only");
    assert.equal(s.f.visible(selector), true);
    s.key("Escape");
    assert.equal(s.f.visible(selector), false);
    assert.equal(s.f.document.activeElement, s.button);
    s.button.blur();
    s.button.focus();
    assert.equal(s.f.document.querySelector(selector), box);
    assert.equal(s.f.visible(selector), true);
    s.button.blur();
    assert.equal(s.f.visible(selector), false);
    assert.deepEqual(events, []);
    s.check();
  }));

void test("Escape dismisses a hovered hint without taking a key from the focused control", () =>
  exercise(host, false, (s) => {
    const { gear } = nativeTooltip(s);
    const received: string[] = [];
    gear.addEventListener("keydown", (event) => {
      received.push(event.key);
      event.stopPropagation();
    });
    const press = (key: string) =>
      gear.dispatchEvent(
        new s.f.window.KeyboardEvent("keydown", {
          key,
          bubbles: true,
          cancelable: true,
        }),
      );
    gear.focus();
    enter(s);
    assert.equal(press("ArrowRight"), true);
    assert.equal(s.f.visible(selector), true);
    assert.equal(press("Escape"), true);
    assert.equal(s.f.visible(selector), false);
    assert.equal(s.f.document.activeElement, gear);
    assert.deepEqual(received, ["ArrowRight", "Escape"]);
    s.check();
  }));

void test("the audio hint releases the old toolbar and follows its replacement", () =>
  exercise(host, false, async (s) => {
    const { gear, bind, text } = nativeTooltip(s);
    enter(s);
    assert.equal(s.f.visible(selector), true);
    gear.replaceWith(gear.cloneNode(true));
    await s.f.settle();
    assert.equal(s.f.visible(selector), false);
    assert.equal(audioButton(s.f), s.button);
    bind();
    enter(s);
    assert.equal(text.textContent, "Audio only");
    s.button.remove();
    await s.f.settle();
    assert.equal(s.f.visible(selector), false);
    assert.equal(audioButton(s.f), s.button);
    enter(s);
    assert.equal(s.f.visible(selector), true);
    s.f.navigate("/feed/you");
    await s.f.settle();
    assert.equal(s.f.visible(selector), false);
    assert.equal(s.button.isConnected, false);
    enter(s);
    assert.equal(s.f.visible(selector), false);
    s.check();
  }));

void test("a native tooltip taking over is left intact on audio mouseleave", () =>
  exercise(host, false, (s) => {
    const { box, text } = nativeTooltip(s);
    enter(s);
    assert.equal(text.textContent, "Audio only");
    box.className = "ytp-tooltip ytp-bottom";
    text.textContent = "Subtitles";
    box.style.left = "300px";
    leave(s);
    assert.equal(text.textContent, "Subtitles");
    assert.equal(box.style.left, "300px");
    assert.equal(s.f.visible(selector), true);
    s.check();
  }));

void test("a replaced caption label immediately regains its shortcut and position", () =>
  exercise(host, false, async (s) => {
    const { box, text } = nativeTooltip(s);
    enter(s);
    await s.f.settle();
    assert.equal(text.textContent, "Audio only");
    const next = s.f.document.createElement("span");
    next.className = "ytp-tooltip-text";
    next.textContent = "Subtitles";
    text.replaceWith(next);
    const shortcut = ".ytp-tooltip-keyboard-shortcut";
    s.f.element(shortcut).textContent = "C";
    box.style.left = "300px";
    await s.f.settle();
    assert.equal(s.f.visible(shortcut), true);
    leave(s);
    assert.equal(s.f.visible(selector), true);
    assert.equal(next.textContent, "Subtitles");
    assert.equal(box.style.left, "300px");
    s.check();
  }));

void test("player and button resizes reposition only an active audio hint", () =>
  exercise(host, false, (s) => {
    const { f, player, button } = s;
    const { box, bar } = nativeTooltip(s);
    const initial = f.resizeObservers.size;
    enter(s);
    f.geometry.set(player, rectangle(50, 0, 1000, 450));
    f.geometry.set(button, rectangle(550, 370, 60, 50));
    f.geometry.set(bar, rectangle(50, 335, 1000, 5));
    f.resize(player);
    assert.equal(box.style.left, "384px");
    assert.equal(box.style.top, "240px");
    f.geometry.set(button, rectangle(550, 370, 40, 50));
    f.resize(button);
    assert.equal(box.style.left, "376px");
    leave(s);
    assert.equal(f.resizeObservers.size, initial);
    f.resize(player);
    assert.equal(box.style.left, "422px");
    s.check();
  }));

void test("an ambiguous native tooltip stays untouched", () =>
  exercise(host, false, (s) => {
    const { box } = nativeTooltip(s);
    const other = playerTooltip(s.f);
    enter(s);
    assert.equal(box.style.display, "none");
    assert.equal(other.style.display, "none");
    assert.equal(s.f.document.querySelector(selector), null);
    assert.equal(s.button.getAttribute("aria-label"), "Audio only");
    s.check();
  }));

void test("removing the tooltip layer releases its observers before the next focus", () =>
  exercise(host, false, async (s) => {
    const { box } = nativeTooltip(s);
    const initial = s.f.resizeObservers.size;
    enter(s);
    await s.f.settle();
    assert.equal(s.f.visible(selector), true);
    box.remove();
    const next = playerTooltip(s.f);
    await s.f.settle();
    assert.equal(s.f.resizeObservers.size, initial);
    s.button.focus();
    assert.equal(next.textContent, "Audio only");
    s.f.signal(s.f.window, "pagehide");
    assert.equal(s.f.visible(selector), false);
    assert.equal(s.f.resizeObservers.size, initial);
    s.check();
  }));

void test("the audio hint takes over a closing caption hint without its key and follows resizing", () =>
  exercise(host, false, async (s) => {
    const { box, text, bar, events } = nativeTooltip(s);
    const key = s.f.element(".ytp-tooltip-keyboard-shortcut");
    key.textContent = "C";
    text.textContent = "Subtitles";
    box.className = "ytp-tooltip ytp-bottom";
    box.setAttribute("aria-hidden", "true");
    box.style.removeProperty("display");
    enter(s);
    assert.equal(text.textContent, "Audio only");
    assert.equal(box.hasAttribute("aria-hidden"), false);
    assert.equal(s.f.visible(".ytp-tooltip-keyboard-shortcut"), false);
    box.style.display = "none";
    box.setAttribute("aria-hidden", "true");
    await s.f.settle();
    assert.equal(s.f.visible(selector), true);
    assert.equal(box.hasAttribute("aria-hidden"), false);
    s.f.geometry.set(s.button, rectangle(350, 310, 48, 40));
    s.f.geometry.set(bar, rectangle(50, 283, 800, 5));
    s.f.signal(s.f.window, "resize");
    await s.f.settle();
    assert.equal(box.style.left, "274px");
    assert.equal(box.style.top, "250px");
    leave(s);
    assert.equal(box.style.display, "none");
    assert.equal(key.textContent, "C");
    assert.equal(key.hidden, false);
    assert.equal(text.textContent, "Subtitles");
    assert.deepEqual(events, []);
  }));

void test("the audio switch leaves other hints alone when no player tooltip is available", () =>
  exercise(host, false, (s) => {
    const other = s.f.document.createElement("div");
    other.className = "ytp-tooltip";
    other.textContent = "Different player";
    s.f.document.body.append(other);
    enter(s);
    assert.equal(s.f.document.querySelectorAll(selector).length, 1);
    assert.equal(other.textContent, "Different player");
    assert.equal(s.button.getAttribute("aria-label"), "Audio only");
    assert.equal(s.button.hasAttribute("title"), false);
    leave(s);
    s.check();
  }));
