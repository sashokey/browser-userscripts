import assert from "node:assert/strict";
import { test } from "node:test";
import {
  appTag,
  hosts,
  preferences,
  withFixture,
  type Fixture,
} from "./fixture-dom.ts";

const segment = "ytThumbnailOverlayProgressBarHostWatchedProgressBarSegment";

function card(id: string, width: number, collection = false): string {
  const progress = `<yt-thumbnail-overlay-progress-bar-view-model><div class="${segment}" style="width:${String(width)}%"></div></yt-thumbnail-overlay-progress-bar-view-model>`;
  const thumbnail = collection
    ? `<yt-collection-thumbnail-view-model>${progress}</yt-collection-thumbnail-view-model>`
    : progress;
  return `<yt-lockup-view-model id="${id}"><a href="/watch?v=fixture0001">${thumbnail}</a></yt-lockup-view-model>`;
}

function active(fixture: Fixture, id: string): boolean {
  const item = fixture.element(`#${id}`);
  return (
    item.closest("[data-ytt-filter]") !== null &&
    item.querySelector("[data-ytt-progress]") !== null
  );
}

async function browseLookups(
  fixture: Fixture,
  browse: string,
): Promise<number> {
  return fixture.evaluate(
    async ({ browse, segment }) => {
      const target = document.querySelector("#mutation-target");
      if (target === null) throw new Error("Missing mutation target");
      const methods = ["querySelector", "querySelectorAll"] as const;
      const originals = new Map<string, PropertyDescriptor>();
      let lookups = 0;
      try {
        for (const method of methods) {
          const descriptor = Object.getOwnPropertyDescriptor(
            Element.prototype,
            method,
          );
          const original: unknown = descriptor?.value;
          if (descriptor === undefined || typeof original !== "function")
            throw new Error(`Missing ${method}`);
          originals.set(method, descriptor);
          Object.defineProperty(Element.prototype, method, {
            ...descriptor,
            value: new Proxy(original, {
              apply(fn, receiver, args) {
                const selector: unknown = args[0];
                if (
                  typeof selector === "string" &&
                  (selector.includes(browse) || selector.includes(segment))
                )
                  lookups++;
                const result: unknown = Reflect.apply(fn, receiver, args);
                return result;
              },
            }),
          });
        }
        target.append(document.createElement("section"));
        await new Promise<void>((resolve) => {
          setTimeout(resolve, 0);
        });
        return lookups;
      } finally {
        for (const [method, descriptor] of originals)
          Object.defineProperty(Element.prototype, method, descriptor);
      }
    },
    { browse, segment },
  );
}

for (const host of hosts) {
  const app = appTag(host);
  const prefix = host === "m.youtube.com" ? "ytm" : "ytd";
  const browse = `${prefix}-browse`;
  const html = `<${app}><div id="mutation-target"></div><${browse} id="feed" page-subtype="home">
    ${card("partial", 23)}${card("complete", 100)}${card("new", 0)}${card("mix", 100, true)}
    <${prefix}-playlist-panel-renderer>${card("playlist", 23)}</${prefix}-playlist-panel-renderer>
  </${browse}></${app}>`;

  void test(`${host} applies watched filtering only to feed items showing progress`, () =>
    withFixture({ host, html }, (fixture) => {
      assert.equal(active(fixture, "partial"), true);
      assert.equal(active(fixture, "complete"), true);
      assert.equal(active(fixture, "new"), false);
      assert.equal(fixture.visible("#partial"), false);
      assert.equal(fixture.visible("#complete"), false);
      assert.equal(fixture.visible("#new"), true);
      assert.equal(fixture.visible("#mix"), true);
      assert.equal(fixture.visible("#playlist"), true);
      fixture.change("showWatched", true, true);
      assert.equal(active(fixture, "partial"), false);
      fixture.change("showWatched", false, true);
      assert.equal(active(fixture, "partial"), true);
      fixture.element("#feed").setAttribute("page-subtype", "channels");
      fixture.navigate("/@fixture/videos");
      assert.equal(active(fixture, "partial"), true);
      fixture.navigate("/feed/history");
      assert.equal(active(fixture, "complete"), false);
    }));

  for (const path of [
    "/feed/history",
    "/results?search_query=fixture",
    "/watch?v=fixture0001",
  ]) {
    void test(`${host} stays idle on ${path} and attaches to a late Home feed`, () =>
      withFixture({ host, html, path }, async (fixture) => {
        const feed = fixture.element("#feed");
        feed.remove();
        assert.equal(await browseLookups(fixture, browse), 0);
        fixture.navigate("/");
        fixture.element(app).append(feed);
        await fixture.settle();
        assert.equal(active(fixture, "partial"), true);
        fixture.navigate(path);
        assert.equal(active(fixture, "partial"), false);
        assert.equal(await browseLookups(fixture, browse), 0);
      }));
  }

  void test(`${host} keeps the remote watched preference across fixture reloads`, async () => {
    const storage = preferences();
    await withFixture({ host, html, storage }, async (fixture) => {
      fixture.change("showWatched", true, true);
      assert.equal(active(fixture, "partial"), false);
      assert.equal(await browseLookups(fixture, browse), 0);
    });
    await withFixture({ host, html, storage }, async (fixture) => {
      assert.equal(active(fixture, "partial"), false);
      assert.equal(await browseLookups(fixture, browse), 0);
      fixture.change("showWatched", false, true);
      assert.equal(active(fixture, "partial"), true);
    });
  });

  void test(`${host} reclassifies recycled and newly marked progress`, () =>
    withFixture({ host, html }, async (fixture) => {
      const partial = fixture.element(`#partial .${segment}`);
      partial.className = "";
      await fixture.settle();
      assert.equal(active(fixture, "partial"), false);
      partial.className = segment;
      fixture.element(`#new .${segment}`).style.width = "23%";
      await fixture.settle();
      assert.equal(active(fixture, "partial"), true);
      assert.equal(active(fixture, "new"), true);
      fixture.change("showWatched", true, true);
      partial.className = "";
      fixture.change("showWatched", false, true);
      assert.equal(active(fixture, "partial"), false);
      assert.equal(active(fixture, "new"), true);
    }));
}

for (const [host, markup, selector] of [
  [
    "www.youtube.com",
    '<ytd-thumbnail-overlay-resume-playback-renderer><div id="progress" style="width:23%"></div></ytd-thumbnail-overlay-resume-playback-renderer>',
    "#progress",
  ],
  [
    "m.youtube.com",
    '<ytw-thumbnail-overlay-resume-playback-renderer><div class="ytwThumbnailOverlayResumePlaybackRendererThumbnailOverlayResumePlaybackProgress" style="width:23%"></div></ytw-thumbnail-overlay-resume-playback-renderer>',
    ".ytwThumbnailOverlayResumePlaybackRendererThumbnailOverlayResumePlaybackProgress",
  ],
] as const) {
  void test(`${host} refreshes a recycled legacy progress marker`, () => {
    const app = appTag(host);
    const browse = host === "m.youtube.com" ? "ytm-browse" : "ytd-browse";
    const html = `<${app}><${browse} page-subtype="home"><yt-lockup-view-model id="legacy">${markup}</yt-lockup-view-model></${browse}></${app}>`;
    return withFixture({ host, html }, async (fixture) => {
      assert.equal(active(fixture, "legacy"), true);
      const marker = fixture.element(selector);
      marker.style.width = "0%";
      await fixture.settle();
      assert.equal(active(fixture, "legacy"), false);
      marker.style.width = "43%";
      await fixture.settle();
      assert.equal(active(fixture, "legacy"), true);
    });
  });
}
