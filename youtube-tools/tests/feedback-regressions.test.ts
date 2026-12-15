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
  related?: boolean;
  menu?: Menu;
  language?: string;
  direction?: "ltr" | "rtl";
  prepare?: (fixture: Fixture) => void;
};

async function feedback(
  host: Host,
  run: (fixture: Fixture) => Promise<void> | void,
  options: Options = {},
): Promise<void> {
  const app = appTag(host);
  const manager =
    host === "m.youtube.com" ? "ytm-page-manager" : "ytd-page-manager";
  const cards = options.cards ?? alpha;
  const content =
    options.related === true ? `<div id="related">${cards}</div>` : cards;
  const html = `<${app}><${manager}>${content}</${manager}></${app}>`;
  const menu = options.menu ?? {};
  await withFixture(
    {
      host,
      html,
      path: options.related === true ? "/watch?v=fixture0009" : "/",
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
          icon === "yt-icons:watch_later"
            ? "M12 5V12L17 15"
            : icon === "yt-icons:hide"
              ? "M1 3L6 8"
              : icon === "yt-icons:remove"
                ? "M6 3L1 8"
                : undefined;
        if (path !== undefined)
          this.innerHTML = `<svg viewBox="0 0 24 24"><path d="${path}"/></svg>`;
      }
    },
  );
}

function registerMobileIcons(
  fixture: Fixture,
  render: (name: string) => unknown,
): void {
  const ev = { name: "ICON_MANAGER_TOKEN" };
  class Icons {
    j({ iconSize }: { iconSize: number }) {
      return iconSize === 24;
    }
    ta({ iconName, iconSize }: { iconName: string; iconSize: number }) {
      if (!this.j({ iconSize })) throw new Error("Icon not found");
      return render(iconName);
    }
  }
  const manager = new Icons();
  const registry = {
    resolve: (key: unknown) => (key === ev ? manager : undefined),
  };
  const client = {
    ev,
    hk: () => registry,
    useIcons: () => client.hk().resolve(client.ev),
  };
  Object.assign(fixture.window, { default_c3_base: client });
}

function paintIcon(path: string) {
  return (target: Element) => {
    target.innerHTML = `<svg viewBox="0 0 24 24"><path d="${path}"/></svg>`;
  };
}

function buttonPaths(fixture: Fixture, id = "alpha"): (string | null)[] {
  return [
    ...fixture.document.querySelectorAll(`#${id} .ytt-action:not([hidden])`),
  ].map(
    (button) => button.querySelector("svg path")?.getAttribute("d") ?? null,
  );
}

const watchLater = "Смотреть позже";
const addVideo = { action: "ACTION_ADD_VIDEO", addedVideoId: "fixture0001" };
function saveRow(
  label = watchLater,
  playlistId = "WL",
  actions: object[] = [addVideo],
) {
  return {
    key: "save",
    label,
    icon: "M12 7V12L16 14",
    modelIcon: "WATCH_LATER",
    modelCommand: { playlistEditEndpoint: { playlistId, actions } },
  };
}

const watchRows = [
  {
    key: "queue",
    label: "Добавить в очередь",
    modelIcon: "ADD_TO_QUEUE",
    modelCommand: {
      signalServiceEndpoint: { signal: "CLIENT_SIGNAL", actions: [{}] },
    },
  },
  saveRow(),
  {
    key: "playlist",
    label: "Добавить в плейлист",
    modelIcon: "PLAYLIST_ADD",
    modelCommand: { showSheetCommand: { panelLoadingStrategy: {} } },
  },
  { key: "interest", label: interest, icon: interestIcon, modelIcon: "HIDE" },
  { key: "channel", label: channel, icon: channelIcon, modelIcon: "REMOVE" },
];

const mobileSaveRow = { ...saveRow(), modelIcon: "ADD_TO_WATCH_LATER" };
const mobileWatchRows = [
  mobileSaveRow,
  { key: "interest", label: interest, modelIcon: "HIDE" },
  { key: "channel", label: channel, modelIcon: "REMOVE" },
];

