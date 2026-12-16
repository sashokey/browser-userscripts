import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import type { Project } from "./projects.ts";

export async function readHeader(project: Project): Promise<string> {
  const source = await readFile(
    new URL(
      "../" + project.name + "/" + project.name + ".src.ts",
      import.meta.url,
    ),
    "utf8",
  );
  const header = source.match(
    /^\/\/ ==UserScript==\r?\n[\s\S]*?^\/\/ ==\/UserScript==\r?\n/m,
  )?.[0];
  if (header === undefined || !source.startsWith(header))
    throw new Error("A complete userscript metadata block is required");
  return header;
}

export function validateHeader(project: Project, header: string): void {
  const fields = new Map<string, string[]>();
  for (const line of header.trimEnd().split(/\r?\n/).slice(1, -1)) {
    const match = /^\/\/\s+@([\w-]+)(?:\s+(.+?))?\s*$/.exec(line);
    const key = match?.[1];
    if (key === undefined)
      throw new Error("Invalid metadata line in " + project.name);
    fields.set(key, [...(fields.get(key) ?? []), match?.[2] ?? ""]);
  }
  function expect(key: string, values: readonly string[]) {
    assert.deepEqual(
      [...(fields.get(key) ?? [])].sort(),
      [...values].sort(),
      project.name + " @" + key,
    );
    fields.delete(key);
  }
  const base = "https://github.com/sashokey/browser-userscripts";
  const download =
    "https://raw.githubusercontent.com/sashokey/browser-userscripts/master/" +
    project.name +
    "/" +
    project.name +
    ".user.js";
  expect("name", [project.title]);
  expect("namespace", [base]);
  expect(
    "match",
    project.hosts.map((host) => "https://" + host + "/*"),
  );
  expect("grant", project.grants);
  expect("run-at", [project.timing]);
  expect("inject-into", [project.context]);
  expect("noframes", [""]);
  expect("downloadURL", [download]);
  expect("updateURL", [download]);
  if (fields.has("homepageURL")) expect("homepageURL", [base]);
  const version = fields.get("version") ?? [];
  assert.ok(
    version.length === 1 &&
      /^[1-9]\d*$/.test(version[0] ?? "") &&
      Number.isSafeInteger(Number(version[0])),
    "Invalid @version",
  );
  fields.delete("version");
  assert.deepEqual([...fields.keys()], ["description"], "Unexpected metadata");
  assert.equal(fields.get("description")?.length, 1);
}
