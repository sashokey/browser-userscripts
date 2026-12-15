import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

void test("the distributed userscript preserves the source metadata", async () => {
  const artifact =
    process.env["YOUTUBE_TOOLS_ARTIFACT"] === "youtube-tools.debug.js"
      ? "youtube-tools.debug.js"
      : "youtube-tools.user.js";
  const [source, distribution] = await Promise.all([
    readFile(new URL("../youtube-tools.src.ts", import.meta.url), "utf8"),
    readFile(new URL(`../${artifact}`, import.meta.url), "utf8"),
  ]);
  const header = /^\/\/ ==UserScript==\r?\n[\s\S]*?^\/\/ ==\/UserScript==\r?$/m;
  const sourceHeader = source.match(header)?.[0];
  assert.ok(sourceHeader !== undefined);
  assert.equal(distribution.match(header)?.[0], sourceHeader);
});
