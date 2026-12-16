import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  appendFile,
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { copyProject } from "./project-copy.ts";

async function fixture(
  t: TestContext,
  code: string,
  file = "probe.ts",
  configure?: (cwd: string) => Promise<void>,
) {
  const cwd = await mkdtemp(join(tmpdir(), "youtube-tools-checks-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await copyProject(cwd);
  await mkdir(join(cwd, "tests"), { recursive: true });
  await appendFile(join(cwd, file), "\n" + code);
  await configure?.(cwd);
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

for (const [compiler, wholeCodePoint] of [
  [7, false],
  [6, true],
] as const) {
  void test(`typecheck runs TypeScript ${String(compiler)} on tool code`, async (t) => {
    const reject = await fixture(
      t,
      "type First<S extends string> = S extends `${infer Head}${infer _Rest}` ? Head : never;" +
        'export const whole: First<"𐐀a"> extends "𐐀" ? true : false = ' +
        String(wholeCodePoint) +
        ";",
      "tools/probe.ts",
    );
    assert.match(reject("npm", "run", "typecheck"), /tools\/probe\.ts.*TS2322/);
  });
}

for (const entry of [
  "ozon-search/ozon-search.src.ts",
  "youtube-tools/youtube-tools.src.ts",
])
  void test(entry + " cannot use Node globals", async (t) => {
    const reject = await fixture(t, "void [process, Buffer];", entry);
    const output = reject("npm", "run", "typecheck");
    for (const name of ["process", "Buffer"])
      assert.ok(output.includes("Cannot find name '" + name + "'"), output);
  });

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

void test("typecheck rejects broken declaration files", async (t) => {
  const reject = await fixture(
    t,
    "export declare const v: MissingVideo;",
    "probe.d.ts",
  );
  assert.match(
    reject("npm", "run", "typecheck"),
    /TS2304: Cannot find name 'MissingVideo'/,
  );
});

void test("typecheck excludes declarations outside the userscript grants", async (t) => {
  const names = [
    "GM_cookie",
    "GM_download",
    "GM_info",
    "GM",
    "chrome",
    "browser",
  ];
  const reject = await fixture(
    t,
    "void [" + names.join(", ") + "];",
    "youtube-tools/probe.ts",
  );
  const output = reject("npm", "run", "typecheck");
  for (const name of names)
    assert.ok(output.includes("Cannot find name '" + name + "'"), output);
});

void test("a new GM_info grant brings its external types without unrelated globals", async (t) => {
  const reject = await fixture(
    t,
    'void GM_info.userAgentData?.getHighEntropyValues(["model"]); void GM_cookie;',
    "youtube-tools/probe.ts",
    async (cwd) => {
      const source = join(cwd, "youtube-tools/youtube-tools.src.ts");
      const original = await readFile(source, "utf8");
      await writeFile(
        source,
        original.replace("@grant", "@grant GM_info\n// @grant"),
      );
    },
  );
  const output = reject("npm", "run", "typecheck");
  assert.match(output, /Cannot find name 'GM_cookie'/);
  assert.equal(output.match(/error TS/g)?.length, 1, output);
});

for (const command of ["typecheck", "lint"]) {
  void test(
    command + " rejects an unknown grant despite stale declarations",
    async (t) => {
      const reject = await fixture(t, "", "probe.ts", async (cwd) => {
        const source = join(cwd, "youtube-tools/youtube-tools.src.ts");
        const original = await readFile(source, "utf8");
        await writeFile(
          source,
          original.replace(/@grant\s+GM_addStyle/, "@grant GM_missing"),
        );
        await mkdir(join(cwd, "youtube-tools/.build"));
        await writeFile(
          join(cwd, "youtube-tools/.build/violentmonkey.d.ts"),
          "declare const GM_missing: string;",
        );
      });
      assert.match(reject("npm", "run", command), /Unknown grant.*GM_missing/);
    },
  );
}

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

for (const command of ["lint", "build", "test", "test:sensitivity"]) {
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
    const reject = await fixture(
      t,
      'eval("");',
      "youtube-tools/youtube-tools.src.ts",
    );
    const output = reject(process.execPath, ...args);
    assert.match(output, /direct eval/i);
    assert.match(output, /Error: .*esbuild.*warning/i);
  });
}

const unsafe = `
  export const untyped: any = JSON.parse("null");
  export const unsafeValue = JSON.parse("null");
  export function readUnsafe() { return unsafeValue.property(); }
  export function takesString(text: string) { return text; }
  takesString(unsafeValue);
  export function asserted(value: unknown) { return value as string; }
  export function assumed(value?: string) { return value!; }
  // @ts-ignore
  export const ignored = 1;
`;

const strict = `
  export function choose(value: "a" | "b", count: number, flag?: boolean, owner?: object) {
    if (value !== null) Math.random();
    if (count) Math.random();
    if (value) Math.random();
    if (flag) Math.random();
    if (owner) Math.random();
    switch (value) { case "a": return 1; default: return 2; }
  }
`;

for (const path of [
  "probe.ts",
  "youtube-tools/src/probe.ts",
  "ozon-search/ozon-search.src.ts",
  "tools/check-test-sensitivity.ts",
  "tests/probe.ts",
  "tools/probe.ts",
]) {
  void test(
    path +
      " rejects unsafe values, implicit conditions and incomplete switches",
    async (t) => {
      const reject = await fixture(t, unsafe + strict, path);
      const output = reject("npm", "run", "lint");
      for (const rule of [
        "no-explicit-any",
        "no-unsafe-assignment",
        "no-unsafe-argument",
        "no-unsafe-call",
        "no-unsafe-member-access",
        "no-unsafe-return",
        "no-unsafe-type-assertion",
        "no-non-null-assertion",
        "ban-ts-comment",
        "no-unnecessary-condition",
        "switch-exhaustiveness-check",
      ])
        assert.ok(output.includes("@typescript-eslint/" + rule), output);
      assert.equal(
        output.match(/@typescript-eslint\/strict-boolean-expressions/g)?.length,
        4,
        output,
      );
    },
  );
}

void test("typecheck rejects implicit any in a tool", async (t) => {
  const reject = await fixture(
    t,
    "export function identity(value) { return value; }",
    "tools/probe.ts",
  );
  assert.match(reject("npm", "run", "typecheck"), /TS7006/);
});

void test("lint rejects unused trailing parameters even with an underscore", async (t) => {
  const reject = await fixture(
    t,
    "export function read(value: number, _extra: number) { return value; }",
  );
  assert.match(
    reject("npm", "run", "lint"),
    /_extra.*@typescript-eslint\/no-unused-vars/,
  );
});

void test("checks module-specific TypeScript extensions", async (t) => {
  const reject = await fixture(
    t,
    "export const unsafe: any = 0; export const wrong: number = 'text';",
    "probe.mts",
  );
  assert.match(reject("npm", "run", "typecheck"), /probe\.mts.*TS2322/);
  assert.match(reject("npm", "run", "lint"), /no-explicit-any/);
});

void test("lint rejects dropped results, dynamic evaluation and unsafe comparisons", async (t) => {
  const reject = await fixture(
    t,
    `
    export const drop: () => void = () => 1;
    export const loose = (value: string | number) => value == 0;
    export const run = (source: string) => eval(source);
    export const pending = new Promise<void>(() => 1);
    export function duplicate(value: number) { return value === value; }
    export const report = () => console.log("test");
    export function empty() { if (Math.random() > 0) {} }
  `,
  );
  const output = reject("npm", "run", "lint");
  for (const rule of [
    "@typescript-eslint/strict-void-return",
    "eqeqeq",
    "no-eval",
    "no-promise-executor-return",
    "no-self-compare",
    "no-console",
    "no-empty",
  ])
    assert.ok(output.includes(rule), output);
});

function compilerOverride(options: object) {
  return async (cwd: string) => {
    const config = join(cwd, "tsconfig.json");
    await rename(config, join(cwd, "base.json"));
    await writeFile(
      config,
      JSON.stringify({ extends: "./base.json", ...options }),
    );
  };
}

function lintOverride(options: object) {
  return async (cwd: string) => {
    const config = join(cwd, "eslint.config.ts");
    await rename(config, join(cwd, "base.ts"));
    await writeFile(
      config,
      `
      import base from "./base.ts";
      export default [...base, ${JSON.stringify(options)}];
    `,
    );
  };
}

for (const [name, configure, diagnostic] of [
  [
    "skipping default declarations",
    compilerOverride({ compilerOptions: { skipDefaultLibCheck: true } }),
    /skipDefaultLibCheck/,
  ],
  [
    "allowing a value in void callbacks",
    lintOverride({
      files: ["tests/**/*.ts"],
      rules: { "@typescript-eslint/strict-void-return": "off" },
    }),
    /tests\/.*strict-void-return/,
  ],
  [
    "skipping declaration checks",
    compilerOverride({ compilerOptions: { skipLibCheck: true } }),
    /skipLibCheck/,
  ],
  [
    "weakening an inherited strict compiler flag",
    compilerOverride({
      compilerOptions: { noImplicitAny: false },
    }),
    /noImplicitAny/,
  ],
  [
    "a test excluded from type checking",
    compilerOverride({
      exclude: ["node_modules", ".build", "tests/probe.ts"],
    }),
    /tests\/probe\.ts.*TypeScript/,
  ],
  [
    "an ignored test",
    lintOverride({ ignores: ["tests/probe.ts"] }),
    /tests\/probe\.ts.*ESLint/,
  ],
  [
    "switching off type-aware lint for tests",
    lintOverride({
      files: ["tests/**/*.ts"],
      languageOptions: { parserOptions: { projectService: false } },
    }),
    /tests\/.*projectService/,
  ],
  [
    "allowing numbers in tool conditions",
    lintOverride({
      files: ["tools/**/*.ts"],
      rules: {
        "@typescript-eslint/strict-boolean-expressions": [
          "error",
          { allowNumber: true },
        ],
      },
    }),
    /tools\/.*strict-boolean-expressions/,
  ],
] as const) {
  void test("build rejects " + name, async (t) => {
    const reject = await fixture(t, "", "tests/probe.ts", configure);
    assert.match(reject("npm", "run", "build"), diagnostic);
  });
}

void test("test rejects a rule disabled only for tools", async (t) => {
  const reject = await fixture(
    t,
    "",
    "probe.ts",
    lintOverride({
      files: ["tools/**/*.ts"],
      rules: {
        "@typescript-eslint/switch-exhaustiveness-check": "off",
      },
    }),
  );
  assert.match(reject("npm", "test"), /tools\/.*switch-exhaustiveness-check/);
});

void test("Ozon cannot use YouTube grants or user agent globals", async (t) => {
  const reject = await fixture(
    t,
    "void [GM_getValue, unsafeWindow, chrome, browser, navigator.userAgentData];",
    "ozon-search/ozon-search.src.ts",
  );
  const output = reject("npm", "run", "typecheck");
  for (const name of ["GM_getValue", "unsafeWindow", "chrome", "browser"])
    assert.ok(output.includes("Cannot find name '" + name + "'"), output);
  assert.match(output, /Property 'userAgentData' does not exist/);
});
void test("mutation builds reject esbuild warnings", async (t) => {
  const reject = await fixture(
    t,
    "void import(`./unavailable-${location.pathname}.ts`);",
    "ozon-search/ozon-search.src.ts",
  );
  const output = reject(process.execPath, "tools/check-test-sensitivity.ts");
  assert.match(output, /did not match any files/i);
  assert.match(output, /Error: .*esbuild.*warning/i);
});
