import assert from 'node:assert/strict';
import { test } from 'node:test';
import { context } from '../../apps/server/src/connections.ts';
import type { Dial } from '../../apps/server/src/connections.ts';
import { connector } from './service.ts';

test('mail: counts unread per mailbox and says which login failed', async () => {
  const sent: string[] = [];
  const talk: Dial = async () => {
    let user = '';
    return {
      close() {},
      say: async (line) => {
        if (line === undefined) return '* OK ready\r\n';
        sent.push(line);
        if (line.startsWith('a1')) {
          user = line.split('"')[1]!;
          return user === 'bad@example.net' ? 'a1 NO wrong\r\n' : 'a1 OK in\r\n';
        }
        if (line.startsWith('a4') || line.startsWith('c')) return `* SEARCH ${line.startsWith('a4') ? '1 2 3' : line.startsWith('c1') ? '4' : '5 6'}\r\n${line.split(' ')[0]} OK\r\n`;
        if (line.startsWith('a5')) return '* LIST (\\HasNoChildren \\Junk) "/" Junk\r\n* LIST (\\HasNoChildren \\Sent) "/" "Sent mail"\r\na5 OK\r\n';
        if (line.startsWith('a6')) return '* QUOTA "User quota" (STORAGE 3000000 10000000)\r\na6 OK\r\n';
        if (line.startsWith('b')) return `${line.split(' ')[0]} OK\r\n`;
        return line.startsWith('a2') ? '* STATUS INBOX (MESSAGES 40 UNSEEN 5)\r\na2 OK\r\n' : 'a3 OK\r\n';
      },
    };
  };
  const fields = { host: 'mail.example.net', user: 'you@example.net', password: 'a"b', user2: 'bad@example.net', password2: 'x' };
  const data = await connector.poll(context('docker-mailserver', fields, {}, undefined, 0, talk));
  const body = data.views[0]!.body;
  assert.ok(body.type === 'list' && body.number === 5 && body.rows.length === 2);
  const today = data.views[1]!.body;
  assert.ok(today.type === 'list' && today.number === 3);
  assert.deepEqual([today.sub, today.rows[0]!.value, today.rows[1]!.value], [{ t: 'svc.docker-mailserver.spam', count: 1 }, 2, '3.1 GB']);
  // Nothing may be opened for writing, which would mark mail as read.
  assert.ok(!sent.some((l) => / (SELECT|STORE|FETCH) /.test(l)) && sent.includes('b2 EXAMINE "Sent mail"'));
  assert.equal(sent[0], 'a1 LOGIN "you@example.net" "a\\"b"');
});
