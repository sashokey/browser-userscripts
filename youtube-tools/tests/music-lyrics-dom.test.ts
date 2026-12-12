import assert from "node:assert/strict";
import { test } from "node:test";
import { preferences, withFixture, type Fixture } from "./fixture-dom.ts";

const panel = "ytmusic-tab-renderer";
const lines = ".youtube-tools-lyrics-viewport button";
const fillButton = '[aria-label="Lyric word fill"]';
const html = `<ytmusic-app>
  <ytmusic-player-bar><div class="right-controls">
    <tp-yt-paper-slider id="volume-slider"></tp-yt-paper-slider>
    <div class="right-controls-buttons"><yt-icon-button class="volume"></yt-icon-button></div>
  </div></ytmusic-player-bar>
  <ytmusic-player-page player-page-open>
    <div id="movie_player"><video class="html5-main-video" muted></video></div>
    <ytmusic-tab-renderer id="tab-renderer"><ytmusic-description-shelf-renderer is-track-lyrics-page>
      <div class="description">Example line<br>Another line</div>
      <div class="footer">Source: Fictional artist</div>
    </ytmusic-description-shelf-renderer></ytmusic-tab-renderer>
  </ytmusic-player-page>
</ytmusic-app>`;

const browseEndpoint = {
  browseId: "MPLYfixture0001",
  browseEndpointContextSupportedConfigs: {
    browseEndpointContextMusicConfig: {
      pageType: "MUSIC_PAGE_TYPE_TRACK_LYRICS",
    },
  },
};
const watchResult = {
  contents: {
    singleColumnMusicWatchNextResultsRenderer: {
      tabbedRenderer: {
        watchNextTabbedResultsRenderer: {
          tabs: [{ tabRenderer: { endpoint: { browseEndpoint } } }],
        },
      },
    },
  },
};
const timedLyricsData = ["First line", "Second line"].map(
  (lyricLine, index) => ({
    lyricLine,
    cueRange: {
      startTimeMilliseconds: index * 1000,
      endTimeMilliseconds: (index + 1) * 1000,
    },
  }),
);
const timedLyrics = {
  contents: {
    elementRenderer: {
      newElement: {
        type: {
          componentType: {
            model: { timedLyricsModel: { lyricsData: { timedLyricsData } } },
          },
        },
      },
    },
  },
};

function prepare(fixture: Fixture): void {
  Reflect.set(fixture.window, "ytcfg", { get: () => "1.0.0" });
  Object.assign(fixture.element(panel), {
    data: { endpoint: { browseEndpoint } },
  });
  Object.defineProperty(fixture.element("video"), "duration", { value: 20 });
}

void test("Music remembers lyric word fill after reload and shares it between tabs", async () => {
  const storage = preferences({ audioOnly: true });
  const options = { host: "music.youtube.com", html, storage } as const;
  await withFixture(options, (fixture) => {
    const toggle = fixture.element(fillButton);
    assert.equal(toggle.getAttribute("aria-pressed"), "false");
    assert.equal(storage.values.has("lyricsWordFill"), false);
    toggle.click();
    assert.equal(toggle.getAttribute("aria-pressed"), "true");
  });
  await withFixture(options, async (reloaded) => {
    const toggle = reloaded.element(fillButton);
    assert.equal(toggle.getAttribute("aria-pressed"), "true");
    await withFixture(options, (other) => {
      const second = other.element(fillButton);
      assert.equal(second.getAttribute("aria-pressed"), "true");
      second.click();
      assert.equal(toggle.getAttribute("aria-pressed"), "false");
      toggle.click();
      assert.equal(second.getAttribute("aria-pressed"), "true");
      second.click();
    });
  });
  await withFixture(options, (fixture) => {
    assert.equal(fixture.element(fillButton).getAttribute("aria-pressed"), "false");
    assert.equal(storage.values.get("lyricsWordFill"), false);
    assert.equal(storage.values.get("audioOnly"), true);
  });
});

