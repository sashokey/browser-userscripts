export type Setting = "showWatched" | "audioOnly" | "lyricsWordFill";

const settings: Record<Setting, boolean> = {
  showWatched: false,
  audioOnly: false,
  lyricsWordFill: false,
};
const subscribers: Record<Setting, Set<() => void>> = {
  showWatched: new Set(),
  audioOnly: new Set(),
  lyricsWordFill: new Set(),
};

function update(key: Setting, value: unknown): void {
  if (typeof value !== "boolean" || settings[key] === value) return;
  settings[key] = value;
  subscribers[key].forEach((listener) => listener());
}

export function initializePreferences(...keys: Setting[]): void {
  for (const key of keys) {
    try {
      update(key, GM_getValue<unknown>(key, false));
      GM_addValueChangeListener<unknown>(key, (_key, _before, value) =>
        update(key, value === undefined ? false : value),
      );
    } catch {}
  }
}

export function enabled(key: Setting): boolean {
  return settings[key];
}

export function flip(key: Setting): void {
  const value = !settings[key];
  try {
    GM_setValue(key, value);
    update(key, value);
  } catch {}
}

export function listen(
  key: Setting,
  run: () => void,
  signal?: AbortSignal,
): void {
  if (signal?.aborted) return;
  subscribers[key].add(run);
  signal?.addEventListener("abort", () => subscribers[key].delete(run), {
    once: true,
  });
}
