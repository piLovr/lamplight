import type { Connector } from '../../packages/schema/src/connector.ts';

const clock = (ticks: number) => {
  const s = Math.floor(ticks / 1e7);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export const connector: Connector = {
  fields: [{ id: 'url' }, { id: 'apiKey', secret: true }],
  size: 'w',
  sizes: ['s', 'w', 'l'],
  async poll({ json, fields, t }) {
    const headers = { Authorization: `MediaBrowser Token="${fields.apiKey}"` };
    const sessions = await json<any[]>('/Sessions?activeWithinSeconds=600', { headers });
    const playing = sessions.filter((s) => s.NowPlayingItem);
    return {
      active: playing.length > 0,
      views: [{
        id: 'now', label: t('now'),
        body: {
          type: 'list', number: String(playing.length), sub: t('watching'),
          rows: playing.map((s) => {
            const item = s.NowPlayingItem;
            const at = s.PlayState?.PositionTicks ?? 0;
            return {
              title: item.SeriesName ? `${item.SeriesName}, ${item.Name}` : item.Name,
              value: `${clock(at)} / ${clock(item.RunTimeTicks ?? 0)}`,
              detail: `${s.UserName}, ${s.DeviceName}${s.PlayState?.PlayMethod === 'Transcode' ? ', ↻' : ''}`,
              progress: item.RunTimeTicks ? at / item.RunTimeTicks : 0,
            };
          }),
        },
      }],
    };
  },
};
