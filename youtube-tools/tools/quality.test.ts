import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { appendFile, cp, mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);

async function fixture(t: TestContext, code: string, file = "probe.ts") {
  const cwd = await mkdtemp(join(tmpdir(), "youtube-tools-checks-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await symlink(
    fileURLToPath(new URL("node_modules/", root)),
    join(cwd, "node_modules"),
    "dir",
  );
  for (const path of [
    "package.json",
    "tsconfig.json",
    "eslint.config.ts",
    "tools",
    "tests",
    "youtube-tools.src.ts",
    "youtube-tools.user.js",
    "src",
  ])
    await cp(new URL(path, root), join(cwd, path), { recursive: true });
  await appendFile(join(cwd, file), "\n" + code);
  const env = { ...process.env };
  delete env["NODE_TEST_CONTEXT"];
  return (command: string, ...args: string[]) => {
    const result = spawnSync(command, args, {
      cwd,
      env,
      encoding: "utf8",
      timeout: 60000,
    });
    assert.ifError(result.error);
    const output = result.stdout + result.stderr;
    assert.ok(result.status !== null && result.status !== 0, output);
    return output;
  };
}

void test("typecheck rejects control-flow, override, index and unused code violations", async (t) => {
  const reject = await fixture(
    t,
    `
    export function partial(ok: boolean) { if (ok) return true; }
    export function dynamicField(data: Record<string, string>) { return data.label; }
    export function fall(n: number) { switch (n) { case 1: n++; case 2: break; } }
    class Base { value = 0; }
    export class Derived extends Base { value = 1; }
    export function unused(parameter: number) { const local = 1; }
    export function unreachable() { return; Math.random(); }
    export function label() { unusedLabel: Math.random(); }
  `,
  );
  const output = reject("npm", "run", "typecheck");
  for (const code of [
    "TS7030",
    "TS4111",
    "TS7029",
    "TS4114",
    "TS7027",
    "TS7028",
  ])
    assert.ok(output.includes(code), output);
  assert.match(output, /TS6133: 'local'/);
  assert.match(output, /TS6133: 'parameter'/);
});

void test("lint fails on a single warning", async (t) => {
  const reject = await fixture(t, "debugger;");
  const output = reject(
    "npm",
    "run",
    "lint",
    "--",
    "--rule",
    "no-debugger:warn",
  );
  assert.match(output, /0 errors, 1 warning/);
});

for (const command of ["lint", "build", "test"]) {
  void test(
    command + " rejects a widening assertion in a separate module",
    async (t) => {
      const reject = await fixture(t, "export const value = 1 as number;");
      assert.match(reject("npm", "run", command), /consistent-type-assertions/);
    },
  );
}

for (const args of [["tools/build.ts"], ["tools/build.ts", "--check"]]) {
  void test(args.join(" ") + " rejects esbuild warnings", async (t) => {
    const reject = await fixture(t, 'eval("");', "youtube-tools.src.ts");
    const output = reject(process.execPath, ...args);
    assert.match(output, /direct eval/i);
    assert.match(output, /Error: .*esbuild.*warning/i);
  });
}
