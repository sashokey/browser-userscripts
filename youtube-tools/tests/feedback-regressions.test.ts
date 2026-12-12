import assert from "node:assert/strict";
import { test } from "node:test";
import {
  appTag,
  hosts,
  rectangle,
  withFixture,
  type Fixture,
  type Host,
} from "./fixture-dom.ts";
import {
  card,
  channel,
  channelIcon,
  inlineChannel,
  inlineInterest,
  installNativeMenu,
  interest,
  interestIcon,
  setInlineMenu,
  type Menu,
} from "./feedback-fixture.ts";
import { translations } from "./locales.ts";

const alpha = card("alpha", "fixture0001");
const beta = card("beta", "fixture0002");
type Options = {
  cards?: string;
  menu?: Menu;
  language?: string;
  direction?: "ltr" | "rtl";
  prepare?: (fixture: Fixture) => void;
};

async function feedback(
  host: Host,
  run: (fixture: Fixture) => Promise<void>,
  options: Options = {},
): Promise<void> {
  const app = appTag(host);
  const manager =
    host === "m.youtube.com" ? "ytm-page-manager" : "ytd-page-manager";
  const html = `<${app}><${manager}>${options.cards ?? alpha}</${manager}></${app}>`;
  const menu = options.menu ?? {};
  await withFixture(
    {
      host,
      html,
      language: options.language ?? "en-US",
      direction: options.direction ?? "ltr",
      prepare: (fixture) => options.prepare?.(fixture),
    },
    async (fixture) => {
      await fixture.evaluate(installNativeMenu, {
        rows: menu.rows ?? [
          { key: "interest", label: interest, icon: interestIcon },
          { key: "channel", label: channel, icon: channelIcon },
        ],
        delayed: menu.delayed ?? false,
        linkToCard: menu.linkToCard ?? true,
        unrelatedPopup: menu.unrelatedPopup ?? false,
        conflictingRow: menu.conflictingRow ?? false,
        noNativeClose: menu.noNativeClose ?? false,
        nativeNoop: menu.nativeNoop ?? false,
        deferredClose: menu.deferredClose ?? false,
      });
      await run(fixture);
    },
  );
}

function actionSelector(id: string, label: string): string {
  return `#${id} .ytt-action[aria-label="${label}"]`;
}

function registerIcons(fixture: Fixture): void {
  const { window } = fixture;
  window.customElements.define(
    "yt-icon",
    class extends window.HTMLElement {
      connectedCallback(): void {
        const icon = this.getAttribute("icon");
        const path =
          icon === "yt-icons:hide"
            ? "M1 3L6 8"
            : icon === "yt-icons:remove"
              ? "M6 3L1 8"
              : undefined;
        if (path)
          this.innerHTML = `<svg viewBox="0 0 24 24"><path d="${path}"/></svg>`;
      }
    },
  );
}

function buttonPaths(fixture: Fixture, id = "alpha"): (string | null)[] {
  return [...fixture.document.querySelectorAll(`#${id} .ytt-action`)].map(
    (button) => button.querySelector("svg path")?.getAttribute("d") ?? null,
  );
}

void test("desktop uses current YouTube icons before any menu opens and leaves them unoutlined", () =>
  feedback(
    "www.youtube.com",
    async (fixture) => {
      const button = await action(fixture, "alpha", interest);
      assert.deepEqual(buttonPaths(fixture), ["M1 3L6 8", "M6 3L1 8"]);
      assert.equal(fixture.element("#alpha").dataset["menuOpens"], undefined);
      const svg = button.querySelector("svg");
      assert.ok(svg);
      assert.ok(
        ["none", "rgba(0, 0, 0, 0)"].includes(
          fixture.window.getComputedStyle(svg).stroke,
        ),
      );
      assert.equal(fixture.storage.values.size, 0);
    },
    { prepare: registerIcons },
  ));

void test("late YouTube icon registration updates mounted cards without duplicating buttons", () =>
  feedback("www.youtube.com", async (fixture) => {
    const button = await action(fixture, "alpha", interest);
    assert.deepEqual(buttonPaths(fixture), [null, null]);
    registerIcons(fixture);
    await fixture.settle();
    assert.deepEqual(buttonPaths(fixture), ["M1 3L6 8", "M6 3L1 8"]);
    assert.equal(await action(fixture, "alpha", interest), button);
  }));

