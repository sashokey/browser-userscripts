import assert from "node:assert/strict";
import { test } from "node:test";
import { preferences, withFixture, type Fixture } from "./fixture-dom.ts";

const cast = "<ytmusic-cast-button></ytmusic-cast-button>";
const header = `<ytmusic-nav-bar><div id="right-content">${cast}</div></ytmusic-nav-bar>`;
const control = "ytmusic-nav-bar #right-content select";
const current = new Date().getFullYear();

function deferredResponse() {
  let send: ((value: Response) => void) | undefined;
  const promise = new Promise<Response>((resolve) => {
    send = resolve;
  });
  assert.ok(send !== undefined);
  return { promise, resolve: send };
}

const row = "ytmusic-responsive-list-item-renderer";
const audio = "MUSIC_VIDEO_TYPE_ATV";
const video = "MUSIC_VIDEO_TYPE_OMV";
function song(videoId: string, musicVideoType = audio) {
  return {
    videoId,
    navigationEndpoint: {
      watchEndpoint: {
        videoId,
        watchEndpointMusicSupportedConfigs: {
          watchEndpointMusicConfig: { musicVideoType },
        },
      },
    },
  };
}
function setYear(fixture: Fixture, year: number) {
  const select = fixture.element(control);
  assert.ok(select instanceof fixture.window.HTMLSelectElement);
  select.value = String(year);
  fixture.signal(select, "change");
}
function release(year: number) {
  return Response.json({
    contents: {
      twoColumnBrowseResultsRenderer: {
        tabs: [
          {
            tabRenderer: {
              content: {
                sectionListRenderer: {
                  contents: [
                    {
                      musicResponsiveHeaderRenderer: {
                        subtitle: {
                          runs: [
                            { text: "Album" },
                            { text: " • " },
                            { text: String(year) },
                          ],
                        },
                      },
                    },
                  ],
                },
              },
            },
          },
        ],
      },
    },
  });
}
function musicRow(key: string, album: string) {
  return `<${row} id="${key}"><a href="browse/${album}">Release</a></${row}>`;
}
const older = "older000001";
const newer = "newer000001";
const clip = "video000001";
const app = `<ytmusic-app>${header}${musicRow("old", "MPREold")}${musicRow("new", "MPREnew")}${musicRow("clip", "MPREold")}</ytmusic-app>`;
function populate(fixture: Fixture) {
  Reflect.set(fixture.window, "ytcfg", { get: () => "1.0.0" });
  Object.assign(fixture.element("#old"), { data: song(older) });
  Object.assign(fixture.element("#new"), { data: song(newer) });
  Object.assign(fixture.element("#clip"), { data: song(clip, video) });
}

void test("Music shows songs up to the chosen year, skips newer tracks and never unmasks clips", () => {
  const calls: string[] = [];
  const selections: string[] = [];
  const loads: string[] = [];
  const playerApi = {
    loadVideoByPlayerVars: ({ video_id }: { video_id: string }) =>
      loads.push(video_id),
  };
  const items = [song(newer), song(clip, video), song(older)].map(
    (playlistPanelVideoRenderer) => ({ playlistPanelVideoRenderer }),
  );
  return withFixture(
    {
      host: "music.youtube.com",
      html: app,
      fetch: (url, init) => {
        assert.ok(typeof url === "string" && typeof init?.body === "string");
        const body = init.body;
        calls.push(url);
        return Promise.resolve(
          release(body.includes("MPREold") ? current - 2 : current - 1),
        );
      },
      prepare(fixture) {
        populate(fixture);
        Object.assign(fixture.element("ytmusic-app"), {
          queue: {
            playerApi,
            getItems: () => items,
            getCurrentItemIndex: () => 0,
            selectQueueItem: (entry: (typeof items)[number]) =>
              selections.push(entry.playlistPanelVideoRenderer.videoId),
          },
        });
      },
    },
    async (fixture) => {
      assert.equal(calls.length, 0);
      assert.equal(fixture.visible("#new"), true);
      assert.equal(fixture.visible("#clip"), false);
      setYear(fixture, current - 2);
      assert.equal(fixture.visible("#old"), false);
      await fixture.until(() => fixture.visible("#old"));
      assert.equal(fixture.visible("#new"), false);
      assert.equal(fixture.visible("#clip"), false);
      playerApi.loadVideoByPlayerVars({ video_id: newer });
      await fixture.settle();
      assert.deepEqual(loads, []);
      assert.deepEqual(selections, [older]);
      setYear(fixture, current - 1);
      assert.equal(fixture.visible("#new"), true);
      playerApi.loadVideoByPlayerVars({ video_id: newer });
      assert.deepEqual(loads, [newer]);
      setYear(fixture, current);
      assert.equal(fixture.visible("#clip"), false);
      assert.equal(calls.length, 2);
    },
  );
});

