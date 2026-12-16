import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assertTrial } from "./mutation-result.ts";
import { copyProject } from "./project-copy.ts";
import type { Project } from "./projects.ts";

type Mutation = {
  project: Project["name"];
  source: string;
  original: string;
  replacement: string;
  test: string;
  title: string;
  reason: string;
};

const mutations: readonly Mutation[] = [
  {
    project: "ozon-search",
    source: "src/cards.ts",
    original: "rated && !(rating >= lo && rating <= hi)",
    replacement: "disabled",
    test: "behavior",
    reason: "Rating excludes lower scores",
    title:
      "reads rating and review metrics independently of product brand labels",
  },
  {
    project: "ozon-search",
    source: "src/cards.ts",
    original: "delivery && !fast",
    replacement: "disabled",
    test: "behavior",
    reason: "Fresh excludes slower delivery",
    title: "combines Fresh delivery with the selected rating and review ranges",
  },
  {
    project: "ozon-search",
    source: "src/cards.ts",
    original: "reviews >= min",
    replacement: "reviews < min",
    test: "behavior",
    reason: "Review count excludes low volume",
    title: "combines rating and review ranges",
  },
  {
    project: "ozon-search",
    source: "ozon-search.src.ts",
    original: "'role',\n",
    replacement: "'data-role',\n",
    test: "delivery/role",
    reason: "Fresh button role updates visibility",
    title: "Fresh tracks delivery role changes on a reused control",
  },
  {
    project: "youtube-tools",
    source: "src/preferences.ts",
    original: "const value = !settings[key]",
    replacement: "const value = settings[key]",
    test: "settings-dom",
    reason: "Watched preference toggles on click",
    title:
      "www.youtube.com persists independent settings and applies a remote change",
  },
  {
    project: "youtube-tools",
    source: "src/music-tracks.ts",
    original: "MUSIC_VIDEO_TYPE_ATV",
    replacement: "MUSIC_VIDEO_TYPE_OMV",
    test: "music-regressions",
    reason: "Verified audio starts playback",
    title:
      "verified audio metadata permits a track with an unspecified queue type",
  },
  {
    project: "youtube-tools",
    source: "src/music-lyrics-view.ts",
    original: "ytmusic-message-renderer { display:none!important }",
    replacement: "ytmusic-message-renderer { display:block!important }",
    test: "music-lyrics-dom",
    reason: "Late placeholder stays hidden",
    title:
      "Music hides a late native message across replacements without losing scroll or attribution",
  },
  {
    project: "youtube-tools",
    source: "src/music-lyrics-view.ts",
    original: "> ytmusic-section-list-renderer,",
    replacement: "> ytmusic-section-list-renderer[hidden],",
    test: "music-lyrics-dom",
    reason: "Native section must not overlap synchronized lines",
    title:
      "Music confines a redrawn native section to its own tab while lyrics are active",
  },
  {
    project: "youtube-tools",
    source: "src/music-lyrics-view.ts",
    original: 'readable ? "ready" : "missing"',
    replacement: 'readable ? "missing" : "ready"',
    test: "music-lyrics-dom",
    reason: "Native words retain their reading style",
    title:
      "Music styles native lyrics when the timing service reports them unavailable",
  },
];

function execute(cwd: string, args: string[], env = process.env) {
  const result = spawnSync(process.execPath, args, {
    cwd,
    env,
    encoding: "utf8",
    timeout: 120000,
    maxBuffer: 4 * 1024 * 1024,
  });
  assert.ifError(result.error);
  return { status: result.status, output: result.stdout + result.stderr };
}

function build(cwd: string) {
  const result = execute(cwd, ["tools/build.ts"]);
  assert.equal(result.status, 0, result.output);
}

function check(
  cwd: string,
  { project, test, title, reason }: Mutation,
  kind: "baseline" | "mutation",
) {
  const ozon = project === "ozon-search";
  const names = ozon ? ["compiled: " + title, "user: " + title] : [title];
  const pattern = names
    .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("|");
  const args = [
    "--test",
    "--test-timeout=90000",
    "--test-reporter=tap",
    "--test-name-pattern=^(?:" + pattern + ")$",
    project + "/tests/" + test + ".test.ts",
  ];
  if (ozon) assertTrial(execute(cwd, args), names, kind, reason);
  else
    for (const file of ["youtube-tools.user.js", "youtube-tools.debug.js"]) {
      assertTrial(
        execute(cwd, args, { ...process.env, YOUTUBE_TOOLS_ARTIFACT: file }),
        names,
        kind,
        reason,
      );
    }
}

const cwd = await mkdtemp(join(tmpdir(), "userscripts-sensitivity-"));
try {
  await copyProject(cwd);
  build(cwd);
  for (const mutation of mutations) check(cwd, mutation, "baseline");
  process.stdout.write("All selected tests passed on both original builds\n");
  for (const mutation of mutations) {
    const { project, source, original, replacement, title } = mutation;
    const path = join(cwd, project, source);
    const initial = await readFile(path, "utf8");
    assert.equal(
      initial.split(original).length,
      2,
      "Expected a unique mutation site for " + title,
    );
    const changed =
      replacement === "disabled"
        ? initial.replace(original, "disableFilter(" + original + ")") +
          "\nfunction disableFilter(...decisions: boolean[]): boolean { return decisions.length === 0; }\n"
        : initial.replace(original, replacement);
    assert.notEqual(changed, initial);
    await writeFile(path, changed);
    build(cwd);
    check(cwd, mutation, "mutation");
    await writeFile(path, initial);
    process.stdout.write("Rejected on both builds: " + title + "\n");
  }
} finally {
  await rm(cwd, { recursive: true, force: true });
}
