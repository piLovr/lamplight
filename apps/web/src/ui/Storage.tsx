import type { Storage as Data, SystemInfo } from '@lamplight/schema';
import { useState } from 'react';
import { api } from '../api.ts';
import { driveEvents, driveNames, habit } from '../drives.ts';
import type { DriveEvent } from '../drives.ts';
import { rate } from '../format.ts';
import { driveSize, PLANS } from '../raid.ts';
import { t, locale } from '../i18n.ts';
import { usePoll } from '../usePoll.ts';
import { Choices, Meter } from './Choices.tsx';

const time = (at: number, days: boolean) =>
  new Date(at * 1000).toLocaleString(locale(), { ...(days ? { weekday: 'short' } : {}), hour: '2-digit', minute: '2-digit' });
const size = (n: number) => (n >= 1e12 ? `${(n / 1e12).toLocaleString(locale(), { maximumFractionDigits: 1 })} TB` : `${(n / 1e9).toFixed(0)} GB`);
const minutes = (e: DriveEvent) => (e.to > e.from ? `${Math.max(1, Math.round((e.to - e.from) / 60))} min` : '–');
/** Activity arrives once a minute, so this recent counts as now. */
const NOW = 180;

/** What one more drive would give, for the largest array of spinning drives. */
function Another({ volumes }: { volumes: Data['volumes'] }) {
  const array = volumes.filter((v) => v.raid && v.disks.some((d) => d.rotational)).sort((a, b) => b.total - a.total)[0];
  const [plan, setPlan] = useState(1);
  const one = array && driveSize(array.total, array.raid!.level, array.raid!.total);
  if (!one) return null;
  const { drives, data } = PLANS[plan]!;
  return (
    <section className="pn another">
      <h2 className="h2">{t('storage.another')}</h2>
      <div className="chips">
        {PLANS.map((p, i) => (
          <button key={i} className="chip" data-on={plan === i ? '1' : '0'} aria-pressed={plan === i} onClick={() => setPlan(i)}>
            {t('storage.plan', { drives: p.drives, level: p.level })}
          </button>
        ))}
      </div>
      <div className="figures">
        <div><div className="big">{size(data * one)}</div><div className="mu">{t('storage.canUse')}</div></div>
        <div><div className="big">{size((drives - data) * one)}</div><div className="mu">{t('storage.protection')}</div></div>
      </div>
      <div className="fill"><i style={{ width: `${(data / drives) * 100}%` }} /></div>
      <p className="mu">{t('storage.gain', { times: (data * one / array!.total).toLocaleString(locale(), { maximumFractionDigits: 1 }) })} {t(drives - data === 1 ? 'storage.mayFail' : 'storage.mayFailTwo')} {t('storage.assumes', { size: size(one) })}</p>
    </section>
  );
}

