import assert from "node:assert/strict";
import { test } from "node:test";
import { decidePlayback, type PlaybackInput } from "../src/music-playback.ts";

const request: PlaybackInput = {
  method: "loadVideoByPlayerVars",
  track: { id: "song", allowed: undefined },
  index: 1,
  list: "list",
  previous: undefined,
  confirmed: undefined,
  direct: false,
  canReplay: true,
};

void test("verified track type takes precedence over the queue label", () => {
  const song = { id: "song", allowed: true };
  const clip = { id: "clip", allowed: false };
  assert.equal(
    decidePlayback({ ...request, track: song, confirmed: false }),
    "skip",
  );
  assert.equal(
    decidePlayback({ ...request, track: clip, confirmed: true }),
    "play",
  );
});

void test("only the same occurrence of an untyped track can resume", () => {
  const previous = { id: "song", index: 1, list: "list", item: {} };
  const resume = { ...request, previous, canReplay: false };
  assert.equal(decidePlayback(resume), "play");
  assert.equal(decidePlayback({ ...resume, index: 2 }), "skip");
  assert.equal(decidePlayback({ ...resume, list: "other" }), "skip");
  assert.equal(decidePlayback({ ...resume, track: undefined }), "skip");
});

void test("direct loads wait for metadata but reject a confirmed clip immediately", () => {
  const direct = {
    ...request,
    index: -1,
    track: undefined,
    list: undefined,
    direct: true,
  };
  assert.equal(decidePlayback(direct), "defer");
  assert.equal(decidePlayback({ ...direct, confirmed: false }), "pause");
  assert.equal(decidePlayback({ ...direct, confirmed: true }), "play");
  assert.equal(decidePlayback({ ...direct, canReplay: false }), "pause");
});

for (const method of [
  "cueVideoByPlayerVars",
  "enqueueVideoByPlayerVars",
] as const) {
  void test(`${method} never requests playback or a queue change`, () => {
    assert.equal(decidePlayback({ ...request, method }), "reject");
    assert.equal(
      decidePlayback({ ...request, method, confirmed: true }),
      "prepare",
    );
    assert.equal(
      decidePlayback({ ...request, method, confirmed: false }),
      "reject",
    );
  });
}
