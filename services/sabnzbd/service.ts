import type { Connector } from '../../packages/schema/src/connector.ts';

export const connector: Connector = {
  fields: [{ id: 'url' }, { id: 'apiKey', secret: true }],
  size: 'w',
  sizes: ['s', 'w', 'l'],
  async poll({ json, fields, t }) {
    const key = encodeURIComponent(fields.apiKey!);
    const { queue } = await json(`/api?mode=queue&output=json&apikey=${key}`);
    const paused = queue.paused === true;
    return {
      active: !paused && queue.slots.length > 0,
      views: [{
        id: 'queue', label: t('queue'),
        body: {
          type: 'list', number: (Number(queue.kbpersec) / 1024).toFixed(1), unit: 'MB/s',
          sub: paused ? t('paused') : t('left', { count: queue.noofslots }),
          action: { id: paused ? 'resume' : 'pause', label: t(paused ? 'resume' : 'pause') },
          rows: queue.slots.map((s: any) => ({ title: s.filename, value: s.sizeleft, progress: Number(s.percentage) / 100 })),
        },
      }],
    };
  },
  async act({ json, fields }, action) {
    if (action !== 'pause' && action !== 'resume') throw new Error('unknown action');
    await json(`/api?mode=${action}&output=json&apikey=${encodeURIComponent(fields.apiKey!)}`);
  },
};
