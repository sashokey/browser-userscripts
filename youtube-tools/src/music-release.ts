import { read } from "./dom.ts";
import { musicRequest } from "./music-request.ts";

export const albumDetail = "is-album-detail-page";
const albumPage = "ytmusic-browse-response";
const albumSubtitle = "ytmusic-responsive-header-renderer .subtitle";

function year(text: unknown): number | undefined {
  if (typeof text !== "string") return;
  const match = /(?:^|•)\s*((?:19|20)\d{2})\s*$/u.exec(text);
  return match !== null ? Number(match[1]) : undefined;
}

function albumYear(response: unknown): number | undefined {
  const sections = read(
    response,
    "contents",
    "twoColumnBrowseResultsRenderer",
    "tabs",
    "0",
    "tabRenderer",
    "content",
    "sectionListRenderer",
    "contents",
  );
  if (!Array.isArray(sections)) return;
  for (const section of sections) {
    const runs = read(
      section,
      "musicResponsiveHeaderRenderer",
      "subtitle",
      "runs",
    );
    if (!Array.isArray(runs)) continue;
    for (const run of runs) {
      const value = year(read(run, "text"));
      if (value !== undefined) return value;
    }
  }
  return undefined;
}

function trackYear(response: unknown, videoId: string): number | undefined {
  if (read(response, "videoDetails", "videoId") !== videoId) return;
  const text = read(response, "videoDetails", "shortDescription");
  if (typeof text !== "string") return;
  return year(/^Released on:\s*(\d{4})-\d{2}-\d{2}\s*$/mu.exec(text)?.[1]);
}

function metadataAlbum(data: unknown): string | undefined {
  const runs = read(data, "longBylineText", "runs");
  const menu = read(data, "menu", "menuRenderer", "items");
  const byline: unknown[] = Array.isArray(runs) ? runs : [];
  const actions: unknown[] = Array.isArray(menu) ? menu : [];
  for (const entry of [...byline, ...actions]) {
    const source = read(entry, "menuNavigationItemRenderer") ?? entry;
    const key = read(
      source,
      "navigationEndpoint",
      "browseEndpoint",
      "browseId",
    );
    if (typeof key === "string" && /^MPRE[\w-]+$/u.test(key)) return key;
  }
  return undefined;
}