void test("mobile collects missing icons from successive menus on narrow cards", () =>
  feedback(
    "m.youtube.com",
    async (fixture) => {
      const panel = fixture.element("#alpha .ytt-feedback");
      const trigger = fixture.element("#alpha .fixture-trigger");
      await fixture.until(() => panel.classList.contains("ytt-feedback-row"));
      const width = Number.parseFloat(
        panel.style.getPropertyValue("--ytt-label-width"),
      );
      assert.ok(width >= 44 && width * 2 + 8 + 6 <= 180);
      trigger.click();
      fixture
        .element('[data-owner="alpha"] yt-list-item-view-model:first-child')
        .remove();
      await fixture.settle();
      assert.deepEqual(buttonPaths(fixture), [null, channelIcon]);
      fixture.document.body.click();
      await fixture.settle();
      fixture.element("#beta .fixture-trigger").click();
      await fixture.until(
        () => panel.style.getPropertyValue("--ytt-label-width") === "",
      );
      assert.deepEqual(buttonPaths(fixture), [interestIcon, channelIcon]);
      assert.equal(fixture.element("#beta").dataset["nativeClicks"], undefined);
    },
    {
      cards: alpha + beta,
      prepare: (fixture) => {
        fixture.geometry.set(
          fixture.element("#alpha a"),
          rectangle(30, 40, 180, 50),
        );
      },
    },
  ));

void test("sharing artwork with a feedback resource cannot turn a different command into feedback", () =>
  feedback(
    "www.youtube.com",
    async (fixture) => {
      (await action(fixture, "alpha", channel)).click();
      await fixture.settle();
      assert.equal(
        fixture.element("#alpha").dataset["nativeClicks"],
        undefined,
      );
      assert.deepEqual(buttonPaths(fixture), [null, null]);
    },
    {
      menu: {
        rows: [
          {
            key: "other",
            label: "Remove from list",
            modelIcon: "REMOVE",
            icon: "M3 4L5 6",
            modelCommand: { playlistEditEndpoint: {} },
          },
        ],
      },
    },
  ));

void test("an incomplete native path leaves readable feedback until the shape finishes loading", () =>
  feedback(
    "m.youtube.com",
    async (fixture) => {
      const button = await action(fixture, "alpha", interest);
      fixture.element("#alpha .fixture-trigger").click();
      await fixture.settle();
      assert.equal(button.textContent, interest);
      const shape = fixture.document.querySelector(
        '[role="menuitem"] svg path',
      );
      assert.ok(shape);
      shape.setAttribute("d", "M0 0");
      await fixture.settle();
      assert.equal(button.textContent, interest);
      shape.setAttribute("d", "M2 4L7 9");
      await fixture.settle();
      assert.deepEqual(buttonPaths(fixture), ["M2 4L7 9", null]);
    },
    { menu: { rows: [{ key: "interest", label: interest, icon: "MZ" }] } },
  ));

void test("mobile shows an unavailable notice inside a text button and restores the label on reuse", () =>
  feedback("m.youtube.com", async (fixture) => {
    const button = await action(fixture, "alpha", interest);
    fixture.element("#alpha .fixture-trigger").remove();
    button.click();
    await fixture.settle();
    assert.equal(button.textContent, "Unavailable");
    fixture.element("#alpha a").setAttribute("href", "/watch?v=fixture0002");
    await fixture.settle();
    assert.equal(button.textContent, interest);
    assert.equal(button.getAttribute("aria-label"), interest);
  }));

void test("a recycled card cannot supply stale feedback artwork from a delayed menu", () =>
  feedback(
    "m.youtube.com",
    async (fixture) => {
      const target = fixture.element("#alpha");
      fixture.element("#alpha .fixture-trigger").click();
      fixture.element("#alpha a").setAttribute("href", "/watch?v=fixture0002");
      await fixture.settle();
      fixture.signal(target, "fixture-open-native-menu");
      await fixture.settle();
      assert.deepEqual(buttonPaths(fixture), [null, null]);
    },
    { menu: { delayed: true } },
  ));