/** Every wake-up and stretch of activity, newest first. */
function History({ events, names, kinds, days, who, onWho }: { events: DriveEvent[]; names: Map<string, string>; kinds: Map<string, boolean>; days: boolean; who: string; onWho: (who: string) => void }) {
  const [what, setWhat] = useState<'wakes' | 'all'>('wakes');
  const [drive, setDrive] = useState('');
  const [all, setAll] = useState(false);
  const ofKind = events.filter((e) => what === 'all' || e.woke);
  const people = [...new Set(ofKind.map((e) => e.who))].sort();
  const fits = (e: DriveEvent) => !drive || (drive === 'HDD' || drive === 'SSD' ? e.disks.some((d) => kinds.get(d) === (drive === 'HDD')) : e.disks.includes(drive));
  const rows = ofKind.filter((e) => fits(e) && (!who || e.who === who)).sort((a, b) => b.from - a.from);
  const drives = ['', ...([...kinds.values()].includes(true) ? ['HDD'] : []), ...([...kinds.values()].includes(false) ? ['SSD'] : []), ...names.keys()];
  return (
    <section className="pn history">
      <div className="toolbar">
        <h2 className="h2">{t('storage.history')}</h2>
        <div className="choices-row">
          <Choices label={t('storage.what')} list={['wakes', 'all'] as const} chosen={what} text={(x) => t(x === 'wakes' ? 'storage.wakeUps' : 'storage.allActivity')} onPick={setWhat} />
          {/* SSDs never sleep, so there is nothing but activity to list. */}
          <Choices
            label={t('storage.drive')} list={drives} chosen={drive}
            text={(x) => (x === '' ? t('storage.all') : x === 'HDD' || x === 'SSD' ? `${x}s` : names.get(x)!)} onPick={(x) => { setDrive(x); if (x && (x === 'SSD' || kinds.get(x) === false)) setWhat('all'); }}
          />
        </div>
      </div>
      <Choices label={t('storage.who')} list={['', ...people]} chosen={who} text={(x) => x || t('storage.all')} onPick={onWho} />
      {!rows.length && <p className="mu">{t('storage.noWakes')}</p>}
      {rows.length > 0 && (
        <div className="scroll">
          <table>
            <thead><tr><th>{t('storage.time')}</th><th>{t('storage.who')}</th><th>{t('storage.what')}</th><th>{t('storage.path')}</th><th>{t('storage.drives')}</th><th>{t('storage.for')}</th></tr></thead>
            <tbody>
              {rows.slice(0, all ? 500 : 12).map((e) => (
                <tr key={e.id}>
                  <td>{time(e.from, days)}</td><td><strong>{e.who}</strong></td><td>{e.woke ? (e.kind ? t(`access.${e.kind}`) : t('storage.wokeIt')) : t('storage.wasBusy')}</td>
                  <td className="mu">{e.path || '–'}</td><td>{e.disks.map((d) => names.get(d)).join(', ')}</td><td>{minutes(e)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows.length > 12 && <button className="b s" onClick={() => setAll(!all)}>{t(all ? 'tasks.fewer' : 'storage.showAll', { count: rows.length })}</button>}
    </section>
  );
}

export function Storage({ system }: { system?: SystemInfo }) {
  const [range, setRange] = useState<'24h' | '7d'>('24h');
  const [picked, setPicked] = useState<string>();
  const [who, setWho] = useState('');
  const { data, failed } = usePoll(() => api.storage(range), range, 10_000);

  if (!data) return <p className="mu">{failed ? t('error.failed') : t('service.loading')}</p>;

  const span = data.to - data.from;
  const days = range === '7d';
  const place = (from: number, to: number) => ({ left: `${((from - data.from) / span) * 100}%`, width: `${((to - from) / span) * 100}%` });
  const names = driveNames(data.volumes, data.disks);
  const kinds = new Map(data.volumes.flatMap((v) => v.disks.map((d) => [d.name, d.rotational] as const)));
  const raidName = (v: Data['volumes'][number]) => (v.raid ? v.raid.level.toUpperCase().replace('RAID', 'RAID ') : '');
  // One line per volume; drives that belong to none get their own.
  const lines = [
    ...data.volumes.map((v) => ({
      name: v.name, hdd: v.disks.some((d) => d.rotational),
      note: [t(v.disks.some((d) => d.rotational) ? 'storage.hdds' : 'storage.ssds', { count: v.disks.length }), raidName(v)].filter(Boolean).join(', '),
      events: driveEvents(data.disks.filter((d) => v.disks.some((x) => x.name === d.name))),
    })),
    ...data.disks.filter((d) => !kinds.has(d.name)).map((d) => ({ name: d.name, hdd: d.wakes.length > 0, note: '', events: driveEvents([d]) })),
  ];
  const events = lines.flatMap((l) => l.events);
  const last = (list: DriveEvent[]) => Math.max(0, ...list.map((e) => e.to));
  const lately = (at: number) => (!at ? t('storage.noAccess') : at > data.to - NOW ? t('storage.activeNow') : t('storage.activeAt', { time: time(at, days) }));

  const top = data.wakers[0];
  const chosen = events.find((e) => e.id === picked) ?? events.filter((e) => e.woke && e.who === top?.who).at(-1) ?? events.at(-1);
  // Something that opens the same folder again and again is better off on a drive that never sleeps.
  const routine = top && habit(events, top.who);
  const ssd = data.volumes.some((v) => v.disks.every((d) => !d.rotational));
  const hours = routine && Math.round(routine.every / 3600);
  const fastest = data.now[0]?.rate ?? 1;

  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="h1">{top ? t(days ? 'storage.headlineWeek' : 'storage.headline', { name: top.who, count: top.count }) : t('storage.quiet')}</h1>
          {routine && (
            <p className="mu lead">
              {hours ? t('storage.habit', { path: routine.path, hours }) : t('storage.habitOften', { path: routine.path, minutes: Math.max(1, Math.round(routine.every / 60)) })}
              {ssd && ` ${t('storage.advice')}`}
            </p>
          )}
          {data.gaps.length > 0 && <p className="mu lead">{t('storage.gaps', { count: data.gaps.length })}</p>}
        </div>
        <Choices label={t('uptime.range')} list={['24h', '7d'] as const} chosen={range} text={(r) => t(`range.${r}`)} onPick={setRange} />
      </div>

      <section className="pn timeline">
        {lines.length === 0 && <p className="mu">{t('storage.noDrives')}</p>}
        {lines.map((line) => (
          <div key={line.name} className="lane">
            <div>
              <strong>{line.name}</strong>
              <div className="mu">{line.note}</div>
              <div className={line.hdd && last(line.events) > data.to - NOW ? 'warm' : 'mu'}>{lately(last(line.events))}</div>
            </div>
            <div className="track" data-kind={line.hdd ? 'hdd' : 'ssd'}>
              {data.gaps.map((g) => <i key={g.from} className="gap" style={place(g.from, g.to)} title={t('storage.noData')} />)}
              {line.events.map((e) => (
                <button
                  key={e.id} className="busy" style={place(e.from, e.to)} data-tone={!line.hdd ? 'ssd' : e.woke && e.who === top?.who ? 'top' : 'some'}
                  data-dim={who && who !== e.who ? '1' : undefined} aria-pressed={chosen?.id === e.id} onClick={() => setPicked(e.id)}
                  title={`${time(e.from, days)} ${e.who}, ${minutes(e)}`} aria-label={`${e.woke ? t('storage.wakeAt', { name: e.who, time: time(e.from, days) }) : `${e.who}, ${time(e.from, days)}`}`}
                />
              ))}
            </div>
          </div>
        ))}
        <div className="lane mu sm">
          <span>{t('storage.legend')}</span>
          <div className="row-line">{[0, 1, 2, 3, 4, 5].map((n) => <span key={n} data-late={n % 2 ? '1' : undefined}>{time(data.from + (n / 6) * span, days)}</span>)}<span>{t('chart.now')}</span></div>
        </div>
        {chosen && (
          <div className="wake">
            <div><strong>{chosen.who}</strong><div>{chosen.woke ? (chosen.kind ? t(`access.${chosen.kind}`) : t('storage.unknownCause')) : t('storage.wasBusy')}</div></div>
            <div><div className="mu sm">{t(chosen.woke ? 'storage.wokeAt' : 'storage.startedAt')}</div>{time(chosen.from, days)}</div>
            <div><div className="mu sm">{t('storage.for')}</div>{minutes(chosen)}</div>
            {chosen.idle !== undefined && <div><div className="mu sm">{t('storage.rested')}</div>{Math.round(chosen.idle / 60)} min</div>}
            <div><div className="mu sm">{t('storage.drives')}</div>{chosen.disks.map((d) => names.get(d)).join(', ')}</div>
            <div className="path"><div className="mu sm">{t('storage.path')}</div>{chosen.path ?? '–'}</div>
          </div>
        )}
      </section>

      <div className="beside">
        <section className="pn pools">
          {data.volumes.length === 0 && <p className="mu">{t('storage.noVolumes')}</p>}
          {data.volumes.map((v) => {
            const one = v.raid ? driveSize(v.total, v.raid.level, v.raid.total) : v.disks.length === 1 ? v.total : undefined;
            const full = v.used / v.total;
            return (
              <div key={v.name} className="pool" style={{ flexGrow: v.disks.length }}>
                <h2 className="h2">{v.name}</h2>
                <p className="mu sm">
                  {[raidName(v), t('storage.usable', { size: size(v.total) }), ...(v.raid ? [t(v.raid.active < v.raid.total ? 'storage.degraded' : 'storage.healthy')] : [])].filter(Boolean).join(', ')}
                </p>
                <div className="bays">
                  {v.disks.map((d) => {
                    const heat = d.rotational ? undefined : system?.ssds?.[d.name];
                    return (
                      <div key={d.name} className="bay" data-kind={d.rotational ? 'hdd' : 'ssd'} data-full={full >= 0.9 ? '1' : '0'} title={d.name}>
                        <i style={{ height: `${full * 100}%` }} />
                        <span><strong>{names.get(d.name)}</strong>{one && <span>{size(one)}</span>}</span>
                        <span><span>{Math.round(full * 100)}%{heat ? ` ${Math.round(heat)}°` : ''}</span><span>{lately(last(events.filter((e) => e.disks.includes(d.name))))}</span></span>
                      </div>
                    );
                  })}
                </div>
                <p className="mu sm">{t('storage.used', { percent: Math.round(full * 100), used: size(v.used) })}</p>
              </div>
            );
          })}
        </section>
        <Another volumes={data.volumes} />
      </div>

      <div className="cards">
        <section className="pn">
          <h2 className="h2">{t('storage.whoWakes')}</h2>
          {!data.wakers.length && <p className="mu">{t('storage.noWakes')}</p>}
          {data.wakers.map((w, i) => (
            <Meter key={w.who} name={w.who} value={t(days ? 'storage.timesWeek' : 'storage.times', { count: w.count })} share={w.count / top!.count} level={i ? 'some' : 'top'} />
          ))}
        </section>
        <section className="pn">
          <h2 className="h2">{t('storage.using')}</h2>
          {!data.now.length && <p className="mu">{t('storage.nobody')}</p>}
          {data.now.map((c) => <Meter key={c.name} name={c.name} value={rate(c.rate)} share={Math.sqrt(c.rate / fastest)} />)}
        </section>
      </div>

      <History events={events} names={names} kinds={kinds} days={days} who={who} onWho={setWho} />
    </>
  );
}
