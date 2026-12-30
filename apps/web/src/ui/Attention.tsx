import type { Attention, Level, Look } from '@lamplight/schema';
import { useState } from 'react';
import { count, say, t } from '../i18n.ts';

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
  const [open, setOpen] = useState(false);
  return {
    bar: look.attention === 'bar' && items.length > 0 && <AttentionBar items={items} open={open} onToggle={() => setOpen(!open)} />,
    cards: items.length > 0 && (look.attention === 'cards' || (look.attention === 'bar' && open)),
  };
}

export function AttentionCards({ items, onAction }: { items: Attention[]; onAction: (target: string, action: string) => void }) {
  return (
    <section className="att" aria-label={t('attention.label')}>
      {items.map((item) => (
        <div key={item.id} className="inn" style={{ background: LEVEL_COLOR[item.level] }}>
          <div>
            <h2>{say(item.title)}</h2>
            <div>{say(item.text)}</div>
          </div>
          <div className="chips">
            {item.actions.map((a, i) => (
              <button key={a.id} className={`b s ${i ? 'g' : 'k'}`} onClick={() => onAction(item.id, a.id)}>{say(a.label)}</button>
            ))}
          </div>
        </div>
      ))}
    </section>
  );
}