void test("Music shares album lookups, retries transient errors and ignores stale releases on recycled rows", async () => {
  const { promise: slow, resolve } = deferredResponse();
  let requests = 0;
  await withFixture(
    {
      host: "music.youtube.com",
      html: app,
      prepare: populate,
      fetch: async (url, init) => {
        assert.ok(typeof url === "string" && typeof init?.body === "string");
        if (init.body.includes("MPREnew")) return slow;
        requests++;
        if (requests === 1) return new Response(null, { status: 503 });
        return release(current - 3);
      },
    },
    async (fixture) => {
      setYear(fixture, current - 2);
      const reused = fixture.element("#new");
      Object.assign(reused, { data: song("other000001") });
      reused.innerHTML = '<a href="browse/MPREold">Other</a>';
      await fixture.until(
        () => fixture.visible("#new") && fixture.visible("#old"),
      );
      resolve(release(current));
      await fixture.settle();
      assert.equal(fixture.visible("#new"), true);
      assert.equal(requests, 2);
    },
  );
});

void test("Music reads the release year on an album page without a network request", () =>
  withFixture(
    {
      host: "music.youtube.com",
      html: `<ytmusic-app>${header}<ytmusic-browse-response>
    <ytmusic-responsive-header-renderer><span class="subtitle">Сингл • ${String(current - 1)}</span></ytmusic-responsive-header-renderer>
    <${row} is-album-detail-page id="track">1999</${row}>
  </ytmusic-browse-response></ytmusic-app>`,
      prepare(fixture) {
        Object.assign(fixture.element("#track"), { data: song(newer) });
      },
    },
    (fixture) => {
      setYear(fixture, current - 2);
      assert.equal(fixture.visible("#track"), false);
      setYear(fixture, current - 1);
      assert.equal(fixture.visible("#track"), true);
    },
  ));

function albumHeader(value: string) {
  return `<ytmusic-responsive-header-renderer>
    <div class="subtitle"><span>Album</span><span> • </span><span class="year">${value}</span></div>
  </ytmusic-responsive-header-renderer>`;
}

for (const missing of ["year text", "album marker", "header"] as const) {
  void test(`Music restores tracks when the ${missing} arrives after a failed lookup`, async () => {
    const published = String(current - 2);
    const marker = missing === "album marker" ? "" : "is-album-detail-page";
    const title =
      missing === "header"
        ? ""
        : albumHeader(missing === "year text" ? " " : published);
    let attempts = 0;
    await withFixture(
      {
        host: "music.youtube.com",
        html: `<ytmusic-app>${header}<ytmusic-browse-response>
          <div id="heading">${title}</div>
          <${row} id="track" ${marker}>Track</${row}>
        </ytmusic-browse-response></ytmusic-app>`,
        prepare(fixture) {
          Reflect.set(fixture.window, "ytcfg", { get: () => "1.0.0" });
          Object.assign(fixture.element("#track"), { data: song(older) });
        },
        fetch() {
          attempts++;
          return Promise.resolve(new Response(null, { status: 503 }));
        },
      },
      async (fixture) => {
        setYear(fixture, current - 1);
        await fixture.until(() => attempts === 2);
        await fixture.settle();
        assert.equal(fixture.visible("#track"), false);
        if (missing === "year text") {
          const text = fixture.element(".year").firstChild;
          assert.ok(text instanceof fixture.window.Text);
          text.data = published;
        } else if (missing === "album marker") {
          fixture.element("#track").setAttribute("is-album-detail-page", "");
        } else {
          fixture.element("#heading").innerHTML = albumHeader(published);
        }
        await fixture.settle();
        assert.equal(
          fixture.visible("#track"),
          true,
          "Late album data must restore the track",
        );
        assert.equal(attempts, 2);
      },
    );
  });
}

