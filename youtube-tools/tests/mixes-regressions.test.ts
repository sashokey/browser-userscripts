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
