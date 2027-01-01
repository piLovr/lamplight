import type { Connector } from '../../packages/schema/src/connector.ts';

export const connector: Connector = {
  fields: [{ id: 'url' }, { id: 'apiKey', secret: true }],
  size: 'w',
  sizes: ['s', 'w', 'l', 'x'],
  async poll({ json, fields, t, now }) {
    const key = encodeURIComponent(fields.apiKey!);
    const { queue } = await json(`/api?mode=queue&output=json&apikey=${key}`);
    const paused = queue.paused === true;
    const done: any[] = await json(`/api?mode=history&limit=30&output=json&apikey=${key}`).then((a) => a.history?.slots ?? []).catch(() => []);
    const limit = Number(queue.speedlimit_abs) / 1048576;
    const day = done.filter((s) => s.status !== 'Failed' && Number(s.completed) * 1000 > now - 86_400_000);
    const gigabytes = day.reduce((n, s) => n + Number(s.bytes ?? 0), 0) / 1e9;
    const going = (s: any, i: number) => Number(s.percentage) > 0 || (i === 0 && !paused);
    return {
      active: !paused && queue.slots.length > 0,
      views: [{
        id: 'queue', label: t('queue'),
        body: {
          type: 'list', number: (Number(queue.kbpersec) / 1024).toFixed(1), unit: 'MB/s',
          sub: paused ? t('pausedWaiting', { count: queue.noofslots }) : limit > 0 ? t('leftLimit', { count: queue.noofslots, limit: Math.round(limit) }) : t('left', { count: queue.noofslots }),
          action: { id: paused ? 'resume' : 'pause', label: t(paused ? 'resume' : 'pause') },
          rows: [
            ...queue.slots.map((s: any, i: number) => ({ title: s.filename, value: going(s, i) ? `${s.percentage}%` : s.sizeleft, progress: Number(s.percentage) / 100 })),
            ...done.slice(0, 4).map((s) => ({ title: String(s.name), value: s.status === 'Failed' ? t('failed') : t('doneSize', { size: String(s.size ?? '') }), late: true })),
          ],
        },
      }, {
        id: 'done', label: t('done'),
        body: {
          type: 'list', number: gigabytes < 10 ? gigabytes.toFixed(1) : Math.round(gigabytes), unit: 'GB', sub: t('lastDay'),
          rows: done.map((s) => ({ title: String(s.name), value: String(s.size ?? ''), ...(s.status === 'Failed' ? { detail: t('failed'), dot: '#ff7360' } : {}) })),
        },
      }],
    };
  },
  async act({ json, fields }, action) {
    if (action !== 'pause' && action !== 'resume') throw new Error('unknown action');
    await json(`/api?mode=${action}&output=json&apikey=${encodeURIComponent(fields.apiKey!)}`);
  },
};