void test("Music keeps a late local year when an earlier album lookup finishes", async () => {
  const pending = deferredResponse();
  let requests = 0;
  await withFixture(
    {
      host: "music.youtube.com",
      html: `<ytmusic-app>${header}<ytmusic-browse-response>
        ${albumHeader(" ")}
        <${row} is-album-detail-page id="track"><a href="browse/MPREpending">Track</a></${row}>
      </ytmusic-browse-response></ytmusic-app>`,
      prepare(fixture) {
        Reflect.set(fixture.window, "ytcfg", { get: () => "1.0.0" });
        Object.assign(fixture.element("#track"), { data: song(older) });
      },
      fetch() {
        requests++;
        return pending.promise;
      },
    },
    async (fixture) => {
      setYear(fixture, current - 1);
      assert.equal(requests, 1);
      assert.equal(fixture.visible("#track"), false);
      fixture.element(".year").textContent = String(current - 2);
      await fixture.settle();
      const beforeResponse = fixture.visible("#track");
      pending.resolve(release(current));
      await fixture.settle();
      assert.equal(beforeResponse, true);
      assert.equal(fixture.visible("#track"), true);
      assert.equal(requests, 1);
    },
  );
});

void test("Music skips queued requests and retries after a local album year arrives", async () => {
  const pending = deferredResponse();
  const requests: string[] = [];
  const ids = [older, newer, "third000001", "last0000001"];
  const tracks = ids.map(
    (id) => `<${row} is-album-detail-page id="${id}">Track</${row}>`,
  );
  await withFixture(
    {
      host: "music.youtube.com",
      html: `<ytmusic-app>${header}<ytmusic-browse-response>
        ${albumHeader(" ")}${tracks.join("")}
      </ytmusic-browse-response></ytmusic-app>`,
      prepare(fixture) {
        Reflect.set(fixture.window, "ytcfg", { get: () => "1.0.0" });
        for (const id of ids)
          Object.assign(fixture.element("#" + id), { data: song(id) });
      },
      fetch(url) {
        assert.ok(typeof url === "string");
        requests.push(url);
        return pending.promise;
      },
    },
    async (fixture) => {
      setYear(fixture, current - 1);
      assert.equal(requests.length, 3);
      fixture.element(".year").textContent = String(current - 2);
      await fixture.settle();
      assert.ok(ids.every((id) => fixture.visible("#" + id)));
      pending.resolve(new Response(null, { status: 503 }));
      await fixture.settle();
      assert.equal(
        requests.length,
        3,
        "Resolved tracks must not start or retry requests",
      );
    },
  );
});

for (const timing of [
  "before lookup",
  "during completion",
  "after failure",
  "after success",
] as const) {
  void test(`Music shares album lookups with a second track added ${timing}`, async () => {
    const shared = timing === "before lookup";
    const pending = deferredResponse();
    const requests: string[] = [];
    await withFixture(
      {
        host: "music.youtube.com",
        html: `<ytmusic-app>${header}<ytmusic-browse-response>
          ${albumHeader(" ")}<${row} is-album-detail-page id="one"><a href="browse/MPREshared">Track</a></${row}>
        </ytmusic-browse-response>${shared ? musicRow("two", "MPREshared") : ""}</ytmusic-app>`,
        prepare(fixture) {
          Reflect.set(fixture.window, "ytcfg", { get: () => "1.0.0" });
          Object.assign(fixture.element("#one"), { data: song(older) });
          if (shared)
            Object.assign(fixture.element("#two"), { data: song(newer) });
        },
        fetch(url) {
          assert.ok(typeof url === "string");
          requests.push(url);
          return requests.length === 1
            ? pending.promise
            : Promise.resolve(release(current - 2));
        },
      },
      async (fixture) => {
        setYear(fixture, current - 1);
        assert.equal(requests.length, 1);
        fixture.element(".year").textContent = String(current - 3);
        await fixture.settle();
        assert.equal(fixture.visible("#one"), true);
        function insertSecond() {
          fixture
            .element("ytmusic-app")
            .insertAdjacentHTML("beforeend", musicRow("two", "MPREshared"));
          Object.assign(fixture.element("#two"), { data: song(newer) });
        }
        const success = timing === "after success";
        const response = success
          ? release(current - 3)
          : new Response(null, { status: 503 });
        if (timing === "during completion")
          Object.defineProperty(response, "ok", {
            get() {
              queueMicrotask(insertSecond);
              return false;
            },
          });
        pending.resolve(response);
        await fixture.settle();
        if (success || timing === "after failure") {
          assert.equal(requests.length, 1);
          insertSecond();
          await fixture.settle();
        }
        assert.ok(
          requests.every((url) => url.includes("/browse")),
          "A skipped lookup must not mark the album as failed",
        );
        assert.equal(requests.length, success ? 1 : 2);
        assert.equal(fixture.visible("#two"), true);
      },
    );
  });
}

