import assert from "node:assert/strict";
import { test } from "node:test";
import { withFixture } from "./fixture-dom.ts";

const home = `<style>
    ytd-rich-grid-renderer > #contents { display: flex; flex-wrap: wrap; --ytd-rich-grid-items-per-row: 4 }
    ytd-rich-item-renderer { width: 25% }
  </style>
  <ytd-app><ytd-browse page-subtype="home"><ytd-rich-grid-renderer>
    <div id="contents">
      <ytd-rich-item-renderer>First</ytd-rich-item-renderer>
      <ytd-rich-item-renderer>Second</ytd-rich-item-renderer>
      <ytd-rich-item-renderer id="mix"><div id="content"><yt-lockup-view-model>
        <a href="/watch?v=fixture0001&amp;list=RDfixture0001"><yt-collection-thumbnail-view-model></yt-collection-thumbnail-view-model></a>
      </yt-lockup-view-model></div></ytd-rich-item-renderer>
      <ytd-rich-item-renderer>Third</ytd-rich-item-renderer>
      <ytd-rich-section-renderer><ytd-statement-banner-renderer>Banner</ytd-statement-banner-renderer></ytd-rich-section-renderer>
      <ytd-rich-item-renderer id="next">Fourth</ytd-rich-item-renderer>
      <ytd-continuation-item-renderer></ytd-continuation-item-renderer>
    </div>
  </ytd-rich-grid-renderer></ytd-browse></ytd-app>`;

void test("desktop Home packs videos across full-width sections after hiding a Mix", () =>
  withFixture({ host: "www.youtube.com", html: home }, (fixture) => {
    const style = (selector: string) =>
      fixture.window.getComputedStyle(fixture.element(selector));
    assert.equal(fixture.visible("#mix"), false);
    assert.equal(fixture.visible("#next"), true);
    assert.equal(fixture.visible("ytd-statement-banner-renderer"), true);
    const grid = style("#contents");
    assert.equal(grid.display, "grid");
    assert.match(grid.gridAutoFlow, /\bdense\b/);
    assert.equal(grid.gridTemplateColumns, "repeat(4, minmax(0px, 1fr))");
    fixture.element("#contents").style.setProperty("--ytd-rich-grid-items-per-row", "3");
    assert.equal(style("#contents").gridTemplateColumns, "repeat(3, minmax(0px, 1fr))");
    assert.equal(style("#next").width, "auto");
    assert.equal(style("ytd-rich-section-renderer").gridColumn, "1 / -1");
    assert.equal(style("ytd-continuation-item-renderer").gridColumn, "1 / -1");
  }));

void test("desktop Home packing stops when YouTube reuses the grid for a channel", () =>
  withFixture({ host: "www.youtube.com", html: home }, (fixture) => {
    const grid = fixture.element("#contents");
    const display = () => fixture.window.getComputedStyle(grid).display;
    assert.equal(display(), "grid");
    fixture.element("ytd-browse").setAttribute("page-subtype", "channels");
    fixture.navigate("/@fixture/videos");
    assert.equal(display(), "flex");
  }));