void test("mobile puts the native clock above both feedback icons only on the matching video", () =>
  feedback(
    "m.youtube.com",
    async (fixture) => {
      await fixture.settle();
      const panel = fixture.element("#alpha .ytt-feedback");
      assert.deepEqual(
        [...panel.querySelectorAll("button:not([hidden])")].map((b) =>
          b.getAttribute("aria-label"),
        ),
        [watchLater, interest, channel],
      );
      assert.deepEqual(buttonPaths(fixture), [
        "M12 5V12L17 15",
        "M1 3L6 8",
        "M6 3L1 8",
      ]);
      assert.equal(panel.classList.contains("ytt-feedback-row"), false);
      assert.equal(panel.classList.contains("ytt-feedback-compact"), false);
      assert.equal(panel.hidden, false);
      assert.deepEqual(buttonPaths(fixture, "beta"), ["M1 3L6 8", "M6 3L1 8"]);
      assert.equal(fixture.element("#alpha").dataset["menuOpens"], undefined);
      fixture.element("#alpha a").setAttribute("href", "/watch?v=fixture0002");
      await fixture.settle();
      assert.deepEqual(buttonPaths(fixture), ["M1 3L6 8", "M6 3L1 8"]);
    },
    {
      cards: alpha + beta,
      menu: { rows: mobileWatchRows },
      prepare: (fixture) => {
        fixture.geometry.set(
          fixture.element("#alpha a"),
          rectangle(0, 0, 360, 202),
        );
        registerMobileIcons(fixture, (name) => {
          if (name === "watch_later") return paintIcon("M12 5V12L17 15");
          if (name === "hide") return paintIcon("M1 3L6 8");
          if (name === "dismissal") return paintIcon("M6 3L1 8");
          return undefined;
        });
      },
    },
  ));

void test("mobile selects the verified Watch Later row even when YouTube omits the rendered row data", () =>
  feedback(
    "m.youtube.com",
    async (fixture) => {
      const target = fixture.element("#alpha");
      const trigger = fixture.element("#alpha .fixture-trigger");
      trigger.addEventListener("click", () => {
        const row = fixture.element(
          '[data-owner="alpha"] yt-list-item-view-model',
        );
        Reflect.deleteProperty(row, "data");
      });
      const button = fixture.element(
        actionSelector("alpha", watchLater) + ":not([hidden])",
      );
      button.click();
      await fixture.until(() => target.dataset["nativeClicks"] === "1");
      assert.equal(target.dataset["selection"], "save:/watch?v=fixture0001");
      assert.equal(fixture.document.querySelector("[data-target-id]"), null);
      assert.ok(target.contains(button));
    },
    { menu: { rows: mobileWatchRows } },
  ));

void test("mobile Watch Later does not expose a missing channel command", () =>
  feedback(
    "m.youtube.com",
    (fixture) => {
      const buttons = fixture.document.querySelectorAll(
        "#alpha .ytt-action:not([hidden])",
      );
      assert.deepEqual(
        [...buttons].map((b) => b.getAttribute("aria-label")),
        [watchLater, interest],
      );
    },
    { menu: { rows: mobileWatchRows.slice(0, 2) } },
  ));

const overlayTag = "yt-thumbnail-hover-overlay-toggle-actions-view-model";

function actionLabels(container: Element) {
  return [...container.querySelectorAll(".ytt-action:not([hidden])")].map(
    (button) => button.getAttribute("aria-label"),
  );
}

function addPreviewHost(fixture: Fixture) {
  const host = fixture.document.createElement("div");
  host.id = "video-preview";
  fixture.element("ytd-app").append(host);
  return host;
}

void test("entering a desktop card through its details never duplicates the native clock", () =>
  feedback(
    "www.youtube.com",
    async (fixture) => {
      const card = fixture.element("#alpha");
      const image = fixture.element("#alpha a");
      const overlay = fixture.document.createElement(overlayTag);
      overlay.className = "ytThumbnailHoverOverlayToggleActionsViewModelHidden";
      overlay.style.visibility = "hidden";
      const clock = fixture.document.createElement("button");
      clock.setAttribute("aria-label", watchLater);
      overlay.append(clock);
      image.append(overlay);
      await fixture.settle();
      fixture.signal(card, "pointerover");
      overlay.className = "";
      overlay.style.visibility = "visible";
      await fixture.settle();
      assert.deepEqual(actionLabels(card), [interest, channel]);
      for (const target of [image, card]) {
        fixture.signal(target, "pointerover");
        assert.deepEqual(actionLabels(card), [interest, channel]);
      }
      assert.equal(clock.isConnected, true);
    },
    { menu: { rows: watchRows } },
  ));

void test("desktop Watch Later follows a reused card only inside Related", () =>
  feedback(
    "www.youtube.com",
    async (fixture) => {
      const card = fixture.element("#alpha");
      const clock = actionSelector("alpha", watchLater) + ":not([hidden])";
      assert.equal(fixture.document.querySelector(clock), null);
      fixture.navigate("/watch?v=fixture0009");
      fixture.signal(card, "pointerover");
      assert.equal(fixture.document.querySelector(clock), null);
      fixture.element("#related").append(card);
      await fixture.settle();
      assert.ok(fixture.document.querySelector(clock) !== null);
      fixture.element("ytd-page-manager").append(card);
      await fixture.settle();
      assert.equal(fixture.document.querySelector(clock), null);
    },
    { cards: alpha + '<div id="related"></div>', menu: { rows: watchRows } },
  ));