void test("Music rechecks only the changed album once per batch in either direction", async () => {
  const reads: string[] = [];
  await withFixture(
    {
      host: "music.youtube.com",
      html: `<ytmusic-app>${header}
        <ytmusic-browse-response id="first">${albumHeader(String(current))}
          <${row} is-album-detail-page id="one">One</${row}>
          <${row} is-album-detail-page id="two">Two</${row}>
        </ytmusic-browse-response>
        <ytmusic-browse-response>${albumHeader(String(current - 3))}
          <${row} is-album-detail-page id="other">Other</${row}>
        </ytmusic-browse-response></ytmusic-app>`,
      prepare(fixture) {
        for (const [selector, id] of [
          ["#one", older],
          ["#two", newer],
          ["#other", "other000001"],
        ] as const) {
          const data = song(id);
          Object.defineProperty(fixture.element(selector), "data", {
            get() {
              reads.push(selector);
              return data;
            },
          });
        }
      },
    },
    async (fixture) => {
      const field = fixture.element("#first .year");
      const visible = () =>
        ["#one", "#two", "#other"].map((selector) => fixture.visible(selector));
      setYear(fixture, current - 1);
      assert.deepEqual(visible(), [false, false, true]);
      reads.length = 0;
      field.textContent = String(current - 4);
      field.textContent = String(current - 2);
      await fixture.settle();
      assert.deepEqual(visible(), [true, true, true]);
      assert.deepEqual(reads, ["#one", "#two"]);
      field.textContent = String(current);
      await fixture.settle();
      assert.deepEqual(visible(), [false, false, true]);
      setYear(fixture, current);
      reads.length = 0;
      field.textContent = String(current - 1);
      fixture.element("#one").removeAttribute("is-album-detail-page");
      await fixture.settle();
      assert.deepEqual(reads, []);
      assert.deepEqual(visible(), [true, true, true]);
    },
  );
});

void test("Music retries missing album data via track release metadata and ignores the upload year", async () => {
  const requests: string[] = [];
  await withFixture(
    {
      host: "music.youtube.com",
      html: app,
      prepare: populate,
      fetch: (url, init) => {
        assert.ok(typeof url === "string" && typeof init?.body === "string");
        requests.push(url);
        if (url.includes("/browse")) return Promise.resolve(Response.json({}));
        const videoId = init.body.includes(older) ? older : newer;
        return Promise.resolve(
          Response.json({
            videoDetails: {
              videoId,
              shortDescription: `Released on: ${String(videoId === older ? current - 3 : current)}-02-01`,
            },
            microformat: {
              playerMicroformatRenderer: { uploadDate: "2002-01-02" },
            },
          }),
        );
      },
    },
    async (fixture) => {
      setYear(fixture, current - 2);
      await fixture.until(
        () =>
          fixture.visible("#old") &&
          requests.some((path) => path.includes("/player")),
      );
      assert.equal(fixture.visible("#new"), false);
    },
  );
});

