import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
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

const vars = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();

test('German has every text, with the same blanks, here and in every service folder', () => {
  const folders = readdirSync(new URL('../../../services/', import.meta.url), { withFileTypes: true }).filter((e) => e.isDirectory());
  const pairs = [['../src/locales/en.json', '../src/locales/de.json']];
  for (const { name } of folders) {
    const dir = `../../../services/${name}/`;
    if (existsSync(new URL(`${dir}en.json`, import.meta.url))) pairs.push([`${dir}en.json`, `${dir}de.json`]);
  }
  for (const [english, german] of pairs) {
    const en = JSON.parse(file(english!)) as Record<string, string>;
    const de = JSON.parse(file(german!)) as Record<string, string>;
    assert.deepEqual(Object.keys(de).sort(), Object.keys(en).sort(), german);
    for (const key of Object.keys(en)) assert.deepEqual(vars(de[key]!), vars(en[key]!), `${german} ${key}`);
  }
});
