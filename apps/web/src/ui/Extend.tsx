import type { Look } from '@lamplight/schema';
import { useState } from 'react';
import { APP_BRIEF, WIDGET_BRIEF, WIDGET_EXAMPLE } from '../brief.ts';
import { t } from '../i18n.ts';
import { copy, themeBrief, themeText } from '../theme.ts';
import { Choices } from './Choices.tsx';

const KINDS = ['app', 'widget', 'look'] as const;

/** How something of your own gets onto the overview. */
export function Extend({ look, onWidget, onLook }: { look: Look; onWidget: () => void; onLook: () => void }) {
  const [kind, setKind] = useState<(typeof KINDS)[number]>('app');
  const [said, setSaid] = useState('');
  const text = {
    app: { example: APP_BRIEF.slice(APP_BRIEF.indexOf('GET /.well-known/lamplight.json\n')), brief: APP_BRIEF },
    widget: { example: WIDGET_EXAMPLE, brief: WIDGET_BRIEF },
    look: { example: themeText(look, t('custom.myLook')), brief: themeBrief(look) },
  }[kind];
  const give = async (what: string) => setSaid(t((await copy(what)) ? 'custom.copied' : 'custom.notCopied'));
  return (
    <section className="pn extend">
      <div className="row-line center">
        <h2 className="h2">{t('extend.title')}</h2>
        <Choices label={t('extend.title')} list={KINDS} chosen={kind} text={(k) => t(`extend.${k}`)} onPick={(k) => { setKind(k); setSaid(''); }} />
      </div>
      <p className="mu">{t(`extend.${kind}.help`)}</p>
      <pre className="theme">{text.example}</pre>
      <div className="chips">
        <button className="b p" onClick={() => give(text.brief)}>{t('extend.copy')}</button>
        <button className="b" onClick={() => give(text.example)}>{t('extend.copyExample')}</button>
        {kind === 'widget' && <button className="b" onClick={onWidget}>{t('extend.paste')}</button>}
        {kind === 'look' && <button className="b" onClick={onLook}>{t('extend.paste')}</button>}
      </div>
      {said && <p role="status" className="mu sm">{said}</p>}
    </section>
  );
}
