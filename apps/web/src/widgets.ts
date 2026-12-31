// Which widgets the overview shows: the server's, plus the copies a person made,
// each with the tabs chosen for it.
import type { Settings, Widget } from '@lamplight/schema';

/** More tabs than this do not fit a wide widget. */
export const USUAL_TABS = 3;

export interface Shown extends Widget {
  /** The widget the server sent; actions go there. */
  source: string;
  /** All its views, of which `views` are the chosen ones. */
  all: Widget['views'];
}

export function shown(all: Widget[], settings: Pick<Settings, 'widgets' | 'copies' | 'added'>): Shown[] {
  const widgets = all.filter((w) => !w.optional || settings.added?.includes(w.id));
  const one = (w: Widget, id: string): Shown => {
    const tabs = settings.widgets?.[id]?.tabs;
    const chosen = tabs ? w.views.filter((v) => tabs.includes(v.id)) : [];
    // What a person chose wins over the service's own logo.
    const icon = settings.widgets?.[id]?.icon;
    const logo = icon === 'letter' ? undefined : (icon ?? w.logo);
    return { ...w, logo, id, source: w.id, all: w.views, views: chosen.length ? chosen : w.views.slice(0, USUAL_TABS) };
  };
  return [
    ...widgets.map((w) => one(w, w.id)),
    ...(settings.copies ?? []).flatMap((c) => widgets.filter((w) => w.id === c.of).map((w) => one(w, c.id))),
  ];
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
