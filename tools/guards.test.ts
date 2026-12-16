import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import {
  appendFile,
  readFile,
  writeFile,
  mkdir,
  mkdtemp,
  rm,
} from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { copyProject } from "./project-copy.ts";

function execute(cwd: string, ...args: string[]) {
  const env = { ...process.env };
  delete env["NODE_TEST_CONTEXT"];
  const result = spawnSync(process.execPath, args, {
    cwd,
    env,
    encoding: "utf8",
    timeout: 90000,
  });
  assert.ifError(result.error);
  return { status: result.status, output: result.stdout + result.stderr };
}
async function temporary(t: TestContext) {
  const cwd = await mkdtemp(join(tmpdir(), "userscripts-tests-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  return cwd;
}
for (const [label, body, diagnostic] of [
  [
    "nested failure",
    'void test("nested failure",()=>{assert.fail("nested failed")})',
    /nested failed/,
  ],
  ["skip", 'void test.skip("skip",()=>{})', /"skipped":1/],
  ["todo", 'void test.todo("todo",()=>{assert.fail()})', /"todo":1/],
  [
    "timeout",
    'void test("timeout",{timeout:50},()=>new Promise(()=>{}))',
    /timeout/i,
  ],
  [
    "suite",
    'import {describe} from "node:test";void describe("empty suite",()=>{});',
    /No passing tests/,
  ],
  ["empty", "", /No passing tests/],
  [
    "throw",
    'void test("unexpected",()=>{throw new Error("broken fixture")})',
    /broken fixture/,
  ],
] as const) {
  void test("runner rejects " + label, async (t) => {
    const cwd = await temporary(t);
    await mkdir(join(cwd, "tests/nested"), { recursive: true });
    const setup =
      'import {test} from "node:test"; import assert from "node:assert/strict";';
    await writeFile(
      join(cwd, "tests/green.test.ts"),
      setup + 'void test("control",()=>{assert.ok(true)})',
    );
    await writeFile(join(cwd, "tests/nested/probe.test.ts"), setup + body);
    const result = execute(cwd, resolve("tools/run-tests.ts"), "tests");
    assert.equal(result.status, 1, result.output);
    assert.match(result.output, diagnostic);
  });
}
for (const name of ["ozon-search", "youtube-tools"]) {
  const entry = name + "/" + name;
  for (const [label, source, diagnostic] of [
    [
      "type error",
      'const bad: number = "broken";document.title=String(bad);',
      /TS2322/,
    ],
    ["untyped input", 'import "./invalid.js";', /invalid\.js/],
  ] as const) {
    void test(
      name + " direct build refuses " + label + " before writing",
      async (t) => {
        const cwd = await temporary(t);
        await copyProject(cwd);
        const output = join(cwd, entry + ".user.js");
        const original = await readFile(output);
        await appendFile(join(cwd, entry + ".src.ts"), "\n" + source);
        if (label === "untyped input")
          await writeFile(
            join(cwd, name, "invalid.js"),
            'document.title="bad".toFixed(1)',
          );
        const result = execute(cwd, "tools/build.ts");
        assert.equal(result.status, 1, result.output);
        assert.match(result.output, diagnostic);
        assert.deepEqual(await readFile(output), original);
      },
    );
  }
}
for (const [file, pattern, expected] of [
  ["tools/lint-rules.ts", /^.*no-alert.*\n/m, /safety policy/],
  [
    "youtube-tools/youtube-tools.src.ts",
    /^.*@match.*music\.youtube\.com.*\n/m,
    /@match/,
  ],
  ["ozon-search/ozon-search.src.ts", /^.*@match.*www\.ozon\.ru.*\n/m, /@match/],
  ["ozon-search/ozon-search.src.ts", /^.*@version.*\n/m, /@version/],
] as const) {
  void test("build rejects loss of " + String(pattern), async (t) => {
    const cwd = await temporary(t);
    await copyProject(cwd);
    const path = join(cwd, file);
    const original = await readFile(path, "utf8");
    assert.match(original, pattern);
    await writeFile(path, original.replace(pattern, ""));
    const result = execute(cwd, "tools/build.ts", "--check");
    assert.equal(result.status, 1, result.output);
    assert.match(result.output, expected);
  });
}

for (const file of [
  "tests/nested.test.ts",
  "ozon-search/tests/silent.test.js",
  "youtube-tools/src/skipped.tsx",
  "ozon-search/src/.build/escape.ts",
]) {
  void test("build refuses unchecked " + file, async (t) => {
    const cwd = await temporary(t);
    await copyProject(cwd);
    const path = join(cwd, file);
    await mkdir(join(path, ".."), { recursive: true });
    await writeFile(path, 'throw new Error("unreachable test");');
    const result = execute(cwd, "tools/build.ts", "--check");
    assert.equal(result.status, 1, result.output);
    assert.ok(result.output.includes(file), result.output);
  });
}

void test("source lint blocks excessive nesting, complexity, size and empty catches", async (t) => {
  const cwd = await temporary(t);
  await copyProject(cwd);
  const input =
    "export function excessive(n:number) {\n" +
    "try { if(n>0){if(n>1){if(n>2){if(n>3){if(n>4){return 0;}}}}} }catch {}\n" +
    "if(n===0)return 1;\n".repeat(321) +
    "return 2;\n}";
  await writeFile(join(cwd, "youtube-tools/src/depth.ts"), input);
  const result = execute(
    cwd,
    "node_modules/eslint/bin/eslint.js",
    "youtube-tools/src/depth.ts",
  );
  assert.equal(result.status, 1, result.output);
  for (const name of [
    "max-depth",
    "complexity",
    "max-lines-per-function",
    "no-empty",
  ])
    assert.ok(result.output.includes(name), result.output);
});

void test("source lint rejects unused leading and trailing arguments", async (t) => {
  const cwd = await temporary(t);
  await copyProject(cwd);
  await writeFile(
    join(cwd, "ozon-search/args.ts"),
    "export function value(unused:number, keep:number, _last:number){ return keep; }",
  );
  const result = execute(
    cwd,
    "node_modules/eslint/bin/eslint.js",
    "ozon-search/args.ts",
  );
  assert.match(result.output, /unused.*no-unused-vars/);
  assert.match(result.output, /_last.*no-unused-vars/);
});
