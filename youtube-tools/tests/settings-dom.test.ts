import assert from "node:assert/strict";
import { test } from "node:test";
import {
  appTag,
  hosts,
  preferences,
  withFixture,
  type Fixture,
  type Host,
} from "./fixture-dom.ts";
import {
  audioButton,
  playerMarkup,
  playerTooltip,
  watch,
} from "./audio-fixture.ts";
import { translations } from "./locales.ts";

const keyboard =
  '<ytd-compact-link-renderer class="keyboard">Keyboard shortcuts</ytd-compact-link-renderer>';
const desktopMenu = (rows: string) =>
  `<ytd-popup-container><tp-yt-iron-dropdown aria-hidden="false"><ytd-multi-page-menu-renderer>${rows}</ytd-multi-page-menu-renderer></tp-yt-iron-dropdown></ytd-popup-container>`;

function settings(host: Host, rows = keyboard): string {
  const app = appTag(host);
  return `<${app}>${host === "m.youtube.com" ? "<ytm-settings><button>Switch account</button></ytm-settings>" : desktopMenu(rows)}</${app}>`;
}

function identifyKeyboard(fixture: Fixture): void {
  for (const row of fixture.document.querySelectorAll(".keyboard"))
    Object.assign(row, { data: { icon: { iconType: "KEYBOARD" } } });
}

function controls(fixture: Fixture): HTMLElement[] {
  return [...fixture.document.querySelectorAll<HTMLElement>(".ytt-setting")];
}

for (const host of hosts) {
  const html = settings(host);
  const path = host === "m.youtube.com" ? "/select_site" : "/";

  for (const locale of translations) {
    void test(`${host} labels settings in ${locale.language === "" ? "the default language" : locale.language}`, () =>
      withFixture(
        {
          host,
          html,
          path,
          language: locale.language,
          prepare: identifyKeyboard,
        },
        (fixture) => {
          const labels = controls(fixture).map((control) =>
            control.textContent.trim(),
          );
          assert.deepEqual(labels, [locale.watched]);
        },
      ));
  }

  for (const locale of translations) {
    void test(
      host +
        " labels the player switch in " +
        (locale.language === "" ? "the default language" : locale.language),
      () =>
        withFixture(
          {
            host,
            html: html + playerMarkup(host),
            path: watch,
            language: locale.language,
            prepare: identifyKeyboard,
          },
          (fixture) => {
            const buttons = fixture.document.querySelectorAll(
              "button[role=switch]",
            );
            assert.equal(buttons.length, 1);
            assert.equal(buttons[0]?.getAttribute("aria-label"), locale.audio);
            const button = buttons[0];
            if (host === "m.youtube.com") {
              assert.equal(button.getAttribute("title"), locale.audio);
              return;
            }
            const hint = playerTooltip(fixture);
            assert.equal(button.hasAttribute("title"), false);
            fixture.signal(button, "mouseenter");
            assert.equal(fixture.visible(".ytp-tooltip"), true);
            assert.equal(
              hint.querySelector(".ytp-tooltip-text")?.textContent,
              locale.audio,
            );
            fixture.signal(button, "mouseleave");
            assert.equal(fixture.visible(".ytp-tooltip"), false);
          },
        ),
    );
  }
  void test(`${host} distinguishes invalid, false and removed preferences`, () =>
    withFixture(
      {
        host,
        html: html + playerMarkup(host),
        path: watch,
        storage: preferences({ audioOnly: "true" }),
        prepare: identifyKeyboard,
      },
      (fixture) => {
        const audio = audioButton(fixture);
        assert.equal(audio.getAttribute("aria-checked"), "false");
        assert.equal(fixture.storage.values.get("audioOnly"), "true");
        for (const [value, expected] of [
          [true, "true"],
          ["false", "true"],
          [false, "false"],
          [true, "true"],
          [undefined, "false"],
        ] as const) {
          fixture.change("audioOnly", value, true);
          assert.equal(audio.getAttribute("aria-checked"), expected);
        }
      },
    ));

  void test(`${host} persists independent settings and applies a remote change`, async () => {
    const storage = preferences();
    const options = { host, html, path, storage, prepare: identifyKeyboard };
    await withFixture(options, (fixture) => {
      const watched = controls(fixture).find((control) =>
        control.textContent.includes("Watched videos"),
      );
      assert.ok(watched !== undefined);
      watched.click();
      assert.equal(
        watched.getAttribute("aria-checked"),
        "true",
        "Watched preference toggles on click",
      );
      assert.equal(storage.values.has("audioOnly"), false);
    });
    await withFixture(options, (fixture) => {
      assert.equal(storage.values.get("showWatched"), true);
      fixture.change("audioOnly", true, true);
      assert.deepEqual(
        controls(fixture).map((control) =>
          control.getAttribute("aria-checked"),
        ),
        ["true"],
      );
    });
  });
}

