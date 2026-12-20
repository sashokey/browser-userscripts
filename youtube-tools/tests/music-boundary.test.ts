import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import { withFixture, type Fixture } from "./fixture-dom.ts";

const list = "RDTM-local";
const origin = "playing0001";
const candidate = "allowed0001";
const clip = "blocked0001";
const audio = "MUSIC_VIDEO_TYPE_ATV";
const video = "MUSIC_VIDEO_TYPE_OMV";
const header =
  "<ytmusic-nav-bar><div id='right-content'><ytmusic-cast-button></ytmusic-cast-button></div></ytmusic-nav-bar>";
const panel =
  "<ytmusic-player-queue id='queue'><div id='contents'></div><div id='automix-contents'></div></ytmusic-player-queue>";

function item(
  videoId: string,
  musicVideoType = audio,
  playlistId: string | null = list,
  playlistSetVideoId?: string,
) {
  const watchEndpoint = {
    videoId,
    ...(playlistId === null ? {} : { playlistId }),
    watchEndpointMusicSupportedConfigs: {
      watchEndpointMusicConfig: { musicVideoType },
    },
  };
  return {
    playlistPanelVideoRenderer: {
      videoId,
      playlistSetVideoId,
      navigationEndpoint: { watchEndpoint },
    },
  };
}
type Entry = ReturnType<typeof item>;

function deferred<T>() {
  let resolve: ((value: T) => void) | undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  assert.ok(resolve !== undefined);
  return { promise, resolve };
}

function response(videoId: string, year = 2023) {
  return Response.json({
    videoDetails: {
      videoId,
      shortDescription: "Released on: " + String(year) + "-03-01",
    },
  });
}

function render(fixture: Fixture, entry: Entry, section = "#contents") {
  const row = fixture.document.createElement("ytmusic-player-queue-item");
  const id = entry.playlistPanelVideoRenderer.videoId;
  if (fixture.document.getElementById(id) === null) row.id = id;
  Object.assign(row, { data: entry.playlistPanelVideoRenderer });
  const play = fixture.document.createElement("ytmusic-play-button-renderer");
  play.id = "play-button";
  row.append(play);
  fixture.element(section).append(row);
  return play;
}

function playback() {
  const rows = [item(origin), item(clip, video)];
  const recommendations: Entry[] = [];
  const loads: string[] = [];
  const selected: string[] = [];
  const positions: number[] = [];
  let index = 0;
  let autoplay = false;
  const playerApi = {
    loadVideoByPlayerVars({ video_id }: { video_id: string }) {
      loads.push(video_id);
    },
  };
  const continuation: {
    continuation: string | undefined;
    pendingFetchItemsRequest: Promise<undefined> | undefined;
  } = { continuation: undefined, pendingFetchItemsRequest: undefined };
  const queue = {
    playerApi,
    getItems: () => rows,
    getCurrentItemIndex: () => index,
    selectQueueItem(entry: Entry) {
      selected.push(entry.playlistPanelVideoRenderer.videoId);
    },
    store: {
      getState: () => ({
        queue: {
          autoplay,
          automixItems: recommendations,
          isInfinite: queue.continuation !== undefined,
        },
      }),
      dispatch({ payload }: { payload: number }) {
        positions.push(payload);
        index = payload;
      },
    },
    ...continuation,
  };
  function prepare(fixture: Fixture) {
    Reflect.set(fixture.window, "ytcfg", { get: () => "1.0.0" });
    Object.assign(fixture.element("ytmusic-app"), { queue });
    for (const entry of rows) render(fixture, entry);
    for (const entry of recommendations) {
      const play = render(fixture, entry, "#automix-contents");
      play.addEventListener("click", () => {
        queue.selectQueueItem(entry);
      });
    }
  }
  return {
    options: {
      host: "music.youtube.com" as const,
      path: "/watch?v=" + origin + "&list=" + list,
      html: "<ytmusic-app>" + header + panel + "</ytmusic-app>",
      prepare,
    },
    rows,
    queue,
    loads,
    selected,
    positions,
    recommendations,
    enableAutoplay() {
      autoplay = true;
    },
    start() {
      playerApi.loadVideoByPlayerVars({ video_id: origin });
    },
    next() {
      index = 1;
      playerApi.loadVideoByPlayerVars({ video_id: clip });
    },
  };
}

const mainRows = "#queue #contents > ytmusic-player-queue-item";
const autoRows = "#queue #automix-contents > ytmusic-player-queue-item";

