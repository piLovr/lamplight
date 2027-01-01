// Which widgets the overview shows: the server's, plus the copies a person made,
// each with the tabs chosen for it.
import type { Block, Container, Settings, Text, Widget } from '@lamplight/schema';

/** More tabs than this do not fit a wide widget. */
export const USUAL_TABS = 3;

export interface Shown extends Widget {
  /** The widget the server sent; actions go there. */
  source: string;
  /** All its views, of which `views` are the chosen ones. */
  all: Widget['views'];
}

export function shown(all: Widget[], settings: Pick<Settings, 'widgets' | 'copies' | 'added'>, part: (title: Text, view: Text) => Text = (title) => title): Shown[] {
  const widgets = all.filter((w) => !w.optional || settings.added?.includes(w.id));
  const one = (w: Widget, id: string): Shown => {
    const tabs = settings.widgets?.[id]?.tabs;
    const chosen = tabs ? w.views.filter((v) => tabs.includes(v.id)) : [];
    // What a person chose wins over the service's own logo.
    const icon = settings.widgets?.[id]?.icon;
    const logo = icon === 'letter' ? undefined : (icon ?? w.logo);
    const views = chosen.length ? chosen : w.views.slice(0, USUAL_TABS);
    const pref = settings.widgets?.[id];
    // A widget of a single, unusual view says which one: "Jellyfin, recent".
    const title = pref?.name || (views.length === 1 && views[0] !== w.views[0] ? part(w.title, views[0]!.label) : w.title);
    return { ...w, logo, title, color: pref?.color ?? w.color, id, source: w.id, all: w.views, views };
  };
  return [
    ...widgets.map((w) => one(w, w.id)),
    ...(settings.copies ?? []).flatMap((c) => widgets.filter((w) => w.id === c.of).map((w) => one(w, c.id))),
  ];
}

/** A program that is stopped has nothing to say but that, and one that hangs wants a restart. */
export function withContainer(w: Shown, c: Container | undefined): Shown {
  // A widget about several programs says so line by line.
  const own = (b: Block): boolean => (b.type === 'list' && b.rows.filter((r) => r.container).length > 1);
  if (!c || w.all.some((v) => own(v.body))) return w;
  if (c.state !== 'running') {
    return {
      ...w, active: false, level: undefined,
      views: [{ id: 'off', label: '', body: { type: 'list', number: { t: 'widget.off' }, sub: { t: 'widget.stopped' }, action: { id: `start:${c.id}`, label: { t: 'action.start' } }, rows: [] } }],
    };
  }
  if (!c.unhealthy) return w;
  const restart = { id: `restart:${c.id}`, label: { t: 'action.restart' } };
  const first = w.views[0]!;
  const body = first.body.type === 'list' || first.body.type === 'spark' ? { ...first.body, action: restart } : first.body;
  return { ...w, level: 'error', views: [{ ...first, body }, ...w.views.slice(1)] };
}

/** A new copy shows the first view that none of the others starts with. */
export function duplicate(settings: Settings, widget: Shown): Settings {
  const family = shown([{ ...widget, id: widget.source, views: widget.all }], settings);
  const used = new Set(family.map((w) => w.views[0]!.id));
  const view = widget.all.find((v) => !used.has(v.id)) ?? widget.all[0]!;
  let n = 2;
  while (settings.copies?.some((c) => c.id === `${widget.source}~${n}`)) n++;
  const id = `${widget.source}~${n}`;
  return {
    ...settings,
    copies: [...(settings.copies ?? []), { id, of: widget.source }],
    widgets: { ...settings.widgets, [id]: { tabs: [view.id] } },
  };
}
