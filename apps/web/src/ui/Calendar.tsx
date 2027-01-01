import type { Block, CalendarEvent, Size } from '@lamplight/schema';
import { byDay, dayKey, monthGrid } from '../calendar.ts';
import { t, locale } from '../i18n.ts';

interface Props {
  body: Extract<Block, { type: 'calendar' }>;
  size: Size;
  cols: number;
  /** Calendars that are hidden. */
  without?: string[];
}

const clock = (at: string) => (at.length > 10 ? new Date(at).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }) : '');
const label = (day: Date) => day.toLocaleDateString(locale(), { weekday: 'short', day: 'numeric' });
const Dot = ({ e }: { e: CalendarEvent }) => <i className="dot" style={{ background: e.color ?? '#8ac1ff' }} />;

export function Calendar({ body: { mode, events: all }, size, cols, without }: Props) {
  const body = { mode, events: without?.length ? all.filter((e) => !e.source || !without.includes(e.source)) : all };
  const today = new Date();
  const days = byDay(body.events);
  const add = (n: number) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + n);

  if (body.mode === 'month') {
    return (
      <div className="cal-month">
        {monthGrid(today).slice(0, 7).map((day) => <small key={day.getDay()} className="mu">{day.toLocaleDateString(locale(), { weekday: 'short' }).slice(0, 2)}</small>)}
        {monthGrid(today).map((day) => {
          const events = days.get(dayKey(day)) ?? [];
          return (
            <div key={dayKey(day)} data-today={dayKey(day) === dayKey(today) ? '1' : '0'} data-past={day < add(0) ? '1' : '0'} title={events.map((e) => e.title).join(', ')}>
              <b>{day.getDate()}</b>
              <span>{events.slice(0, 4).map((e, i) => <i key={i} className="pill" style={{ background: e.color ?? '#8ac1ff' }} />)}</span>
            </div>
          );
        })}
      </div>
    );
  }
  if (body.mode === 'agenda') {
    const from = dayKey(today);
    const next = body.events.filter((e) => dayKey(new Date(e.at.length > 10 ? e.at : `${e.at}T00:00`)) >= from).sort((a, b) => a.at.localeCompare(b.at));
    return (
      <div className="rows">
        {next.slice(0, size === 'w' ? 5 : 10).map((e, i) => (
          <div className="row" key={i}>
            <Dot e={e} />
            <div className="row-line grow"><span className="el strong">{e.title}</span><span className="mu nowrap">{label(new Date(e.at.length > 10 ? e.at : `${e.at}T00:00`))} {clock(e.at)}</span></div>
          </div>
        ))}
        {!next.length && <p className="mu">{t('calendar.nothing')}</p>}
      </div>
    );
  }
  const count = cols === 2 ? 3 : size === 'x' ? 7 : 4;
  return (
    <div className="week" style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}>
      {Array.from({ length: count }, (_, i) => add(i)).map((day, i) => (
        <div key={i} data-today={i === 0 ? '1' : '0'}>
          <b>{i === 0 ? t('calendar.today') : label(day)}</b>
          {(days.get(dayKey(day)) ?? []).map((e, j) => (
            <span key={j} style={{ background: e.color ?? '#8ac1ff' }} title={e.title}>{clock(e.at) && <small>{clock(e.at)}</small>}{e.title}</span>
          ))}
        </div>
      ))}
    </div>
  );
}
