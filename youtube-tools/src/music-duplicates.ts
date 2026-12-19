import { read } from "./dom.ts";
import type { Track } from "./music-playback.ts";
import { invoke, queueTrack, track } from "./music-tracks.ts";

type ConfirmedTracks = ReadonlyMap<string, boolean>;
export const duplicateAttribute = "data-ytt-duplicate";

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

export function radioDuplicates(
  owner: object,
  rows: readonly unknown[],
  confirmed: ConfirmedTracks,
  selected: number,
) {
  if (!infiniteQueue(read(owner, "store"))) return;
  return duplicates(rows.map(queueTrack), confirmed, selected);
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
  const radio = infiniteQueue(read(root, "queue", "store"));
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
      selected,
    );
    for (const [index, row] of rows.entries()) {
      row.toggleAttribute(
        duplicateAttribute,
        (radio || index >= main.length) && hidden.has(index),
      );
    }
  }
}
