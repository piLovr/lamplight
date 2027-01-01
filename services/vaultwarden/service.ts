import type { Connector, Context } from '../../packages/schema/src/connector.ts';

interface Session { until: number; cookie?: string; error?: unknown }
interface Person { email: string; name?: string; userEnabled?: boolean; lastActive?: string | null }
interface Read { at: number; people: Person[]; items?: number }

const MINUTE = 60_000;
/** "2027-01-01 12:13:03 +00:00" */
const moment = (text: string | null | undefined) => Date.parse((text ?? '').replace(' ', 'T').replace(' ', '')) || 0;

/** A session of the admin page lasts twenty minutes. Vaultwarden blocks whoever keeps trying a wrong token, so that waits. */
async function session({ memory, now, signIn, fields }: Context): Promise<string> {
  let kept = memory.session as Session | undefined;
  if (!kept || now >= kept.until) {
    kept = await signIn('/admin', { token: fields.token! }).then(
      (cookie): Session => ({ until: now + 15 * MINUTE, cookie }),
      (error): Session => ({ until: now + 5 * MINUTE, error }),
    );
    memory.session = kept;
  }
  if (kept.cookie === undefined) throw kept.error;
  return kept.cookie;
}

async function read(context: Context): Promise<Read> {
  const { json, text, memory, now } = context;
  const cached = memory.read as Read | undefined;
  if (cached && now - cached.at < MINUTE) return cached;
  const headers = { Cookie: await session(context) };
  const people = await json<Person[]>('/admin/users', { headers });
  // The number of items is only on the page itself, as the one bare number in each person's line.
  const page = await text('/admin/users/overview', { headers }).catch(() => '');
  const counts = [...page.matchAll(/<span class="d-block">\s*(\d+)\s*<\/span>/g)].map((m) => Number(m[1]));
  return (memory.read = { at: now, people, items: counts.length ? counts.reduce((a, b) => a + b, 0) : undefined });
}

export const connector: Connector = {
  fields: [{ id: 'url' }, { id: 'token', secret: true }],
  size: 's',
  sizes: ['s', 'w', 'l'],
  async poll(context) {
    const { t, now } = context;
    const { people, items } = await read(context);
    const active = people.map((p) => ({ ...p, at: moment(p.lastActive) })).sort((a, b) => b.at - a.at);
    const last = active[0]?.at;
    const today = active.filter((p) => now - p.at < 86_400_000).length;
    return {
      active: false,
      views: [
        {
          id: 'vault', label: t('vault'),
          body: {
            type: 'list', ...(items === undefined ? { number: people.length, unit: t('users') } : { number: items, unit: t('items'), sub: t('ofUsers', { count: people.length }) }),
            rows: [{ title: t('usersTitle'), value: people.length }, ...(last ? [{ title: t('lastActive'), value: { at: last, clock: true } }] : [])],
          },
        },
        {
          id: 'logins', label: t('activity'),
          body: {
            type: 'list', number: today, unit: t('active'), sub: t('inDay'),
            rows: active.map((p) => ({
              title: p.name || p.email, value: p.at ? { at: p.at, clock: true } : t('never'), ...(p.userEnabled === false ? { detail: t('disabled') } : {}),
            })),
          },
        },
      ],
    };
  },
};
