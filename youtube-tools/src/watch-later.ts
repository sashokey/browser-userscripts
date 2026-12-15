import { read } from "./dom.ts";

const confirmationTimeout = 8000;

function savedVideo(update: unknown): string | undefined {
  if (read(update, "type") !== "ENTITY_MUTATION_TYPE_REPLACE") return;
  const entity = read(update, "payload", "booleanEntity");
  if (read(entity, "value") !== true) return;
  const key = read(entity, "key");
  if (typeof key !== "string" || key !== read(update, "entityKey")) return;
  try {
    const encoded = decodeURIComponent(key)
      .replace(/-/g, "+")
      .replace(/_/g, "/");
    return atob(encoded).match(/\bGATP_WL_([\w-]+)/)?.[1];
  } catch {
    return;
  }
}

export function waitForWatchLater(
  video: string,
  confirmed: () => void,
  expired: () => void,
): () => void {
  const timer = window.setTimeout(expired, confirmationTimeout);
  function stop(): void {
    window.clearTimeout(timer);
    window.removeEventListener("yt-action", check, true);
  }
  function check(event: Event): void {
    const action = read(event, "detail", "args", "0");
    if (read(action, "type") !== "ENTITY_LOADED") return;
    const updates = read(action, "payload");
    if (
      Array.isArray(updates) &&
      updates.some((update: unknown) => savedVideo(update) === video)
    ) {
      stop();
      confirmed();
    }
  }
  window.addEventListener("yt-action", check, true);
  return stop;
}
