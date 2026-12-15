import { enabled } from "./state.ts";

const objectConstructorSource = Function.prototype.toString.call(Object);
const maxAudioPreloads = 256;
const accessorValue = Symbol();

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function object(value: unknown): value is object {
  return (
    value !== null && (typeof value === "object" || typeof value === "function")
  );
}

function dataValue(source: object, key: string): unknown {
  for (
    let owner: object | null = source;
    owner !== null;
    owner = Reflect.getPrototypeOf(owner)
  ) {
    const descriptor = Object.getOwnPropertyDescriptor(owner, key);
    if (descriptor !== undefined) {
      if (!("value" in descriptor)) return accessorValue;
      const value: unknown = descriptor.value;
      return value;
    }
  }
  return undefined;
}

function hasAccessors(source: object): boolean {
  return Reflect.ownKeys(source).some((key) => {
    const descriptor = Object.getOwnPropertyDescriptor(source, key);
    return descriptor !== undefined && !("value" in descriptor);
  });
}

function withProperty(
  source: object,
  key: "args" | "audio_only",
  value: unknown,
): object | undefined {
  const prototype = Reflect.getPrototypeOf(source);
  if (hasAccessors(source)) return;
  for (
    let owner = prototype;
    owner !== null;
    owner = Reflect.getPrototypeOf(owner)
  ) {
    const constructor = Object.getOwnPropertyDescriptor(owner, "constructor");
    if (constructor !== undefined) {
      const nativeConstructor: unknown = constructor.value;
      if (
        typeof nativeConstructor !== "function" ||
        Function.prototype.toString.call(nativeConstructor) !==
          objectConstructorSource
      )
        return;
      break;
    }
    if (hasAccessors(owner)) return;
  }
  const descriptor = Object.getOwnPropertyDescriptor(source, key);
  const extensible = Object.isExtensible(source);
  if (
    descriptor !== undefined
      ? descriptor.writable !== true
      : !extensible || Reflect.has(source, key)
  )
    return;
  const descriptors = Object.getOwnPropertyDescriptors(source);
  descriptors[key] =
    descriptor !== undefined
      ? { ...descriptor, value }
      : { configurable: true, enumerable: true, writable: true, value };
  const copy = Object.defineProperties({}, descriptors);
  Object.setPrototypeOf(copy, prototype);
  return extensible ? copy : Object.preventExtensions(copy);
}

function observeGetter(
  source: object,
  key: string,
  value: (result: unknown) => void,
): (() => void) | undefined {
  try {
    const descriptor = Object.getOwnPropertyDescriptor(source, key);
    const getter: unknown =
      descriptor === undefined ? undefined : Reflect.get(descriptor, "get");
    if (descriptor?.configurable !== true || typeof getter !== "function")
      return;
    const get = function (this: unknown): unknown {
      const result: unknown = Reflect.apply(getter, this, []);
      value(result);
      return result;
    };
    if (!Reflect.defineProperty(source, key, { ...descriptor, get })) return;
    return () => {
      try {
        if (Object.getOwnPropertyDescriptor(source, key)?.get === get)
          Reflect.defineProperty(source, key, descriptor);
      } catch {}
    };
  } catch {}
  return undefined;
}

type Callable = (this: unknown, ...args: unknown[]) => unknown;
type Preloads = {
  injected: Set<string>;
  native: Set<string>;
  nativeOverflow: boolean;
};

function callable(value: unknown): value is Callable {
  return typeof value === "function";
}