void test("a shared remove shape cannot select a playlist edit without rendered row data", () =>
  feedback(
    "www.youtube.com",
    async (fixture) => {
      const card = fixture.element("#alpha");
      setInlineMenu(card, {
        actions: [
          {
            label: "Remove from list",
            icon: "REMOVE",
            command: { playlistEditEndpoint: {} },
          },
        ],
      });
      (await action(fixture, "alpha", channel)).click();
      await fixture.settle();
      assert.equal(card.dataset["nativeClicks"], undefined);
    },
    {
      prepare: registerIcons,
      menu: {
        rows: [{ key: "other", label: "Remove from list", icon: "M6 3L1 8" }],
      },
    },
  ));

void test("feedback recognizes a localized title from the card when a rendered row has no model", () =>
  feedback(
    "www.youtube.com",
    async (fixture) => {
      setInlineMenu(fixture.element("#alpha"), {
        actions: [
          { key: "interest", label: "Deze video niet tonen", icon: "HIDE" },
          { key: "channel", label: "Kanaal niet aanbevelen", icon: "REMOVE" },
        ],
      });
      (await action(fixture, "alpha", channel)).click();
      await fixture.settle();
      assert.equal(
        fixture.element("#alpha").dataset["selection"],
        "channel:/watch?v=fixture0001",
      );
    },
    {
      prepare: registerIcons,
      menu: {
        rows: [
          { key: "interest", label: "Deze video niet tonen", icon: "M1 3L6 8" },
          { key: "channel", label: "Kanaal niet aanbevelen", icon: "M3 9L2 7" },
        ],
      },
    },
  ));

for (const host of hosts) {
  void test(`${host} selects a renamed native action by its resource when its artwork changes`, () =>
    feedback(
      host,
      async (fixture) => {
        (await action(fixture, "alpha", channel)).click();
        await fixture.settle();
        assert.equal(
          fixture.element("#alpha").dataset["selection"],
          "channel:/watch?v=fixture0001",
        );
      },
      {
        menu: {
          rows: [
            {
              key: "interest",
              label: "Hide this video",
              modelIcon: "HIDE",
              icon: "M6 4L5 9",
            },
            {
              key: "channel",
              label: "Never suggest this creator",
              modelIcon: "REMOVE",
              icon: "M8 3L7 9",
            },
          ],
        },
      },
    ));

  void test(`${host} uses the opened menu when no icon renderer is available and reuses only its shapes`, () =>
    feedback(
      host,
      async (fixture) => {
        const target = fixture.element("#alpha");
        const first = await action(fixture, "alpha", interest);
        assert.equal(first.textContent, interest);
        assert.equal(target.dataset["menuOpens"], undefined);
        fixture.element("#alpha .fixture-trigger").click();
        await fixture.settle();
        assert.deepEqual(buttonPaths(fixture), ["M4 5L8 9", "M2 9L5 7"]);
        assert.deepEqual(buttonPaths(fixture, "beta"), [
          "M4 5L8 9",
          "M2 9L5 7",
        ]);
        assert.equal(first.textContent, "");
        assert.equal(target.dataset["nativeClicks"], undefined);
        assert.equal(
          fixture.document.querySelectorAll("[role=menuitem] svg").length,
          2,
        );
        fixture.document.body.click();
        await fixture.settle();
        fixture
          .element("#alpha")
          .insertAdjacentHTML("afterend", card("gamma", "fixture0003"));
        await fixture.settle();
        assert.deepEqual(buttonPaths(fixture, "gamma"), [
          "M4 5L8 9",
          "M2 9L5 7",
        ]);
      },
      {
        cards: alpha + beta,
        menu: {
          rows: [
            { key: "channel", label: channel, icon: "M2 9L5 7" },
            { key: "interest", label: interest, icon: "M4 5L8 9" },
          ],
        },
      },
    ));

  void test(`${host} ignores a duplicate action and an unrelated menu graphic`, () =>
    feedback(
      host,
      async (fixture) => {
        const button = await action(fixture, "alpha", interest);
        fixture.element("#alpha .fixture-trigger").click();
        await fixture.settle();
        assert.deepEqual(buttonPaths(fixture), [null, null]);
        fixture.document.body.click();
        button.click();
        await fixture.settle();
        assert.equal(
          fixture.element("#alpha").dataset["nativeClicks"],
          undefined,
        );
      },
      {
        menu: {
          rows: [
            { key: "other", label: "Share", icon: interestIcon },
            { key: "interest", label: interest, icon: "M1 2L8 4" },
            { key: "second", label: interest, icon: "M8 3L5 4" },
          ],
        },
      },
    ));
}

