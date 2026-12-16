import assert from 'node:assert/strict';
import { relative, resolve } from 'node:path';
import { ESLint } from 'eslint';
import { defineConfig } from 'eslint/config';
import ts from 'typescript';
import tseslint from 'typescript-eslint';

function checkedFiles(): string[] {
  const project = ts.getParsedCommandLineOfConfigFile(
    resolve('tsconfig.json'),
    {},
    {
      ...ts.sys,
      onUnRecoverableConfigFileDiagnostic(error) {
        throw new Error(ts.flattenDiagnosticMessageText(error.messageText, '\n'));
      }
    }
  );
  assert.ok(project !== undefined);
  checkCompilerOptions(project.options);
  const included = new Set(project.fileNames);
  const files = ts.sys.readDirectory(process.cwd(), ['.ts'], ['node_modules', '.build']);
  for (const file of files) assert.ok(included.has(file), relative(process.cwd(), file) + ' missing from TypeScript');
  return files;
}

function checkCompilerOptions(options: ts.CompilerOptions) {
  assert.equal(options.noCheck === true, false, 'noCheck');
  for (const flag of [
    'strict',
    'noImplicitReturns',
    'noImplicitOverride',
    'noFallthroughCasesInSwitch',
    'noPropertyAccessFromIndexSignature',
    'noUncheckedIndexedAccess',
    'noUnusedLocals',
    'noUnusedParameters',
    'exactOptionalPropertyTypes',
    'erasableSyntaxOnly',
    'noEmit',
    'verbatimModuleSyntax',
    'forceConsistentCasingInFileNames'
  ] as const)
    assert.equal(options[flag], true, flag);
  for (const flag of [
    'noImplicitAny',
    'noImplicitThis',
    'alwaysStrict',
    'strictBindCallApply',
    'strictFunctionTypes',
    'strictNullChecks',
    'strictPropertyInitialization',
    'strictBuiltinIteratorReturn',
    'useUnknownInCatchVariables',
    'noUncheckedSideEffectImports'
  ] as const)
    assert.notEqual(options[flag], false, flag);
  for (const flag of ['allowJs', 'allowUnreachableCode', 'allowUnusedLabels', 'skipLibCheck'] as const)
    assert.equal(options[flag], false, flag);
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function requiredRules() {
  const reference = new ESLint({
    overrideConfigFile: true,
    overrideConfig: defineConfig({ files: ['**/*.ts'], extends: tseslint.configs.strictTypeChecked })
  });
  const config: unknown = await reference.calculateConfigForFile('eslint.config.ts');
  assert.ok(record(config) && record(config['rules']));
  const rules = new Map<string, unknown>();
  for (const [name, setting] of Object.entries(config['rules'])) {
    assert.ok(Array.isArray(setting));
    const values: readonly unknown[] = setting;
    if (values[0] === 2) rules.set(name, values);
  }
  rules.set('@typescript-eslint/no-unsafe-type-assertion', [2]);
  rules.set('@typescript-eslint/consistent-type-assertions', [2, { assertionStyle: 'never' }]);
  rules.set('@typescript-eslint/ban-ts-comment', [
    2,
    {
      'ts-ignore': true,
      'ts-expect-error': true,
      'ts-nocheck': true,
      'ts-check': false
    }
  ]);
  rules.set('@typescript-eslint/strict-boolean-expressions', [
    2,
    {
      allowNumber: false,
      allowString: false,
      allowNullableObject: false
    }
  ]);
  rules.set('@typescript-eslint/switch-exhaustiveness-check', [
    2,
    {
      requireDefaultForNonUnion: true,
      allowDefaultCaseForExhaustiveSwitch: false,
      considerDefaultExhaustiveForUnions: false
    }
  ]);
  rules.set('@typescript-eslint/no-unused-vars', [2, { argsIgnorePattern: '^_' }]);
  return rules;
}

const files = checkedFiles();
const eslint = new ESLint();
const required = await requiredRules();
for (const file of files) {
  const path = relative(process.cwd(), file);
  const config: unknown = await eslint.calculateConfigForFile(file);
  assert.ok(record(config) && record(config['rules']), path + ' missing from ESLint');
  assert.partialDeepStrictEqual(
    config['languageOptions'],
    {
      parserOptions: { projectService: true }
    },
    path + ' requires projectService'
  );
  assert.partialDeepStrictEqual(
    config['linterOptions'],
    {
      noInlineConfig: true,
      reportUnusedDisableDirectives: 2
    },
    path
  );
  for (const [name, rule] of required) assert.deepEqual(config['rules'][name], rule, path + ' requires ' + name);
}
