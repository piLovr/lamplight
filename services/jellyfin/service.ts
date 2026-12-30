import type { Connector, Context } from '../../packages/schema/src/connector.ts';

const clock = (ticks: number) => {
  const s = Math.floor(ticks / 1e7);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const headers = (key: string) => ({ Authorization: `MediaBrowser Token="${key}"` });
const title = (item: any) => (item.SeriesName ? `${item.SeriesName}, ${item.Name}` : item.Name);
const id = (value: unknown) => String(value).replace(/[^0-9a-f-]/gi, '');

interface Library { at: number; users: string[]; played: { user: string; item: any; at: number }[]; recent: any[] }

/** What was played and added changes slowly, so it is asked for once a minute. */
async function library({ json, fields, memory, now }: Context): Promise<Library> {
  const cached = memory.library as Library | undefined;
  if (cached && now - cached.at < 60_000) return cached;
  const request = { headers: headers(fields.apiKey!) };
  const items = 'recursive=true&includeItemTypes=Movie,Episode&sortOrder=Descending';
  // A key without the right to list people still shows what is new.
  const users = await json<any[]>('/Users', request).catch(() => []);
  const played = (await Promise.all(users.slice(0, 12).map((user) =>
    json(`/Items?userId=${id(user.Id)}&${items}&sortBy=DatePlayed&filters=IsPlayed&limit=8`, request)
      .then((answer) => (answer.Items as any[]).map((item) => ({ user: String(user.Name), item, at: Date.parse(item.UserData?.LastPlayedDate) || 0 })))
      .catch(() => []),
  ))).flat().filter((p) => p.at).sort((a, b) => b.at - a.at);
  const recent = await json(`/Items?${items}&sortBy=DateCreated&limit=12&fields=DateCreated`, request).then((a) => a.Items ?? []).catch(() => []);
  return (memory.library = { at: now, users: users.map((u) => String(u.Name)), played, recent }) as Library;
}

export const connector: Connector = {
  fields: [{ id: 'url' }, { id: 'apiKey', secret: true }],
  size: 'w',
  sizes: ['s', 'w', 'l', 'x'],
  async poll(context) {
    const { json, fields, t, now } = context;
    const sessions = await json<any[]>('/Sessions?activeWithinSeconds=600', { headers: headers(fields.apiKey!) });
    const playing = sessions.filter((s) => s.NowPlayingItem);
    const { users, played, recent } = await library(context);
    const ago = (at: number) => {
      const hours = Math.max(0, Math.floor((now - at) / 3_600_000));
      return hours < 48 ? t('hoursAgo', { count: hours }) : t('daysAgo', { count: Math.floor(hours / 24) });
    };
    const people = [...new Set([...users, ...playing.map((s) => String(s.UserName))])];
    const week = played.filter((p) => now - p.at < 7 * 86_400_000);
    const plays = people.map((name) => ({ name, count: week.filter((p) => p.user === name).length })).sort((a, b) => b.count - a.count);
    const most = Math.max(1, ...plays.map((p) => p.count));
    const online = new Set(sessions.map((s) => s.UserName)).size;
    const today = played.filter((p) => now - p.at < 86_400_000).length;
    return {
      active: playing.length > 0,
      views: [
        {
          id: 'now', label: t('now'),
          body: {
            type: 'list', number: String(playing.length), sub: t('watching'), filters: people,
            rows: playing.map((s) => {
              const item = s.NowPlayingItem;
              const at = s.PlayState?.PositionTicks ?? 0;
              return {
                title: title(item),
                value: `${clock(at)} / ${clock(item.RunTimeTicks ?? 0)}`,
                detail: `${s.UserName}, ${s.DeviceName}${s.PlayState?.PlayMethod === 'Transcode' ? ', ↻' : ''}`,
                progress: item.RunTimeTicks ? at / item.RunTimeTicks : 0,
                group: String(s.UserName),
              };
            }),
          },
        },
        {
          id: 'history', label: t('history'),
          body: {
            type: 'list', number: String(today), sub: t('playsToday'), filters: people,
            rows: played.map((p) => ({ title: title(p.item), value: ago(p.at), detail: p.user, group: p.user })),
          },
        },
        {
          id: 'people', label: t('people'),
          body: {
            type: 'list', number: String(online), sub: t('online', { total: people.length }),
            rows: plays.map((p) => ({ title: p.name, value: t('plays', { count: p.count }), progress: p.count / most })),
          },
        },
        {
          id: 'recent', label: t('recent'),
          body: {
            type: 'covers',
            items: recent.map((item: any) => ({
              title: item.SeriesName ?? item.Name,
              sub: item.SeriesName ? `S${item.ParentIndexNumber ?? '?'} E${item.IndexNumber ?? '?'}` : ago(Date.parse(item.DateCreated) || now),
              background: '#3d3550',
              image: id(item.SeriesId ?? item.Id),
            })),
          },
        },
      ],
    };
  },
  async image({ bytes, fields }, ref) {
    return bytes(`/Items/${id(ref)}/Images/Primary?maxHeight=480&quality=80`, { headers: headers(fields.apiKey!) });
  },
};
