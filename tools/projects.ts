import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

export const root = fileURLToPath(new URL("../", import.meta.url));
export const projects = [
  {
    name: "ozon-search",
    title: "Ozon - Rating and Review Filters",
    hosts: ["www.ozon.ru", "ozon.ru"],
    grants: ["none"],
    context: "content",
    timing: "document-idle",
    debug: ".build/ozon-search.js",
  },
  {
    name: "youtube-tools",
    title: "YouTube Tools",
    hosts: ["www.youtube.com", "m.youtube.com", "music.youtube.com"],
    grants: [
      "GM_getValue",
      "GM_setValue",
      "GM_addValueChangeListener",
      "GM_addStyle",
      "unsafeWindow",
    ],
    context: "page",
    timing: "document-start",
    debug: "youtube-tools.debug.js",
  },
] as const;
export type Project = (typeof projects)[number];

export function checkWorkspaces(): void {
  const manifest: unknown = JSON.parse(
    readFileSync(new URL("../package.json", import.meta.url), "utf8"),
  );
  assert.ok(
    typeof manifest === "object" &&
      manifest !== null &&
      "workspaces" in manifest,
  );
  assert.deepEqual(
    manifest.workspaces,
    projects.map((project) => project.name),
    "Unregistered workspace",
  );
}