async function action(
  fixture: Fixture,
  id: string,
  label: string,
): Promise<HTMLElement> {
  fixture.element(`#${id} a`).focus();
  const selector = actionSelector(id, label);
  await fixture.until(() => {
    const button = fixture.document.querySelector(selector);
    return button && !button.closest("[hidden]");
  });
  return fixture.element(selector);
}

for (const host of hosts) {
  for (const [name, key] of [
    [interest, "interest"],
    [channel, "channel"],
  ] as const) {
    void test(`${host} delegates ${name} to its own native row and preserves Undo`, () =>
      feedback(
        host,
        async (fixture) => {
          (await action(fixture, "alpha", name)).click();
          const target = fixture.element("#alpha");
          await fixture.until(
            () => target.dataset["selection"] === `${key}:/watch?v=fixture0001`,
          );
          assert.equal(
            fixture.element("#beta").dataset["selection"],
            undefined,
          );
          assert.equal(target.dataset["nativeClicks"], "1");
          const undo = fixture.element("#alpha button");
          assert.equal(undo.textContent, "Undo");
          undo.click();
          assert.equal((await action(fixture, "alpha", name)).hidden, false);
        },
        { cards: alpha + beta },
      ));
  }

  void test(`${host} keeps the native surface hidden during deferred close`, () =>
    feedback(
      host,
      async (fixture) => {
        (await action(fixture, "alpha", interest)).click();
        const card = fixture.element("#alpha");
        await fixture.until(() => card.dataset["nativeClicks"] === "1");
        await fixture.settle();
        const menu = fixture.element("[data-owner='alpha']");
        const surface = menu.parentElement;
        assert.ok(surface?.isConnected);
        assert.equal(fixture.window.getComputedStyle(surface).opacity, "0");
        const undo = fixture.element("#alpha button");
        assert.equal(undo.textContent, "Undo");
        assert.notEqual(fixture.window.getComputedStyle(undo).opacity, "0");

        fixture.signal(card, "fixture-complete-native-close");
        await fixture.until(
          () => !surface.isConnected && !surface.hasAttribute("data-ytt-feedback-menu"),
        );
        undo.click();
        await action(fixture, "alpha", interest);
        fixture.element("#alpha .fixture-trigger").click();
        const openedManually = fixture.element("[data-owner='alpha']").parentElement;
        assert.ok(openedManually);
        assert.notEqual(fixture.window.getComputedStyle(openedManually).opacity, "0");
      },
      { menu: { deferredClose: true } },
    ));

  void test(`${host} rejects an unrelated menu while opening feedback`, () =>
    feedback(
      host,
      async (fixture) => {
        (await action(fixture, "alpha", interest)).click();
        const outside = fixture.element("[data-owner='unrelated']");
        await fixture.until(
          () => fixture.element("#alpha").dataset["selection"] !== undefined,
        );
        assert.equal(outside.dataset["selected"], undefined);
        assert.equal(outside.isConnected, true);
      },
      { menu: { unrelatedPopup: true } },
    ));

  void test(`${host} refuses a delayed menu after the card changes back to its original URL`, () =>
    feedback(
      host,
      async (fixture) => {
        const card = fixture.element("#alpha");
        const anchor = fixture.element("#alpha a");
        const original = anchor.getAttribute("href");
        assert.ok(original);
        (await action(fixture, "alpha", interest)).click();
        anchor.setAttribute("href", "/watch?v=fixture0003");
        anchor.setAttribute("href", original);
        await fixture.settle();
        fixture.signal(card, "fixture-open-native-menu");
        await fixture.settle();
        assert.equal(card.dataset["menuOpens"], "1");
        assert.equal(card.dataset["nativeClicks"], undefined);
      },
      { menu: { delayed: true } },
    ));

  void test(`${host} ignores a missing native feedback trigger`, () =>
    feedback(host, async (fixture) => {
      const button = await action(fixture, "alpha", interest);
      fixture.element("#alpha .fixture-trigger").remove();
      button.click();
      await fixture.settle();
      assert.equal(button.hasAttribute("data-unavailable"), true);
      assert.equal(fixture.element("#alpha").dataset["menuOpens"], undefined);
    }));

  void test(`${host} cancels delayed feedback when its card is recycled`, () =>
    feedback(
      host,
      async (fixture) => {
        (await action(fixture, "alpha", interest)).click();
        const target = fixture.element("#alpha");
        fixture
          .element("#alpha a")
          .setAttribute("href", "/watch?v=fixture0003");
        await fixture.settle();
        fixture.signal(target, "fixture-open-native-menu");
        await fixture.settle();
        assert.equal(target.dataset["selection"], undefined);
        assert.equal(target.dataset["nativeClicks"], undefined);
        assert.equal(target.dataset["menuOpens"], "1");
      },
      { menu: { delayed: true } },
    ));

  void test(`${host} drops pending feedback when navigating away`, () =>
    feedback(
      host,
      async (fixture) => {
        (await action(fixture, "alpha", interest)).click();
        const target = fixture.element("#alpha");
        fixture.navigate("/feed/history");
        fixture.signal(target, "fixture-open-native-menu");
        await fixture.settle();
        assert.equal(target.dataset["nativeClicks"], undefined);
        assert.equal(target.querySelector(".ytt-feedback"), null);
      },
      { menu: { delayed: true } },
    ));

  void test(`${host} places the actions inside the mocked thumbnail geometry`, () =>
    feedback(
      host,
      async (fixture) => {
        const panel = fixture.element("#alpha .ytt-feedback");
        await fixture.until(() => panel.classList.contains("ytt-feedback-row"));
        const [width, height] = host === "m.youtube.com" ? [102, 50] : [68, 32];
        const left = Number.parseFloat(panel.style.left) + 20;
        const top = Number.parseFloat(panel.style.top) + 25;
        assert.ok(left >= 30 && left + width <= 210, String(left));
        assert.ok(top >= 40 && top + height <= 90, String(top));
      },
      {
        prepare: (fixture) => {
          fixture.geometry.set(
            fixture.element("#alpha a"),
            rectangle(30, 40, 180, 50),
          );
          fixture.geometry.set(
            fixture.element("#alpha"),
            rectangle(20, 25, 220, 80),
          );
        },
      },
    ));

  for (const locale of translations) {
    void test(`${host} labels quick actions in ${locale.language || "the default language"}`, () =>
      feedback(
        host,
        async (fixture) => {
          assert.ok(await action(fixture, "alpha", locale.interest));
          assert.ok(await action(fixture, "alpha", locale.channel));
        },
        { language: locale.language },
      ));
  }
}