void test("Music cancels pending year checks on reset and rejects late results", async () => {
  const waiting = deferredResponse();
  const signals: AbortSignal[] = [];
  await withFixture(
    {
      host: "music.youtube.com",
      html: app,
      prepare: populate,
      fetch: (url, init) => {
        assert.ok(typeof url === "string");
        if (init?.signal != null) signals.push(init.signal);
        return waiting.promise;
      },
    },
    async (fixture) => {
      setYear(fixture, current - 2);
      await fixture.until(() => signals.length > 0);
      setYear(fixture, current);
      assert.ok(signals.every((signal) => signal.aborted));
      waiting.resolve(release(current));
      await fixture.settle();
      assert.equal(fixture.visible("#new"), true);
      assert.equal(fixture.visible("#clip"), false);
    },
  );
});

void test("Music resolves queue albums from byline and menu, shares releases and cancels work on navigation", async () => {
  const pending = deferredResponse();
  const requests: string[] = [];
  let signal: AbortSignal | undefined;
  const navigationEndpoint = { browseEndpoint: { browseId: "MPREshared" } };
  await withFixture(
    {
      host: "music.youtube.com",
      html: `<ytmusic-app>${header}<ytmusic-player-queue>
      <ytmusic-player-queue-item id="byline">Song</ytmusic-player-queue-item>
      <ytmusic-player-queue-item id="menu">Song two</ytmusic-player-queue-item>
    </ytmusic-player-queue></ytmusic-app>`,
      prepare(fixture) {
        Reflect.set(fixture.window, "ytcfg", { get: () => "1.0.0" });
        Object.assign(fixture.element("#byline"), {
          data: {
            ...song(older),
            longBylineText: { runs: [{ navigationEndpoint }] },
          },
        });
        Object.assign(fixture.element("#menu"), {
          data: {
            ...song(newer),
            menu: {
              menuRenderer: {
                items: [{ menuNavigationItemRenderer: { navigationEndpoint } }],
              },
            },
          },
        });
      },
      fetch: (url, init) => {
        assert.ok(typeof url === "string");
        requests.push(url);
        signal = init?.signal ?? undefined;
        return pending.promise;
      },
    },
    async (fixture) => {
      setYear(fixture, current - 2);
      assert.deepEqual(requests, ["/youtubei/v1/browse?prettyPrint=false"]);
      assert.equal(fixture.visible("#byline"), false);
      fixture.element("ytmusic-player-queue").remove();
      fixture.navigate("/explore");
      await fixture.settle();
      assert.equal(signal?.aborted, true);
      pending.resolve(release(current - 4));
    },
  );
});

void test("Music rechecks recycled tracks on link-only changes without refetching releases", async () => {
  let requests = 0;
  await withFixture(
    {
      host: "music.youtube.com",
      html: app,
      prepare: populate,
      fetch: (url, init) => {
        assert.ok(typeof url === "string" && typeof init?.body === "string");
        requests++;
        return Promise.resolve(
          release(init.body.includes("MPREold") ? current - 3 : current),
        );
      },
    },
    async (fixture) => {
      setYear(fixture, current - 2);
      await fixture.until(() => fixture.visible("#old"));
      const reused = fixture.element("#old");
      Object.assign(reused, { data: song(newer) });
      fixture.element("#old a").setAttribute("href", "browse/MPREnew");
      await fixture.settle();
      assert.equal(fixture.visible("#old"), false);
      assert.equal(requests, 2);
      Object.assign(reused, { data: song(older) });
      fixture.element("#old a").setAttribute("href", "browse/MPREold");
      await fixture.settle();
      assert.equal(fixture.visible("#old"), true);
    },
  );
});

function displayedYear(fixture: Fixture) {
  const field = fixture.element(control);
  assert.ok(field instanceof fixture.window.HTMLSelectElement);
  return field.value;
}

void test("Music restores the release cutoff on reload before the header is mounted", async () => {
  const storage = preferences();
  const base = { host: "music.youtube.com" as const, storage };
  await withFixture(
    { ...base, html: `<ytmusic-app>${header}</ytmusic-app>` },
    (fixture) => {
      setYear(fixture, current - 3);
    },
  );
  await withFixture(
    {
      ...base,
      html: app.replace(header, ""),
      prepare: populate,
      fetch: (url, init) => {
        assert.ok(typeof url === "string" && typeof init?.body === "string");
        return Promise.resolve(
          release(init.body.includes("MPREold") ? current - 4 : current - 1),
        );
      },
    },
    async (fixture) => {
      await fixture.until(() => fixture.visible("#old"));
      assert.equal(fixture.visible("#new"), false);
      fixture.element("ytmusic-app").insertAdjacentHTML("afterbegin", header);
      await fixture.settle();
      assert.equal(displayedYear(fixture), String(current - 3));
      setYear(fixture, current);
      assert.equal(fixture.visible("#new"), true);
    },
  );
  await withFixture({ ...base, html: app, prepare: populate }, (fixture) => {
    assert.equal(displayedYear(fixture), String(current));
    assert.equal(fixture.visible("#new"), true);
  });
});