function visiblePositions(fixture: Fixture, selector = mainRows) {
  return Array.from(fixture.document.querySelectorAll(selector)).flatMap(
    (element, index) =>
      element.getClientRects().length > 0 ? [index + 1] : [],
  );
}

void test("Music keeps one occurrence of each recording across radio pages and recycled rows", () => {
  const app = playback();
  app.queue.continuation = "more";
  app.rows.splice(1, 1, item(candidate), item("middle00001"));
  return withFixture(app.options, async (fixture) => {
    const copy = item(origin);
    const other = item("another0001");
    app.rows.push(copy, other, item(candidate));
    const copyButton = render(fixture, copy);
    render(fixture, other);
    render(fixture, item(candidate));
    for (const row of fixture.document.querySelectorAll(mainRows))
      row.append("Same artist and title");
    await fixture.settle();
    assert.deepEqual(visiblePositions(fixture), [1, 2, 3, 5]);
    const reused = copyButton.parentElement;
    assert.ok(reused !== null);
    Object.assign(reused, {
      data: item("changed0001").playlistPanelVideoRenderer,
    });
    reused.append("New song");
    fixture.element("#" + candidate).remove();
    await fixture.settle();
    assert.deepEqual(visiblePositions(fixture), [1, 2, 3, 4, 5]);
    assert.equal(fixture.document.querySelectorAll(mainRows).length, 5);
  });
});

void test("Music keeps the active occurrence visible and restores explicit playlist duplicates on navigation", () => {
  const app = playback();
  app.queue.continuation = "more";
  app.rows.splice(1, 1, item(candidate), item(origin));
  return withFixture(app.options, async (fixture) => {
    const active = fixture.element(mainRows + ":last-child");
    active.setAttribute("selected", "");
    app.queue.store.dispatch({ payload: 2 });
    await fixture.settle();
    assert.deepEqual(visiblePositions(fixture), [2, 3]);
    active.removeAttribute("selected");
    app.queue.store.dispatch({ payload: 1 });
    await fixture.settle();
    assert.deepEqual(visiblePositions(fixture), [1, 2]);
    app.queue.continuation = undefined;
    fixture.navigate("/watch?v=" + candidate + "&list=PL-user");
    await fixture.settle();
    assert.deepEqual(visiblePositions(fixture), [1, 2, 3]);
  });
});

void test("A hidden clip cannot displace a playable occurrence in the same radio", () => {
  const app = playback();
  app.queue.continuation = "more";
  app.rows.push(item(clip), item(clip));
  return withFixture(app.options, (fixture) => {
    assert.deepEqual(visiblePositions(fixture), [1, 3]);
  });
});

for (const direction of ["forward", "backward", "filtered tail"] as const) {
  void test(
    "Music skips a duplicate of an earlier radio song during " +
      direction +
      " navigation",
    () => {
      const app = playback();
      app.queue.continuation = "more";
      const middle = "middle00001";
      const last = "another0001";
      app.rows.splice(1, 1, item(middle), item(origin), item(last));
      if (direction === "filtered tail")
        app.rows.splice(2, 0, item(clip, video));
      return withFixture(app.options, async (fixture) => {
        const backward = direction === "backward";
        app.queue.store.dispatch({ payload: backward ? 3 : 1 });
        const before = backward ? last : middle;
        app.queue.playerApi.loadVideoByPlayerVars({ video_id: before });
        app.queue.store.dispatch({ payload: 2 });
        app.queue.playerApi.loadVideoByPlayerVars({
          video_id: direction === "filtered tail" ? clip : origin,
        });
        await fixture.settle();
        assert.deepEqual(app.loads, [before]);
        assert.deepEqual(app.selected, [backward ? middle : last]);
      });
    },
  );
}

void test("Music removes repeated recommendations within autoplay and against the main list", () => {
  const app = playback();
  app.rows.unshift(item("earlier0001"));
  app.enableAutoplay();
  app.recommendations.push(
    item("earlier0001", audio, "RDAMPL-local"),
    item(candidate, audio, "RDAMPL-local"),
    item(candidate, audio, "RDAMPL-local"),
  );
  return withFixture(app.options, async (fixture) => {
    app.queue.store.dispatch({ payload: 1 });
    app.start();
    app.queue.store.dispatch({ payload: 2 });
    app.queue.playerApi.loadVideoByPlayerVars({ video_id: clip });
    await fixture.settle();
    assert.deepEqual(visiblePositions(fixture, autoRows), [2]);
    assert.deepEqual(app.selected, [candidate]);
  });
});