function albumId(row: Element): string | undefined {
  const href = row
    .querySelector('a[href*="browse/MPRE"]')
    ?.getAttribute("href");
  return href != null
    ? /^(?:https:\/\/music\.youtube\.com)?\/?browse\/(MPRE[\w-]+)(?:[?#]|$)/u.exec(
        href,
      )?.[1]
    : metadataAlbum(read(row, "data"));
}

function localYear(row: Element): number | undefined {
  if (!row.hasAttribute(albumDetail)) return;
  const subtitle = row.closest(albumPage)?.querySelector(albumSubtitle);
  return year(subtitle?.textContent);
}

type Lookup = {
  key: string;
  endpoint: "browse" | "player";
  tracks: Set<string>;
  rows: Set<Element>;
  playback: boolean;
};

export type ReleaseStatus = "allowed" | "blocked" | "pending";

async function lookup(
  job: Lookup,
  version: string | undefined,
  signal: AbortSignal,
  needed: () => boolean,
): Promise<number | "skipped" | undefined> {
  if (version === undefined || !/^\d+(?:\.\d+)+$/u.test(version)) return;
  const client = {
    clientName: "WEB_REMIX",
    clientVersion: version,
    platform: "DESKTOP",
  };
  const { key, endpoint } = job;
  for (let attempt = 0; attempt < 2 && !signal.aborted; attempt++) {
    if (!needed()) return "skipped";
    try {
      const deadline = AbortSignal.any([signal, AbortSignal.timeout(6000)]);
      if (endpoint === "browse") {
        const data = await musicRequest(
          endpoint,
          client,
          { browseId: key },
          deadline,
        );
        if (data !== undefined) return albumYear(data);
      } else {
        const data = await musicRequest(
          endpoint,
          client,
          { videoId: key },
          deadline,
        );
        const result = trackYear(data, key);
        if (result !== undefined) return result;
      }
    } catch {
      continue;
    }
  }
  return undefined;
}

export function releaseFilter(
  version: () => string | undefined,
  update: (row: Element) => void,
  playbackChanged: () => void,
) {
  const current = new Date().getFullYear();
  let limit = current;
  const years = new Map<string, number>();
  const failed = new Set<string>();
  const pending = new Map<string, Lookup>();
  const songs = new Map<string, string>();
  const queue: Lookup[] = [];
  let lifetime = new AbortController();
  let active = 0;

  function filtering() {
    return limit !== current;
  }

  function changedAlbum(target: Element, record: MutationRecord) {
    if (!filtering() || record.type === "attributes") return;
    const album = target.closest(albumPage);
    if (album?.isConnected !== true) return;
    if (target.closest(albumSubtitle) !== null) return album;
    for (const node of record.addedNodes) {
      if (
        node instanceof Element &&
        (node.matches(albumSubtitle) ||
          node.querySelector(albumSubtitle) !== null)
      )
        return album;
    }
    return undefined;
  }

  function remember(key: string, value: number) {
    if (years.size >= 2000 && !years.has(key)) {
      const oldest = years.keys().next().value;
      if (oldest !== undefined) years.delete(oldest);
    }
    years.set(key, value);
  }

  function pump(): void {
    while (active < 3 && queue.length > 0) {
      const job = queue.shift();
      if (job === undefined) return;
      active++;
      void run(job, lifetime.signal);
    }
  }

  async function run(job: Lookup, signal: AbortSignal) {
    function needed(): boolean {
      for (const id of job.tracks) if (!years.has(id)) return true;
      return false;
    }
    const result = await lookup(job, version(), signal, needed);
    if (signal.aborted) return;
    active--;
    pending.delete(job.key);
    if (result === undefined) {
      if (needed()) failed.add(job.key);
    } else if (
      result !== "skipped" &&
      (job.endpoint === "browse" || needed())
    ) {
      remember(job.key, result);
    }
    for (const row of job.rows) if (row.isConnected) update(row);
    if (job.playback) playbackChanged();
    pump();
  }

  function status(videoId: string, row?: Element): ReleaseStatus {
    if (!filtering()) return "allowed";
    const local = row === undefined ? undefined : localYear(row);
    if (local !== undefined) remember(videoId, local);
    const cached = years.get(videoId);
    if (cached !== undefined) return cached > limit ? "blocked" : "allowed";
    if (!/^[\w-]{11}$/u.test(videoId)) return "blocked";
    const release =
      (row === undefined ? undefined : albumId(row)) ?? songs.get(videoId);
    if (release !== undefined) songs.set(videoId, release);
    const album =
      release !== undefined && !failed.has(release) ? release : undefined;
    const key = album ?? videoId;
    const known = years.get(key);
    if (known !== undefined) {
      remember(videoId, known);
      return known > limit ? "blocked" : "allowed";
    }
    if (failed.has(key)) return "blocked";
    let job = pending.get(key);
    if (job === undefined) {
      job = {
        key,
        endpoint: album === undefined ? "player" : "browse",
        tracks: new Set(),
        rows: new Set(),
        playback: false,
      };
      pending.set(key, job);
      queue.push(job);
    }
    job.tracks.add(videoId);
    if (row !== undefined) job.rows.add(row);
    else if (!job.playback) {
      job.playback = true;
      const position = queue.indexOf(job);
      if (position > 0) {
        queue.splice(position, 1);
        queue.unshift(job);
      }
    }
    pump();
    return "pending";
  }

  function cancel() {
    lifetime.abort();
    lifetime = new AbortController();
    pending.clear();
    songs.clear();
    failed.clear();
    queue.length = 0;
    active = 0;
  }

  function select(value: number) {
    if (value === current) cancel();
    else failed.clear();
    limit = value;
  }

  function navigate() {
    if (!filtering()) return false;
    cancel();
    return true;
  }

  return { status, cancel, select, navigate, filtering, changedAlbum };
}
