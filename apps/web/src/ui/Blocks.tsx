import type { Action, Block, Size } from '@lamplight/schema';
import { say, t } from '../i18n.ts';

interface Props {
  body: Block;
  size: Size;
  cols: number;
  minimal: boolean;
  onAction: (action: string) => void;
}

function ActionButton({ action, onAction, className = '' }: { action: Action; onAction: Props['onAction']; className?: string }) {
  return <button className={`b s ${className}`} onClick={() => onAction(action.id)}>{say(action.label)}</button>;
}

const percent = (n: number) => `${Math.round(Math.max(0, Math.min(1, n)) * 100)}%`;

/** Draws one of the building blocks a widget consists of. */
export function Blocks({ body, size, cols, minimal, onAction }: Props) {
  const sub = (text: Parameters<typeof say>[0]) => !minimal && text !== undefined && <div className="mu sub">{say(text)}</div>;

  switch (body.type) {
    case 'list': {
      const shown = size === 's' ? 0 : size === 'w' ? 3 : 7;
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
              {body.rows.slice(0, shown).map((row, i) => (
                <div className="row" key={i}>
                  {row.dot && <i className="dot" style={{ background: row.dot }} />}
                  <div className="row-main">
                    <div className="row-line">
                      <span className="el strong">{say(row.title)}</span>
                      <span className="mu nowrap">{say(row.value)}</span>
                    </div>
                    {row.detail !== undefined && !minimal && <div className="el mu sm">{say(row.detail)}</div>}
                    {row.progress !== undefined && <div className="bar"><i style={{ width: percent(row.progress) }} /></div>}
                  </div>
                  {row.action && <ActionButton action={row.action} onAction={onAction} />}
                </div>
              ))}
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
    case 'covers': {
      const n = cols === 2 ? 3 : size === 'x' ? 6 : size === 'l' ? 4 : 5;
      return (
        <div className="covers" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
          {body.items.slice(0, n).map((c) => (
            <figure key={c.title} style={{ background: c.background }}>
              <figcaption><span className="el">{c.title}</span><span className="el">{say(c.sub)}</span></figcaption>
            </figure>
          ))}
        </div>
      );
    }
  }
}
