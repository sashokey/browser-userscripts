export const playbackMethods = [
  "loadVideoByPlayerVars",
  "cueVideoByPlayerVars",
  "enqueueVideoByPlayerVars",
  "playVideo",
] as const;
export type PlaybackMethod = (typeof playbackMethods)[number];

export type Track = { id: string; allowed: boolean | undefined };
export type Selection = {
  id: string;
  index: number;
  item: unknown;
  list?: string;
};

export type PlaybackInput = {
  method: PlaybackMethod;
  track: Track | undefined;
  index: number;
  list: string | undefined;
  previous: Selection | undefined;
  confirmed: boolean | undefined;
  direct: boolean;
  canReplay: boolean;
};

export function allowsQueueTrack(
  track: Track | undefined,
  index: number,
  list: string | undefined,
  selection: Selection | undefined,
): boolean {
  return (
    track?.allowed ??
    (track !== undefined &&
      selection?.id === track.id &&
      selection.index === index &&
      selection.list === list)
  );
}

export function decidePlayback({
  method,
  track,
  index,
  list,
  previous,
  confirmed,
  direct,
  canReplay,
}: PlaybackInput) {
  const known = confirmed ?? track?.allowed;
  const allowed = known ?? allowsQueueTrack(track, index, list, previous);
  if (
    method === "cueVideoByPlayerVars" ||
    method === "enqueueVideoByPlayerVars"
  )
    return allowed ? "prepare" : "reject";
  if (allowed) return "play";
  if (direct && known === false) return "pause";
  if (canReplay && (index < 0 || known === undefined)) return "defer";
  return direct ? "pause" : "skip";
}
