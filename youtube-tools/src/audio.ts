import {
  type Callable,
  audioTransport,
  applicationParameters,
  object,
} from "./audio-transport.ts";
function callable(value: unknown): value is Callable {
  return typeof value === "function";
}

export function audio(): void {
  const patches = new WeakMap<object, Map<string, () => unknown>>();
  const wrappers = new WeakSet();

  const send = audioTransport();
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
    } catch {
      return;
    }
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
        wrap(original, (target, receiver, args) =>
          send(target, receiver, args, method),
        ),
      );
    }
  }

  intercept(unsafeWindow, "yt", (yt) => {
    intercept(yt, "player", (player) => {
      intercept(player, "Application", (application) => {
        for (const method of ["create", "createAlternate"]) {
          intercept(application, method, (original) =>
            wrap(original, (target, receiver, args) => {
              const parameters = applicationParameters(args);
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
