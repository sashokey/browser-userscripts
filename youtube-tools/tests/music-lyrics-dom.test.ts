import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import { preferences, withFixture, type Fixture } from "./fixture-dom.ts";

const panel = "ytmusic-tab-renderer";
const lines = ".youtube-tools-lyrics-viewport button";
const html = `<ytmusic-app>
  <ytmusic-player-bar><div class="right-controls">
    <tp-yt-paper-slider id="volume-slider"></tp-yt-paper-slider>
    <div class="right-controls-buttons">
      <yt-icon-button class="volume"></yt-icon-button>
      <yt-icon-button class="repeat"></yt-icon-button>
      <yt-icon-button class="shuffle"></yt-icon-button>
    </div>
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

void test("Music leaves the native player controls intact after a rerender", async () => {
  await withFixture(
    { host: "music.youtube.com", html, language: "ru" },
    async (fixture) => {
      const controls = fixture.element(".right-controls-buttons");
      const nativeOrder = ["volume", "repeat", "shuffle"];
      const order = () =>
        [...controls.children].map((button) => button.className);
      assert.deepEqual(order(), nativeOrder);
      controls.replaceChildren(...controls.children);
      await fixture.settle();
      assert.deepEqual(order(), nativeOrder);
    },
  );
});

void test("Music ignores the retired preference without subscribing or changing stored values", () => {
  const storage = preferences({ lyricsWordFill: true, audioOnly: true });
  return withFixture({ host: "music.youtube.com", html, storage }, () => {
    assert.equal(storage.listeners.size, 0);
    assert.equal(storage.values.get("lyricsWordFill"), true);
    assert.equal(storage.values.get("audioOnly"), true);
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
      assert.equal(init.redirect, "error");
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
        storage: preferences({ lyricsWordFill: true }),
      },
      async (fixture) => {
        if (synced) {
          await fixture.until(
            () => fixture.document.querySelectorAll(lines).length === 2,
          );
          const [first, second] =
            fixture.document.querySelectorAll<HTMLButtonElement>(lines);
          assert.ok(first !== undefined && second !== undefined);
          assert.equal(first.getAttribute("aria-current"), "true");
          assert.equal(first.textContent, "First line");
          assert.equal(second.textContent, "Second line");
          const video = fixture.document.querySelector("video");
          assert.ok(video !== null);
          const progress = "--youtube-tools-lyrics-progress";
          video.currentTime = 0.6;
          fixture.signal(video, "timeupdate");
          assert.equal(first.style.getPropertyValue(progress), "");
          video.currentTime = 1.25;
          fixture.signal(video, "timeupdate");
          assert.equal(first.hasAttribute("aria-current"), false);
          assert.equal(second.getAttribute("aria-current"), "true");
          assert.equal(second.style.getPropertyValue(progress), "");
          fixture.change("lyricsWordFill", false, true);
          fixture.change("lyricsWordFill", true, true);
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

const message = "ytmusic-message-renderer";
const notice =
  "<ytmusic-message-renderer><div>Lyrics unavailable</div><div>Try again later</div></ytmusic-message-renderer>";
const nativeSection =
  '<ytmusic-section-list-renderer><div id="contents">' +
  notice +
  "</div></ytmusic-section-list-renderer>";
const nativePanel = "ytmusic-tab-renderer#tab-renderer";
const messageInLyrics = nativePanel + " " + message;
const viewport = ".youtube-tools-lyrics-viewport";
const placeholderPage = html
  .replace(
    /<ytmusic-description-shelf-renderer[\s\S]*?<\/ytmusic-description-shelf-renderer>/,
    nativeSection,
  )
  .replace(
    "</ytmusic-player-page>",
    '<ytmusic-tab-renderer id="related">' +
      notice +
      "</ytmusic-tab-renderer></ytmusic-player-page>",
  );

function lyricsPage(fetch: typeof globalThis.fetch, markup = placeholderPage) {
  return {
    host: "music.youtube.com",
    html: markup,
    path: "/watch?v=fixture0001",
    prepare,
    fetch,
  } as const;
}

function lyricsResponses(browse: () => Promise<Response>): typeof fetch {
  return (input) => {
    assert.ok(typeof input === "string");
    if (input.startsWith("/youtubei/v1/next?"))
      return Promise.resolve(Response.json(watchResult));
    assert.ok(input.startsWith("/youtubei/v1/browse?"));
    return browse();
  };
}

const syncedPage = lyricsPage(
  lyricsResponses(() => Promise.resolve(Response.json(timedLyrics))),
);

async function expectSynced(fixture: Fixture): Promise<void> {
  await fixture.until(
    () => fixture.document.querySelectorAll(lines).length === 2,
  );
  assert.equal(fixture.document.querySelectorAll(viewport).length, 1);
  assert.ok(fixture.visible(lines));
}

void test("Music hides the native unavailable message while synchronized lines are shown", () =>
  withFixture(syncedPage, async (fixture) => {
    await expectSynced(fixture);
    const original = fixture.element(messageInLyrics);
    assert.equal(
      fixture.visible(messageInLyrics),
      false,
      "Synced lyrics hide the native message",
    );
    assert.ok(fixture.visible("#related " + message));
    const video = fixture.document.querySelector("video");
    assert.ok(video !== null);
    video.currentTime = 1.25;
    fixture.signal(video, "timeupdate");
    assert.equal(
      fixture.element(lines + "[aria-current=true]").textContent,
      "Second line",
    );
    assert.equal(fixture.visible(messageInLyrics), false);
    fixture.element("ytmusic-player-page").removeAttribute("player-page-open");
    await fixture.settle();
    assert.equal(fixture.document.querySelector(viewport), null);
    assert.equal(fixture.element(messageInLyrics), original);
    assert.ok(fixture.visible(messageInLyrics));
  }));

void test("Music hides a late native message across replacements without losing scroll or attribution", () =>
  withFixture({ ...syncedPage, html }, async (fixture) => {
    await expectSynced(fixture);
    const content = fixture.element(viewport);
    content.scrollTop = 41;
    const target = fixture.element(nativePanel);
    for (const text of ["Текста этой песни пока нет", "Lyrics unavailable"]) {
      target.querySelector(message)?.remove();
      const native = fixture.document.createElement(message);
      native.textContent = text;
      target.prepend(native);
      await fixture.settle();
      assert.equal(
        fixture.visible(messageInLyrics),
        false,
        "Late placeholder stays hidden",
      );
      assert.equal(fixture.element(viewport), content);
      assert.equal(content.scrollTop, 41);
      assert.equal(
        fixture.element(".youtube-tools-lyrics-source").textContent,
        "Source: Fictional artist",
      );
    }
  }));

void test("Music restores the message when the same panel is reused for a track without timings", async () => {
  let result: unknown = timedLyrics;
  await withFixture(
    lyricsPage(lyricsResponses(() => Promise.resolve(Response.json(result)))),
    async (fixture) => {
      await expectSynced(fixture);
      const native = fixture.element(messageInLyrics);
      assert.equal(
        fixture.visible(messageInLyrics),
        false,
        "Only the synchronized track suppresses the message",
      );
      result = {};
      fixture.navigate("/watch?v=fixture0002");
      await fixture.until(() =>
        fixture
          .element(nativePanel)
          .hasAttribute("data-youtube-tools-plain-lyrics"),
      );
      assert.equal(fixture.document.querySelector(viewport), null);
      assert.equal(fixture.element(messageInLyrics), native);
      assert.ok(fixture.visible(messageInLyrics));
      fixture.navigate("/watch?v=fixture0001");
      await expectSynced(fixture);
      assert.equal(fixture.visible(messageInLyrics), false);
    },
  );
});

void test("Music keeps the message until timings arrive and restores it when leaving the lyrics tab", async () => {
  let release: ((value: Response) => void) | undefined;
  const waiting = new Promise<Response>((resolve) => {
    release = resolve;
  });
  await withFixture(
    lyricsPage(lyricsResponses(() => waiting)),
    async (fixture) => {
      const target = fixture.element(nativePanel);
      assert.ok(target.hasAttribute("data-youtube-tools-lyrics-pending"));
      assert.ok(fixture.visible(messageInLyrics));
      assert.ok(release !== undefined);
      release(Response.json(timedLyrics));
      await expectSynced(fixture);
      assert.equal(
        fixture.visible(messageInLyrics),
        false,
        "A completed lookup replaces the pending message",
      );
      Object.assign(target, { data: { content: { musicQueueRenderer: {} } } });
      fixture.signal(fixture.document, "yt-navigate-finish");
      await fixture.settle();
      assert.ok(fixture.visible(messageInLyrics));
      assert.equal(fixture.document.querySelector(viewport), null);
    },
  );
});

for (const [failure, reply] of [
  ["missing timings", () => Promise.resolve(Response.json({}))],
  ["malformed response", () => Promise.resolve(new Response("{"))],
  ["HTTP failure", () => Promise.resolve(new Response(null, { status: 503 }))],
  ["offline", () => Promise.reject(new TypeError("offline"))],
] as const) {
  void test("Music leaves the native message available after " + failure, () =>
    withFixture(lyricsPage(lyricsResponses(reply)), async (fixture) => {
      await fixture.until(() =>
        fixture
          .element(nativePanel)
          .hasAttribute("data-youtube-tools-plain-lyrics"),
      );
      assert.equal(fixture.document.querySelector(viewport), null);
      assert.ok(fixture.visible(messageInLyrics));
    }),
  );
}

function unavailableResponse(browseId = browseEndpoint.browseId) {
  const result = structuredClone(watchResult);
  const tab =
    result.contents.singleColumnMusicWatchNextResultsRenderer.tabbedRenderer
      .watchNextTabbedResultsRenderer.tabs[0];
  assert.ok(tab !== undefined);
  tab.tabRenderer.endpoint.browseEndpoint.browseId = browseId;
  Object.assign(tab.tabRenderer, { unselectable: true });
  return Promise.resolve(Response.json(result));
}

const unavailableResult = () => unavailableResponse();

void test("Music styles native lyrics when the timing service reports them unavailable", () =>
  withFixture(lyricsPage(unavailableResult, html), async (fixture) => {
    await fixture.settle();
    assert.ok(fixture.visible(".description"));
    assert.equal(
      fixture.window.getComputedStyle(fixture.element(".description"))
        .fontWeight,
      "700",
      "Native words retain their reading style",
    );
    assert.ok(
      fixture
        .element(nativePanel)
        .hasAttribute("data-youtube-tools-plain-lyrics"),
    );
    assert.equal(fixture.document.querySelector(viewport), null);
  }));

function addTabControls(fixture: Fixture): void {
  const page = fixture.element("ytmusic-player-page");
  const strip = fixture.document.createElement("div");
  strip.id = "side-panel";
  strip.innerHTML =
    '<tp-yt-paper-tabs><tp-yt-paper-tab role="tab" aria-selected="false">Queue</tp-yt-paper-tab><tp-yt-paper-tab role="tab" aria-selected="true">Lyrics</tp-yt-paper-tab></tp-yt-paper-tabs>';
  page.prepend(strip);
  Object.assign(page, {
    tabs: [
      { tabRenderer: { content: { musicQueueRenderer: {} } } },
      { tabRenderer: { endpoint: { browseEndpoint } } },
    ],
  });
  const queue = fixture.element("tp-yt-paper-tab");
  queue.addEventListener("click", () => {
    queue.setAttribute("aria-selected", "true");
    fixture
      .element("tp-yt-paper-tab:last-child")
      .setAttribute("aria-selected", "false");
  });
}

function unavailableWithTabs(markup: string) {
  return {
    ...lyricsPage(unavailableResult, markup),
    prepare(fixture: Fixture) {
      prepare(fixture);
      addTabControls(fixture);
    },
  };
}

function lyricsSelected(fixture: Fixture) {
  return (
    fixture
      .element("tp-yt-paper-tab:last-child")
      .getAttribute("aria-selected") === "true"
  );
}

const nativeWords =
  '<ytmusic-description-shelf-renderer is-track-lyrics-page><div class="description">Native words</div></ytmusic-description-shelf-renderer>';

for (const variant of [
  "text",
  "empty",
  "hidden",
  "invisible",
  "message",
] as const) {
  void test(
    "Music chooses the correct tab for unavailable timings and " + variant,
    async () => {
      const options = unavailableWithTabs(
        variant === "message" ? placeholderPage : html,
      );
      await withFixture(
        {
          ...options,
          prepare(fixture) {
            options.prepare(fixture);
            if (variant === "empty")
              fixture.element(".description").textContent = "   ";
            if (variant === "hidden")
              fixture.element(".description").hidden = true;
            if (variant === "invisible")
              fixture.element(".description").style.visibility = "hidden";
          },
        },
        async (fixture) => {
          await fixture.settle();
          assert.equal(
            lyricsSelected(fixture),
            variant === "text",
            "Only existing native words keep the lyrics tab selected",
          );
          assert.equal(
            fixture
              .element(nativePanel)
              .hasAttribute("data-youtube-tools-plain-lyrics"),
            variant === "text",
          );
          assert.equal(fixture.document.querySelector(viewport), null);
        },
      );
    },
  );
}

void test("Music ignores late timings from a previous track with a reused message panel", async () => {
  let finish: ((response: Response) => void) | undefined;
  const old = new Promise<Response>((resolve) => {
    finish = resolve;
  });
  let first = true;
  const fetch = lyricsResponses(() =>
    first ? old : Promise.resolve(Response.json({})),
  );
  await withFixture(lyricsPage(fetch), async (fixture) => {
    first = false;
    fixture.navigate("/watch?v=fixture0002");
    await fixture.until(() =>
      fixture
        .element(nativePanel)
        .hasAttribute("data-youtube-tools-plain-lyrics"),
    );
    assert.ok(finish !== undefined);
    finish(Response.json(timedLyrics));
    await fixture.settle();
    assert.equal(fixture.document.querySelector(viewport), null);
    assert.ok(fixture.visible(messageInLyrics));
  });
});

void test("Music confines a redrawn native section to its own tab while lyrics are active", () =>
  withFixture(syncedPage, async (fixture) => {
    await expectSynced(fixture);
    const section = fixture.element(
      nativePanel + " > ytmusic-section-list-renderer",
    );
    const fallback = fixture.document.createElement("div");
    fallback.setAttribute("role", "status");
    fallback.textContent = "No words for this track";
    section.replaceChildren(fallback);
    await fixture.settle();
    assert.equal(
      fixture.visible(nativePanel + " [role=status]"),
      false,
      "Native section must not overlap synchronized lines",
    );
    assert.ok(fixture.visible("#related " + message));
    assert.ok(fixture.visible(lines));
    fixture.element("ytmusic-player-page").removeAttribute("player-page-open");
    await fixture.settle();
    assert.ok(fixture.visible(nativePanel + " [role=status]"));
  }));

void test("Music recognizes late native words and stops following a cleared shelf", () =>
  withFixture(lyricsPage(unavailableResult), async (fixture) => {
    assert.ok(fixture.visible(messageInLyrics));
    const section = fixture.element(
      nativePanel + " ytmusic-section-list-renderer",
    );
    const target = fixture.element(nativePanel);
    section.innerHTML = nativeWords;
    await fixture.settle();
    assert.ok(target.hasAttribute("data-youtube-tools-plain-lyrics"));
    assert.ok(fixture.visible(".description"));
    section.innerHTML = notice;
    await fixture.settle();
    assert.equal(target.hasAttribute("data-youtube-tools-plain-lyrics"), false);
    assert.ok(fixture.visible(messageInLyrics));
  }));

void test("Music reapplies a single synchronized view after the native tab is replaced", () =>
  withFixture(syncedPage, async (fixture) => {
    await expectSynced(fixture);
    const prior = fixture.element(nativePanel);
    const next = fixture.document.createElement("ytmusic-tab-renderer");
    next.id = "tab-renderer";
    next.innerHTML = nativeSection;
    Object.assign(next, { data: { endpoint: { browseEndpoint } } });
    prior.replaceWith(next);
    await fixture.settle();
    await expectSynced(fixture);
    assert.equal(prior.querySelector(viewport), null);
    assert.equal(fixture.visible(messageInLyrics), false);
    assert.ok(fixture.visible("#related " + message));
  }));

void test("Music rejects old words when a reused panel still belongs to another track", async () => {
  let track = 1;
  const fetch: typeof globalThis.fetch = () =>
    unavailableResponse("MPLYfixture000" + String(track));
  await withFixture(
    { ...unavailableWithTabs(html), fetch },
    async (fixture) => {
      const target = fixture.element(nativePanel);
      assert.ok(target.hasAttribute("data-youtube-tools-plain-lyrics"));
      track = 2;
      fixture.navigate("/watch?v=fixture0002");
      await fixture.settle();
      assert.equal(
        target.hasAttribute("data-youtube-tools-plain-lyrics"),
        false,
        "Previous endpoint must not supply native words",
      );
      assert.equal(lyricsSelected(fixture), false);
    },
  );
});

void test("Music stops following a native description cleared in place", () =>
  withFixture(
    unavailableWithTabs(html.replace("<br>Another line", "")),
    async (fixture) => {
      const target = fixture.element(nativePanel);
      const text = fixture.element(".description").firstChild;
      assert.ok(text instanceof fixture.window.Text);
      assert.ok(target.hasAttribute("data-youtube-tools-plain-lyrics"));
      text.data = "   ";
      await fixture.settle();
      assert.equal(
        target.hasAttribute("data-youtube-tools-plain-lyrics"),
        false,
        "Cleared native words must stop scrolling",
      );
      assert.equal(lyricsSelected(fixture), false);
    },
  ));

for (const outcome of ["text", "message", "disabled"] as const) {
  void test(
    "Music waits for the selected native lyrics panel before handling late " +
      outcome,
    () =>
      withFixture(
        unavailableWithTabs(placeholderPage.replace(notice, "")),
        async (fixture) => {
          const target = fixture.element(nativePanel);
          assert.ok(
            lyricsSelected(fixture),
            "The matching panel is still loading",
          );
          assert.equal(
            target.hasAttribute("data-youtube-tools-plain-lyrics"),
            false,
          );
          if (outcome === "disabled")
            fixture
              .element("tp-yt-paper-tab:last-child")
              .setAttribute("aria-disabled", "true");
          else
            fixture.element(nativePanel + " #contents").innerHTML =
              outcome === "text" ? nativeWords : notice;
          await fixture.settle();
          assert.equal(lyricsSelected(fixture), outcome === "text");
          assert.equal(
            target.hasAttribute("data-youtube-tools-plain-lyrics"),
            outcome === "text",
          );
        },
      ),
  );
}

void test("Music leaves a matching native panel if it never finishes loading", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const options = unavailableWithTabs(placeholderPage.replace(notice, ""));
  await withFixture(
    {
      ...options,
      prepare(fixture) {
        options.prepare(fixture);
        fixture.frameClock = context.mock.timers;
      },
    },
    async (fixture) => {
      await nextTurn();
      assert.ok(lyricsSelected(fixture), "The matching panel is still loading");
      const contents = fixture.element(nativePanel + " #contents");
      contents.innerHTML = nativeWords;
      await fixture.settle();
      assert.ok(
        fixture
          .element(nativePanel)
          .hasAttribute("data-youtube-tools-plain-lyrics"),
      );
      context.mock.timers.tick(8000);
      contents.replaceChildren();
      await nextTurn();
      assert.ok(
        lyricsSelected(fixture),
        "A new render gets its own loading interval",
      );
      context.mock.timers.tick(7999);
      assert.ok(lyricsSelected(fixture));
      context.mock.timers.tick(1);
      await fixture.settle();
      assert.equal(
        lyricsSelected(fixture),
        false,
        "A stalled panel must not trap the listener",
      );
    },
  );
});

void test("Music releases a native description hidden in place", () =>
  withFixture(unavailableWithTabs(html), async (fixture) => {
    const target = fixture.element(nativePanel);
    assert.ok(target.hasAttribute("data-youtube-tools-plain-lyrics"));
    fixture.element(".description").style.visibility = "hidden";
    await fixture.settle();
    assert.equal(
      target.hasAttribute("data-youtube-tools-plain-lyrics"),
      false,
      "Invisible words must stop scrolling",
    );
    assert.equal(lyricsSelected(fixture), false);
  }));