void test("mobile feedback uses separate touch targets and catches taps around them", () =>
  feedback("m.youtube.com", async (fixture) => {
    const buttons = [
      await action(fixture, "alpha", interest),
      await action(fixture, "alpha", channel),
    ];
    const panel = fixture.element("#alpha .ytt-feedback");
    const style = fixture.window.getComputedStyle(panel);
    for (const button of buttons) {
      const { width, height } = fixture.window.getComputedStyle(button);
      assert.equal(width, "44px");
      assert.equal(height, "44px");
    }
    assert.equal(style.gap, "8px");
    assert.equal(style.padding, "3px");
    assert.equal(style.pointerEvents, "auto");
  }));

void test("a mobile feedback panel tap outside either button cannot activate the video card", () =>
  feedback("m.youtube.com", async (fixture) => {
    await action(fixture, "alpha", interest);
    const panel = fixture.element("#alpha .ytt-feedback");
    const card = fixture.element("#alpha");
    let cardClicks = 0;
    card.addEventListener("click", () => cardClicks++);
    const tap = new fixture.window.MouseEvent("click", {
      bubbles: true,
      cancelable: true,
    });
    assert.equal(panel.dispatchEvent(tap), false);
    assert.equal(cardClicks, 0);
    assert.equal(card.dataset["menuOpens"], undefined);
  }));

void test("a finished preview only reclaims the panel on a fresh hover", () =>
  feedback("www.youtube.com", async (fixture) => {
    const card = fixture.element("#alpha");
    const anchor = fixture.element("#alpha a");
    const panel = fixture.element("#alpha .ytt-feedback");
    const host = fixture.document.createElement("div");
    host.id = "video-preview";
    fixture.element("ytd-app").append(host);
    const preview = fixture.document.createElement("ytd-video-preview");
    const active = "ytdVideoPreviewActive";
    fixture.signal(anchor, "pointerover");
    preview.classList.add(active);
    host.append(preview);
    await fixture.until(() => panel.parentElement === preview);
    preview.classList.remove(active);
    await fixture.until(() => panel.parentElement === card);
    preview.classList.add(active);
    await fixture.settle();
    assert.ok(panel.parentElement === card);
    fixture.signal(card, "pointerover");
    fixture.signal(anchor, "pointerover");
    fixture.signal(preview, "pointerover");
    await fixture.until(() => panel.parentElement === preview);
    assert.equal(preview.querySelectorAll(".ytt-feedback").length, 1);
  }));

