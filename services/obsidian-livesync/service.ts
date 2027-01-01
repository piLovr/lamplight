import type { Connector, Context, Request } from '../../packages/schema/src/connector.ts';

interface Newest { seq: string; at: number; notes?: number }

/** When something was last written, and how many notes there are. Only asked again once the database changed. */
async function newest({ json, memory, kept, now }: Context, request: Request, d: { name: string; doc_count: number; update_seq: string | number }): Promise<Newest> {
  const seq = String(d.update_seq);
  const known = memory[`newest.${d.name}`] as Newest | undefined;
  if (known?.seq === seq) return known;
  const path = `/${encodeURIComponent(d.name)}`;
  const changes = await json<{ results: { doc?: { mtime?: number } }[] }>(`${path}/_changes?descending=true&limit=30&include_docs=true`, request).catch(() => undefined);
  const written = Math.max(0, ...(changes?.results ?? []).map((r) => Number(r.doc?.mtime) || 0));
  // Notes are cut into pieces whose names start with "h:"; what lies before and behind them is counted.
  const before = (key: string) => json<{ offset?: number | null }>(`${path}/_all_docs?limit=1&startkey=${encodeURIComponent(JSON.stringify(key))}`, request).then((a) => a.offset ?? undefined, () => undefined);
  const [from, to] = await Promise.all([before('h:'), before('h;')]);
  // An encrypted note may hide its date; then the change that was noticed here counts.
  const seen = kept[d.name] as { seq: string; at: number } | undefined;
  const noticed = seen && seen.seq !== seq ? now : (seen?.at ?? 0);
  kept[d.name] = { seq, at: noticed };
  const out = { seq, at: written || noticed, notes: from === undefined || to === undefined ? undefined : d.doc_count - (to - from) };
  memory[`newest.${d.name}`] = out;
  return out;
}

export const connector: Connector = {
  fields: [{ id: 'url' }, { id: 'user' }, { id: 'password', secret: true }],
  size: 'w',
  sizes: ['s', 'w', 'l'],
  async poll(context) {
    const { json, fields, t } = context;
    const request = { headers: { Authorization: `Basic ${Buffer.from(`${fields.user}:${fields.password}`).toString('base64')}` } };
    const names = (await json<string[]>('/_all_dbs', request)).filter((n) => !n.startsWith('_'));
    const databases = await Promise.all(names.slice(0, 20).map((n) => json<{ doc_count: number; update_seq: string | number; sizes: { file: number } }>(`/${encodeURIComponent(n)}`, request).then((d) => ({ name: n, ...d }))));
    const vaults = await Promise.all(databases.map(async (d) => ({ ...d, ...(await newest(context, request, d)) })));
    const last = Math.max(0, ...vaults.map((v) => v.at));
    const notes = vaults.reduce((n, v) => n + (v.notes ?? 0), 0);
    const total = databases.reduce((sum, d) => sum + d.sizes.file, 0);
    return {
      active: false,
      views: [{
        id: 'vaults', label: t('vaults'),
        body: {
          type: 'list', number: last ? { at: last, clock: true } : '–', sub: t('lastSync'),
          rows: [
            ...(notes ? [{ title: t('notes'), value: notes }] : []), { title: t('database'), value: `${(total / 1e6).toFixed(0)} MB` },
            ...databases.map((d) => ({ title: d.name, value: `${(d.sizes.file / 1e6).toFixed(1)} MB`, detail: t('documents', { count: d.doc_count }), late: true })),
          ],
        },
      }],
    };
  },
};
