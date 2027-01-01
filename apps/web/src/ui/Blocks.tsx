import type { Block, Row, Size, Text } from '@lamplight/schema';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { bytes } from '../format.ts';
import { say, t } from '../i18n.ts';
import { ActionButton, DetailsDialog } from './Actions.tsx';
import { Calendar } from './Calendar.tsx';
import { address } from '../target.ts';
import { ink } from '../ink.ts';
import { stack } from '../series.ts';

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
  /** Chooses between several forms of the same thing, drawn inside the block. */
  choice?: ReactNode;
  /** The container at a row's address, to be stopped and started from there. */
  container?: (address: string) => { running: boolean; ram: number; run: (action: string) => void } | undefined;
  /** Rows a person chose not to see. */
  without?: string[];
  onWithout?: (without: string[]) => void;
}

const percent = (n: number) => `${Math.round(Math.max(0, Math.min(1, n)) * 100)}%`;

/** Leads to the title's own page if there is one. */
function Cover({ href, children }: { href?: string; children: ReactNode }) {
  return href ? <a className="cover" href={href} target="_blank" rel="noopener noreferrer">{children}</a> : <span className="cover">{children}</span>;
}

/** Draws one of the building blocks a widget consists of. */
export function Blocks({ body, size, cols, minimal, onAction, filter, onFilter, onShow, choice, container, without: hidden, onWithout }: Props) {
  const [details, setDetails] = useState<Row>();
  const [option, setOption] = useState<string>();
  const [without, setWithout] = useState<string[]>([]);
  // With little text wanted, the first half of the sentence has to do.
  const short = (text: Text) => (minimal ? say(text).split(', ')[0] : say(text));
  const sub = (text: Text | undefined) => text !== undefined && text !== '' && <div className="mu sub">{short(text)}</div>;

  switch (body.type) {
    case 'options': {
      const current = body.options.find((o) => o.id === option) ?? body.options[0];
      if (!current) return null;
      const tabs = body.options.map((o) => (
        <button key={o.id} className="tab" data-on={o.id === current.id ? '1' : '0'} aria-pressed={o.id === current.id} onClick={() => setOption(o.id)}>{say(o.label)}</button>
      ));
      return <Blocks {...{ size, cols, minimal, onAction, filter, onFilter, onShow, container, onWithout }} without={hidden} body={current.body} choice={body.options.length > 1 && <div className="filters">{tabs}</div>} />;
    }
    case 'lines': {
      const max = Math.max(1, ...body.lines.flat()) * 1.1;
      const path = (line: number[]) => line.map((v, i) => `${i ? 'L' : 'M'}${((i / Math.max(1, line.length - 1)) * 300).toFixed(1)} ${(60 - (v / max) * 60).toFixed(1)}`).join('');
      return (
        <>
          <div className="kpis">
            {body.figures.slice(0, size === 's' ? 1 : undefined).map((f, i) => (
              <div key={i}>
                <div className="mid">{f.value}<small>{f.unit}</small></div>
                <div className={`sm line-${i < body.lines.length ? i : 'none'}`}>{say(f.label)}</div>
              </div>
            ))}
          </div>
          <svg className="lines" viewBox="0 0 300 60" preserveAspectRatio="none" aria-hidden="true">
            {body.lines[0] && body.lines[0].length > 1 && <path className="area" d={`${path(body.lines[0])}L300 60L0 60Z`} />}
            {body.lines.map((line, i) => line.length > 1 && <path key={i} className={`stroke line-${i}`} d={path(line)} vectorEffect="non-scaling-stroke" />)}
          </svg>
        </>
      );
    }
    case 'list': {
      // Where a person chose the rows, all of them are there, to scroll through.
      const all = !!body.choose && (size === 'l' || size === 'x');
      const shown = size === 's' ? 0 : size === 'w' ? 3 : all ? 500 : 7;
      const chosen = body.filters?.includes(filter) ? filter : '';
      const rows = body.rows.filter((r) => (!chosen || r.group === chosen) && (!r.late || size !== 'w') && !(body.choose && hidden?.includes(say(r.title))));
      const word = typeof body.number === 'object' && !('at' in body.number);
      const numbered = body.number !== undefined && (!body.brief || size === 's');
      return (
        <div className="wb">
          {numbered && (
            <div className="num">
              <div className="figure">
                <span className={word || say(body.number).length > 7 ? 'mid' : 'big'}>{say(body.number)}</span>
                <span className="el unit">{say(body.unit)}</span>
              </div>
              {sub(body.sub)}
              {body.action && <ActionButton action={body.action} onAction={onAction} className="b s act" />}
            </div>
          )}
          {shown > 0 && (
            <div className="rows">
              {choice}
              {body.filters && size !== 'w' && (
                <div className="filters">
                  {['', ...body.filters].map((f) => (
                    <button key={f} className="tab" data-on={f === chosen ? '1' : '0'} aria-pressed={f === chosen} onClick={() => onFilter(f)}>{f || t('widget.everyone')}</button>
                  ))}
                </div>
              )}
              {body.note && <p className="note">{body.note}</p>}
              <div className="scroll" data-all={all ? '1' : '0'}>{rows.slice(0, body.dots ? 2 : shown).map((row, i) => {
                const box = row.container ? container?.(row.container) : undefined;
                const detail = box ? (box.running ? t('row.ram', { ram: bytes(box.ram) }) : t('status.exited')) : row.detail;
                return (
                <div className="row" key={i}>
                  {row.dot && <i className="dot" style={{ background: row.dot }} />}
                  <div className="row-main">
                    <div className="row-line">
                      <span className="el strong">{row.href ? <a href={row.href} target="_blank" rel="noopener noreferrer">{say(row.title)}</a> : say(row.title)}</span>
                      <span className="mu nowrap">{box && !box.running ? '' : say(row.value)}</span>
                    </div>
                    {detail !== undefined && !minimal && <div className="el mu sm">{say(detail)}</div>}
                    {row.progress !== undefined && !(choice && size === 'w') && <div className="bar"><i style={{ width: percent(row.progress) }} /></div>}
                  </div>
                  {row.details && <button className="b s" onClick={() => setDetails(row)}>{t(row.details.actions ? 'row.review' : 'row.details')}</button>}
                  {box && <ActionButton action={box.running ? { id: 'stop', label: t('action.stop'), confirm: true, ask: row.ask } : { id: 'start', label: t('action.start') }} onAction={box.run} />}
                  {row.action && row.on !== undefined && <button className="switch" role="switch" aria-checked={row.on} aria-label={say(row.title)} onClick={() => onAction(row.action!.id)}><i /></button>}
                  {row.action && row.on === undefined && !row.details && !box && <ActionButton action={row.action} onAction={onAction} />}
                </div>
                );
              })}</div>
              {details && <DetailsDialog title={say(details.title)} details={details.details!} onAction={onAction} onClose={() => setDetails(undefined)} />}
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
          {(size === 'l' || size === 'x') && body.bays.length > 0 && (
            <a className="bays" href="#storage" aria-label={t('nav.storage')}>
              {body.bays.map((bay, i) => (
                <span key={i} className="bay" data-kind={bay.kind}>
                  {bay.fill !== undefined && <i style={{ height: percent(bay.fill) }} />}
                  <b>{bay.label}</b>
                  <span>{bay.fill !== undefined && percent(bay.fill)}<br />{bay.temperature !== undefined && `${bay.temperature}°`}</span>
                </span>
              ))}
            </a>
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
            {(size === 'l' || size === 'x') && !minimal && <div className="mu sm">{say(body.foot)}</div>}
          </div>
        </div>
      );
    case 'stacked': {
      // Settings decide which are in the widget at all; a click below only hides one for now.
      const { series, points } = stack(body.series, body.points, hidden ?? [], say);
      const off = series.map((s) => without.includes(say(s.name)));
      const bars = points.slice(cols === 2 || size === 'w' ? -24 : -48).map((p) => p.map((v, j) => (off[j] ? 0 : v)));
      // Below half a unit the bars stay low, so that silence does not look busy.
      const max = Math.max(0.5, ...bars.map((p) => p.reduce((a, b) => a + b, 0)));
      return (
        <div className="chart">
          <div className="figure">
            <span className="big">{body.number}</span><span className="unit">{body.unit}</span>
            {size !== 'w' && <span className="mu el">{short(body.sub)}</span>}
            {choice}
          </div>
          <div className="stack" aria-hidden="true">
            {bars.map((point, i) => (
              <div key={i}>
                {point.map((v, j) => v > 0 && <i key={j} style={{ height: `${(v / max) * 100}%`, background: series[j]!.color }} />)}
              </div>
            ))}
          </div>
          {size !== 'w' && (
            <div className="picks" data-nodrag="1">
              {series.map((s, i) => {
                const name = say(s.name);
                return (
                  <button key={name} className="tab" data-on={off[i] ? '0' : '1'} aria-pressed={!off[i]} onClick={() => setWithout(off[i] ? without.filter((n) => n !== name) : [...without, name])}>
                    <i className="dot" style={{ background: s.color }} />{name} <b>{s.now}</b>
                  </button>
                );
              })}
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
            {body.action && <ActionButton action={body.action} onAction={onAction} className="b s act" />}
          </div>
          {size !== 's' && (
            <div className="rows">
              {choice}
              <div className="spark" aria-hidden="true">
                {body.points.map((p, i) => <i key={i} style={{ height: percent(p) }} />)}
              </div>
              <div className="row-line mu sm"><span>{say(body.from)}</span><span>{t('chart.now')}</span></div>
            </div>
          )}
        </div>
      );
    case 'calendar':
      return <Calendar body={body} size={size} cols={cols} without={hidden} onWithout={onWithout} />;
    case 'covers': {
      const n = cols === 2 ? 3 : size === 'x' ? 6 : 3;
      return (
        <div className="covers" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
          {body.items.slice(0, n).map((c, i) => (
            <Cover key={i} href={c.href && address(c.href, location.hostname)}>
              <span className="poster" style={{ background: c.background, color: ink(c.background) }}>
                {c.image && <img src={c.image} alt="" loading="lazy" />}
                <b data-over={c.image ? '1' : '0'}>{c.title}</b>
              </span>
              <span className="mu sm el">{say(c.sub)}</span>
            </Cover>
          ))}
        </div>
      );
    }
  }
}
