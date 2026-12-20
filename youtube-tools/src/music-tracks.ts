import { read } from "./dom.ts";
import { libraryItem } from "./music-library.ts";
import type { Track } from "./music-playback.ts";
const audioTracks = new Set([
  "MUSIC_VIDEO_TYPE_ATV",
  "MUSIC_VIDEO_TYPE_PRIVATELY_OWNED_TRACK",
]);

export const blocked = "data-youtube-tools-blocked";
export const queueTimeout = 8000;

export function object(value: unknown): value is object {
  return value !== null && typeof value === "object";
}

export function invoke(
  owner: unknown,
  key: string,
  ...args: unknown[]
): unknown {
  const method = read(owner, key);
  if (typeof method !== "function") return;
  try {
    return Reflect.apply(method, owner, args);
  } catch {
    return undefined;
  }
}

export function id(value: unknown): string | undefined {
  if (typeof value === "string" && value.length > 0) return value;
  return undefined;
}

export function videoArgument(value: unknown): string | undefined {
  return id(read(value, "video_id")) ?? id(read(value, "videoId"));
}

export function playlistArgument(value: unknown): string | undefined {
  return (
    id(read(value, "playlist_id")) ??
    id(read(value, "playlistId")) ??
    id(read(value, "list"))
  );
}

function savedTrack(data: unknown): boolean {
  return libraryItem(read(data, "menu", "menuRenderer")) !== undefined;
}

export function track(data: unknown): Track | undefined {
  const endpoints = [
    read(data, "navigationEndpoint", "watchEndpoint"),
    read(data, "onTap", "watchEndpoint"),
    read(
      data,
      "flexColumns",
      "0",
      "musicResponsiveListItemFlexColumnRenderer",
      "text",
      "runs",
      "0",
      "navigationEndpoint",
      "watchEndpoint",
    ),
  ];
  const videoId =
    id(read(data, "videoId")) ??
    id(read(data, "playlistItemData", "videoId")) ??
    endpoints.map((endpoint) => id(read(endpoint, "videoId"))).find(Boolean);
  if (videoId === undefined) return;
  for (const endpoint of endpoints) {
    if (read(endpoint, "videoId") !== videoId) continue;
    const kind = read(
      endpoint,
      "watchEndpointMusicSupportedConfigs",
      "watchEndpointMusicConfig",
      "musicVideoType",
    );
    if (typeof kind === "string")
      return { id: videoId, allowed: audioTracks.has(kind) };
  }
  return { id: videoId, allowed: savedTrack(data) || undefined };
}

export function queueRenderer(item: unknown): unknown {
  return (
    read(item, "playlistPanelVideoRenderer") ??
    read(
      item,
      "playlistPanelVideoWrapperRenderer",
      "primaryRenderer",
      "playlistPanelVideoRenderer",
    )
  );
}

export function queueTrack(item: unknown): Track | undefined {
  return track(queueRenderer(item));
}

export function queueEntryId(item: unknown): string | undefined {
  return id(read(queueRenderer(item), "playlistSetVideoId"));
}

export function queueList(item: unknown): string | undefined {
  return id(
    read(
      queueRenderer(item),
      "navigationEndpoint",
      "watchEndpoint",
      "playlistId",
    ),
  );
}

export function items(queue: object): unknown[] {
  const list = invoke(queue, "getItems");
  return Array.isArray(list) ? list : [];
}

export function currentIndex(queue: object): number {
  const index = invoke(queue, "getCurrentItemIndex");
  return typeof index === "number" && Number.isSafeInteger(index) ? index : -1;
}

export function playerTrack(
  player: unknown,
  candidate: string,
): boolean | undefined {
  const details = read(invoke(player, "getPlayerResponse"), "videoDetails");
  if (read(details, "videoId") !== candidate) return;
  const kind = read(details, "musicVideoType");
  if (typeof kind === "string") return audioTracks.has(kind);
  return undefined;
}

export function watchId(): string | undefined {
  if (location.pathname !== "/watch") return;
  return id(new URLSearchParams(location.search).get("v"));
}

export function currentList(): string | undefined {
  if (location.pathname !== "/watch" && location.pathname !== "/playlist")
    return;
  return id(new URLSearchParams(location.search).get("list"));
}

export function watchList(): string | undefined {
  if (location.pathname === "/watch") return currentList();
  return undefined;
}

export function documentRoot(): Element | null {
  return document.documentElement;
}

export function playbackVideo(player: unknown): string | null | undefined {
  const playing = id(read(invoke(player, "getVideoData"), "video_id"));
  const direct =
    documentRoot()?.hasAttribute(blocked) === true && watchList() === undefined
      ? watchId()
      : undefined;
  if (direct === undefined) return playing;
  if (playing !== undefined && playing !== direct) return null;
  const response = id(
    read(invoke(player, "getPlayerResponse"), "videoDetails", "videoId"),
  );
  return response !== undefined && response !== direct ? null : direct;
}
export function isDirectWatch(target: string): boolean {
  return watchId() === target && watchList() === undefined;
}
export function block(value: boolean): void {
  documentRoot()?.toggleAttribute(blocked, value);
}

export type ActivePlayer = (owner: object, player: object) => boolean;
