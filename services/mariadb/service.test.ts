import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { scramble } from './service.ts';

// What the server does: undo the mix and compare with the stored double hash.
test('mariadb: the answer the server can check', async () => {
  const sha = (...parts: Uint8Array[]) => createHash('sha1').update(Buffer.concat(parts)).digest();
  const seed = Buffer.from('abcdefghij0123456789');
  const stored = sha(sha(Buffer.from('secret')));
  const mix = sha(seed, stored);
  const once = Buffer.from((await scramble('secret', seed)).map((b, i) => b ^ mix[i]!));
  assert.deepEqual(sha(once), stored);
});