void test("Music ignores an expired or malformed cutoff instead of hiding songs", async () => {
  for (const value of [
    current - 5,
    current + 1,
    current - 1.5,
    String(current - 1),
    null,
  ]) {
    const storage = preferences({ musicReleaseYear: value });
    await withFixture(
      { host: "music.youtube.com", html: app, storage, prepare: populate },
      (fixture) => {
        assert.equal(displayedYear(fixture), String(current));
        assert.equal(fixture.visible("#new"), true);
        assert.equal(storage.values.get("musicReleaseYear"), value);
      },
    );
  }
});

void test("Music ignores changes from a detached year field and retains the oldest valid selection", async () => {
  const storage = preferences();
  const base = {
    host: "music.youtube.com" as const,
    storage,
    html: `<ytmusic-app>${header}</ytmusic-app>`,
  };
  await withFixture(base, (fixture) => {
    setYear(fixture, current - 4);
    const field = fixture.element(control);
    assert.ok(field instanceof fixture.window.HTMLSelectElement);
    field.remove();
    field.value = String(current);
    fixture.signal(field, "change");
  });
  await withFixture(base, (fixture) => {
    assert.equal(displayedYear(fixture), String(current - 4));
  });
});

void test("Music reserves separate space for the year, the arrow and its outer inset", () =>
  withFixture(
    { host: "music.youtube.com", html: `<ytmusic-app>${header}</ytmusic-app>` },
    (fixture) => {
      const select = fixture.element(control);
      assert.ok(select instanceof fixture.window.HTMLSelectElement);
      const style = fixture.window.getComputedStyle(select);
      assert.equal(style.appearance, "none");
      assert.notEqual(style.backgroundImage, "none");
      const arrow = Number.parseFloat(style.backgroundSize);
      const inset = Number(
        /(?:100% - |right )(\d+)px/u.exec(style.backgroundPosition)?.[1],
      );
      assert.ok(arrow >= 12 && inset >= 8);
      assert.ok(Number.parseFloat(style.paddingInlineStart) >= 10);
      assert.ok(Number.parseFloat(style.paddingInlineEnd) >= arrow + inset + 4);
      assert.equal(
        select.getAttribute("aria-label"),
        "Release year up to and including",
      );
      assert.equal(select.tabIndex, 0);
    },
  ));

void test("Music restores one five-year selector immediately before Cast when the header changes", () =>
  withFixture(
    { host: "music.youtube.com", html: `<ytmusic-app>${header}</ytmusic-app>` },
    async (fixture) => {
      const { document, window } = fixture;
      function selector() {
        const controls = document.querySelectorAll(control);
        assert.equal(controls.length, 1);
        const select = controls[0];
        assert.ok(select instanceof window.HTMLSelectElement);
        assert.equal(
          select.nextElementSibling?.localName,
          "ytmusic-cast-button",
        );
        return select;
      }
      const select = selector();
      assert.equal(select.value, String(current));
      assert.deepEqual(
        Array.from(select.options, (option) => option.value),
        [current, current - 1, current - 2, current - 3, current - 4].map(
          String,
        ),
      );
      select.value = String(current - 2);
      fixture.signal(select, "change");
      fixture.element("ytmusic-nav-bar").remove();
      await fixture.settle();
      fixture.element("ytmusic-app").insertAdjacentHTML("afterbegin", header);
      fixture.navigate("/explore");
      await fixture.settle();
      assert.equal(selector().value, String(current - 2));
      fixture.element("#right-content").innerHTML = cast + cast;
      await fixture.settle();
      assert.equal(document.querySelector(control), null);
    },
  ));
