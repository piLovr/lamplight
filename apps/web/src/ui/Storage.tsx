import type { Storage as Data } from '@lamplight/schema';
import { useState } from 'react';
import { api } from '../api.ts';
import { rate } from '../format.ts';
import { t } from '../i18n.ts';
import { usePoll } from '../usePoll.ts';

const time = (at: number, days: boolean) =>
  new Date(at * 1000).toLocaleString('en-GB', { ...(days ? { weekday: 'short' } : {}), hour: '2-digit', minute: '2-digit' });
const size = (n: number) => (n >= 1e12 ? `${(n / 1e12).toFixed(1)} TB` : `${(n / 1e9).toFixed(0)} GB`);

type Disk = Data['disks'][number];

export function Storage() {
  const [range, setRange] = useState<'24h' | '7d'>('24h');
  const [only, setOnly] = useState<string>();
  const [picked, setPicked] = useState<{ disk: string; at: number }>();
  const { data, failed } = usePoll(() => api.storage(range), range, 10_000);

  if (!data) return <p className="mu">{failed ? t('error.failed') : t('service.loading')}</p>;

  const span = data.to - data.from;
  const place = (from: number, to: number) => ({ left: `${((from - data.from) / span) * 100}%`, width: `${Math.max(((to - from) / span) * 100, 0.3)}%` });
  // One line per volume; drives that belong to none get their own.
  const known = new Set(data.volumes.flatMap((v) => v.disks.map((d) => d.name)));
  const lines: { name: string; disks: Disk[]; note: string }[] = [
    ...data.volumes.map((v) => ({
      name: v.name, disks: data.disks.filter((d) => v.disks.some((x) => x.name === d.name)),
      note: t(v.disks.some((d) => d.rotational) ? 'storage.hdds' : 'storage.ssds', { count: v.disks.length }),
    })),
    ...data.disks.filter((d) => !known.has(d.name)).map((d) => ({ name: d.name, disks: [d], note: '' })),
  ].filter((l) => !only || l.name === only);

  const wakes = data.disks.flatMap((d) => d.wakes.map((w) => ({ ...w, disk: d.name })));
  const chosen = wakes.find((w) => w.at === picked?.at && w.disk === picked.disk) ?? [...wakes].sort((a, b) => b.at - a.at)[0];
  const top = data.wakers[0];
  const most = top?.count ?? 1;
  const fastest = data.now[0]?.rate ?? 1;

  return (
    <>
      <div>
        <h1 className="h1">{top ? t(range === '24h' ? 'storage.headline' : 'storage.headlineWeek', { name: top.who, count: top.count }) : t('storage.quiet')}</h1>
        {data.gaps.length > 0 && <p className="mu lead">{t('storage.gaps', { count: data.gaps.length })}</p>}
      </div>
      <div className="toolbar">
        <div className="chips" role="group" aria-label={t('storage.filter')}>
          <button className="chip" data-on={only ? '0' : '1'} aria-pressed={!only} onClick={() => setOnly(undefined)}>{t('storage.all')}</button>
          {data.volumes.map((v) => (
            <button key={v.name} className="chip" data-on={only === v.name ? '1' : '0'} aria-pressed={only === v.name} onClick={() => setOnly(v.name)}>{v.name}</button>
          ))}
        </div>
        <div className="chips" role="group" aria-label={t('uptime.range')}>
          {(['24h', '7d'] as const).map((r) => (
            <button key={r} className="chip" data-on={range === r ? '1' : '0'} aria-pressed={range === r} onClick={() => setRange(r)}>{t(`range.${r}`)}</button>
          ))}
        </div>
      </div>

      <section className="pn timeline">
        {lines.length === 0 && <p className="mu">{t('storage.noDrives')}</p>}
        {lines.map((line) => (
          <div key={line.name} className="lane">
            <div>
              <strong>{line.name}</strong>
              <div className="mu sm">{line.note}</div>
            </div>
            <div className="track">
              {data.gaps.map((g) => <i key={g.from} className="gap" style={place(g.from, g.to)} title={t('storage.noData')} />)}
              {line.disks.flatMap((d) => d.busy.map((b) => (
                <i key={`${d.name}-${b.from}`} className="busy" style={place(b.from, b.to)} title={`${b.who}, ${time(b.from, range === '7d')}–${time(b.to, false)}`} />
              )))}
              {line.disks.flatMap((d) => d.wakes.map((w) => (
                <button
                  key={`${d.name}-${w.at}`} className="woke" style={{ left: place(w.at, w.at).left }} aria-pressed={chosen?.at === w.at && chosen.disk === d.name}
                  aria-label={t('storage.wakeAt', { name: w.who, time: time(w.at, range === '7d') })} onClick={() => setPicked({ disk: d.name, at: w.at })}
                />
              )))}
            </div>
          </div>
        ))}
        <div className="lane mu sm">
          <span>{t('storage.legend')}</span>
          <div className="row-line">{[0, 0.25, 0.5, 0.75].map((f) => <span key={f}>{time(data.from + f * span, range === '7d')}</span>)}<span>{t('chart.now')}</span></div>
        </div>
        {chosen && (
          <div className="wake">
            <div><strong>{chosen.who}</strong><div className="mu sm">{chosen.causes[0] ? t(`access.${chosen.causes[0].kind}`) : t('storage.unknownCause')}</div></div>
            <div><div className="mu sm">{t('storage.wokeAt')}</div>{time(chosen.at, range === '7d')}</div>
            <div><div className="mu sm">{t('storage.rested')}</div>{Math.round(chosen.idle / 60)} min</div>
            <div><div className="mu sm">{t('storage.drive')}</div>{chosen.disk}</div>
            <div className="path"><div className="mu sm">{t('storage.path')}</div>{chosen.causes[0]?.path ?? '–'}</div>
          </div>
        )}
      </section>

      {data.volumes.length === 0 ? (
        <section className="pn"><p className="mu">{t('storage.noVolumes')}</p></section>
      ) : (
        <div className="cards">
          {data.volumes.map((v) => (
            <section key={v.name} className="pn">
              <h2 className="h2">{v.name}</h2>
              <p className="mu sm">
                {v.raid ? `${v.raid.level.toUpperCase().replace('RAID', 'RAID ')}, ` : ''}{t('storage.usable', { size: size(v.total) })}
                {v.raid ? `, ${t(v.raid.active < v.raid.total ? 'storage.degraded' : 'storage.healthy')}` : ''}
              </p>
              <div className="fill" data-full={v.used / v.total >= 0.9 ? '1' : '0'}><i style={{ width: `${(v.used / v.total) * 100}%` }} /></div>
              <p>{t('storage.used', { percent: Math.round((v.used / v.total) * 100), used: size(v.used) })}</p>
              <p className="mu sm">{v.disks.map((d) => d.name).join(', ')}</p>
            </section>
          ))}
        </div>
      )}

      <div className="cards">
        <section className="pn">
          <h2 className="h2">{t('storage.whoWakes')}</h2>
          {!data.wakers.length && <p className="mu">{t('storage.noWakes')}</p>}
          {data.wakers.map((w) => (
            <div key={w.who} className="meter">
              <div className="row-line"><span className="el">{w.who}</span><span className="mu">{t('storage.times', { count: w.count })}</span></div>
              <div className="bar"><i style={{ width: `${(w.count / most) * 100}%` }} /></div>
            </div>
          ))}
        </section>
        <section className="pn">
          <h2 className="h2">{t('storage.using')}</h2>
          {!data.now.length && <p className="mu">{t('storage.nobody')}</p>}
          {data.now.map((c) => (
            <div key={c.name} className="meter">
              <div className="row-line"><span className="el">{c.name}</span><span className="mu">{rate(c.rate)}</span></div>
              <div className="bar"><i style={{ width: `${(c.rate / fastest) * 100}%` }} /></div>
            </div>
          ))}
        </section>
      </div>
    </>
  );
}
