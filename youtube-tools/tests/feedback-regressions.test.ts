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
        const left = Number.parseFloat(panel.style.left) + 20;
        const top = Number.parseFloat(panel.style.top) + 25;
        assert.ok(left >= 30 && left + 68 <= 210, String(left));
        assert.ok(top >= 40 && top + 32 <= 90, String(top));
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
