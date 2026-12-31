import type { Settings, Size, Tasks, WidgetPref } from '@lamplight/schema';
import { useState } from 'react';
import { IconPicker } from './IconPicker.tsx';
import { say, t } from '../i18n.ts';
import { duplicate } from '../widgets.ts';
import type { Shown } from '../widgets.ts';
import { Dialog } from './Dialog.tsx';

interface Props {
  widget: Shown;
  /** Logos that can be chosen. */
  library: Tasks['library'];
  size: Size;
  settings: Settings;
  onChange: (settings: Settings) => void;
  onResize: (size: Size) => void;
  onClose: () => void;
}

/** What can be chosen for one widget. */
export function WidgetSettings({ widget, library, size, settings, onChange, onResize, onClose }: Props) {
  const pref = settings.widgets?.[widget.id] ?? {};
  const [picking, setPicking] = useState(false);
  const set = (change: WidgetPref) => onChange({ ...settings, widgets: { ...settings.widgets, [widget.id]: { ...pref, ...change } } });
  const tabs = widget.views.map((v) => v.id);
  const people = [...new Set(widget.all.flatMap((v) => (v.body.type === 'list' ? (v.body.filters ?? []) : [])))];
  const copy = settings.copies?.some((c) => c.id === widget.id);

  return (
    <Dialog title={say(widget.title)} onClose={onClose}>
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
          {([['auto', pref.icon === undefined && !picking], ['library', picking || (pref.icon !== undefined && pref.icon !== 'letter')], ['letter', pref.icon === 'letter' && !picking]] as const).map(([choice, on]) => (
            <button
              key={choice} className="chip" data-on={on ? '1' : '0'} aria-pressed={on}
              onClick={() => {
                setPicking(choice === 'library');
                if (choice !== 'library') set({ icon: choice === 'letter' ? 'letter' : undefined });
              }}
            >
              {t(`editor.${choice}`)}
            </button>
          ))}
        </div>
        {picking && <IconPicker services={library} onPick={(_, url) => set({ icon: url })} />}
      </div>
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
