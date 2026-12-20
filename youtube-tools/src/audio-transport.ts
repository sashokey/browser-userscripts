import { enabled } from "./state.ts";

const objectConstructorSource = Function.prototype.toString.call(Object);
const maxAudioPreloads = 256;
const accessorValue = Symbol();

export function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function object(value: unknown): value is object {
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
      } catch {
        return;
      }
    };
  } catch {
    return undefined;
  }
}

export type Callable = (this: unknown, ...args: unknown[]) => unknown;
type Preloads = {
  injected: Set<string>;
  native: Set<string>;
  nativeOverflow: boolean;
};

function shouldSetMode({
  current,
  preload,
  preloads,
  preserveNative,
  videoId,
  mode,
}: {
  current: boolean;
  preload: boolean;
  preloads: Preloads | undefined;
  preserveNative: boolean;
  videoId: string | undefined;
  mode: unknown;
}) {
  return current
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
        preloads.injected.has(videoId);
}
function planParameters(
  args: unknown[],
  preload: boolean,
  preloads: Preloads | undefined,
) {
  const current = enabled("audioOnly");
  let videoId: string | undefined;
  let idKey = "video_id";
  let opaqueId = false;
  let opaqueMode = false;
  let parameters = args;
  let preserveNative = false;
  const params = args[0];

  try {
    if ((current || preloads !== undefined || preload) && record(params)) {
      const mode = dataValue(params, "audio_only");
      opaqueMode = mode === accessorValue;
      preserveNative = mode === true || opaqueMode;
      if (preload || preloads !== undefined) {
        const nativeId = dataValue(params, "video_id");
        if (typeof nativeId !== "string" && nativeId !== accessorValue)
          idKey = "videoId";
        const id = idKey === "video_id" ? nativeId : dataValue(params, idKey);
        if (typeof id === "string") videoId = id;
        opaqueId = id === accessorValue;
      }

      if (
        shouldSetMode({
          current,
          preload,
          preloads,
          preserveNative,
          videoId,
          mode,
        })
      ) {
        const updated = withProperty(params, "audio_only", current);
        if (updated !== undefined) parameters = [updated, ...args.slice(1)];
      }
    }
  } catch {
    parameters = args;
  }
  return {
    parameters,
    videoId,
    idKey,
    opaqueId,
    opaqueMode,
    preserveNative,
    params,
  };
}
export function applicationParameters(args: unknown[]) {
  const config = args[1];
  if (!enabled("audioOnly")) return args;
  try {
    if (!record(config)) return args;
    const supplied: unknown = Object.getOwnPropertyDescriptor(
      config,
      "args",
    )?.value;
    if (!record(supplied)) return args;
    const payload = withProperty(supplied, "audio_only", true);
    if (payload === undefined) return args;
    const updated = withProperty(config, "args", payload);
    return updated === undefined ? args : [args[0], updated, ...args.slice(2)];
  } catch {
    return args;
  }
}
export function audioTransport() {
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

  return (
    target: Callable,
    receiver: unknown,
    args: unknown[],
    method: string,
  ): unknown => {
    const owner = object(receiver) ? receiver : undefined;
    const preloads = owner === undefined ? undefined : audioPreloads.get(owner);
    const preload = method === "preloadVideoByPlayerVars";

    const plan = planParameters(args, preload, preloads);
    const { parameters, idKey, opaqueId, opaqueMode, preserveNative, params } =
      plan;
    let videoId = plan.videoId;
    let nativeAudio = preserveNative;
    let restoreId: (() => void) | undefined;
    let restoreMode: (() => void) | undefined;
    if (owner !== undefined && preload && preserveNative && record(params)) {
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
  };
}
