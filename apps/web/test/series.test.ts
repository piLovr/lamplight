import assert from 'node:assert/strict';
import { test } from 'node:test';
import { stack } from '../src/series.ts';

const say = (text: unknown) => String(text);
const one = (name: string, now: string, rest?: boolean) => ({ name, color: '#000000', now, ...(rest ? { rest } : {}) });
const series = [one('a', '2.0'), one('b', '1.5'), one('rest', '0.0', true), one('quiet', '0.0')];
const points = [[2, 1], [3, 0]];

test('a series left out is added to the rest, so the sum stays true', () => {
  const s = stack(series, points, ['b'], say);
  assert.deepEqual(s.series.map((x) => [x.name, x.now]), [['a', '2.0'], ['quiet', '0.0'], ['rest', '1.5']]);
  assert.deepEqual(s.points, [[2, 0, 1], [3, 0, 0]]);
});

test('without anything in it the rest is not shown, and it can be left out itself', () => {
  assert.deepEqual(stack(series, points, [], say).series.map((x) => x.name), ['a', 'b', 'quiet']);
  const s = stack(series, points, ['a', 'rest'], say);
  assert.deepEqual([s.series.map((x) => x.name), s.points], [['b', 'quiet'], [[1, 0], [0, 0]]]);
});