void test("desktop feedback remains visible as the pointer moves within a card", () =>
  feedback("www.youtube.com", async (fixture) => {
    const card = fixture.element("#alpha");
    const thumbnail = fixture.element("#alpha a");
    await fixture.until(() => card.querySelector(".ytt-feedback"));
    const panel = fixture.element("#alpha .ytt-feedback");
    const style = Array.from(fixture.document.querySelectorAll("style")).find(
      (element) => element.textContent.includes(".ytt-feedback-card"),
    );
    assert.ok(style);
    style.textContent = style.textContent.replaceAll(
      ":hover",
      "[data-fixture-hover]",
    );
    const visibility = () => fixture.window.getComputedStyle(panel).visibility;

    assert.equal(visibility(), "hidden");
    card.dataset["fixtureHover"] = "";
    thumbnail.dataset["fixtureHover"] = "";
    assert.equal(visibility(), "visible");
    delete thumbnail.dataset["fixtureHover"];
    assert.equal(visibility(), "visible", "the pointer is still over the card");

    const nativeActions = fixture.document.createElement(
      "yt-thumbnail-hover-overlay-toggle-actions-view-model",
    );
    nativeActions.className =
      "ytThumbnailHoverOverlayToggleActionsViewModelHidden";
    thumbnail.append(nativeActions);
    assert.equal(visibility(), "visible", "the pointer is over the card details");
    thumbnail.dataset["fixtureHover"] = "";
    assert.equal(visibility(), "hidden", "the native thumbnail overlay is gated");
    delete thumbnail.dataset["fixtureHover"];
    delete card.dataset["fixtureHover"];
    assert.equal(visibility(), "hidden");
  }));

void test("desktop feedback retains the desktop control size and click-through spacing", () =>
  feedback("www.youtube.com", async (fixture) => {
    const button = await action(fixture, "alpha", interest);
    const { width, height } = fixture.window.getComputedStyle(button);
    const panel = fixture.element("#alpha .ytt-feedback");
    const { gap, pointerEvents } = fixture.window.getComputedStyle(panel);
    assert.equal(width, "32px");
    assert.equal(height, "32px");
    assert.equal(gap, "4px");
    assert.equal(pointerEvents, "none");
  }));

void test("a throwing inline menu getter leaves the owned native action usable", () =>
  feedback(
    "www.youtube.com",
    async (fixture) => {
      const view = fixture.element("#alpha button-view-model");
      Object.assign(view, {
        data: {
          get onTap(): never {
            throw new Error("Menu metadata unavailable");
          },
        },
      });
      const target = fixture.element("#alpha");
      (await action(fixture, "alpha", interest)).click();
      await fixture.settle();
      assert.equal(target.dataset["selection"], "interest:/watch?v=fixture0001");
      assert.equal(target.dataset["nativeClicks"], "1");
    },
    {
      menu: {
        rows: [
          { key: "interest", label: interest, icon: interestIcon, modelIcon: "HIDE" },
        ],
      },
    },
  ));

void test("inline feedback updates when a native menu is replaced", () =>
  feedback("m.youtube.com", async (fixture) => {
    await action(fixture, "alpha", interest);
    await fixture.evaluate((source) => {
      const set: unknown = eval(`(${source})`);
      const item = document.querySelector("#alpha");
      if (typeof set !== "function" || !item)
        throw new Error("Missing fixture menu");
      Reflect.apply(set, null, [
        item,
        {
          actions: [{ label: "Not interested", icon: "HIDE", key: "interest" }],
        },
      ]);
    }, setInlineMenu.toString());
    await fixture.until(
      () => !fixture.visible(actionSelector("alpha", channel)),
    );
    assert.ok(await action(fixture, "alpha", inlineInterest.label));
    assert.equal(
      fixture.visible(actionSelector("alpha", inlineChannel.label)),
      false,
    );
  }));