void test("the watch sidebar puts the YouTube clock first in the original vertical stack", () =>
  feedback(
    "www.youtube.com",
    (fixture) => {
      assert.deepEqual(actionLabels(fixture.element("#alpha")), [
        watchLater,
        "Не интересует",
        "Не рекомендовать канал",
      ]);
      assert.deepEqual(buttonPaths(fixture), [
        "M12 5V12L17 15",
        "M1 3L6 8",
        "M6 3L1 8",
      ]);
      const panel = fixture.element("#alpha .ytt-feedback");
      assert.equal(panel.classList.contains("ytt-feedback-row"), false);
      const button = fixture.element(actionSelector("alpha", watchLater));
      assert.equal(button.title, watchLater);
      assert.equal(fixture.window.getComputedStyle(button).width, "32px");
      assert.equal(fixture.element("#alpha").dataset["menuOpens"], undefined);
    },
    {
      language: "ru-RU",
      related: true,
      menu: { rows: watchRows },
      prepare: (fixture) => {
        addPreviewHost(fixture);
        registerIcons(fixture);
        fixture.geometry.set(
          fixture.element("#alpha a"),
          rectangle(0, 0, 221, 118),
        );
      },
    },
  ));

for (const host of hosts) {
  void test(`${host} saves the selected video through its own Watch Later command and leaves the card usable`, () =>
    feedback(
      host,
      async (fixture) => {
        const target = fixture.element("#alpha");
        const button = target.querySelector("button.ytt-action:not([hidden])");
        assert.equal(button?.getAttribute("aria-label"), watchLater);
        assert.ok(button instanceof fixture.window.HTMLButtonElement);
        button.dispatchEvent(
          new fixture.window.KeyboardEvent("keydown", {
            key: "Enter",
            bubbles: true,
            cancelable: true,
          }),
        );
        await fixture.until(() => target.dataset["nativeClicks"] === "1");
        assert.equal(target.dataset["selection"], "save:/watch?v=fixture0001");
        assert.equal(
          fixture.element("#beta").dataset["nativeClicks"],
          undefined,
        );
        assert.ok(target.contains(button));
        await fixture.settle();
        assert.ok(!button.hasAttribute("data-unavailable"));
        (await action(fixture, "alpha", interest)).click();
        await fixture.until(
          () => target.dataset["selection"] === "interest:/watch?v=fixture0001",
        );
      },
      {
        cards: alpha + beta,
        related: host === "www.youtube.com",
        menu: { rows: watchRows },
      },
    ));
}

const relatedSave = {
  related: true,
  menu: { rows: watchRows },
  prepare: registerIcons,
};

function reportPlaylistState(fixture: Fixture, entity: string, value: boolean) {
  const key = encodeURIComponent(btoa("\x0a\x13" + entity + "\x10\x01"));
  const update = {
    entityKey: key,
    type: "ENTITY_MUTATION_TYPE_REPLACE",
    payload: { booleanEntity: { key, value } },
  };
  fixture.element("ytd-app").dispatchEvent(
    new fixture.window.CustomEvent("yt-action", {
      bubbles: true,
      detail: {
        actionName: "yt-forward-redux-action-to-live-chat-iframe",
        args: [{ type: "ENTITY_LOADED", payload: [update] }],
      },
    }),
  );
}

async function saveRelated(fixture: Fixture) {
  const button = await action(fixture, "alpha", watchLater);
  button.click();
  await fixture.until(
    () => fixture.element("#alpha").dataset["nativeClicks"] === "1",
  );
  await fixture.settle();
  return button;
}

void test("Related replaces only the confirmed Watch Later clock and blocks duplicate saves", () =>
  feedback(
    "www.youtube.com",
    async (fixture) => {
      const target = fixture.element("#alpha");
      const clock = buttonPaths(fixture)[0];
      assert.ok(clock != null && clock !== "");
      const button = await saveRelated(fixture);
      reportPlaylistState(fixture, "GATP_WL_fixture0002", true);
      reportPlaylistState(fixture, "GATP_PL_fixture0001", true);
      reportPlaylistState(fixture, "GATP_WL_fixture0001", false);
      assert.equal(buttonPaths(fixture)[0], clock);
      assert.notEqual(button.getAttribute("aria-pressed"), "true");
      reportPlaylistState(fixture, "GATP_WL_fixture0001", true);
      fixture.signal(button, "pointerover");
      await fixture.settle();
      assert.equal(button.getAttribute("aria-pressed"), "true");
      assert.ok((buttonPaths(fixture)[0]?.length ?? 0) > 0);
      assert.notEqual(buttonPaths(fixture)[0], clock);
      button.click();
      button.dispatchEvent(
        new fixture.window.KeyboardEvent("keydown", { key: "Enter" }),
      );
      await fixture.settle();
      assert.equal(target.dataset["menuOpens"], "1");
      assert.equal(target.dataset["nativeClicks"], "1");
    },
    relatedSave,
  ));

