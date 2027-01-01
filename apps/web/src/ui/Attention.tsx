import type { Attention, Level, Look } from '@lamplight/schema';
import { useState } from 'react';
import { count, say, t } from '../i18n.ts';
import { ActionButton, DetailsDialog } from './Actions.tsx';

export const LEVEL_COLOR: Record<Level, string> = { error: '#ff7360', warning: '#f7c948', info: '#a9b8ff' };

export function headline(items: Attention[]): string {
  if (!items.length) return t('headline.quiet');
  if (items.length === 1) return t('headline.one');
  // Small numbers read better as words.
  return items.length <= 5 ? t(`headline.${items.length}`) : t('headline.many', { count: items.length });
}

/** The counts next to the headline, for the look that keeps cards folded away. */
export function AttentionBar({ items, open, onToggle }: { items: Attention[]; open: boolean; onToggle: () => void }) {
  return (
    <button className="glx att-bar" aria-expanded={open} onClick={onToggle}>
      {(['error', 'warning', 'info'] as const).map((level) => {
        const n = items.filter((a) => a.level === level).length;
        return n > 0 && <span key={level}><i className="dot" style={{ background: LEVEL_COLOR[level] }} />{count(`count.${level}`, n)}</span>;
      })}
      <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" style={{ transform: open ? 'rotate(180deg)' : undefined }}>
        <path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.7" />
      </svg>
    </button>
  );
}

export function useAttention(items: Attention[], look: Look) {
  const [chosen, setOpen] = useState<boolean>();
  const open = chosen ?? look.attention === 'cards';
  return {
    bar: look.attention !== 'badges' && items.length > 0 && <AttentionBar items={items} open={open} onToggle={() => setOpen(!open)} />,
    cards: items.length > 0 && look.attention !== 'badges' && open,
  };
}

interface Cards {
  items: Attention[];
  onAction: (target: string, action: string) => void;
  /** Opens a container in Tasks. */
  onShow: (key: string) => void;
  onLater: (item: Attention) => void;
  short: boolean;
}

export function AttentionCards({ items, onAction, onShow, onLater, short }: Cards) {
  const [details, setDetails] = useState<Attention>();
  return (
    <section className="att" aria-label={t('attention.label')}>
      {items.map((item) => (
        <div key={item.id} className="inn" style={{ background: LEVEL_COLOR[item.level] }}>
          <div>
            <h2>{say(item.title)}</h2>
            {!short && <div>{say(item.text)}</div>}
          </div>
          <div className="chips">
            {item.actions.map((a, i) => <ActionButton key={a.id} action={a} className={`b s ${i ? 'g' : 'k'}`} onAction={(id) => onAction(item.id, id)} />)}
            {item.container && <button className={`b s ${item.actions.length ? 'g' : 'k'}`} onClick={() => onShow(item.container!)}>{t('widget.show')}</button>}
            {item.details && <button className="b s g" onClick={() => setDetails(item)}>{t('row.details')}</button>}
            {item.level === 'warning' && !item.actions.some((a) => a.id === 'later') && <button className={`b s ${item.actions.length ? 'g' : 'k'}`} onClick={() => onLater(item)}>{t('action.later')}</button>}
          </div>
        </div>
      ))}
      {details?.details && <DetailsDialog title={say(details.title)} details={details.details} onAction={(id) => onAction(details.id, id)} onClose={() => setDetails(undefined)} />}
    </section>
  );
}
