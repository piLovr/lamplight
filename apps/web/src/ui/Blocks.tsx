import type { Action, Block, Row, Size } from '@lamplight/schema';
import { useState } from 'react';
import { Dialog } from './Dialog.tsx';
import { say, t } from '../i18n.ts';
import { Calendar } from './Calendar.tsx';

interface Props {
  body: Block;
  size: Size;
  cols: number;
  minimal: boolean;
  onAction: (action: string) => void;
  filter: string;
  onFilter: (filter: string) => void;
  /** Opens a container in Tasks. */
  onShow: (key: string) => void;
}

function ActionButton({ action, onAction, className = '' }: { action: Action; onAction: Props['onAction']; className?: string }) {
  const [armed, setArmed] = useState(false);
  return (
    <button
      className={`b s ${className}${armed ? ' danger' : ''}`} onBlur={() => setArmed(false)}
      onClick={(e) => {
        if (action.confirm && !armed) {
          e.currentTarget.focus();
          return setArmed(true);
        }
        setArmed(false);
        onAction(action.id);
      }}
    >
      {armed ? t('action.sure') : say(action.label)}
    </button>
  );
}

const percent = (n: number) => `${Math.round(Math.max(0, Math.min(1, n)) * 100)}%`;

/** Draws one of the building blocks a widget consists of. */
export function Blocks({ body, size, cols, minimal, onAction, filter, onFilter, onShow }: Props) {
  const [details, setDetails] = useState<Row>();
  const sub = (text: Parameters<typeof say>[0]) => !minimal && text !== undefined && <div className="mu sub">{say(text)}</div>;

  switch (body.type) {
    case 'list': {
      const shown = size === 's' ? 0 : size === 'w' ? 3 : 7;
      const chosen = body.filters?.includes(filter) ? filter : '';
      const rows = chosen ? body.rows.filter((r) => r.group === chosen) : body.rows;
      const word = body.number !== undefined && typeof body.number !== 'string';
      return (
        <div className="wb">
          {body.number !== undefined && (
            <div className="num">
              <div className="figure">
                <span className={word || String(body.number).length > 6 ? 'mid' : 'big'}>{say(body.number)}</span>
                <span className="el unit">{say(body.unit)}</span>
              </div>
              {sub(body.sub)}
              {body.action && <ActionButton action={body.action} onAction={onAction} className="act" />}
            </div>
          )}
          {shown > 0 && (
            <div className="rows">
              {body.filters && size !== 'w' && (
                <div className="filters">
                  {['', ...body.filters].map((f) => (
                    <button key={f} className="tab" data-on={f === chosen ? '1' : '0'} aria-pressed={f === chosen} onClick={() => onFilter(f)}>{f || t('widget.everyone')}</button>
                  ))}
                </div>
              )}
              {body.note && <p className="note">{body.note}</p>}
              {rows.slice(0, shown).map((row, i) => (
                <div className="row" key={i}>
                  {row.dot && <i className="dot" style={{ background: row.dot }} />}
                  <div className="row-main">
                    <div className="row-line">
                      <span className="el strong">{row.href ? <a href={row.href} target="_blank" rel="noopener noreferrer">{say(row.title)}</a> : say(row.title)}</span>
                      <span className="mu nowrap">{say(row.value)}</span>
                    </div>
                    {row.detail !== undefined && !minimal && <div className="el mu sm">{say(row.detail)}</div>}
                    {row.progress !== undefined && <div className="bar"><i style={{ width: percent(row.progress) }} /></div>}
                  </div>
                  {row.details && <button className="b s" onClick={() => setDetails(row)}>{t('row.details')}</button>}
                  {row.action && !row.details && <ActionButton action={row.action} onAction={onAction} />}
                </div>
              ))}
              {details && (
                <Dialog title={say(details.title)} onClose={() => setDetails(undefined)}>
                  <p className="plot">{details.details!.text}</p>
                  {details.details!.facts.map((f, i) => <div key={i} className="row-line"><span className="mu">{say(f.label)}</span><span>{say(f.value)}</span></div>)}
                  {details.action && (
                    <div className="chips">
                      <button className="b p" onClick={() => { onAction(details.action!.id); setDetails(undefined); }}>{say(details.action.label)}</button>
                      {details.action.id.startsWith('approve.') && <button className="b" onClick={() => { onAction(details.action!.id.replace('approve.', 'decline.')); setDetails(undefined); }}>{t('action.decline')}</button>}
                    </div>
                  )}
                </Dialog>
              )}
              {body.dots && (
                <div className="dots">
                  {body.dots.map((d) => <button key={d.id} title={d.title} aria-label={d.title} style={{ background: d.color, opacity: d.opacity }} onClick={() => onShow(d.id)} />)}
                </div>
              )}
            </div>
          )}
        </div>
      );
    }
    case 'system':
      return (
        <div className="system">
          {size === 'l' && (
            <div className="bays">
              {body.bays.map((bay, i) => (
                <span key={i} className="bay" data-kind={bay.kind}>
                  {bay.fill !== undefined && <i style={{ height: percent(bay.fill) }} />}
                  <b>{bay.label}</b>
                  <span>{bay.fill !== undefined && percent(bay.fill)}<br />{bay.temperature !== undefined && `${bay.temperature}°`}</span>
                </span>
              ))}
            </div>
          )}
          <div className="gauges" data-two={size === 'w' ? '1' : '0'}>
            {body.gauges.map((g, i) => (
              <div key={i}>
                <div className="row-line baseline">
                  <span className="mu el">{say(g.label)}</span>
                  <span className="gauge">{g.value}<small>{g.unit}</small></span>
                </div>
                <div className="bar"><i style={{ width: percent(g.progress) }} /></div>
              </div>
            ))}
            {size === 'l' && !minimal && <div className="mu sm">{say(body.foot)}</div>}
          </div>
        </div>
      );
    case 'stacked': {
      const bars = body.points.slice(cols === 2 || size === 'w' ? -24 : -48);
      const max = Math.max(1, ...bars.map((p) => p.reduce((a, b) => a + b, 0)));
      return (
        <div className="chart">
          <div className="figure">
            <span className="big">{body.number}</span><span className="unit">{body.unit}</span>
            {!minimal && size !== 'w' && <span className="mu el">{say(body.sub)}</span>}
          </div>
          <div className="stack" aria-hidden="true">
            {bars.map((point, i) => (
              <div key={i}>
                {point.map((v, j) => <i key={j} style={{ height: `${(v / max) * 100}%`, background: body.series[j]!.color }} />)}
              </div>
            ))}
          </div>
          {size !== 'w' && (
            <div className="legend">
              {body.series.map((s) => (
                <span key={s.name}><i className="dot" style={{ background: s.color }} />{s.name} <b>{s.now}</b></span>
              ))}
            </div>
          )}
        </div>
      );
    }
    case 'spark':
      return (
        <div className="wb">
          <div className="num">
            <span className="big">{body.number}</span>
            {sub(body.sub)}
            {body.action && <ActionButton action={body.action} onAction={onAction} className="act" />}
          </div>
          {size !== 's' && (
            <div className="rows">
              <div className="spark" aria-hidden="true">
                {body.points.map((p, i) => <i key={i} style={{ height: percent(p) }} />)}
              </div>
              <div className="row-line mu sm"><span>{say(body.from)}</span><span>{t('chart.now')}</span></div>
            </div>
          )}
        </div>
      );
    case 'calendar':
      return <Calendar body={body} size={size} cols={cols} />;
    case 'covers': {
      const n = cols === 2 ? 3 : size === 'x' ? 6 : size === 'l' ? 4 : 5;
      return (
        <div className="covers" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
          {body.items.slice(0, n).map((c, i) => (
            <figure key={i} style={{ background: c.background }}>
              {c.image && <img src={c.image} alt="" loading="lazy" />}
              <figcaption>
                <span className="el">{c.href ? <a href={c.href} target="_blank" rel="noopener noreferrer">{c.title}</a> : c.title}</span>
                <span className="el">{say(c.sub)}</span>
              </figcaption>
            </figure>
          ))}
        </div>
      );
    }
  }
}
