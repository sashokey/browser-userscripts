import { browserProject } from "./browser-project.ts";
import { projects, checkWorkspaces } from "./projects.ts";
import { createHash } from "node:crypto";
import { safetyRules, sourceRules } from "./lint-rules.ts";
import js from "@eslint/js";
import assert from "node:assert/strict";
import { relative, resolve } from "node:path";
import { ESLint } from "eslint";
import { defineConfig } from "eslint/config";
import ts from "typescript";
import tseslint from "typescript-eslint";

function checkedProject(path: string) {
  const project = ts.getParsedCommandLineOfConfigFile(
    resolve(path),
    {},
    {
      ...ts.sys,
      onUnRecoverableConfigFileDiagnostic(error) {
        throw new Error(
          ts.flattenDiagnosticMessageText(error.messageText, "\n"),
        );
      },
    },
  );
  assert.ok(project !== undefined);
  for (const error of project.errors)
    assert.fail(ts.flattenDiagnosticMessageText(error.messageText, "\n"));
  checkCompilerOptions(project.options);
  return project;
}

function authoredFiles(): string[] {
  const generated = new Set(
    projects.flatMap(({ name, debug }) => [
      name + "/" + name + ".user.js",
      name + "/" + debug,
      name + "/.build/violentmonkey.d.ts",
    ]),
  );
  const tests = ["tools/", ...projects.map(({ name }) => name + "/tests/")];
  const files = ts.sys.readDirectory(
    process.cwd(),
    [".ts", ".mts", ".cts", ".js", ".jsx", ".tsx", ".mjs", ".cjs"],
    ["**/node_modules/**", "**/.git/**"],
  );
  return files.filter((file) => {
    const path = relative(process.cwd(), file);
    if (generated.has(path)) return false;
    assert.ok(
      /\.[cm]?ts$/.test(path) && !path.includes("/.build/"),
      "Unchecked input " + path,
    );
    if (/\.test\.[cm]?ts$/.test(path))
      assert.ok(
        tests.some((folder) => path.startsWith(folder)),
        "Uncollected test " + path,
      );
    return true;
  });
}

function checkedFiles(): string[] {
  checkWorkspaces();
  const included = new Set(checkedProject("tsconfig.json").fileNames);
  const browsers = new Map<string, Set<string>>();
  for (const { name } of projects) {
    const project = checkedProject(name + "/tsconfig.json");
    for (const file of project.fileNames) included.add(file);
    const browser = checkedProject(browserProject(name));
    assert.deepEqual(browser.options.types, [], "browser ambient types");
    browsers.set(name, new Set(browser.fileNames));
  }
  const files = authoredFiles();
  for (const file of files) {
    const path = relative(process.cwd(), file);
    assert.ok(included.has(file), path + " missing from TypeScript");
    for (const [name, source] of browsers) {
      if (
        path === name + "/" + name + ".src.ts" ||
        path.startsWith(name + "/src/")
      )
        assert.ok(source.has(file), path + " missing from browser TypeScript");
    }
  }
  return files;
}

function checkCompilerOptions(options: ts.CompilerOptions) {
  for (const flag of [
    "strict",
    "noUncheckedSideEffectImports",
    "isolatedModules",
    "noImplicitReturns",
    "noImplicitOverride",
    "noFallthroughCasesInSwitch",
    "noPropertyAccessFromIndexSignature",
    "noUncheckedIndexedAccess",
    "noUnusedLocals",
    "noUnusedParameters",
    "exactOptionalPropertyTypes",
    "erasableSyntaxOnly",
    "noEmit",
    "verbatimModuleSyntax",
    "forceConsistentCasingInFileNames",
  ] as const)
    assert.equal(options[flag], true, flag);
  for (const flag of [
    "noImplicitAny",
    "noImplicitThis",
    "alwaysStrict",
    "strictBindCallApply",
    "strictFunctionTypes",
    "strictNullChecks",
    "strictPropertyInitialization",
    "strictBuiltinIteratorReturn",
    "useUnknownInCatchVariables",
  ] as const)
    assert.notEqual(options[flag], false, flag);
  for (const flag of [
    "allowJs",
    "allowUnreachableCode",
    "allowUnusedLabels",
    "skipLibCheck",
    "skipDefaultLibCheck",
    "noCheck",
  ] as const)
    assert.equal(options[flag], false, flag);
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function requiredRules() {
  const reference = new ESLint({
    overrideConfigFile: true,
    overrideConfig: defineConfig({
      files: ["**/*.{ts,mts,cts}"],
      extends: [js.configs.recommended, tseslint.configs.strictTypeChecked],
      rules: safetyRules,
    }),
  });
  const config: unknown =
    await reference.calculateConfigForFile("eslint.config.ts");
  assert.ok(record(config) && record(config["rules"]));
  const rules = new Map<string, unknown>();
  for (const [name, setting] of Object.entries(config["rules"])) {
    assert.ok(Array.isArray(setting));
    const values: readonly unknown[] = setting;
    if (values[0] === 2) rules.set(name, values);
  }
  rules.set("@typescript-eslint/no-unsafe-type-assertion", [2]);
  rules.set("@typescript-eslint/consistent-type-assertions", [
    2,
    { assertionStyle: "never" },
  ]);
  rules.set("@typescript-eslint/ban-ts-comment", [
    2,
    {
      "ts-ignore": true,
      "ts-expect-error": true,
      "ts-nocheck": true,
      "ts-check": false,
    },
  ]);
  rules.set("@typescript-eslint/strict-boolean-expressions", [
    2,
    {
      allowNumber: false,
      allowString: false,
      allowNullableObject: false,
    },
  ]);
  rules.set("@typescript-eslint/switch-exhaustiveness-check", [
    2,
    {
      requireDefaultForNonUnion: true,
      allowDefaultCaseForExhaustiveSwitch: false,
      considerDefaultExhaustiveForUnions: false,
    },
  ]);
  return rules;
}

assert.equal(
  createHash("sha256")
    .update(JSON.stringify([safetyRules, sourceRules]))
    .digest("hex"),
  "2587046fedd85127c01537f7669373b6ed15cbbe1c74f014c20f64c67e2585d1",
  "Changed safety policy",
);
const files = checkedFiles();
const eslint = new ESLint();
const required = await requiredRules();
for (const file of files) {
  const path = relative(process.cwd(), file);
  const config: unknown = await eslint.calculateConfigForFile(file);
  assert.ok(
    record(config) && record(config["rules"]),
    path + " missing from ESLint",
  );
  assert.partialDeepStrictEqual(
    config["languageOptions"],
    {
      parserOptions: { projectService: true },
    },
    path + " requires projectService",
  );
  assert.partialDeepStrictEqual(
    config["linterOptions"],
    {
      noInlineConfig: true,
      reportUnusedDisableDirectives: 2,
      reportUnusedInlineConfigs: 2,
    },
    path,
  );
  if (path.endsWith(".src.ts") || path.includes("/src/")) {
    for (const [name, rule] of Object.entries(sourceRules))
      assert.deepEqual(
        config["rules"][name],
        [2, ...rule.slice(1)],
        path + " requires " + name,
      );
  }
  for (const [name, rule] of required)
    assert.deepEqual(config["rules"][name], rule, path + " requires " + name);
}