export function audio(): void {
  const patches = new WeakMap<object, Map<string, () => unknown>>();
  const wrappers = new WeakSet();
  const audioPreloads = new WeakMap<object, Preloads>();

  function rememberPreload(
    owner: object,
    id: string | undefined,
    native: boolean,
  ): void {
    let preloads = audioPreloads.get(owner);
    if (preloads === undefined) {
      preloads = {
        injected: new Set(),
        native: new Set(),
        nativeOverflow: false,
      };
      audioPreloads.set(owner, preloads);
    }
    if (id === undefined) {
      preloads.nativeOverflow = true;
    } else if (native) {
      preloads.injected.delete(id);
      if (preloads.native.size < maxAudioPreloads) preloads.native.add(id);
      else if (!preloads.native.has(id)) preloads.nativeOverflow = true;
    } else if (
      !preloads.native.has(id) &&
      preloads.injected.size < maxAudioPreloads
    )
      preloads.injected.add(id);
  }

  function intercept(
    owner: unknown,
    key: string,
    transform: (value: unknown) => unknown,
  ): void {
    if (!object(owner)) return;
    const previous = patches.get(owner);
    try {
      const descriptor = Object.getOwnPropertyDescriptor(owner, key);
      const installed = previous?.get(key);
      if (installed !== undefined && descriptor?.get === installed) return;
      if (
        descriptor !== undefined &&
        (descriptor.configurable !== true ||
          !("value" in descriptor) ||
          descriptor.writable === false)
      )
        return;
      let inherited: PropertyDescriptor | undefined;
      if (descriptor === undefined && Reflect.has(owner, key)) {
        const visited = new Set([owner]);
        let prototype = Reflect.getPrototypeOf(owner);
        while (prototype !== null && inherited === undefined) {
          if (visited.has(prototype)) return;
          visited.add(prototype);
          inherited = Object.getOwnPropertyDescriptor(prototype, key);
          if (inherited === undefined)
            prototype = Reflect.getPrototypeOf(prototype);
        }
        if (inherited?.writable !== true) return;
      }
      let followsPrototype = inherited !== undefined;
      let original: unknown = Reflect.get(owner, key);
      let value: unknown = transform(original);
      const get = function (this: unknown): unknown {
        if (followsPrototype) {
          const prototype = Reflect.getPrototypeOf(owner);
          const implementation: unknown =
            prototype !== null ? Reflect.get(prototype, key, this) : undefined;
          if (!Object.is(implementation, original)) {
            value = transform(implementation);
            original = implementation;
          }
        }
        return value;
      };
      Object.defineProperty(owner, key, {
        configurable: true,
        enumerable: descriptor?.enumerable ?? inherited?.enumerable ?? true,
        get,
        set(this: object, next: unknown) {
          if (this === owner) {
            value = transform(next);
            followsPrototype = false;
            return;
          }
          const own = Object.getOwnPropertyDescriptor(this, key);
          if (own === undefined) {
            Object.defineProperty(this, key, {
              value: next,
              configurable: true,
              enumerable: true,
              writable: true,
            });
          } else if (own.writable === true) {
            Object.defineProperty(this, key, { value: next });
          }
        },
      });
      const keys = previous ?? new Map<string, () => unknown>();
      keys.set(key, get);
      patches.set(owner, keys);
    } catch {}
  }

  function wrap(
    value: unknown,
    apply: (
      target: Callable,
      receiver: unknown,
      argumentsList: unknown[],
    ) => unknown,
  ): unknown {
    if (!callable(value) || wrappers.has(value)) return value;
    const wrapped = new Proxy(value, { apply });
    wrappers.add(wrapped);
    return wrapped;
  }

  function transport(player: unknown): void {
    for (const method of [
      "loadVideoByPlayerVars",
      "cueVideoByPlayerVars",
      "preloadVideoByPlayerVars",
    ] as const) {
      intercept(player, method, (original) =>
        wrap(original, (target, receiver, args) => {
          const owner = object(receiver) ? receiver : undefined;
          const preloads =
            owner === undefined ? undefined : audioPreloads.get(owner);
          const preload = method === "preloadVideoByPlayerVars";
          const current = enabled("audioOnly");
          let videoId: string | undefined;
          let idKey = "video_id";
          let opaqueId = false;
          let opaqueMode = false;
          let parameters = args;
          let preserveNative = false;
          const params = args[0];
          if (current || preloads !== undefined || preload) {
            try {
              if (record(params)) {
                const mode = dataValue(params, "audio_only");
                opaqueMode = mode === accessorValue;
                preserveNative = mode === true || opaqueMode;
                if (preload || preloads !== undefined) {
                  const nativeId = dataValue(params, "video_id");
                  if (
                    typeof nativeId !== "string" &&
                    nativeId !== accessorValue
                  )
                    idKey = "videoId";
                  const id =
                    idKey === "video_id" ? nativeId : dataValue(params, idKey);
                  if (typeof id === "string") videoId = id;
                  opaqueId = id === accessorValue;
                }
                if (
                  current
                    ? !preserveNative &&
                      (!preload ||
                        (videoId !== undefined &&
                          preloads?.nativeOverflow !== true &&
                          (preloads === undefined ||
                            preloads.injected.has(videoId) ||
                            preloads.injected.size < maxAudioPreloads)))
                    : !preload &&
                      videoId !== undefined &&
                      videoId !== "" &&
                      preloads !== undefined &&
                      (mode === undefined || mode === null) &&
                      preloads.injected.has(videoId)
                ) {
                  const updated = withProperty(params, "audio_only", current);
                  if (updated !== undefined)
                    parameters = [updated, ...args.slice(1)];
                }
              }
            } catch {}
          }
          let nativeAudio = preserveNative;
          let restoreId: (() => void) | undefined;
          let restoreMode: (() => void) | undefined;
          if (
            owner !== undefined &&
            preload &&
            preserveNative &&
            record(params)
          ) {
            if (opaqueId)
              restoreId = observeGetter(params, idKey, (id) => {
                if (typeof id === "string") videoId = id;
              });
            if (opaqueMode)
              restoreMode = observeGetter(params, "audio_only", (mode) => {
                nativeAudio = mode === true;
              });
          }
          let result: unknown;
          try {
            result = Reflect.apply(target, receiver, parameters);
          } finally {
            restoreMode?.();
            restoreId?.();
          }
          if (
            owner !== undefined &&
            preload &&
            (videoId !== undefined || opaqueId) &&
            (nativeAudio || parameters !== args)
          )
            rememberPreload(owner, videoId, nativeAudio);
          return result;
        }),
      );
    }
  }

  intercept(unsafeWindow, "yt", (yt) => {
    intercept(yt, "player", (player) => {
      intercept(player, "Application", (application) => {
        for (const method of ["create", "createAlternate"]) {
          intercept(application, method, (original) =>
            wrap(original, (target, receiver, args) => {
              const config = args[1];
              let parameters = args;
              if (enabled("audioOnly")) {
                try {
                  if (record(config)) {
                    const supplied: unknown = Object.getOwnPropertyDescriptor(
                      config,
                      "args",
                    )?.value;
                    if (record(supplied)) {
                      const payload = withProperty(
                        supplied,
                        "audio_only",
                        true,
                      );
                      const updated =
                        payload === undefined
                          ? undefined
                          : withProperty(config, "args", payload);
                      if (updated !== undefined)
                        parameters = [args[0], updated, ...args.slice(2)];
                    }
                  }
                } catch {}
              }
              const result: unknown = Reflect.apply(
                target,
                receiver,
                parameters,
              );
              transport(result);
              return result;
            }),
          );
        }
        return application;
      });
      return player;
    });
    return yt;
  });
}