async function applyFilter(fixture: Fixture) {
  const control = fixture.element("select");
  assert.ok(control instanceof fixture.window.HTMLSelectElement);
  control.value = String(new Date().getFullYear() - 1);
  fixture.signal(control, "change");
  await fixture.until(() => fixture.visible("#" + origin));
}

for (const scenario of [
  "late year",
  "release beyond page timeout",
  "too new",
  "navigation",
  "new selection",
] as const) {
  void test(
    "Music waits for the final queue page to resolve a release year: " +
      scenario,
    async (t) => {
      const app = playback();
      const page = deferred<undefined>();
      const metadata = deferred<Response>();
      const more = "another0001";
      await withFixture(
        {
          ...app.options,
          fetch: (url, init) => {
            assert.ok(typeof url === "string" && url.includes("/player"));
            const body = init?.body;
            assert.ok(typeof body === "string");
            const id = /"videoId":"([\w-]{11})"/u.exec(body)?.[1];
            assert.ok(id !== undefined);
            return id === candidate
              ? metadata.promise
              : Promise.resolve(response(id));
          },
        },
        async (fixture) => {
          await applyFilter(fixture);
          if (scenario === "release beyond page timeout") {
            t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
            fixture.frameClock = t.mock.timers;
          }
          app.start();
          app.queue.continuation = "last";
          app.queue.pendingFetchItemsRequest = page.promise;
          app.next();
          await fixture.settle();
          assert.equal(app.queue.getCurrentItemIndex(), 0);
          if (scenario === "release beyond page timeout")
            t.mock.timers.tick(4100);
          const song = item(candidate);
          app.rows.push(song);
          render(fixture, song);
          const later = item(more);
          app.rows.push(later);
          render(fixture, later);
          app.queue.continuation = undefined;
          app.queue.pendingFetchItemsRequest = undefined;
          page.resolve(undefined);
          await nextTurn();
          await fixture.settle();
          await fixture.until(() => fixture.visible("#" + more));
          assert.deepEqual(
            app.selected,
            [],
            "a later song must not overtake an unverified one",
          );
          if (scenario === "navigation")
            fixture.navigate("/watch?v=changed0001&list=different");
          if (scenario === "new selection") {
            app.queue.store.dispatch({ payload: 3 });
            app.queue.playerApi.loadVideoByPlayerVars({ video_id: more });
          }
          if (scenario === "release beyond page timeout") {
            t.mock.timers.tick(4100);
          }
          metadata.resolve(
            response(
              candidate,
              scenario === "too new" ? new Date().getFullYear() : 2023,
            ),
          );
          await nextTurn();
          await fixture.settle();
          assert.deepEqual(
            app.selected,
            scenario === "navigation" || scenario === "new selection"
              ? []
              : [scenario === "too new" ? more : candidate],
          );
          assert.deepEqual(
            app.loads,
            scenario === "new selection" ? [origin, more] : [origin],
          );
        },
      );
    },
  );
}

void test("The pending next song plays after its release year is resolved", async () => {
  const app = playback();
  const metadata = deferred<Response>();
  app.rows.splice(1, 1, item(candidate));
  await withFixture(
    {
      ...app.options,
      fetch: (url, init) => {
        assert.ok(typeof url === "string" && url.includes("/player"));
        assert.ok(typeof init?.body === "string");
        return init.body.includes(candidate)
          ? metadata.promise
          : Promise.resolve(response(origin));
      },
    },
    async (fixture) => {
      await applyFilter(fixture);
      app.start();
      app.queue.store.dispatch({ payload: 1 });
      app.queue.playerApi.loadVideoByPlayerVars({ video_id: candidate });
      await fixture.settle();
      assert.deepEqual(app.loads, [origin]);
      metadata.resolve(response(candidate));
      await fixture.until(() => fixture.visible("#" + candidate));
      await fixture.settle();
      assert.deepEqual(app.loads, [origin, candidate]);
      assert.deepEqual(app.selected, []);
    },
  );
});

void test("autoplay skips a recommendation that would replay the last song", () => {
  const app = playback();
  app.enableAutoplay();
  app.recommendations.push(
    item(origin, audio, "RDAMPL-local"),
    item(candidate, audio, "RDAMPL-local"),
  );
  return withFixture(app.options, async (fixture) => {
    app.start();
    app.next();
    await fixture.settle();
    assert.deepEqual(app.selected, [candidate]);
  });
});

const mix = "RDAMPL-local";

