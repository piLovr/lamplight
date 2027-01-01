import type { Container, Look, Tasks } from '@lamplight/schema';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { Changes } from '../api.ts';
import { t } from '../i18n.ts';
import { Icon } from './Icon.tsx';
import { IconPicker } from './IconPicker.tsx';

export const COLORS = ['#ff9b8a', '#ffb27a', '#ffcf53', '#a6dd8e', '#5fd6b8', '#6ac9ff', '#a9b8ff', '#d2abfa', '#f4a0d2', '#d3d1ca'];

interface Props {
  container: Container;
  library: Tasks['library'];
  groups: string[];
  icons: Look['icons'];
  onSave: (changes: Changes) => void;
  onClose: () => void;
}

/** Name, icon, color and group of one container. Only what was touched is sent. */
export function Editor({ container: c, library, groups, icons, onSave, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(c.title);
  const [group, setGroup] = useState(c.group);
  // undefined: untouched, null: back to automatic.
  const [icon, setIcon] = useState<string | null>();
  const [color, setColor] = useState<string | null>();
  const [tab, setTab] = useState<'auto' | 'library' | 'own' | 'letter'>('auto');
  const [picked, setPicked] = useState<string>();
  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal();
  }, []);

  const logo = icon === undefined ? c.logo : icon === 'letter' ? undefined : (picked ?? c.logo);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const change: Changes[string] = {};
    if (name !== c.title) change.name = name.trim() || null;
    if (group !== c.group) change.group = group.trim();
    if (icon !== undefined) change.icon = icon;
    if (color !== undefined) change.color = color;
    if (Object.keys(change).length) onSave({ [c.key]: change });
    onClose();
  };

  const chip = (on: boolean, label: string, pick: () => void) => (
    <button type="button" key={label} className="chip" data-on={on ? '1' : '0'} aria-pressed={on} onClick={pick}>{label}</button>
  );

  return (
    <dialog ref={ref} className="editor" aria-label={t('editor.name')} onClose={onClose}>
      <form onSubmit={submit}>
        <div className="editor-head">
          {/* At rest and lit, the two ways it is seen. */}
          {[false, true].map((lit) => (
            <span key={String(lit)} className="preview" data-lit={lit ? '1' : undefined} style={{ '--c': color ?? c.color } as React.CSSProperties}><Icon name={name || c.name} logo={logo} mode={icons === 'off' ? 'logo' : icons} /></span>
          ))}
          <div>
            <h2 className="h2">{name || c.name}</h2>
            <div className="mu sm el">{c.name}, {c.image}</div>
          </div>
        </div>
        <label>
          <span className="label">{t('editor.name')}</span>
          <input className="fld" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
        </label>
        <div>
          <div className="label">{t('editor.icon')}</div>
          <div className="chips">
            {chip(tab === 'auto', t('editor.auto'), () => { setTab('auto'); setIcon(null); })}
            {chip(tab === 'library', t('editor.library'), () => setTab('library'))}
            {chip(tab === 'own', t('editor.ownPicture'), () => setTab('own'))}
            {chip(tab === 'letter', t('editor.letter'), () => { setTab('letter'); setIcon('letter'); })}
          </div>
          {tab === 'auto' && <p className="mu sm">{t('editor.autoHelp')}</p>}
          {(tab === 'library' || tab === 'own') && <IconPicker key={tab} own={tab === 'own'} services={library} chosen={icon ?? undefined} onPick={(id, url) => { setIcon(id); setPicked(url); }} />}
        </div>
        <div>
          <div className="label">{t('editor.color')}</div>
          <div className="swatches">
            <button type="button" aria-label={t('editor.colorAuto')} title={t('editor.colorAuto')} aria-pressed={color === null} onClick={() => setColor(null)}>A</button>
            {COLORS.map((x) => (
              <button type="button" key={x} aria-label={t('editor.colorPick', { color: x })} aria-pressed={color === x} style={{ background: x }} onClick={() => setColor(x)} />
            ))}
          </div>
        </div>
        <div>
          <label className="label" htmlFor="group">{t('editor.group')}</label>
          <input id="group" className="fld" value={group} maxLength={80} onChange={(e) => setGroup(e.target.value)} />
          <div className="chips">
            {chip(group === '', t('editor.noGroup'), () => setGroup(''))}
            {groups.map((g) => chip(group === g, g, () => setGroup(g)))}
          </div>
        </div>
        <div className="chips end">
          <button type="button" className="b" onClick={onClose}>{t('editor.cancel')}</button>
          <button className="b p">{t('editor.save')}</button>
        </div>
      </form>
    </dialog>
  );
}
