import type { Connector } from '../../packages/schema/src/connector.ts';

// Any app that answers GET /.well-known/lamplight.json. See docs/connect-your-app.md.
const word = (v: unknown, max = 120) => (typeof v === 'string' || typeof v === 'number' ? String(v).slice(0, max) : '');
const list = (v: unknown, max: number): any[] => (Array.isArray(v) ? v.slice(0, max) : []);
const auth = (token?: string): { headers: Record<string, string> } => ({ headers: token ? { Authorization: `Bearer ${token}` } : {} });

export const connector: Connector = {
  fields: [{ id: 'url' }, { id: 'token', secret: true, optional: true }],
  size: 'w',
  sizes: ['s', 'w', 'l', 'x'],
  async poll({ json, fields }) {
    const app = await json('/.well-known/lamplight.json', auth(fields.token));
    if (app.lamplight !== 1) throw new Error('not a Lamplight answer');
    // Actions need a token on both sides.
    const actions = fields.token ? list(app.actions, 6).filter((a) => /^[\w-]{1,60}$/.test(a.id)) : [];
    const views = list(app.views, 6).map((view, i) => ({
      id: `view${i}`, label: word(view.name, 30),
      body: {
        type: 'list' as const, number: word(view.number?.value, 12), sub: word(view.number?.label),
        rows: list(view.list, 12).map((row) => ({
          title: word(row.title),
          ...(row.value !== undefined ? { value: word(row.value, 40) } : {}),
          ...(typeof row.progress === 'number' ? { progress: row.progress } : {}),
        })),
      },
    }));
    if (!views.length) throw new Error('the answer has no views');
    if (actions.length) {
      views[0]!.body.rows.push(...actions.map((a) => ({
        title: word(a.name, 60), action: { id: a.id, label: word(a.name, 30), ...(a.confirm === true ? { confirm: true } : {}) },
      })));
    }
    // Only a path on the app itself: nothing else is fetched with its token.
    const icon = typeof app.icon === 'string' && /^\/(?!\/)[\w./?=&%-]{1,300}$/.test(app.icon) ? app.icon : undefined;
    return {
      icon,
      active: app.active === true,
      alerts: list(app.alerts, 6).map((a, i) => ({
        id: `alert${i}`, level: a.level === 'error' || a.level === 'warning' ? a.level : 'info', title: word(app.name, 60), text: word(a.text),
      })),
      views,
    };
  },
  async image({ bytes, fields }, path) {
    return bytes(path, auth(fields.token));
  },
  async act({ json, fields }, action) {
    if (!fields.token || !/^[\w-]{1,60}$/.test(action)) throw new Error('unknown action');
    await json(`/.well-known/lamplight/actions/${action}`, { method: 'POST', ...auth(fields.token) });
  },
};
