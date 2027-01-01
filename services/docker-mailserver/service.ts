// Unread mail per mailbox, asked over IMAP. STATUS only counts: nothing is opened or marked as read.
import type { Connector, Context } from '../../packages/schema/src/connector.ts';

interface Box { user: string; unread?: number; stored?: number; today?: number; spam?: number; sent?: number; bytes?: number; failed?: 'login' | 'server' }

const quoted = (text: string) => `"${text.replace(/[\r\n]/g, '').replace(/[\\"]/g, '\\$&')}"`;

async function ask(context: Context, user: string, password: string): Promise<Box> {
  const { talk, fields } = context;
  const line = await talk(fields.host!, 993, fields.certificate).catch(() => undefined);
  if (!line) return { user, failed: 'server' };
  try {
    await line.say(undefined, /^\* OK.*\r\n/m);
    const login = await line.say(`a1 LOGIN ${quoted(user)} ${quoted(password)}`, /^a1 \w+.*\r\n/m);
    if (!/^a1 OK/m.test(login)) return { user, failed: 'login' };
    const status = await line.say('a2 STATUS INBOX (MESSAGES UNSEEN)', /^a2 \w+.*\r\n/m);
    const unread = /UNSEEN (\d+)/.exec(status)?.[1];
    if (unread === undefined) return { user, failed: 'server' };
    // EXAMINE opens read-only, so counting what came in today marks nothing.
    await line.say('a3 EXAMINE INBOX', /^a3 \w+.*\r\n/m);
    const day = new Date(context.now).toUTCString().split(' ');
    const found = await line.say(`a4 SEARCH SINCE ${day[1]}-${day[2]}-${day[3]}`, /^a4 \w+.*\r\n/m);
    const today = /^\* SEARCH((?: \d+)*)/m.exec(found)?.[1]?.split(' ').filter(Boolean).length ?? 0;
    const folders = await line.say('a5 LIST "" "*"', /^a5 \w+.*\r\n/m);
    // The server marks the folders for spam and for what was sent, whatever they are called.
    const since = async (mark: string, n: number) => {
      const name = new RegExp(`^\\* LIST \\([^)]*\\\\${mark}\\b[^)]*\\) \\S+ (.+?)\\r$`, 'mi').exec(folders)?.[1];
      if (!name) return undefined;
      await line.say(`b${n} EXAMINE ${name}`, new RegExp(`^b${n} \\w+.*\\r\\n`, 'm'));
      const hits = await line.say(`c${n} SEARCH SINCE ${day[1]}-${day[2]}-${day[3]}`, new RegExp(`^c${n} \\w+.*\\r\\n`, 'm'));
      return /^\* SEARCH((?: \d+)*)/m.exec(hits)?.[1]?.split(' ').filter(Boolean).length ?? 0;
    };
    const spam = await since('Junk', 1);
    const sent = await since('Sent', 2);
    const quota = await line.say('a6 GETQUOTAROOT INBOX', /^a6 \w+.*\r\n/m);
    const kilobytes = /STORAGE (\d+)/.exec(quota)?.[1];
    await line.say('a7 LOGOUT', /^a7 \w+/m).catch(() => {});
    return { user, unread: Number(unread), stored: Number(/MESSAGES (\d+)/.exec(status)?.[1] ?? 0), today, spam, sent, bytes: kilobytes === undefined ? undefined : Number(kilobytes) * 1024 };
  } catch {
    return { user, failed: 'server' };
  } finally {
    line.close();
  }
}

export const connector: Connector = {
  fields: [
    { id: 'host' }, { id: 'certificate', optional: true },
    { id: 'user' }, { id: 'password', secret: true },
    { id: 'user2', optional: true }, { id: 'password2', secret: true, optional: true },
    { id: 'user3', optional: true }, { id: 'password3', secret: true, optional: true },
  ],
  size: 's',
  sizes: ['s', 'w', 'l'],
  async poll(context) {
    const { fields, memory, now, t } = context;
    let cache = memory.mail as { until: number; boxes: Box[] } | undefined;
    if (!cache || now >= cache.until) {
      const boxes: Box[] = [];
      for (const n of ['', '2', '3']) {
        const user = fields[`user${n}`];
        const password = fields[`password${n}`];
        if (user && password) boxes.push(await ask(context, user, password));
      }
      // A mail server bans whoever keeps trying a wrong password, so that waits much longer.
      memory.mail = cache = { until: now + (boxes.some((b) => b.failed === 'login') ? 900_000 : 60_000), boxes };
    }
    const { boxes } = cache;
    const read = boxes.filter((b) => !b.failed);
    const unread = read.reduce((n, b) => n + b.unread!, 0);
    type Count = 'today' | 'spam' | 'sent' | 'bytes' | 'stored';
    const sum = (key: Count) => read.reduce((n, b) => n + (b[key] ?? 0), 0);
    const known = (key: Count) => read.some((b) => b[key] !== undefined);
    return {
      active: unread > 0,
      views: [{
        id: 'unread', label: t('unread'),
        body: {
          type: 'list', number: read.length ? unread : '–', unit: t('unreadUnit'),
          sub: t('in', { count: read.filter((b) => b.unread! > 0).length, total: boxes.length }),
          rows: boxes.map((b) => (b.failed
            ? { title: b.user, value: t(b.failed === 'login' ? 'badLogin' : 'silent'), dot: '#ff7360' }
            : { title: b.user, value: String(b.unread) })),
        },
      }, {
        id: 'today', label: t('today'),
        body: {
          type: 'list', number: read.length ? sum('today') : '–', unit: t('received'), sub: known('spam') ? t('spam', { count: sum('spam') }) : t('arrived'),
          rows: [
            ...(known('sent') ? [{ title: t('sent'), value: sum('sent') }] : []),
            { title: t('stored'), value: known('bytes') ? (sum('bytes') >= 1e9 ? `${(sum('bytes') / 1e9).toFixed(1)} GB` : `${Math.round(sum('bytes') / 1e6)} MB`) : t('mails', { count: sum('stored') }) },
            ...read.map((b) => ({ title: b.user, value: b.today!, late: true })),
          ],
        },
      }],
    };
  },
};
