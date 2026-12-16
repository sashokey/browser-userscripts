import { readFile } from "node:fs/promises";

export const entry = new URL("../youtube-tools.src.ts", import.meta.url);

export async function readHeader(): Promise<string> {
  const source = await readFile(entry, "utf8");
  const header = source.match(
    /^\/\/ ==UserScript==\r?\n[\s\S]*?\/\/ ==\/UserScript==\r?\n/,
  )?.[0];
  if (header === undefined || header === "")
    throw new Error("A complete userscript metadata block is required");
  return header;
}
