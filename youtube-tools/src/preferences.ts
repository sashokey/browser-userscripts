const keys = ["showWatched", "audioOnly"] as const;
export type Setting = (typeof keys)[number];

export type PreferenceStorage = {
  read: (key: Setting) => unknown;
  write: (key: Setting, value: boolean) => void;
  subscribe: (key: Setting, onChange: (value: unknown) => void) => void;
};

export function createPreferences(storage: PreferenceStorage) {
  const settings: Record<Setting, boolean> = {
    showWatched: false,
    audioOnly: false,
  };
  const subscribers: Record<Setting, Set<() => void>> = {
    showWatched: new Set(),
    audioOnly: new Set(),
  };

  function update(key: Setting, value: unknown): void {
    if (typeof value !== "boolean" || settings[key] === value) return;
    settings[key] = value;
    for (const listener of subscribers[key]) {
      try {
        listener();
      } catch {
        continue;
      }
    }
  }

  function readPreference(key: Setting): unknown {
    try {
      return storage.read(key);
    } catch {
      return undefined;
    }
  }

  function initializePreferences(): void {
    for (const key of keys) {
      update(key, readPreference(key));
      try {
        storage.subscribe(key, (value) => {
          update(key, value === undefined ? false : value);
        });
      } catch {
        continue;
      }
    }
  }

  function enabled(key: Setting): boolean {
    return settings[key];
  }

  function flip(key: Setting): void {
    const value = !settings[key];
    try {
      storage.write(key, value);
    } catch {
      return;
    }
    update(key, value);
  }

  function listen(key: Setting, run: () => void, signal?: AbortSignal): void {
    if (signal?.aborted === true) return;
    subscribers[key].add(run);
    signal?.addEventListener(
      "abort",
      () => {
        subscribers[key].delete(run);
      },
      {
        once: true,
      },
    );
  }

  return { initializePreferences, listen, flip, enabled };
}
