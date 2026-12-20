import assert from "node:assert/strict";
import { test } from "node:test";
import { exercise } from "./audio-fixture.ts";
import type { Fixture } from "./fixture-dom.ts";

function hover(f: Fixture, button: HTMLElement): CSSStyleDeclaration {
  for (const style of f.document.querySelectorAll("style")) {
    style.textContent = style.textContent.replaceAll(":hover", "[data-hover]");
  }
  button.toggleAttribute("data-hover", true);
  return f.window.getComputedStyle(button);
}

for (const audio of [false, true]) {
  const mode = audio ? "audio" : "video";
  void test("desktop uses only the native hover layer in " + mode, () =>
    exercise("www.youtube.com", audio, (s) => {
      const { f, button } = s;
      const native = f.element(".ytp-settings-button");
      native.classList.add("ytp-button");
      const style = f.document.createElement("style");
      style.textContent =
        ".ytp-button{background:transparent}.ytp-button:hover::before{content:'';background:#fff2}";
      f.document.head.prepend(style);
      assert.ok(button.matches(".ytp-right-controls .ytp-button"));
      assert.equal(
        hover(f, button).backgroundColor,
        hover(f, native).backgroundColor,
      );
    }),
  );
  void test("mobile preserves its own visible button feedback in " + mode, () =>
    exercise("m.youtube.com", audio, (s) => {
      const before = s.f.window.getComputedStyle(s.button).backgroundColor;
      assert.notEqual(hover(s.f, s.button).backgroundColor, before);
    }),
  );
}
