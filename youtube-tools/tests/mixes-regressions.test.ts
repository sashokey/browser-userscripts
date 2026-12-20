import assert from "node:assert/strict";
import { test } from "node:test";
import { appTag, hosts, preferences, withFixture } from "./fixture-dom.ts";

const mix = "/watch?v=fixture0001&amp;list=RDfixture0001&amp;start_radio=1";
const playlist = "/playlist?list=PLfixture0001";

function collectionCard(href: string): string {
  return `<yt-lockup-view-model>
    <a href="${href}"><yt-collection-thumbnail-view-model></yt-collection-thumbnail-view-model></a>
    <a href="${href}">Collection title</a>
  </yt-lockup-view-model>`;
}

function desktopGrid(cards: string[]) {
  const slots = cards.map(
    (card, index) =>
      `<ytd-rich-item-renderer id="slot-${String(index)}">${card}<div class="ytt-feedback"></div></ytd-rich-item-renderer>`,
  );
  return `<ytd-app><ytd-browse page-subtype="home"><ytd-rich-grid-renderer>
    <div id="contents">${slots.join("")}</div>
  </ytd-rich-grid-renderer></ytd-browse></ytd-app>`;
}

for (const link of [mix, "/playlist?list=RDfixture0001"]) {
  void test("desktop Home removes the entire direct Mix slot for " + link, () =>
    withFixture(
      {
        host: "www.youtube.com",
        html: desktopGrid([
          collectionCard(playlist),
          collectionCard(link),
          `<yt-lockup-view-model><a href="${link}"><yt-thumbnail-view-model></yt-thumbnail-view-model></a></yt-lockup-view-model>`,
        ]),
      },
      (f) => {
        assert.equal(f.visible("#slot-1 yt-lockup-view-model"), false);
        assert.equal(
          f.visible("#slot-1"),
          false,
          "A hidden Mix must not occupy a grid cell",
        );
        assert.ok(f.visible("#slot-0"));
        assert.ok(f.visible("#slot-2"));
      },
    ),
  );
}

void test("desktop Home releases a recycled slot and restores it for a playlist", () =>
  withFixture(
    {
      host: "www.youtube.com",
      html: desktopGrid([collectionCard(playlist)]),
    },
    async (f) => {
      const link = f.element("#slot-0 a");
      assert.ok(f.visible("#slot-0"));
      link.setAttribute("href", "/watch?v=fixture0001&list=RDfixture0001");
      await f.settle();
      assert.equal(f.visible("#slot-0"), false);
      link.setAttribute("href", playlist);
      await f.settle();
      assert.ok(f.visible("#slot-0"));
      assert.ok(f.visible("#slot-0 yt-lockup-view-model"));
    },
  ));

void test("desktop Home hides a direct radio slot and keeps unrelated containers", () =>
  withFixture(
    {
      host: "www.youtube.com",
      html: desktopGrid([
        "<ytd-radio-renderer></ytd-radio-renderer>",
        `<section>${collectionCard(mix)}<span>More videos</span></section>`,
        `<div id="content">${collectionCard(mix)}</div>`,
      ]),
    },
    (f) => {
      assert.equal(f.visible("#slot-0"), false);
      assert.ok(f.visible("#slot-1 span"));
      assert.equal(f.visible("#slot-2"), false);
    },
  ));

for (const host of hosts) {
  const app = appTag(host);
  const mobile = host === "m.youtube.com";
  const richItem = mobile ? "ytm-rich-item-renderer" : "ytd-rich-item-renderer";
  const radioItem = mobile ? "ytm-radio-renderer" : "ytd-radio-renderer";

  function richCard(id: string, content: string): string {
    const body = mobile ? content : `<div id="content">${content}</div>`;
    return `<${richItem} id="${id}">${body}</${richItem}>`;
  }

  const singleVideo = `<yt-lockup-view-model>
    <a href="${mix}"><yt-thumbnail-view-model></yt-thumbnail-view-model></a>
  </yt-lockup-view-model>`;

  void test(`${host} hides entire Mix cards while preserving ordinary radio-linked videos and playlists`, () =>
    withFixture(
      {
        host,
        html: `<${app}>
          ${richCard("mix", collectionCard(mix))}
          ${richCard("playlist", collectionCard(playlist))}
          ${richCard("video", singleVideo)}
        </${app}>`,
        storage: preferences({ showWatched: true }),
      },
      (fixture) => {
        assert.equal(fixture.visible("#mix"), false);
        assert.equal(fixture.visible("#playlist"), true);
        assert.equal(fixture.visible("#video"), true);
        fixture.change("showWatched", false, true);
        assert.equal(fixture.visible("#mix"), false);
      },
    ));

  void test(`${host} filters standalone and late Mix cards across navigation and recycling`, () =>
    withFixture(
      {
        host,
        html: `<${app} id="app"><${radioItem} id="radio"></${radioItem}></${app}>`,
      },
      async (fixture) => {
        assert.equal(fixture.visible("#radio"), false);
        fixture.navigate("/results?search_query=fixture");
        fixture
          .element("#app")
          .insertAdjacentHTML(
            "beforeend",
            `<section id="results">${collectionCard(mix)}</section>`,
          );
        await fixture.settle();
        assert.equal(fixture.visible("#results yt-lockup-view-model"), false);
        fixture
          .element("#results a")
          .setAttribute("href", "/watch?v=fixture0001&list=PLfixture0001");
        await fixture.settle();
        assert.equal(fixture.visible("#results yt-lockup-view-model"), true);
      },
    ));
}