void test("Music ignores malformed lyric word fill and restores the default on removal", () => {
  const storage = preferences({ lyricsWordFill: "true" });
  return withFixture({ host: "music.youtube.com", html, storage }, (fixture) => {
    const toggle = fixture.element(fillButton);
    assert.equal(toggle.getAttribute("aria-pressed"), "false");
    assert.equal(storage.values.get("lyricsWordFill"), "true");
    fixture.change("lyricsWordFill", true, true);
    assert.equal(toggle.getAttribute("aria-pressed"), "true");
    fixture.change("lyricsWordFill", undefined, true);
    assert.equal(toggle.getAttribute("aria-pressed"), "false");
  });
});

for (const synced of [false, true]) {
  void test(`Music renders ${synced ? "synced" : "plain"} lyrics through its actual userscript`, async () => {
    const calls: string[] = [];
    const mockFetch: typeof fetch = (input, init) => {
      assert.ok(typeof input === "string");
      const path = new URL(input, "https://music.youtube.com").pathname;
      calls.push(path);
      assert.equal(init?.credentials, "omit");
      assert.equal(init?.redirect, "error");
      if (path === "/youtubei/v1/next")
        return Promise.resolve(Response.json(watchResult));
      if (path === "/youtubei/v1/browse")
        return Promise.resolve(Response.json(synced ? timedLyrics : {}));
      throw new Error(`Unexpected fixture request ${path}`);
    };
    await withFixture(
      {
        host: "music.youtube.com",
        html,
        path: "/watch?v=fixture0001",
        prepare,
        fetch: mockFetch,
      },
      async (fixture) => {
        if (synced) {
          await fixture.until(
            () => fixture.document.querySelectorAll(lines).length === 2,
          );
          const [first, second] = fixture.document.querySelectorAll<HTMLButtonElement>(lines);
          assert.ok(first && second);
          assert.equal(first?.getAttribute("aria-current"), "true");
          const toggle = fixture.element(fillButton);
          const volume = fixture.element(".volume");
          assert.equal(
            volume.parentElement?.previousElementSibling,
            fixture.element("#volume-slider"),
          );
          assert.equal(volume.previousElementSibling, null);
          assert.equal(volume.nextElementSibling, toggle);
          assert.equal(toggle.getAttribute("aria-pressed"), "false");
          const video = fixture.document.querySelector("video");
          assert.ok(video);
          const progress = "--youtube-tools-lyrics-progress";
          video.currentTime = 0.6;
          fixture.signal(video, "timeupdate");
          assert.equal(first.style.getPropertyValue(progress), "");
          video.currentTime = 1.25;
          fixture.signal(video, "timeupdate");
          assert.equal(first?.hasAttribute("aria-current"), false);
          assert.equal(second.getAttribute("aria-current"), "true");
          assert.equal(second.style.getPropertyValue(progress), "");
          toggle.click();
          assert.equal(toggle.getAttribute("aria-pressed"), "true");
          assert.equal(second.style.getPropertyValue(progress), "25%");
          toggle.click();
          assert.equal(toggle.getAttribute("aria-pressed"), "false");
          assert.equal(second.style.getPropertyValue(progress), "");
          fixture.change("lyricsWordFill", true, true);
          assert.equal(second.style.getPropertyValue(progress), "25%");
          fixture.change("lyricsWordFill", false, true);
          assert.equal(second.style.getPropertyValue(progress), "");
        } else {
          await fixture.until(() =>
            fixture
              .element(panel)
              .hasAttribute("data-youtube-tools-plain-lyrics"),
          );
          assert.equal(fixture.document.querySelectorAll(lines).length, 0);
          assert.match(
            fixture.element(".description").textContent,
            /Example line/,
          );
        }
        assert.deepEqual(calls, ["/youtubei/v1/next", "/youtubei/v1/browse"]);
      },
    );
  });
}
