import { createPreferences } from "./preferences.ts";
export type { Setting } from "./preferences.ts";
export const { initializePreferences, listen, flip, enabled } =
  createPreferences({
    read: (key) => GM_getValue<unknown>(key, false),
    write(key, value) {
      GM_setValue(key, value);
    },
    subscribe(key, notify) {
      GM_addValueChangeListener<unknown>(key, (...[, , value]) => {
        notify(value);
      });
    },
  });