void test("the mobile watched filter keeps YouTube's switch in sync across navigation", () =>
  withFixture(
    {
      host: "m.youtube.com",
      html: settings("m.youtube.com"),
      path: "/select_site",
    },
    async (fixture) => {
      function checkSwitch(checked: boolean) {
        const row = fixture.element("ytm-settings button[role=switch]");
        assert.equal(controls(fixture).length, 1);
        assert.equal(row.getAttribute("aria-checked"), String(checked));
        assert.ok(row.matches(".setting-generic-category"));
        assert.ok(
          row.querySelector(".setting-generic-category-icon c3-icon svg") !==
            null,
        );
        assert.equal(
          row.querySelector(".setting-generic-category-title-block .title-text")
            ?.textContent,
          "Watched videos",
        );
        const shape = fixture.element(
          "ytm-setting-boolean-renderer .setting-boolean-toggle-button switch-shape.ytSwitchShapeHost",
        );
        assert.ok(row.contains(shape));
        for (const part of ["ytSwitchShapeTrack", "ytSwitchShapeKnob"]) {
          const element = shape.querySelector("." + part);
          assert.ok(element !== null);
          assert.equal(element.classList.contains(part + "Active"), checked);
        }
        return row;
      }

      const original = checkSwitch(false);
      fixture.element(".ytSwitchShapeKnob").click();
      assert.equal(fixture.storage.values.get("showWatched"), true);
      assert.equal(checkSwitch(true), original);
      fixture.change("showWatched", false, true);
      checkSwitch(false);
      fixture.navigate("/");
      assert.equal(controls(fixture).length, 0);
      fixture.change("showWatched", true, true);
      fixture.navigate("/select_site");
      await fixture.settle();
      const current = checkSwitch(true);
      assert.notEqual(current, original);
      original.click();
      checkSwitch(true);
      current.dispatchEvent(
        new fixture.window.KeyboardEvent("keydown", { key: " " }),
      );
      checkSwitch(false);
      fixture
        .element("ytm-settings")
        .replaceWith(fixture.document.createElement("ytm-settings"));
      await fixture.settle();
      assert.notEqual(checkSwitch(false), current);
      fixture.element(".title-text").click();
      checkSwitch(true);
      fixture.change("showWatched", undefined, true);
      checkSwitch(false);
    },
  ));

void test("desktop installs settings only after the keyboard shortcut row is unique", () =>
  withFixture(
    {
      host: "www.youtube.com",
      html: settings("www.youtube.com", keyboard.repeat(2)),
      prepare: identifyKeyboard,
    },
    async (fixture) => {
      assert.equal(controls(fixture).length, 0);
      fixture.element(".keyboard").remove();
      fixture.signal(
        fixture.element("tp-yt-iron-dropdown"),
        "iron-overlay-opened",
      );
      await fixture.until(() => controls(fixture).length === 1);
      fixture.element("ytd-multi-page-menu-renderer").replaceChildren();
      await fixture.settle();
      assert.equal(controls(fixture).length, 0);
    },
  ));
