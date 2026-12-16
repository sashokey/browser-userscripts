import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const selected = 'reads rating and review metrics independently|combines Fresh delivery with the selected';
await mkdir(new URL('.build/', root), { recursive: true });
const temporary = await mkdtemp(fileURLToPath(new URL('.build/test-sensitivity-', root)));

async function run(name: string, input: string, expectedFailure?: string): Promise<void> {
  await writeFile(`${temporary}/ozon-search.src.ts`, input);
  const build = spawnSync('npm', ['run', 'build'], {
    cwd: temporary, encoding: 'utf8', timeout: 120000, maxBuffer: 4 * 1024 * 1024
  });
  assert.ifError(build.error);
  assert.equal(build.status, 0, build.stdout + build.stderr);
  const tests = spawnSync(process.execPath, ['--test', '--test-reporter=tap', `--test-name-pattern=${selected}`, `${temporary}/tests/behavior.test.ts`], {
    cwd: temporary, encoding: 'utf8', timeout: 120000, maxBuffer: 4 * 1024 * 1024
  });
  assert.ifError(tests.error);
  const output = tests.stdout + tests.stderr;
  const baseline = expectedFailure === undefined || expectedFailure === '';
  if (baseline) {
    assert.equal(tests.status, 0, output);
  } else {
    assert.equal(tests.status, 1, output);
    const failed = [...output.matchAll(/^not ok \d+ - (.+)$/gm)].map(match => match[1]);
    for (const artifact of ['compiled', 'user']) assert.ok(failed.includes(`${artifact}: ${expectedFailure}`), output);
  }
  process.stdout.write(`${name}: ${baseline ? 'passed' : 'rejected by both artifacts'}\n`);
}

try {
  await symlink(fileURLToPath(new URL('node_modules/', root)), temporary + '/node_modules', 'dir');
  const source = await readFile(new URL('ozon-search.src.ts', root), 'utf8');
  for (const file of ['package.json', 'tsconfig.json', 'tsconfig.browser.json', 'eslint.config.ts', 'tools', 'tests'])
    await cp(new URL(file, root), `${temporary}/${file}`, { recursive: true });
  await run('Observed-scenario baseline', source);
  for (const [name, predicate, expectedFailure] of [
    ['Disabled rating filter', 'rated && !(rating >= lo && rating <= hi)', 'reads rating and review metrics independently of product brand labels'],
    ['Disabled Fresh delivery filter', 'delivery && !fast', 'combines Fresh delivery with the selected rating and review ranges']
  ] as const) {
    assert.equal(source.split(predicate).length, 2);
    const mutant = source.replace(predicate, `disableFilter(${predicate})`);
    await run(name, mutant + '\nfunction disableFilter(_hide: boolean): boolean { return false; }\n', expectedFailure);
  }
} finally {
  await rm(temporary, { recursive: true, force: true });
}
