import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Settings, Widget } from '@lamplight/schema';
import { duplicate, shown } from '../src/widgets.ts';

const view = (id: string) => ({ id, label: id, body: { type: 'list' as const, rows: [] } });
const widget: Widget = { id: 'a', title: 'A', color: '#000000', active: false, size: 'w', sizes: ['w'], views: ['now', 'history', 'people', 'recent'].map(view) };
const settings = { look: {}, layouts: {}, sizes: {}, hidden: [] } as unknown as Settings;

test('three tabs at first, and a copy starts with another view', () => {
  const [first] = shown([widget], settings);
  assert.deepEqual(first!.views.map((v) => v.id), ['now', 'history', 'people']);
  const next = duplicate(settings, first!);
  const [, copy] = shown([widget], next);
  assert.deepEqual([copy!.id, copy!.source, copy!.views.map((v) => v.id)], ['a~2', 'a', ['history']]);
});

test('a copy of something that is gone shows nothing', () => {
  assert.equal(shown([], { ...settings, copies: [{ id: 'a~2', of: 'a' }] }).length, 0);
});

test('an optional widget shows only once it was added', () => {
  const w = { id: 'host.load', title: 'x', color: '#000000', active: false, size: 'w' as const, sizes: ['w' as const], views: [{ id: 'a', label: 'a', body: { type: 'list' as const, rows: [] } }], optional: { device: 'd', label: 'l' } };
  assert.equal(shown([w], {}).length, 0);
  assert.equal(shown([w], { added: ['host.load'] }).length, 1);
});
