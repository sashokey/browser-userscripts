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
  index?: number,
) {
  const watchEndpoint = {
    videoId,
    ...(index === undefined ? {} : { index }),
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
    getVideoData: () => ({ video_id: loads.at(-1) }),
    pauseVideo() {
      loads.push("pause");
    },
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
    disableAutoplay() {
      autoplay = false;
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

  function promote(
    fixture: Fixture,
    entry: Entry,
    timing: "route first" | "load first" = "route first",
  ) {
    const { videoId } = entry.playlistPanelVideoRenderer;
    const position = app.recommendations.indexOf(entry);
    assert.ok(position >= 0);
    app.recommendations.splice(position, 1);
    app.queue.store.dispatch({ payload: app.rows.push(entry) - 1 });
    const url = "/watch?v=" + videoId + "&list=" + mix;
    if (timing === "route first") fixture.navigate(url);
    app.queue.playerApi.loadVideoByPlayerVars({ video_id: videoId });
    if (timing === "load first") fixture.navigate(url);
  }
  return { ...app, promote };
}

type AutoplayQueue = ReturnType<typeof autoplayQueue>;

function expectPlayback(app: AutoplayQueue, fixture: Fixture, target: string) {
  assert.deepEqual(app.loads, target === origin ? [origin] : [origin, target]);
  assert.equal(
    new URL(fixture.window.location.href).searchParams.get("v"),
    target,
  );
  assert.equal(
    app.rows[app.queue.getCurrentItemIndex()]?.playlistPanelVideoRenderer
      .videoId,
    target,
  );
  assert.equal(
    fixture.document.documentElement.hasAttribute("data-youtube-tools-blocked"),
    false,
  );
}

function followRecommendations(app: AutoplayQueue, fixture: Fixture) {
  app.queue.selectQueueItem = (entry) => {
    app.promote(fixture, entry);
  };
}

const pendingId = "pending0001";

function delayedRelease(app: AutoplayQueue, gate: Promise<undefined>) {
  return {
    ...app.options,
    fetch: async (url: Parameters<typeof fetch>[0], init?: RequestInit) => {
      assert.ok(typeof url === "string" && url.includes("/player"));
      assert.ok(typeof init?.body === "string");
      const id = /"videoId":"([\w-]{11})"/u.exec(init.body)?.[1];
      assert.ok(id !== undefined);
      if (id === pendingId || id === clip) await gate;
      return response(id, id === clip ? new Date().getFullYear() : 2023);
    },
  };
}

for (const [scenario, steps] of [
  [
    "double Next into a clip",
    [item(pendingId, audio, mix), item(clip, video, mix)],
  ],
  [
    "double Next into a newer track",
    [item(pendingId, audio, mix), item(clip, audio, mix)],
  ],
  [
    "triple Next across a mix boundary",
    [
      item("video000001", video, mix),
      item(pendingId, audio, mix),
      item(clip, audio, mix),
    ],
  ],
  [
    "double Next to an eligible track",
    [item(clip, audio, mix), item(candidate, audio, mix)],
  ],
] as const) {
  void test(scenario + " while release dates are pending", async () => {
    const app = autoplayQueue(item(origin, audio, "TL-local", "first"));
    const gate = deferred<undefined>();
    app.recommendations.push(...steps);
    if (
      !app.recommendations.some(
        (row) => row.playlistPanelVideoRenderer.videoId === candidate,
      )
    )
      app.recommendations.push(item(candidate, audio, mix));
    await withFixture(delayedRelease(app, gate.promise), async (fixture) => {
      await applyFilter(fixture);
      await fixture.until(() => fixture.visible("#" + candidate));
      app.start();
      followRecommendations(app, fixture);
      for (const step of steps) {
        app.rows[0] = item(origin, audio, "TL-local", "first");
        app.promote(fixture, step);
        await fixture.settle();
      }
      gate.resolve(undefined);
      await nextTurn();
      await fixture.settle();
      expectPlayback(app, fixture, candidate);
    });
  });
}

for (const name of [
  "allowed",
  "too new",
  "autoplay off",
  "unknown type",
] as const) {
  void test(
    "late release result at the autoplay boundary: " + name,
    async (t) => {
      const app = autoplayQueue(item(origin, audio, "TL-local", "first"));
      const gate = deferred<undefined>();
      const target = item(
        name === "too new" || name === "autoplay off" ? clip : pendingId,
        audio,
        mix,
      );
      if (name === "unknown type")
        Reflect.deleteProperty(
          target.playlistPanelVideoRenderer.navigationEndpoint.watchEndpoint,
          "watchEndpointMusicSupportedConfigs",
        );
      app.recommendations.push(target, item(candidate, audio, mix));
      await withFixture(delayedRelease(app, gate.promise), async (fixture) => {
        await applyFilter(fixture);
        await fixture.until(() => fixture.visible("#" + candidate));
        app.start();
        followRecommendations(app, fixture);
        const dispatch = app.queue.store.dispatch.bind(app.queue.store);
        app.queue.store.dispatch = (action) => {
          dispatch(action);
          if (action.payload === 0) {
            fixture.navigate(app.options.path);
            app.start();
          }
        };
        t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
        fixture.frameClock = t.mock.timers;
        app.promote(
          fixture,
          target,
          name === "unknown type" ? "load first" : "route first",
        );
        if (name === "autoplay off") app.disableAutoplay();
        if (name !== "autoplay off") t.mock.timers.tick(8500);
        gate.resolve(undefined);
        await nextTurn();
        await fixture.settle();
        const expected =
          name === "allowed"
            ? pendingId
            : name === "autoplay off"
              ? origin
              : candidate;
        expectPlayback(app, fixture, expected);
      });
    },
  );
}

for (const kind of ["duplicate", "clip"]) {
  void test(
    "Next after removing a previous row skips a promoted " + kind,
    () => {
      const source = item(origin, audio, "TL-local", "playing");
      const app = autoplayQueue(source);
      app.rows.unshift(item("removed0001", audio, "TL-local", "older"));
      app.queue.store.dispatch({ payload: 1 });
      const hidden =
        kind === "duplicate"
          ? item(origin, audio, mix, "repeat")
          : item(clip, video, mix, "clip");
      app.recommendations.push(hidden, item(candidate, audio, mix));
      return withFixture(app.options, async (fixture) => {
        app.start();
        followRecommendations(app, fixture);
        app.rows.shift();
        app.queue.store.dispatch({ payload: 0 });
        fixture.element(mainRows).remove();
        await fixture.settle();
        app.rows[0] = structuredClone(source);
        app.promote(fixture, hidden);
        await fixture.settle();
        expectPlayback(app, fixture, candidate);
      });
    },
  );
}

for (const timing of ["route first", "load first"] as const) {
  for (const occurrence of ["suggestion", undefined]) {
    void test(
      "a refreshed autoplay row retains its identity when promoted as a copy " +
        (occurrence === undefined ? "without an ID" : "with an ID") +
        ", " +
        timing,
      () => {
        const app = autoplayQueue(item(origin, audio, "TL-local", "current"));
        const replacement = item(origin, audio, mix, occurrence);
        app.recommendations.push(item(candidate, audio, mix, "other"));
        return withFixture(app.options, async (fixture) => {
          app.start();
          followRecommendations(app, fixture);
          app.recommendations.unshift(replacement);
          render(fixture, replacement, "#automix-contents");
          await fixture.settle();
          const copy = structuredClone(replacement);
          app.recommendations[0] = copy;
          app.promote(fixture, copy, timing);
          await fixture.settle();
          expectPlayback(app, fixture, candidate);
        });
      },
    );
  }
}

for (const source of ["TL-local", null, mix]) {
  void test(
    "a hidden autoplay duplicate cannot restart the song from " +
      (source ?? "a manual queue"),
    () => {
      const app = autoplayQueue(item(origin, audio, source));
      const repeated = item(origin, audio, mix, "repeat");
      app.recommendations.push(repeated, item(candidate, audio, mix));
      return withFixture(app.options, async (fixture) => {
        app.start();
        followRecommendations(app, fixture);
        assert.deepEqual(visiblePositions(fixture, autoRows), [2]);
        app.promote(fixture, repeated);
        await fixture.settle();
        expectPlayback(app, fixture, candidate);
      });
    },
  );
}

for (const source of [null, "TL-local"]) {
  for (const timing of [
    "route first",
    "load first",
    "index last",
    "load before route and index",
  ] as const) {
    const context = (source ?? "a manual queue") + " with " + timing;
    function selectClip(app: AutoplayQueue, fixture: Fixture) {
      const late =
        timing === "index last" || timing === "load before route and index";
      const loadFirst =
        timing === "load first" || timing === "load before route and index";
      if (!loadFirst) fixture.navigate("/watch?v=" + clip);
      if (late) app.queue.playerApi.loadVideoByPlayerVars({ video_id: clip });
      else app.next();
      if (loadFirst) fixture.navigate("/watch?v=" + clip);
      if (late) app.queue.store.dispatch({ payload: 1 });
    }
    void test("unknown release of a queued song after " + context, async () => {
      const app = autoplayQueue(item(origin, audio, source));
      app.rows.push(item(clip, audio, null));
      app.recommendations.push(item(candidate, audio, mix));
      const gate = deferred<undefined>();
      await withFixture(delayedRelease(app, gate.promise), async (fixture) => {
        await applyFilter(fixture);
        await fixture.until(() => fixture.visible("#" + candidate));
        app.start();
        followRecommendations(app, fixture);
        selectClip(app, fixture);
        await fixture.settle();
        assert.deepEqual(app.loads, [origin]);
        gate.resolve(undefined);
        await nextTurn();
        await fixture.settle();
        expectPlayback(app, fixture, candidate);
      });
    });
    void test(
      "a hidden item added via Play next is skipped after " + context,
      () => {
        const app = autoplayQueue(item(origin, audio, source));
        app.rows.push(item(clip, video, null));
        app.recommendations.push(item(candidate, audio, mix));
        return withFixture(app.options, async (fixture) => {
          app.start();
          followRecommendations(app, fixture);
          selectClip(app, fixture);
          await fixture.settle();
          expectPlayback(app, fixture, candidate);
        });
      },
    );
  }
}

for (const source of ["TL-local", null]) {
  for (const kind of [video, audio]) {
    void test(
      "a direct link stops at a listless " +
        (kind === video ? "clip" : "pending song") +
        " after " +
        (source ?? "a manual queue"),
      async () => {
        const app = autoplayQueue(item(origin, audio, source));
        app.rows.push(item(clip, kind, null));
        app.recommendations.push(item(candidate, audio, mix));
        const gate = deferred<undefined>();
        await withFixture(
          delayedRelease(app, gate.promise),
          async (fixture) => {
            await applyFilter(fixture);
            await fixture.until(() => fixture.visible("#" + candidate));
            app.start();
            followRecommendations(app, fixture);
            fixture.navigate("/watch?v=" + clip);
            app.queue.playerApi.loadVideoByPlayerVars({ video_id: clip });
            await fixture.settle();
            assert.deepEqual(app.loads, [origin, "pause"]);
            assert.deepEqual(app.positions, []);
            assert.equal(
              fixture.document.documentElement.hasAttribute(
                "data-youtube-tools-blocked",
              ),
              true,
            );
            gate.resolve(undefined);
            await nextTurn();
            await fixture.settle();
            assert.deepEqual(app.loads, [origin, "pause"]);
          },
        );
      },
    );
  }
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

for (const source of [null, "TL-local"]) {
  void test(
    "a promoted duplicate stays hidden and Previous returns to " +
      (source ?? "the manual entry"),
    () => {
      const app = autoplayQueue(item(origin, audio, source));
      const repeated = item(origin, audio, mix, "duplicate");
      const song = item(candidate, audio, mix, "allowed");
      app.recommendations.push(repeated, song);
      return withFixture(app.options, async (fixture) => {
        app.start();
        followRecommendations(app, fixture);
        const copy = fixture.element(autoRows);
        const next = fixture.element(autoRows + ":last-child");
        fixture.element("#contents").append(copy);
        app.promote(fixture, repeated);
        await fixture.settle();
        fixture.element("#contents").append(next);
        await fixture.settle();
        expectPlayback(app, fixture, candidate);
        assert.deepEqual(visiblePositions(fixture), [1, 3]);
        app.queue.selectQueueItem = (entry) => {
          app.selected.push(entry.playlistPanelVideoRenderer.videoId);
          app.queue.store.dispatch({ payload: app.rows.indexOf(entry) });
        };
        app.queue.store.dispatch({ payload: 1 });
        fixture.navigate("/watch?v=" + origin + "&list=" + mix);
        app.queue.playerApi.loadVideoByPlayerVars({ video_id: origin });
        await fixture.settle();
        assert.equal(app.queue.getCurrentItemIndex(), 0);
        assert.deepEqual(app.selected, [origin]);
      });
    },
  );
}

void test("Previous selects the manual row when distinct songs share an endpoint index", () => {
  const manual = item(origin, audio, null, undefined, 72);
  const earlier = item("earlier0001", audio, "TL-older", "old", 72);
  const duplicate = item(origin, audio, mix, "repeat", 72);
  const endpoint = (entry: Entry) =>
    entry.playlistPanelVideoRenderer.navigationEndpoint.watchEndpoint;
  const app = autoplayQueue(manual);
  app.rows.unshift(earlier);
  app.queue.store.dispatch({ payload: 1 });
  app.recommendations.push(duplicate, item(candidate, audio, mix, "allowed"));
  return withFixture(app.options, async (fixture) => {
    app.start();
    followRecommendations(app, fixture);
    app.promote(fixture, duplicate);
    await fixture.settle();
    expectPlayback(app, fixture, candidate);
    const dispatch = app.queue.store.dispatch.bind(app.queue.store);
    app.queue.store.dispatch = (action) => {
      dispatch(action);
      const selected = app.rows[action.payload];
      assert.ok(selected !== undefined);
      const { videoId, playlistId } = endpoint(selected);
      fixture.navigate(
        "/watch?v=" +
          videoId +
          (playlistId === undefined ? "" : "&list=" + playlistId),
      );
      app.queue.playerApi.loadVideoByPlayerVars({ video_id: videoId });
    };
    app.queue.selectQueueItem = (entry) => {
      const payload = app.rows.findIndex(
        (row) => endpoint(row).index === endpoint(entry).index,
      );
      app.queue.store.dispatch({ payload });
    };
    app.queue.store.dispatch({ payload: 2 });
    await fixture.settle();
    assert.equal(app.queue.getCurrentItemIndex(), 1);
    assert.equal(fixture.window.location.search, "?v=" + origin);
    assert.deepEqual(app.loads, [origin, candidate, origin]);
    assert.deepEqual(app.positions, [1, 2, 3, 2, 1]);
  });
});

for (const named of [true, false]) {
  void test(
    "a recommendation cannot hide another occurrence added to a playlist " +
      (named ? "with IDs" : "without IDs"),
    () => {
      const app = autoplayQueue(item(origin, audio, mix, "first"));
      const explicit = item(origin, audio, mix, named ? "manual" : undefined);
      app.recommendations.push(
        item(origin, audio, mix, named ? "suggestion" : undefined),
      );
      return withFixture(app.options, async (fixture) => {
        app.start();
        app.rows.push(explicit);
        render(fixture, explicit);
        await fixture.settle();
        app.queue.store.dispatch({ payload: 1 });
        app.start();
        await fixture.settle();
        assert.deepEqual(app.loads, [origin, origin]);
        assert.deepEqual(visiblePositions(fixture), [1, 2]);
        assert.deepEqual(visiblePositions(fixture, autoRows), []);
      });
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
