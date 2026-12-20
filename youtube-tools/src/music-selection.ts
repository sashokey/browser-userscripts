import { read } from "./dom.ts";
import {
  isRecommendation,
  queueDuplicates,
  rememberRecommendations,
} from "./music-duplicates.ts";
import type { Selection } from "./music-playback.ts";
import {
  currentIndex,
  invoke,
  items,
  queueEntryId,
  queueList,
  queueTrack,
  watchId,
  watchList,
} from "./music-tracks.ts";

function targetIndex(
  rows: readonly unknown[],
  current: number,
  target: string,
  requestList: string | undefined,
): number {
  const matchesTarget = (row: unknown) => {
    if (queueTrack(row)?.id !== target) return false;
    const list = queueList(row);
    return (
      requestList === undefined ||
      requestList === list ||
      (list === undefined &&
        watchId() === target &&
        watchList() === requestList)
    );
  };
  return matchesTarget(rows[current]) ? current : rows.findIndex(matchesTarget);
}

function sameEntry(left: unknown, right: unknown): boolean {
  const track = queueTrack(left);
  return (
    track !== undefined &&
    queueTrack(right)?.id === track.id &&
    queueList(left) === queueList(right) &&
    queueEntryId(left) === queueEntryId(right)
  );
}

function retainedIndex(rows: readonly unknown[], song: Selection): number {
  const retained = rows.indexOf(song.item);
  if (retained >= 0) return retained;
  if (sameEntry(song.item, rows[song.index])) return song.index;
  if (queueEntryId(song.item) === undefined) return -1;
  return rows.findIndex((entry) => sameEntry(song.item, entry));
}

export function queueTarget(
  owner: object,
  target: string,
  requestList: string | undefined,
  previous: Selection | undefined,
  confirmed: ReadonlyMap<string, boolean>,
) {
  const rows = items(owner);
  const current = currentIndex(owner);
  const next = targetIndex(rows, current, target, requestList);
  const entry = rows[next];
  const state = read(invoke(read(owner, "store"), "getState"), "queue");
  if (queueEntryId(entry) === undefined)
    rememberRecommendations(owner, state, rows);
  const list = queueList(entry);
  const routeList = requestList ?? list ?? watchList();
  const origin = previous === undefined ? -1 : retainedIndex(rows, previous);
  const continuing = origin >= 0 && next >= 0 && next !== origin;
  const promoted =
    continuing && next > origin && isRecommendation(owner, entry);
  const manual =
    continuing &&
    list === undefined &&
    (current === next || current === origin) &&
    read(state, "isInfinite") === false;
  const duplicate =
    previous !== undefined &&
    (promoted || previous.list === routeList) &&
    previous.item !== entry &&
    next >= 0 &&
    queueDuplicates(owner, rows, confirmed, origin)?.has(next) === true;
  return { rows, current, next, routeList, promoted, manual, duplicate };
}

export function previousIndex(
  song: Selection,
  { rows, routeList, promoted }: ReturnType<typeof queueTarget>,
): number | undefined {
  if (routeList === undefined || song.list === routeList || promoted)
    return retainedIndex(rows, song);
  const retained = rows.indexOf(song.item);
  return song.list === undefined && retained >= 0 ? retained : undefined;
}