void test("Related restores the clock when a saved card is reused for another video", () =>
  feedback(
    "www.youtube.com",
    async (fixture) => {
      const clock = buttonPaths(fixture)[0];
      const button = await saveRelated(fixture);
      reportPlaylistState(fixture, "GATP_WL_fixture0001", true);
      assert.equal(button.getAttribute("aria-pressed"), "true");
      fixture.element("#alpha a").setAttribute("href", "/watch?v=fixture0002");
      setInlineMenu(fixture.element("#alpha"), {
        actions: [
          {
            label: watchLater,
            icon: "WATCH_LATER",
            command: saveRow(watchLater, "WL", [
              { ...addVideo, addedVideoId: "fixture0002" },
            ]).modelCommand,
          },
        ],
      });
      await fixture.settle();
      assert.equal(buttonPaths(fixture)[0], clock);
      assert.notEqual(button.getAttribute("aria-disabled"), "true");
    },
    relatedSave,
  ));

void test("Related suppresses pending clicks and allows retry after a missing confirmation", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  await feedback(
    "www.youtube.com",
    async (fixture) => {
      const button = await saveRelated(fixture);
      button.click();
      await fixture.settle();
      assert.equal(fixture.element("#alpha").dataset["menuOpens"], "1");
      t.mock.timers.tick(10000);
      reportPlaylistState(fixture, "GATP_WL_fixture0001", true);
      assert.notEqual(button.getAttribute("aria-pressed"), "true");
      button.click();
      await fixture.until(
        () => fixture.element("#alpha").dataset["nativeClicks"] === "2",
      );
    },
    relatedSave,
  );
});

void test("Related releases pending Watch Later state on navigation", () =>
  feedback(
    "www.youtube.com",
    async (fixture) => {
      const button = await saveRelated(fixture);
      assert.equal(button.getAttribute("aria-busy"), "true");
      fixture.navigate("/watch?v=fixture0008");
      reportPlaylistState(fixture, "GATP_WL_fixture0001", true);
      assert.notEqual(button.getAttribute("aria-pressed"), "true");
      assert.equal(button.hasAttribute("aria-busy"), false);
      button.click();
      await fixture.until(
        () => fixture.element("#alpha").dataset["nativeClicks"] === "2",
      );
    },
    relatedSave,
  ));

void test("a recycled card loses Watch Later when the menu still targets the old video", () =>
  feedback(
    "www.youtube.com",
    async (fixture) => {
      const selector = actionSelector("alpha", "Save to Watch later");
      assert.ok(
        fixture.document.querySelector(selector + ":not([hidden])") !== null,
      );
      fixture.element("#alpha a").setAttribute("href", "/watch?v=fixture0002");
      await fixture.settle();
      assert.equal(
        fixture.document.querySelector(selector + ":not([hidden])"),
        null,
      );
    },
    { related: true, menu: { rows: [saveRow("Save to Watch later")] } },
  ));

void test("the YouTube Watch Later overlay takes precedence over a duplicate clock", () =>
  feedback(
    "www.youtube.com",
    async (fixture) => {
      const image = fixture.element("#alpha a");
      const original = fixture.document.createElement(overlayTag);
      const watch = fixture.document.createElement("button");
      watch.setAttribute("aria-label", watchLater);
      original.append(watch);
      image.append(original);
      await fixture.settle();
      const selector = actionSelector("alpha", watchLater) + ":not([hidden])";
      assert.equal(fixture.document.querySelectorAll(selector).length, 0);
      original.style.visibility = "hidden";
      fixture.signal(image, "pointerover");
      assert.equal(fixture.document.querySelectorAll(selector).length, 0);
      assert.equal(
        fixture.document.querySelectorAll("#alpha .ytt-action:not([hidden])")
          .length,
        2,
      );
      original.remove();
      await fixture.settle();
      assert.equal(fixture.document.querySelectorAll(selector).length, 1);
    },
    { related: true, menu: { rows: watchRows } },
  ));

