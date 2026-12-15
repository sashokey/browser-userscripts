import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

void test('both builds preserve the source metadata', async () => {
  const source = await readFile(new URL('../ozon-search.src.ts', import.meta.url), 'utf8');
  const header = source.match(/^\/\/ ==UserScript==\r?\n[\s\S]*?\/\/ ==\/UserScript==\r?\n/)?.[0];
  assert.ok(header !== undefined && header !== '');
  for (const file of ['.build/ozon-search.js', 'ozon-search.user.js']) {
    const code = await readFile(new URL('../' + file, import.meta.url), 'utf8');
    assert.ok(code.startsWith(header), file);
  }
});
