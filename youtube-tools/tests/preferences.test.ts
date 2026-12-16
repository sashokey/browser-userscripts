import assert from "node:assert/strict";
import { test } from "node:test";
import { createPreferences, type Setting } from "../src/preferences.ts";

function preferences(failure: "read" | "write" | "subscribe" | "none") {
  const handlers = new Map<Setting, (value: unknown) => void>();
  const writes: boolean[] = [];
  const controls = createPreferences({
    read(key) {
      if (failure === "read" && key === "showWatched")
        throw new Error("read unavailable");
      return failure === "subscribe" && key === "showWatched";
    },
    subscribe(key, notify) {
      if (failure === "subscribe" && key === "showWatched")
        throw new Error("subscription unavailable");
      handlers.set(key, notify);
    },
    write(key, value) {
      if (failure === "write") throw new Error("write unavailable");
      if (key === "audioOnly") writes.push(value);
    },
  });
  controls.initializePreferences();
  return {
    ...controls,
    writes,
    remote(key: Setting, value: unknown) {
      handlers.get(key)?.(value);
    },
  };
}

void test("a failed initial read still permits a remote preference change", () => {
  const prefs = preferences("read");
  assert.equal(prefs.enabled("showWatched"), false);
  prefs.remote("showWatched", true);
  assert.equal(prefs.enabled("showWatched"), true);
  prefs.remote("showWatched", undefined);
  assert.equal(prefs.enabled("showWatched"), false);
});

void test("a failed subscriber does not block the rest after a successful save", () => {
  const prefs = preferences("none");
  const observed: boolean[] = [];
  const lifetime = new AbortController();
  prefs.listen(
    "audioOnly",
    () => {
      throw new Error("subscriber failed");
    },
    lifetime.signal,
  );
  prefs.listen(
    "audioOnly",
    () => {
      observed.push(prefs.enabled("audioOnly"));
    },
    lifetime.signal,
  );
  prefs.flip("audioOnly");
  prefs.flip("audioOnly");
  lifetime.abort();
  prefs.remote("audioOnly", true);
  assert.deepEqual(prefs.writes, [true, false]);
  assert.deepEqual(observed, [true, false]);
  assert.equal(prefs.enabled("audioOnly"), true);
});

void test("a failed save leaves the displayed preference unchanged", () => {
  const prefs = preferences("write");
  const observed: boolean[] = [];
  prefs.listen("showWatched", () => {
    observed.push(prefs.enabled("showWatched"));
  });
  prefs.flip("showWatched");
  assert.equal(prefs.enabled("showWatched"), false);
  assert.deepEqual(observed, []);
});

void test("a failed subscription preserves the read value and the other subscription", () => {
  const prefs = preferences("subscribe");
  assert.equal(prefs.enabled("showWatched"), true);
  prefs.remote("audioOnly", true);
  assert.equal(prefs.enabled("audioOnly"), true);
});