void test("Watch Later uses the verified card title when the rendered menu has no row model", () =>
  feedback(
    "www.youtube.com",
    async (fixture) => {
      const target = fixture.element("#alpha");
      setInlineMenu(target, {
        actions: [
          {
            label: watchLater,
            icon: "WATCH_LATER",
            command: saveRow().modelCommand,
          },
          inlineInterest,
          inlineChannel,
        ],
      });
      const button = await action(fixture, "alpha", watchLater);
      assert.equal(button.textContent, watchLater);
      button.click();
      await fixture.until(
        () => target.dataset["selection"] === "save:/watch?v=fixture0001",
      );
      assert.equal(target.dataset["nativeClicks"], "1");
      assert.ok(target.contains(button));
    },
    {
      related: true,
      menu: {
        rows: [
          { key: "queue", label: "Добавить в очередь" },
          { key: "save", label: watchLater, icon: "M3 4L6 7" },
          { key: "playlist", label: "Добавить в плейлист" },
        ],
      },
    },
  ));

void test("Watch Later cannot act on a delayed menu after the thumbnail has been reused", () =>
  feedback(
    "www.youtube.com",
    async (fixture) => {
      const target = fixture.element("#alpha");
      (await action(fixture, "alpha", watchLater)).click();
      fixture.element("#alpha a").setAttribute("href", "/watch?v=fixture0002");
      await fixture.settle();
      fixture.signal(target, "fixture-open-native-menu");
      await fixture.settle();
      assert.equal(target.dataset["nativeClicks"], undefined);
      assert.equal(target.dataset["menuOpens"], "1");
    },
    { related: true, menu: { delayed: true, rows: watchRows } },
  ));

void test("a narrow card keeps both feedback actions and restores the clock when it fits", () =>
  feedback(
    "m.youtube.com",
    async (fixture) => {
      const image = fixture.element("#alpha a");
      const shown = () =>
        [...fixture.document.querySelectorAll("#alpha .ytt-action")]
          .filter((b) => b.getClientRects().length > 0)
          .map((b) => b.getAttribute("aria-label"));
      await fixture.settle();
      assert.deepEqual(shown(), [interest, channel]);
      fixture.geometry.set(image, rectangle(0, 0, 320, 180));
      fixture.signal(fixture.window, "resize");
      await fixture.settle();
      assert.deepEqual(shown(), [watchLater, interest, channel]);
    },
    {
      menu: { rows: watchRows },
      prepare: (fixture) => {
        fixture.geometry.set(
          fixture.element("#alpha a"),
          rectangle(0, 0, 150, 90),
        );
      },
    },
  ));

void test("Watch Later rejects a mixed command containing a second endpoint", () =>
  feedback(
    "www.youtube.com",
    async (fixture) => {
      const command = {
        ...saveRow().modelCommand,
        signalServiceEndpoint: { signal: "CLIENT_SIGNAL", actions: [{}] },
      };
      const target = fixture.element("#alpha");
      setInlineMenu(target, {
        actions: [
          { icon: "WATCH_LATER", label: watchLater, command },
          inlineInterest,
          inlineChannel,
        ],
      });
      await fixture.settle();
      const selector = actionSelector("alpha", watchLater) + ":not([hidden])";
      assert.equal(fixture.document.querySelector(selector), null);
    },
    { related: true, menu: { rows: [{ label: watchLater, key: "save" }] } },
  ));

for (const [reason, rows] of [
  ["wrong playlist", [saveRow(watchLater, "PLother")]],
  [
    "wrong video",
    [saveRow(watchLater, "WL", [{ ...addVideo, addedVideoId: "fixture0002" }])],
  ],
  [
    "remove action",
    [
      saveRow(watchLater, "WL", [
        { action: "ACTION_REMOVE_VIDEO", removedVideoId: "fixture0001" },
      ]),
    ],
  ],
  ["batch action", [saveRow(watchLater, "WL", [addVideo, addVideo])]],
  ["ambiguous entry", [saveRow(), saveRow()]],
] as const) {
  void test(`Watch Later rejects ${reason}`, () =>
    feedback(
      "www.youtube.com",
      (fixture) => {
        const button = fixture.document.querySelector(
          actionSelector("alpha", watchLater) + ":not([hidden])",
        );
        assert.equal(button, null);
        assert.equal(
          fixture.element("#alpha").dataset["nativeClicks"],
          undefined,
        );
      },
      { related: true, menu: { rows: [...rows] } },
    ));
}