function autoplayQueue(source: Entry) {
  const app = playback();
  app.enableAutoplay();
  app.rows.splice(0, app.rows.length, source);
  const listId =
    source.playlistPanelVideoRenderer.navigationEndpoint.watchEndpoint
      .playlistId;
  app.options.path =
    "/watch?v=" + origin + (listId === undefined ? "" : "&list=" + listId);

  function promote(fixture: Fixture, entry: Entry) {
    const { videoId } = entry.playlistPanelVideoRenderer;
    const position = app.recommendations.indexOf(entry);
    assert.ok(position >= 0);
    app.recommendations.splice(position, 1);
    app.queue.store.dispatch({ payload: app.rows.push(entry) - 1 });
    fixture.navigate("/watch?v=" + videoId + "&list=" + mix);
    app.queue.playerApi.loadVideoByPlayerVars({ video_id: videoId });
  }
  return { ...app, promote };
}

for (const [scenario, source, kind] of [
  [
    "a playlist ending before a newer song",
    item(origin, audio, "TL-local", "original"),
    audio,
  ],
  ["a queued song without a playlist ID", item(origin, audio, null), audio],
  [
    "a playlist ending before a video",
    item(origin, audio, "TL-local", "original"),
    video,
  ],
] as const) {
  void test(
    "Next skips the first autoplay recommendation after " + scenario,
    async () => {
      const app = autoplayQueue(source);
      const hidden = item(clip, kind, mix);
      const next = item(candidate, audio, mix);
      app.recommendations.push(hidden, next);
      await withFixture(
        {
          ...app.options,
          fetch: (url, init) => {
            assert.ok(typeof url === "string" && url.includes("/player"));
            assert.ok(typeof init?.body === "string");
            const id = /"videoId":"([\w-]{11})"/u.exec(init.body)?.[1];
            assert.ok(id !== undefined);
            return Promise.resolve(
              response(id, id === clip ? new Date().getFullYear() : 2023),
            );
          },
        },
        async (fixture) => {
          await applyFilter(fixture);
          await fixture.until(() => fixture.visible("#" + candidate));
          assert.equal(fixture.visible("#" + clip), false);
          app.start();
          app.rows[0] = structuredClone(source);
          app.queue.selectQueueItem = (entry) => {
            app.promote(fixture, entry);
          };
          app.promote(fixture, hidden);
          await fixture.settle();
          assert.deepEqual(app.loads, [origin, candidate]);
          assert.equal(
            fixture.window.location.search,
            "?v=" + candidate + "&list=" + mix,
          );
          assert.equal(
            fixture.document.documentElement.hasAttribute(
              "data-youtube-tools-blocked",
            ),
            false,
          );
          assert.deepEqual(app.positions, [1, 2]);
        },
      );
    },
  );
}

void test("a different occurrence of the same song cannot resume the old queue", () => {
  const app = autoplayQueue(item(origin, audio, "TL-local", "original"));
  const hidden = item(clip, video, mix);
  app.recommendations.push(hidden, item(candidate, audio, mix));
  return withFixture(app.options, async (fixture) => {
    app.start();
    app.rows[0] = item(origin, audio, "TL-local", "replacement");
    app.promote(fixture, hidden);
    await fixture.settle();
    assert.deepEqual(app.selected, []);
    assert.deepEqual(app.loads, [origin]);
  });
});

for (const scenario of ["on", "off", "repeat", "backward"] as const) {
  void test(
    "Music respects autoplay at a finite hidden tail: " + scenario,
    () => {
      const app = playback();
      if (scenario !== "off") app.enableAutoplay();
      app.recommendations.push(
        item("video000001", video, "RDAMPL-local"),
        item(candidate, audio, "RDAMPL-local"),
      );
      if (scenario === "backward") {
        app.rows.reverse();
        app.queue.store.dispatch({ payload: 1 });
      }
      return withFixture(app.options, async (fixture) => {
        if (scenario === "repeat") {
          const bar = fixture.document.createElement("ytmusic-player-bar");
          Object.assign(bar, { repeatMode: "ALL" });
          fixture.element("ytmusic-app").append(bar);
        }
        app.start();
        if (scenario === "backward") {
          app.queue.store.dispatch({ payload: 0 });
          app.queue.playerApi.loadVideoByPlayerVars({ video_id: clip });
        } else app.next();
        await fixture.settle();
        assert.deepEqual(
          app.selected,
          scenario === "on"
            ? [candidate]
            : scenario === "repeat"
              ? [origin]
              : [],
        );
        assert.deepEqual(app.loads, [origin]);
      });
    },
  );
}
