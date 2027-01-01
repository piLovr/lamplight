import type { Action, Details } from '@lamplight/schema';
import { useState } from 'react';
import { say, t } from '../i18n.ts';
import { address } from '../target.ts';
import { Dialog } from './Dialog.tsx';

interface Props {
  action: Action;
  onAction: (action: string) => void;
  className?: string;
}

/** Runs something, after asking if it says so, or leads somewhere. */
export function ActionButton({ action, onAction, className = 'b s' }: Props) {
  const [armed, setArmed] = useState(false);
  if (action.href) {
    const inside = action.href.startsWith('#');
    return <a className={className} href={inside ? action.href : address(action.href, location.hostname)} {...(inside ? {} : { target: '_blank', rel: 'noopener noreferrer' })}>{say(action.label)}</a>;
  }
  return (
    <button
      className={`${className}${armed ? ' danger' : ''}`} onBlur={() => setArmed(false)}
      onClick={(e) => {
        e.stopPropagation();
        if (action.confirm && !armed) {
          e.currentTarget.focus();
          return setArmed(true);
        }
        setArmed(false);
        onAction(action.id);
      }}
    >
      {armed ? (action.ask !== undefined ? say(action.ask) : t('action.sure')) : say(action.label)}
    </button>
  );
}

/** Everything known about one thing, and what can be done about it. */
export function DetailsDialog({ title, details: d, onAction, onClose }: { title: string; details: Details; onAction: (action: string) => void; onClose: () => void }) {
  const [broken, setBroken] = useState(false);
  return (
    <Dialog title={title} onClose={onClose}>
      <div className="request">
        {d.image && !broken && <img src={d.image} alt="" onError={() => setBroken(true)} />}
        <div>
          {d.meta !== undefined && <p className="mu">{say(d.meta)}</p>}
          {d.text && <p className="plot">{d.text}</p>}
          <div className="facts">{d.facts.map((f, i) => <div key={i} className="row-line"><span className="mu">{say(f.label)}</span><span>{say(f.value)}</span></div>)}</div>
          {d.actions && d.actions.length > 0 && (
            <div className="chips">
              {d.actions.map((a, i) => <ActionButton key={a.id} action={a} className={i ? 'b' : 'b p'} onAction={(id) => { onAction(id); onClose(); }} />)}
            </div>
          )}
        </div>
      </div>
    </Dialog>
  );
}
