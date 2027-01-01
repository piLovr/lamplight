import type { Connector } from '../../packages/schema/src/connector.ts';

export const connector: Connector = {
  fields: [{ id: 'url' }, { id: 'password', secret: true }],
  size: 'w',
  sizes: ['s', 'w', 'l'],
  async poll(context) {
    const { t } = context;
    const [summary, state] = await signedIn(context, (headers) => Promise.all([
      context.json<any>('/api/stats/summary', { headers }),
      context.json<any>('/api/dns/blocking', { headers }),
    ]));
    const on = state.blocking === 'enabled';
    return {
      active: false,
      alerts: on ? [] : [{ id: 'off', level: 'warning', title: t('off'), text: t('offText'), actions: [{ id: 'enable', label: t('enable') }] }],
      views: [{
        id: 'today', label: t('today'),
        body: {
          type: 'list', number: `${Number(summary.queries.percent_blocked).toFixed(1)} %`, sub: t('blockedShare'),
          action: on ? { id: 'pause', label: t('pause'), confirm: true } : { id: 'enable', label: t('enable') },
          rows: [
            { title: t('queries'), value: String(summary.queries.total) },
            { title: t('blocked'), value: String(summary.queries.blocked) },
            { title: t('clients'), value: String(summary.clients.active) },
            { title: t('lists'), value: String(summary.gravity.domains_being_blocked) },
          ],
        },
      }],
    };
  },
  async act(context, action) {
    // Five minutes, after which Pi-hole blocks again by itself.
    await signedIn(context, (headers) => context.text('/api/dns/blocking', {
      method: 'POST', headers, body: action === 'enable' ? { blocking: true, timer: null } : { blocking: false, timer: 300 },
    }));
  },
};

/** Pi-hole counts sessions, so one is kept and renewed only when it no longer works. */
async function signedIn<T>({ json, fields, memory }: Parameters<NonNullable<Connector['act']>>[0], ask: (headers: Record<string, string>) => Promise<T>) {
  const login = async () => {
    const answer = await json<any>('/api/auth', { method: 'POST', body: { password: fields.password } });
    return (memory.sid = String(answer.session.sid));
  };
  const use = (sid: string) => ask({ 'X-FTL-SID': sid });
  const kept = memory.sid as string | undefined;
  return kept ? use(kept).catch(async () => use(await login())) : use(await login());
}