void test("desktop uses current YouTube icons before any menu opens and leaves them unoutlined", () =>
  feedback(
    "www.youtube.com",
    async (fixture) => {
      const button = await action(fixture, "alpha", interest);
      assert.deepEqual(buttonPaths(fixture), ["M1 3L6 8", "M6 3L1 8"]);
      assert.equal(fixture.element("#alpha").dataset["menuOpens"], undefined);
      const svg = button.querySelector("svg");
      assert.ok(svg !== null);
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

void test("mobile renders both feedback icons once before any menu opens", async () => {
  const requests: string[] = [];
  await feedback(
    "m.youtube.com",
    (fixture) => {
      for (const id of ["alpha", "beta"]) {
        assert.deepEqual(buttonPaths(fixture, id), ["M1 3L6 8", "M6 3L1 8"]);
        assert.equal(fixture.element("#" + id).dataset["menuOpens"], undefined);
      }
      assert.deepEqual(requests.sort(), ["dismissal", "hide"]);
      assert.equal(fixture.storage.values.size, 0);
    },
    {
      cards: alpha + beta,
      prepare: (fixture) => {
        registerMobileIcons(fixture, (name) => {
          requests.push(name);
          if (name === "hide") return Promise.resolve(paintIcon("M1 3L6 8"));
          if (name === "dismissal") return paintIcon("M6 3L1 8");
          return paintIcon("M5 5L8 9");
        });
      },
    },
  );
});

void test("mobile retries only missing icons after a cold start without opening a menu", async () => {
  const requests: string[] = [];
  await feedback(
    "m.youtube.com",
    async (fixture) => {
      await fixture.until(() => buttonPaths(fixture).every(Boolean));
      for (const id of ["alpha", "beta"]) {
        assert.deepEqual(buttonPaths(fixture, id), ["M1 3L6 8", "M6 3L1 8"]);
        assert.equal(fixture.element("#" + id).dataset["menuOpens"], undefined);
      }
      assert.deepEqual(requests.sort(), ["dismissal", "hide", "hide"]);
    },
    {
      cards: alpha + beta,
      prepare: (fixture) => {
        registerMobileIcons(fixture, (name) => {
          const first = !requests.includes(name);
          requests.push(name);
          if (name === "dismissal") return paintIcon("M6 3L1 8");
          if (first)
            return Promise.resolve((target: Element) => {
              target.append(fixture.document.createElement("div"));
            });
          return Promise.resolve(paintIcon("M1 3L6 8"));
        });
      },
    },
  );
});

void test("mobile recovers when the icon service becomes available after card mount", () =>
  feedback("m.youtube.com", async (fixture) => {
    assert.deepEqual(buttonPaths(fixture), [null, null]);
    registerMobileIcons(fixture, (name) =>
      paintIcon(name === "hide" ? "M1 3L6 8" : "M6 3L1 8"),
    );
    await fixture.until(() => buttonPaths(fixture).every(Boolean));
    assert.deepEqual(buttonPaths(fixture), ["M1 3L6 8", "M6 3L1 8"]);
    assert.equal(fixture.element("#alpha").dataset["menuOpens"], undefined);
  }));

void test("mobile resolves renamed YouTube services without invoking unrelated exports", async () => {
  let unrelatedCalls = 0;
  await feedback(
    "m.youtube.com",
    async (fixture) => {
      await fixture.settle();
      assert.deepEqual(buttonPaths(fixture), [
        "M12 5V12L17 15",
        "M1 3L6 8",
        "M6 3L1 8",
      ]);
      assert.equal(unrelatedCalls, 0);
      assert.equal(fixture.element("#alpha").dataset["menuOpens"], undefined);
    },
    {
      menu: { rows: mobileWatchRows },
      prepare: (fixture) => {
        const key = { name: "ICON_MANAGER_TOKEN" };
        class Icons {
          draw({ iconName, iconSize }: { iconName: string; iconSize: number }) {
            if (iconSize === 24) {
              if (iconName === "watch_later")
                return paintIcon("M12 5V12L17 15");
              if (iconName === "hide") return paintIcon("M1 3L6 8");
              if (iconName === "dismissal") return paintIcon("M6 3L1 8");
            }
            throw new Error("Icon not found");
          }
        }
        const other = { name: "OTHER" };
        const registry = {
          resolve: (token: unknown) =>
            token === key ? new Icons() : undefined,
        };
        const client = {
          alt: key,
          other,
          service: () => registry,
          hk: () => {
            unrelatedCalls++;
          },
          getOther: () => client.service().resolve(client.other),
        };
        Object.assign(fixture.window, { default_c3_base: client });
      },
    },
  );
});

void test("mobile bounds retries for a failed icon and stops on a native menu match", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const requests: string[] = [];
  await feedback(
    "m.youtube.com",
    async (fixture) => {
      assert.deepEqual(buttonPaths(fixture), [null, null]);
      fixture.element("#alpha .fixture-trigger").click();
      await fixture.settle();
      for (let i = 0; i < 6; i++) {
        t.mock.timers.tick(10000);
        await fixture.settle();
      }
      assert.deepEqual(buttonPaths(fixture), [interestIcon, null]);
      assert.equal(requests.filter((name) => name === "hide").length, 1);
      assert.equal(requests.filter((name) => name === "dismissal").length, 3);
    },
    {
      menu: {
        rows: [{ key: "interest", label: interest, icon: interestIcon }],
      },
      prepare: (fixture) => {
        registerMobileIcons(fixture, (name) => {
          requests.push(name);
          return Promise.reject(new Error("Unavailable"));
        });
      },
    },
  );
});

void test("mobile gives a stuck renderer a deadline and ignores its stale result", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let release: ((paint: ReturnType<typeof paintIcon>) => void) | undefined;
  const stuck = new Promise<ReturnType<typeof paintIcon>>((resolve) => {
    release = resolve;
  });
  let first = true;
  await feedback(
    "m.youtube.com",
    async (fixture) => {
      assert.deepEqual(buttonPaths(fixture), [null, "M6 3L1 8"]);
      t.mock.timers.tick(10000);
      await fixture.settle();
      t.mock.timers.tick(10000);
      await fixture.settle();
      assert.deepEqual(buttonPaths(fixture), ["M1 3L6 8", "M6 3L1 8"]);
      assert.ok(release !== undefined);
      release(paintIcon("M1 1L4 5"));
      await fixture.settle();
      assert.deepEqual(buttonPaths(fixture), ["M1 3L6 8", "M6 3L1 8"]);
    },
    {
      prepare: (fixture) => {
        registerMobileIcons(fixture, (name) => {
          if (name === "dismissal") return paintIcon("M6 3L1 8");
          if (!first) return paintIcon("M1 3L6 8");
          first = false;
          return stuck;
        });
      },
    },
  );
});

void test("mobile keeps a successful icon when the other renderer rejects and falls back to the menu", () =>
  feedback(
    "m.youtube.com",
    async (fixture) => {
      assert.deepEqual(buttonPaths(fixture), [null, "M6 3L1 8"]);
      fixture.element("#alpha .fixture-trigger").click();
      await fixture.settle();
      assert.deepEqual(buttonPaths(fixture), [interestIcon, "M6 3L1 8"]);
    },
    {
      prepare: (fixture) => {
        registerMobileIcons(fixture, (name) =>
          name === "hide"
            ? Promise.reject(new Error("Icon unavailable"))
            : paintIcon("M6 3L1 8"),
        );
      },
    },
  ));

void test("mobile ignores an icon that resolves after the app was removed", async () => {
  let resolveIcon: ((paint: ReturnType<typeof paintIcon>) => void) | undefined;
  const pending = new Promise<ReturnType<typeof paintIcon>>((resolve) => {
    resolveIcon = resolve;
  });
  let paints = 0;
  await feedback(
    "m.youtube.com",
    async (fixture) => {
      assert.deepEqual(buttonPaths(fixture), [null, "M6 3L1 8"]);
      fixture.element("ytm-app").remove();
      await fixture.settle();
      assert.ok(resolveIcon !== undefined);
      resolveIcon((target) => {
        paints++;
        paintIcon("M1 3L6 8")(target);
      });
      await fixture.settle();
      assert.equal(paints, 0);
    },
    {
      prepare: (fixture) => {
        registerMobileIcons(fixture, (name) =>
          name === "hide" ? pending : paintIcon("M6 3L1 8"),
        );
      },
    },
  );
});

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
      assert.ok(shape !== null);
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
    return button !== null && button.closest("[hidden]") === null;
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
        assert.ok(surface?.isConnected === true);
        assert.equal(fixture.window.getComputedStyle(surface).opacity, "0");
        const undo = fixture.element("#alpha button");
        assert.equal(undo.textContent, "Undo");
        assert.notEqual(fixture.window.getComputedStyle(undo).opacity, "0");

        fixture.signal(card, "fixture-complete-native-close");
        await fixture.until(
          () =>
            !surface.isConnected &&
            !surface.hasAttribute("data-ytt-feedback-menu"),
        );
        undo.click();
        await action(fixture, "alpha", interest);
        fixture.element("#alpha .fixture-trigger").click();
        const openedManually = fixture.element(
          "[data-owner='alpha']",
        ).parentElement;
        assert.ok(openedManually !== null);
        assert.notEqual(
          fixture.window.getComputedStyle(openedManually).opacity,
          "0",
        );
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
        assert.ok(original !== null && original !== "");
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
    void test(`${host} labels quick actions in ${locale.language === "" ? "the default language" : locale.language}`, () =>
      feedback(
        host,
        async (fixture) => {
          assert.ok(
            (await action(fixture, "alpha", locale.interest)).isConnected,
          );
          assert.ok(
            (await action(fixture, "alpha", locale.channel)).isConnected,
          );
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

void test("a static collection keeps its feedback when the feed supports previews", () =>
  feedback("www.youtube.com", async (fixture) => {
    addPreviewHost(fixture);
    const anchor = fixture.element("#alpha a");
    const collection = fixture.document.createElement(
      "yt-collection-thumbnail-view-model",
    );
    collection.append(fixture.element("#alpha img"));
    anchor.append(collection);
    fixture.signal(anchor, "pointerover");
    await fixture.settle();
    assert.deepEqual(actionLabels(fixture.element("#alpha")), [
      interest,
      channel,
    ]);
    assert.equal(fixture.element("#alpha .ytt-feedback").hidden, false);
  }));

void test("preview cards hide all actions over details and restore feedback only for static thumbnails", () =>
  feedback(
    "www.youtube.com",
    async (fixture) => {
      const card = fixture.element("#alpha");
      const anchor = fixture.element("#alpha a");
      const panel = fixture.element("#alpha .ytt-feedback");
      addPreviewHost(fixture);
      for (const target of [card, anchor, card]) {
        fixture.signal(target, "pointerover");
        await fixture.settle();
        assert.equal(panel.querySelector("button:not([hidden])"), null);
      }
      const overlay = fixture.document.createElement(overlayTag);
      anchor.append(overlay);
      await fixture.until(() => panel.hidden === false);
      assert.deepEqual(actionLabels(panel), [interest, channel]);
      overlay.remove();
      await fixture.until(() => panel.hidden);
    },
    { menu: { rows: watchRows } },
  ));

void test("an inline preview keeps the watched card visible without taking its actions", () =>
  feedback("www.youtube.com", async (fixture) => {
    const card = fixture.element("#alpha");
    const anchor = fixture.element("#alpha a");
    const panel = fixture.element("#alpha .ytt-feedback");
    const host = addPreviewHost(fixture);
    const preview = fixture.document.createElement("ytd-video-preview");
    const active = "ytdVideoPreviewActive";
    fixture.signal(anchor, "pointerover");
    preview.classList.add(active);
    host.append(preview);
    await fixture.until(() => card.hasAttribute("data-ytt-preview-origin"));
    assert.equal(panel.parentElement, card);
    assert.equal(panel.hidden, true);
    assert.equal(preview.querySelector(".ytt-feedback"), null);
    preview.classList.remove(active);
    await fixture.until(() => !card.hasAttribute("data-ytt-preview-origin"));
    preview.classList.add(active);
    await fixture.settle();
    assert.equal(card.hasAttribute("data-ytt-preview-origin"), false);
    fixture.signal(card, "pointerover");
    fixture.signal(anchor, "pointerover");
    fixture.signal(preview, "pointerover");
    await fixture.until(() => card.hasAttribute("data-ytt-preview-origin"));
    assert.equal(panel.hidden, true);
    assert.equal(preview.querySelector(".ytt-feedback"), null);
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
    assert.ok(style !== undefined);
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

    const nativeActions = fixture.document.createElement(overlayTag);
    nativeActions.className =
      "ytThumbnailHoverOverlayToggleActionsViewModelHidden";
    thumbnail.append(nativeActions);
    assert.equal(
      visibility(),
      "visible",
      "the pointer is over the card details",
    );
    thumbnail.dataset["fixtureHover"] = "";
    assert.equal(
      visibility(),
      "hidden",
      "the native thumbnail overlay is gated",
    );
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
      assert.equal(
        target.dataset["selection"],
        "interest:/watch?v=fixture0001",
      );
      assert.equal(target.dataset["nativeClicks"], "1");
    },
    {
      menu: {
        rows: [
          {
            key: "interest",
            label: interest,
            icon: interestIcon,
            modelIcon: "HIDE",
          },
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
      if (typeof set !== "function" || item === null)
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
    assert.ok(
      (await action(fixture, "alpha", inlineInterest.label)).isConnected,
    );
    assert.equal(
      fixture.visible(actionSelector("alpha", inlineChannel.label)),
      false,
    );
  }));
