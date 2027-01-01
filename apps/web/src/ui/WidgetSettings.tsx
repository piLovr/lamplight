import type { Settings, Size, Tasks, WidgetPref, Site } from '@lamplight/schema';
import { useState } from 'react';
import { IconPicker } from './IconPicker.tsx';
import { say, t } from '../i18n.ts';
import { duplicate } from '../widgets.ts';
import type { Shown } from '../widgets.ts';
import { Dialog } from './Dialog.tsx';
import { COLORS } from './Editor.tsx';

interface Props {
  widget: Shown;
  /** Logos that can be chosen. */
  library: Tasks['library'];
  size: Size;
  /** Public names that lead to the same program. */
  sites: Site[];
  /** Whether a public name is taken without being asked. */
  links: boolean;
  settings: Settings;
  onChange: (settings: Settings) => void;
  onResize: (size: Size) => void;
  /** Adds one more calendar. */
  onSubscribe: () => void;
  onClose: () => void;
}

/** What can be chosen for one widget. */
export function WidgetSettings({ widget, library, size, sites, links, settings, onChange, onResize, onSubscribe, onClose }: Props) {
  const pref = settings.widgets?.[widget.id] ?? {};
  const [picking, setPicking] = useState<'library' | 'own'>();
  const set = (change: WidgetPref) => onChange({ ...settings, widgets: { ...settings.widgets, [widget.id]: { ...pref, ...change } } });
  const tabs = widget.views.map((v) => v.id);
  const people = [...new Set(widget.all.flatMap((v) => (v.body.type === 'list' ? (v.body.filters ?? []) : [])))];
  // Single rows or calendars that can be left out.
  const bodies = widget.all.flatMap(({ body: b }) => (b.type === 'options' ? b.options.map((o) => o.body) : [b]));
  const stacked = bodies.some((b) => b.type === 'stacked');
  const parts = [...new Set(bodies.flatMap((b) => (b.type === 'stacked' ? b.series.map((s) => say(s.name)) : b.type === 'list' && b.choose ? b.rows.map((r) => say(r.title)) : b.type === 'calendar' ? [...(b.calendars ?? []).map((c) => c.name), ...b.events.flatMap((e) => e.source ?? [])] : [])))];
  const without = pref.without ?? [];
  const entries = parts.slice(0, 300);
  const calendars = widget.source === 'calendar';
  const copy = settings.copies?.some((c) => c.id === widget.id);

  const opens = pref.site ?? (links ? sites[0]?.name : undefined) ?? '';
  return (
    <Dialog title={say(widget.title)} onClose={onClose}>
      <label>
        <span className="label">{t('editor.name')}</span>
        <input className="fld" defaultValue={pref.name ?? ''} placeholder={say(widget.title)} maxLength={80} onBlur={(e) => { const name = e.target.value.trim(); if (name !== (pref.name ?? '')) set({ name: name || undefined }); }} />
      </label>
      {widget.all.length > 1 && (
        <div>
          <span className="label">{t('widget.show.views')}</span>
          <div className="chips">
            {widget.all.map((v) => {
              const on = tabs.includes(v.id);
              return (
                <button
                  key={v.id} className="chip" data-on={on ? '1' : '0'} aria-pressed={on}
                  onClick={() => {
                    const next = widget.all.map((x) => x.id).filter((id) => (id === v.id ? !on : tabs.includes(id)));
                    if (next.length) set({ tabs: next });
                  }}
                >
                  {say(v.label)}
                </button>
              );
            })}
          </div>
          <p className="mu sm">{t('widget.show.hint')}</p>
        </div>
      )}
      <div>
        <span className="label">{t('widget.size')}</span>
        <div className="chips">
          {widget.sizes.map((s) => (
            <button key={s} className="chip" data-on={s === size ? '1' : '0'} aria-pressed={s === size} onClick={() => onResize(s)}>{t(`size.${s}`)}</button>
          ))}
        </div>
      </div>
      <div>
        <span className="label">{t('editor.icon')}</span>
        <div className="chips">
          {([['auto', pref.icon === undefined && !picking], ['library', picking === 'library' || (!picking && pref.icon !== undefined && pref.icon !== 'letter')], ['own', picking === 'own'], ['letter', pref.icon === 'letter' && !picking]] as const).map(([choice, on]) => (
            <button
              key={choice} className="chip" data-on={on ? '1' : '0'} aria-pressed={on}
              onClick={() => {
                setPicking(choice === 'library' || choice === 'own' ? choice : undefined);
                if (choice === 'auto' || choice === 'letter') set({ icon: choice === 'letter' ? 'letter' : undefined });
              }}
            >
              {t(choice === 'own' ? 'editor.ownPicture' : `editor.${choice}`)}
            </button>
          ))}
        </div>
        {picking && <IconPicker key={picking} own={picking === 'own'} services={library} onPick={(_, url) => set({ icon: url })} />}
      </div>
      <div>
        <div className="label">{t('editor.color')}</div>
        <div className="swatches">
          <button type="button" aria-label={t('editor.colorAuto')} title={t('editor.colorAuto')} aria-pressed={!pref.color} onClick={() => set({ color: undefined })}>A</button>
          {COLORS.map((x) => <button type="button" key={x} aria-label={t('editor.colorPick', { color: x })} aria-pressed={pref.color === x} style={{ background: x }} onClick={() => set({ color: x })} />)}
        </div>
      </div>
      {sites.length > 0 && (
        <div>
          <span className="label">{t('widget.opens')}</span>
          <div className="chips">
            {['', ...sites.map((s) => s.name)].map((name) => (
              <button key={name} className="chip" data-on={opens === name ? '1' : '0'} aria-pressed={opens === name} onClick={() => set({ site: name })}>{name || t('widget.opens.here', { port: String(sites[0]!.port) })}</button>
            ))}
          </div>
          <p className="mu sm">{t('widget.opens.hint')}</p>
        </div>
      )}
      {(entries.length > 1 || calendars) && (
        <div>
          <span className="label">{t(calendars ? 'calendar.which' : 'widget.entries')}</span>
          {entries.length > 6 && (
            <div className="chips">
              <button className="b s" disabled={entries.every((e) => without.includes(e))} onClick={() => set({ without: [...new Set([...without, ...entries])] })}>{t('home.hideAll')}</button>
              <button className="b s" disabled={!entries.some((e) => without.includes(e))} onClick={() => set({ without: without.filter((x) => !entries.includes(x)) })}>{t('home.showAll')}</button>
            </div>
          )}
          <div className="chips pool">
            {entries.map((name) => {
              const on = !without.includes(name);
              return <button key={name} className="chip" data-on={on ? '1' : '0'} aria-pressed={on} onClick={() => set({ without: on ? [...without, name] : without.filter((x) => x !== name) })}>{name}</button>;
            })}
            {calendars && <button className="b" onClick={onSubscribe}>+ {t('calendar.subscribe')}</button>}
          </div>
          {calendars && <p className="mu sm">{t('calendar.hint')}</p>}
          {stacked && <p className="mu sm">{t('widget.restHint')}</p>}
        </div>
      )}
      {people.length > 0 && (
        <div>
          <span className="label">{t('widget.filter')}</span>
          <div className="chips">
            {['', ...people].map((p) => (
              <button key={p} className="chip" data-on={(pref.filter ?? '') === p ? '1' : '0'} onClick={() => set({ filter: p })}>{p || t('widget.everyone')}</button>
            ))}
          </div>
        </div>
      )}
      <div className="chips">
        {widget.all.length > 1 && (
          <button className="b" onClick={() => { onChange(duplicate(settings, widget)); onClose(); }}>{t('widget.another', { name: say(widget.title) })}</button>
        )}
        {copy && (
          <button
            className="b"
            onClick={() => {
              const { [widget.id]: _, ...rest } = settings.widgets ?? {};
              onChange({ ...settings, widgets: rest, copies: settings.copies!.filter((c) => c.id !== widget.id) });
              onClose();
            }}
          >
            {t('widget.deleteCopy')}
          </button>
        )}
      </div>
    </Dialog>
  );
}
