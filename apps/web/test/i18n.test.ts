import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';

const file = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const strings = JSON.parse(file('../src/locales/en.json')) as Record<string, string>;

test('every key that is used exists in the language file', () => {
  const sources = [
    file('../../server/src/demo.ts'),
    file('../../server/src/source.ts'),
    file('../../server/src/storage.ts'),
    file('../../server/src/machines.ts'),
    ...readdirSync(new URL('../src/ui/', import.meta.url)).map((f) => file(`../src/ui/${f}`)),
    file('../src/App.tsx'),
  ].join('\n');
  const used = [...sources.matchAll(/\bt\('([\w.]+)'/g)].map((m) => m[1]!);
  assert.ok(used.length > 50);
  assert.deepEqual(used.filter((key) => !(key in strings)), []);
});
