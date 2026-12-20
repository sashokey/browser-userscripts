import { read } from "./dom.ts";
import type { Track } from "./music-playback.ts";
import {
  id,
  invoke,
  items,
  object,
  queueRenderer,
  queueTrack,
  track,
} from "./music-tracks.ts";

type ConfirmedTracks = ReadonlyMap<string, boolean>;
export const duplicateAttribute = "data-ytt-duplicate";
const offeredByQueue = new WeakMap<object, ReadonlySet<unknown>>();

function occurrence(data: unknown): unknown {
  const entry = id(read(data, "playlistSetVideoId"));
  if (entry === undefined) return data;
  const endpoint = read(data, "navigationEndpoint", "watchEndpoint");
  return JSON.stringify([
    id(read(endpoint, "playlistId")),
    id(read(data, "videoId")),
    entry,
  ]);
}

export function rememberRecommendations(
  owner: object,
  state: unknown,
  rows: readonly unknown[],
) {
  if (read(state, "isInfinite") === true) {
    offeredByQueue.delete(owner);
    return;
  }
  const entries = read(state, "automixItems");
  const suggestions: readonly unknown[] = Array.isArray(entries) ? entries : [];
  const previous = offeredByQueue.get(owner);
  if (suggestions.length === 0 && previous === undefined) return;
  const offered = new Set<unknown>();
  const unique = new Map<string, object | undefined>();
  function collect(row: unknown, suggested: boolean) {
    const data = queueRenderer(row);
    if (!object(data)) return;
    const key = occurrence(data);
    if (suggested || previous?.has(key) === true) offered.add(key);
    if (key !== data) return;
    const list = id(
      read(data, "navigationEndpoint", "watchEndpoint", "playlistId"),
    );
    const video = id(read(data, "videoId"));
    if (list === undefined || video === undefined) return;
    const pair = JSON.stringify([list, video]);
    unique.set(pair, unique.has(pair) ? undefined : data);
  }
  for (const row of rows) collect(row, false);
  for (const entry of suggestions) collect(entry, true);
  for (const [pair, data] of unique) {
    if (
      data === undefined ||
      !(offered.has(data) || previous?.has(pair) === true)
    )
      continue;
    offered.add(data);
    offered.add(pair);
  }
  if (offered.size === 0) offeredByQueue.delete(owner);
  else offeredByQueue.set(owner, offered);
  return offered;
}

export function isRecommendation(owner: object, item: unknown): boolean {
  return (
    offeredByQueue.get(owner)?.has(occurrence(queueRenderer(item))) === true
  );
}

export function infiniteQueue(store: unknown): boolean {
  return read(invoke(store, "getState"), "queue", "isInfinite") === true;
}

function duplicates(
  tracks: readonly (Track | undefined)[],
  confirmed: ConfirmedTracks,
  selected: number,
) {
  const first = new Map<string, number>();
  const hidden = new Set<number>();
  for (const [index, song] of tracks.entries()) {
    if (song === undefined || (confirmed.get(song.id) ?? song.allowed) !== true)
      continue;
    const earlier = first.get(song.id);
    if (earlier === undefined) first.set(song.id, index);
    else if (index === selected) {
      first.set(song.id, index);
      hidden.add(earlier);
    } else hidden.add(index);
  }
  return hidden;
}

export function queueDuplicates(
  owner: object,
  rows: readonly unknown[],
  confirmed: ConfirmedTracks,
  selected: number,
) {
  if (infiniteQueue(read(owner, "store")))
    return duplicates(rows.map(queueTrack), confirmed, selected);
  if (!offeredByQueue.has(owner)) return;
  const hidden = duplicates(rows.map(queueTrack), confirmed, -1);
  for (const index of hidden)
    if (!isRecommendation(owner, rows[index])) hidden.delete(index);
  return hidden;
}

export function autoplayDuplicates(
  rows: readonly unknown[],
  recommended: readonly unknown[],
  confirmed: ConfirmedTracks,
) {
  return duplicates([...rows, ...recommended].map(queueTrack), confirmed, -1);
}

export function updateDuplicates(
  root: Element,
  confirmed: ConfirmedTracks,
): void {
  const owner = read(root, "queue");
  const state = read(invoke(read(owner, "store"), "getState"), "queue");
  const radio = read(state, "isInfinite") === true;
  const offered = object(owner)
    ? rememberRecommendations(owner, state, items(owner))
    : undefined;
  for (const queue of root.querySelectorAll("ytmusic-player-queue")) {
    const main = queue.querySelectorAll(
      "#contents > ytmusic-player-queue-item",
    );
    const recommendations = queue.querySelectorAll(
      "#automix-contents > ytmusic-player-queue-item",
    );
    const rows = [...main, ...recommendations];
    const selected = rows.findIndex((row) => row.hasAttribute("selected"));
    const hidden = duplicates(
      rows.map((row) => track(read(row, "data"))),
      confirmed,
      radio ? selected : -1,
    );
    for (const [index, row] of rows.entries()) {
      row.toggleAttribute(
        duplicateAttribute,
        hidden.has(index) &&
          (radio ||
            index >= main.length ||
            offered?.has(occurrence(read(row, "data"))) === true),
      );
    }
  }
}
