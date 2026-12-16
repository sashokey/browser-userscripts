import { read } from "./dom.ts";
import { playbackMethods, type PlaybackMethod } from "./music-playback.ts";
import { type Pending, hasPendingFetch } from "./music-queue.ts";
import type { Load } from "./music-load.ts";
import {
  type ActivePlayer,
  block,
  currentIndex,
  currentList,
  invoke,
  items,
  playbackVideo,
  playlistArgument,
  queueTrack,
  videoArgument,
  watchId,
} from "./music-tracks.ts";
type Guard = {
  owner: object;
  original: unknown;
  wrapper: unknown;
  get?: () => unknown;
};
function ownProperty(
  owner: object,
  key: string,
): PropertyDescriptor | undefined {
  try {
    return Object.getOwnPropertyDescriptor(owner, key);
  } catch {
    return undefined;
  }
}

function observeAssignment(
  owner: object,
  key: string,
  property: PropertyDescriptor | undefined,
  get: () => unknown,
  update: (value: unknown) => void,
): boolean {
  if (property?.configurable !== true || property.writable !== true)
    return false;
  try {
    return Reflect.defineProperty(owner, key, {
      configurable: true,
      enumerable: property.enumerable ?? false,
      get,
      set(this: object, value: unknown) {
        if (this === owner) update(value);
        else
          Object.defineProperty(this, key, {
            value,
            configurable: true,
            enumerable: true,
            writable: true,
          });
      },
    });
  } catch {
    return false;
  }
}

type Hooks = {
  stillActive: ActivePlayer;
  stopDeferredLoad: () => void;
  playerChanged: (owner: object) => void;
  allow: (
    owner: object,
    player: object,
    target: string,
    method: PlaybackMethod,
    load?: Load,
  ) => boolean;
};
export function playerHooks({
  stillActive,
  stopDeferredLoad,
  playerChanged,
  allow,
}: Hooks) {
  let preservingPlayer: object | undefined;
  let mediaRestore: { request: Pending; song: string } | undefined;
  const patched = new WeakMap<object, Map<string, Guard>>();
  const watchedPlayers = new WeakMap<object, () => unknown>();
  function preserveSelection(
    request: Pending,
    store: unknown,
    origin: number,
    fetchAt: number | undefined,
  ): boolean {
    const { queue: owner, player } = request;
    const current = currentIndex(owner);
    const song = request.origin?.id;
    const recover =
      request.recoverClip === true &&
      song !== undefined &&
      read(invoke(player, "getVideoData"), "video_id") !== song;
    if (fetchAt === undefined && current === origin && !recover) return true;
    const dispatch = read(store, "dispatch");
    const guards = patched.get(player);
    if (
      typeof dispatch !== "function" ||
      guards?.has("loadVideoByPlayerVars") !== true ||
      playbackMethods.some((name) => {
        const method = read(player, name);
        return (
          typeof method === "function" && method !== guards.get(name)?.wrapper
        );
      })
    )
      return false;
    const select = (index: number) => {
      Reflect.apply(dispatch, store, [{ type: "SET_INDEX", payload: index }]);
    };
    preservingPlayer = player;
    try {
      try {
        if (fetchAt !== undefined) {
          if (current === fetchAt) select(origin);
          if (!hasPendingFetch(owner)) select(fetchAt);
        } else if (recover && current === origin) {
          select(request.index);
        }
      } finally {
        if (stillActive(owner, player) && currentIndex(owner) !== origin) {
          if (recover) mediaRestore = { request, song };
          select(origin);
        }
      }
      return currentIndex(owner) === origin;
    } catch {
      return false;
    } finally {
      preservingPlayer = undefined;
      mediaRestore = undefined;
    }
  }

  function guard(owner: object, player: object): void {
    let methods = patched.get(player);
    if (methods === undefined) {
      methods = new Map();
      patched.set(player, methods);
    }
    for (const name of playbackMethods) {
      const descriptor = ownProperty(player, name);
      const last = methods.get(name);
      if (last?.get !== undefined && descriptor?.get === last.get) {
        last.owner = owner;
        continue;
      }
      if (descriptor !== undefined && descriptor.writable !== true) continue;
      const current = read(player, name);
      if (last !== undefined && last.wrapper === current) {
        last.owner = owner;
        continue;
      }
      if (typeof current !== "function") continue;
      const entry: Guard = { owner, original: undefined, wrapper: undefined };
      function wrap(value: unknown): unknown {
        entry.original = value;
        if (typeof value !== "function") return value;
        return new Proxy(value, {
          apply(method, receiver: unknown, args: unknown[]) {
            const owner = entry.owner;
            if (stillActive(owner, player)) {
              const playing =
                name === "playVideo" ? playbackVideo(player) : undefined;
              if (playing === null) return;
              const target =
                name === "playVideo"
                  ? (playing ??
                    queueTrack(items(owner)[currentIndex(owner)])?.id ??
                    watchId())
                  : videoArgument(args[0]);
              if (preservingPlayer === player) {
                const restore = mediaRestore;
                if (
                  name !== "loadVideoByPlayerVars" ||
                  restore === undefined ||
                  target !== restore.song
                )
                  return;
                mediaRestore = undefined;
                const result: unknown = Reflect.apply(method, receiver, args);
                restore.request.recoverClip = false;
                block(false);
                return result;
              }
              let load: Load | undefined;
              if (name === "loadVideoByPlayerVars") {
                stopDeferredLoad();
                if (target !== undefined) {
                  const suppliedList = playlistArgument(args[0]);
                  const list =
                    suppliedList ??
                    (location.pathname === "/playlist"
                      ? currentList()
                      : undefined);
                  const replay = () => {
                    if (
                      videoArgument(args[0]) !== target ||
                      playlistArgument(args[0]) !== suppliedList
                    )
                      return;
                    guard(owner, player);
                    const current = patched.get(player)?.get(name);
                    const original = current?.original;
                    if (
                      typeof original !== "function" ||
                      read(player, name) !== current?.wrapper
                    )
                      return;

                    if (allow(owner, player, target, name, { list }))
                      Reflect.apply(original, receiver, args);
                  };
                  load = { list, replay };
                }
              }

              if (
                target !== undefined &&
                !allow(owner, player, target, name, load)
              )
                return;
            }
            const result: unknown = Reflect.apply(method, receiver, args);
            return result;
          },
        });
      }
      entry.wrapper = wrap(current);
      const get = () => entry.wrapper;
      if (
        observeAssignment(player, name, descriptor, get, (replacement) => {
          if (replacement !== entry.wrapper) entry.wrapper = wrap(replacement);
        })
      ) {
        entry.get = get;
        methods.set(name, entry);
        continue;
      }
      try {
        if (Reflect.set(player, name, entry.wrapper)) methods.set(name, entry);
      } catch {
        continue;
      }
    }
  }

  function watchPlayer(owner: object): void {
    const property = ownProperty(owner, "playerApi");
    const installed = watchedPlayers.get(owner);
    if (installed !== undefined && property?.get === installed) return;
    let value = read(owner, "playerApi");
    const get = () => value;
    if (
      observeAssignment(owner, "playerApi", property, get, (replacement) => {
        if (replacement === value) return;
        value = replacement;

        playerChanged(owner);
      })
    )
      watchedPlayers.set(owner, get);
  }

  return { guard, watchPlayer, preserveSelection };
}
