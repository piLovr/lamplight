import type { Connector, Context } from '../../packages/schema/src/connector.ts';
import type { Action, Row, Widget } from '../../packages/schema/src/index.ts';
import { read } from './yaml.ts';

// A widget described in a short file, for an app that cannot be changed. See docs/custom-widget.md.

/** "status.users.online" out of what the named addresses answered. */
const look = (data: unknown, path: unknown) => String(path ?? '').split('.').reduce<any>((at, key) => at?.[key], data);
const shown = (v: unknown, max = 120) => (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean' ? String(v).slice(0, max) : '');
const list = (v: unknown): any[] => (Array.isArray(v) ? v : []);
/** Only a path on the service itself, so that nothing else is asked with its key. */
const path = (v: unknown) => {
  if (typeof v !== 'string' || !/^\/(?!\/)[^\s\\]{0,400}$/.test(v)) throw new Error(`a path starts with one "/": ${shown(v, 60)}`);
  return v;
};

const TESTS: Record<string, (a: any, b: any) => boolean> = {
  '>': (a, b) => Number(a) > Number(b), '<': (a, b) => Number(a) < Number(b), '>=': (a, b) => Number(a) >= Number(b), '<=': (a, b) => Number(a) <= Number(b),
  '==': (a, b) => String(a) === String(b), '!=': (a, b) => String(a) !== String(b),
};
/** "status.errors > 10", or a path alone, which counts when it holds anything. */
function holds(data: unknown, rule: unknown): boolean {
  const match = /^(\S+)\s*(>=|<=|==|!=|>|<)\s*(.+)$/.exec(String(rule ?? '').trim());
  if (!match) return !!rule && !!look(data, rule);
  const value = look(data, match[1]);
  return value !== undefined && TESTS[match[2]!]!(value, match[3]!.trim().replace(/^(["'])(.*)\1$/, '$2'));
}

function headers({ fields }: Context, file: Record<string, any>): Record<string, string> {
  const given = Object.entries(file.headers ?? {});
  // "secret.token" stands for what was typed beside the file, so that the file itself can be shared.
  if (given.length) return Object.fromEntries(given.map(([k, v]) => [k, String(v).replaceAll('secret.token', fields.token ?? '')]));
  return fields.token ? { Authorization: `Bearer ${fields.token}` } : {};
}

const actions = (file: Record<string, any>) => list(file.actions).slice(0, 6).map((a, i) => ({ id: `a${i}`, name: shown(a.name, 40), post: a.post, confirm: a.confirm === true }));

export const connector: Connector = {
  fields: [{ id: 'url' }, { id: 'file', multiline: true }, { id: 'token', secret: true, optional: true }],
  size: 'w',
  sizes: ['s', 'w', 'l', 'x'],
  async poll(context) {
    const { json, fields, t } = context;
    const file = read(fields.file!);
    const sources = Object.entries(file.data ?? {}).slice(0, 8);
    if (!sources.length) throw new Error('the file names no "data"');
    const data = Object.fromEntries(await Promise.all(sources.map(async ([name, source]: [string, any]) =>
      [name, await json(path(typeof source === 'string' ? source : source.get), { headers: headers(context, file) })] as const)));
    const buttons: Action[] = actions(file).map((a) => ({ id: a.id, label: a.name, ...(a.confirm ? { confirm: true } : {}) }));
    const views: Widget['views'] = Object.entries(file.views ?? {}).slice(0, 6).map(([name, view]: [string, any], i) => {
      const rows: Row[] = list(look(data, view.list)).slice(0, 12).map((row) => {
        if (typeof row !== 'object' || row === null) return { title: shown(row) };
        const progress = Number(look(row, view.progress));
        return {
          title: shown(look(row, view.title ?? 'title') ?? row.name), ...(view.value ? { value: shown(look(row, view.value), 40) } : {}),
          ...(view.progress && Number.isFinite(progress) ? { progress: Math.min(1, Math.max(0, progress)) } : {}),
        };
      });
      // One button beside the number, several below the list.
      const own = i === 0 ? buttons : [];
      return {
        id: `view${i}`, label: name.slice(0, 30),
        body: {
          type: 'list' as const, ...(view.number ? { number: shown(look(data, view.number), 12) || '–' } : {}), unit: shown(view.unit, 12), sub: shown(view.label),
          ...(own.length === 1 ? { action: own[0] } : {}), rows: [...rows, ...(own.length > 1 ? own.map((a) => ({ title: a.label, action: a })) : [])],
        },
      };
    });
    if (!views.length) throw new Error('the file names no "views"');
    return {
      active: holds(data, file.active_when), views,
      alerts: list(file.alert).slice(0, 6).flatMap((a, i) => (holds(data, a.when)
        ? [{ id: `alert${i}`, level: a.level === 'error' || a.level === 'info' ? a.level : 'warning' as const, title: shown(file.name, 60) || t('alert'), text: shown(a.text) || shown(a.when) }] : [])),
    };
  },
  async act(context, id) {
    const file = read(context.fields.file!);
    const action = actions(file).find((a) => a.id === id);
    if (!action) throw new Error('unknown action');
    await context.text(path(action.post), { method: 'POST', headers: headers(context, file) });
  },
};
