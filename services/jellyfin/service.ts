import type { Connector, Context } from '../../packages/schema/src/connector.ts';

const clock = (ticks: number) => {
  const s = Math.floor(ticks / 1e7);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const headers = (key: string) => ({ Authorization: `MediaBrowser Token="${key}"` });
const title = (item: any) => (item.SeriesName ? `${item.SeriesName}, ${item.Name}` : item.Name);
/** What a session sends, in bits per second: what it is converted to, or else the file's own rate. */
const bitrate = (s: any) => Number((s.PlayState?.PlayMethod === 'Transcode' && s.TranscodingInfo?.Bitrate)
  || (s.NowPlayingItem?.MediaStreams as any[] | undefined)?.reduce((n, x) => n + (x.BitRate ?? 0), 0) || 0);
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
    json(`/Items?userId=${id(user.Id)}&${items}&sortBy=DatePlayed&filters=IsPlayed&limit=40`, request)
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
    const people = [...new Set([...users, ...playing.map((s) => String(s.UserName))])];
    const week = played.filter((p) => now - p.at < 7 * 86_400_000);
    const hours = people
      .map((name) => ({ name, hours: week.filter((p) => p.user === name).reduce((n, p) => n + (p.item.RunTimeTicks ?? 0) / 3.6e10, 0) }))
      .sort((a, b) => b.hours - a.hours);
    const most = Math.max(1, ...hours.map((p) => p.hours));
    const online = new Set(sessions.map((s) => s.UserName)).size;
    const today = played.filter((p) => now - p.at < 86_400_000);
    const minutes = Math.round(today.reduce((n, p) => n + (p.item.RunTimeTicks ?? 0) / 6e8, 0));
    const converting = (s: any) => s.PlayState?.PlayMethod === 'Transcode';
    const count = playing.filter(converting).length;
    const out = playing.reduce((n, s) => n + bitrate(s), 0) / 1e6;
    const speed = { speed: out < 10 ? out.toFixed(1) : Math.round(out) };
    const finished = played.filter((p) => now - p.at < 6 * 3_600_000).slice(0, 4);
    return {
      active: playing.length > 0,
      views: [
        {
          id: 'now', label: t('now'),
          body: {
            type: 'list', number: playing.length, unit: t('watching'), filters: people,
            sub: !playing.length ? '' : count ? t('outConverting', { ...speed, count }) : out ? t('out', speed) : '',
            rows: [...playing.map((s) => {
              const item = s.NowPlayingItem;
              const at = s.PlayState?.PositionTicks ?? 0;
              return {
                title: title(item),
                value: `${clock(at)} / ${clock(item.RunTimeTicks ?? 0)}`,
                detail: converting(s)
                  ? t(s.TranscodingInfo?.Height ? 'convertingTo' : 'converting', { name: s.UserName, device: s.DeviceName, height: String(s.TranscodingInfo?.Height ?? '') })
                  : t('direct', { name: s.UserName, device: s.DeviceName }),
                progress: item.RunTimeTicks ? at / item.RunTimeTicks : 0,
                group: String(s.UserName),
              };
            }), ...finished.map((p) => ({ title: title(p.item), value: { at: p.at }, detail: t('finished', { name: p.user }), group: p.user }))],
          },
        },
        {
          id: 'history', label: t('history'),
          body: {
            type: 'list', number: today.length, unit: t('playsToday'), sub: t('total', { hours: Math.floor(minutes / 60), minutes: minutes % 60 }), filters: people,
            rows: played.map((p) => ({ title: title(p.item), value: { at: p.at, clock: true }, detail: p.user, group: p.user })),
          },
        },
        {
          id: 'people', label: t('people'),
          body: {
            type: 'list', number: online, unit: t('online', { total: people.length }), sub: t('hoursWeek'),
            rows: hours.map((p) => ({ title: p.name, value: t('hours', { hours: p.hours < 10 ? p.hours.toFixed(1) : Math.round(p.hours) }), progress: p.hours / most })),
          },
        },
        {
          id: 'recent', label: t('recent'),
          body: {
            type: 'covers',
            items: recent.map((item: any) => ({
              title: item.SeriesName ?? item.Name,
              sub: item.SeriesName ? `S${item.ParentIndexNumber ?? '?'} E${item.IndexNumber ?? '?'}` : { at: Date.parse(item.DateCreated) || now },
              href: `${fields.url!.replace(/\/+$/, '')}/web/#/details?id=${id(item.Id)}`,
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
