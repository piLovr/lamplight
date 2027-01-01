import { DEFAULT_LOOK } from '@lamplight/schema';
import type { Look, Settings } from '@lamplight/schema';
import { useEffect, useRef, useState } from 'react';
import { t } from '../i18n.ts';
import { copy, readTheme, themeBrief, themeText } from '../theme.ts';
import { hasPicture, uploadPicture } from '../wallpaper.ts';

export const PRESETS: [string, Partial<Look>, string[]][] = [
  ['lights', {}, ['#10100f', '#1f1f1d', '#9db4ff', '#f7d54a', '#1f1f1d']],
  ['glass', { surface: 'glass', wallpaper: 'ridge', corners: 26 }, ['linear-gradient(#f2a27f 0 38%, #a8456f 38% 66%, #2b1d3f 66%)', '#4a3040cc', '#9db4ffd9', '#4a3040cc', '#4a3040cc']],
  ['tinted', { surface: 'glass', color: 'service', wallpaper: 'tide', corners: 26 }, ['linear-gradient(#8fd8d2 0 38%, #1c7f97 38% 66%, #0b3a58 66%)', '#466e55c0', '#9db4ffe0', '#f7d54ae0', '#6e4639c0']],
  ['poster', { color: 'full', text: 'minimal', attention: 'bar', corners: 8 }, ['#10100f', '#d3d1ca', '#cfabf9', '#ffcf53', '#54d0ec']],
  ['quiet', { color: 'none', text: 'minimal', attention: 'badges', corners: 8 }, ['#10100f', '#1f1f1d', '#1f1f1d', '#1f1f1d', '#1f1f1d']],
  ['day', { theme: 'light', color: 'service' }, ['#f4f4f2', '#dcf1e0', '#9db4ff', '#f7d54a', '#ffe8df']],
];

// A preset leaves alone what is a matter of habit rather than looks.
export const fromPreset = (look: Look, preset: Partial<Look>): Look => ({
  ...DEFAULT_LOOK, icons: look.icons, grow: look.grow, gaps: look.gaps, activeFirst: look.activeFirst, ...preset,
});

/** The look as text: copy it, hand it to an AI, or paste one in. */
function ThemeFile({ look, onChange }: { look: Look; onChange: (change: Partial<Look>) => void }) {
  const [pasted, setPasted] = useState('');
  const [said, setSaid] = useState('');
  const text = themeText(look, t('custom.myLook'));
  const give = async (what: string) => setSaid(t((await copy(what)) ? 'custom.copied' : 'custom.notCopied'));
  return (
    <div>
      <span className="label">{t('custom.file')}</span>
      <pre className="theme">{text}</pre>
      <div className="chips">
        <button className="b s" onClick={() => give(text)}>{t('custom.copy')}</button>
        <button className="b s" onClick={() => give(themeBrief(look))}>{t('custom.copyAi')}</button>
      </div>
      <textarea className="fld" rows={3} value={pasted} aria-label={t('custom.paste')} placeholder={t('custom.paste')} onChange={(e) => setPasted(e.target.value)} />
      <button className="b s" disabled={!pasted.trim()} onClick={() => { onChange(readTheme(pasted, look)); setPasted(''); }}>{t('custom.apply')}</button>
      {said && <p role="status" className="mu sm">{said}</p>}
    </div>
  );
}

export function Customize({ settings, onChange, onClose, onLogout }: { settings: Settings; onChange: (s: Settings) => void; onClose: () => void; onLogout: () => void }) {
  const { look } = settings;
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal();
  }, []);

  const [picture, setPicture] = useState(look.wallpaper === 'own');
  const [problem, setProblem] = useState(false);
  useEffect(() => void hasPicture().then(setPicture), []);

  const set = (change: Partial<Look>) => onChange({ ...settings, look: { ...look, ...change } });

  const group = <K extends keyof Look>(key: K, options: Look[K][], hint?: string, pick = (v: Look[K]) => set({ [key]: v })) => (
    <div role="group" aria-label={t(`set.${key}`)}>
      <div className="label">{t(`set.${key}`)}</div>
      <div className="chips">
        {options.map((o) => (
          <button key={String(o)} className="chip" data-on={look[key] === o ? '1' : '0'} aria-pressed={look[key] === o} onClick={() => pick(o)}>
            {t(`set.${key}.${o}`)}
          </button>
        ))}
      </div>
      {hint && <p className="mu sm">{hint}</p>}
    </div>
  );

  return (
    <dialog ref={ref} className="drawer" aria-label={t('custom.title')} onClose={onClose} onClick={(e) => e.target === ref.current && onClose()}>
      <div className="drawer-in">
        <div className="drawer-head">
          <h2 className="mid">{t('custom.title')}</h2>
          <button className="b" onClick={onClose}>{t('custom.done')}</button>
        </div>
        <div>
          <div className="label">{t('custom.presets')}</div>
          <p className="mu sm">{t('custom.presetsHint')}</p>
          <div className="presets">
            {PRESETS.map(([name, preset, [bg, a, b, c, d]]) => {
              const on = Object.entries(fromPreset(look, preset)).every(([k, v]) => look[k as keyof Look] === v);
              return (
                <button key={name} aria-pressed={on} onClick={() => onChange({ ...settings, look: fromPreset(look, preset) })}>
                  <span style={{ background: bg }}>
                    {[a, b, c, d].map((color, i) => <i key={i} style={{ background: color }} />)}
                  </span>
                  {t(`preset.${name}`)}
                </button>
              );
            })}
          </div>
        </div>
        {group('theme', ['dark', 'light'])}
        {group('surface', ['solid', 'glass'], undefined, (surface) =>
          set({ surface, ...(surface === 'glass' && look.wallpaper === 'none' ? { wallpaper: 'ridge' } : {}) }))}
        {group('wallpaper', ['none', 'ridge', 'tide', 'shapes', ...(picture ? ['own' as const] : [])])}
        <label>
          <span className="label">{t('custom.picture')}</span>
          <input
            type="file" accept="image/*"
            onChange={async (e) => {
              const input = e.currentTarget;
              const file = input.files?.[0];
              if (!file) return;
              setProblem(false);
              try {
                await uploadPicture(file);
                setPicture(true);
                set({ wallpaper: 'own' });
              } catch {
                setProblem(true);
              }
              input.value = '';
            }}
          />
          {problem && <span role="alert" className="mu sm">{t('custom.pictureFailed')}</span>}
        </label>
        {group('color', ['active', 'service', 'full', 'none'], t(`hint.color.${look.color}`))}
        {group('icons', ['logo', 'plate', 'off'])}
        {group('text', ['full', 'minimal'])}
        {group('attention', ['cards', 'bar', 'badges'], t('hint.attention'))}
        {group('badges', [true, false])}
        {group('grow', [false, true], t('hint.grow'))}
        {group('gaps', ['fill', 'keep'], t(`hint.gaps.${look.gaps}`))}
        {group('activeFirst', [false, true], t('hint.activeFirst'))}
        {group('corners', [8, 16, 26])}
        <div><button className="b" onClick={onLogout}>{t('head.logout')}</button></div>
        <div>
          <span className="label">{t('set.language')}</span>
          <div className="chips">
            {(['en', 'de'] as const).map((x) => (
              <button key={x} className="chip" data-on={(settings.language ?? 'en') === x ? '1' : '0'} aria-pressed={(settings.language ?? 'en') === x} onClick={() => onChange({ ...settings, language: x })}>
                {t(`set.language.${x}`)}
              </button>
            ))}
          </div>
        </div>
        <ThemeFile look={look} onChange={set} />
      </div>
    </dialog>
  );
}
