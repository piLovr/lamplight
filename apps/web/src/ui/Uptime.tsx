import type { Machine, MonitorKind, MonitorState, Tasks, Uptime as Data } from '@lamplight/schema';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { api } from '../api.ts';
import { places } from '../found.ts';
import { t, locale } from '../i18n.ts';
import { usePoll } from '../usePoll.ts';

const VIEWS = ['blocks', 'response', 'timeline', 'calendar', 'tiles'] as const;
type View = (typeof VIEWS)[number];
const RANGES = ['24h', '30d', '90d'] as const;

const share = (n?: number) => (n === undefined ? '–' : `${n.toFixed(2)}%`);
const millis = (n?: number) => (n === undefined ? '–' : `${n} ms`);
const level = (up: number | null) => (up === null ? 'none' : up === 1 ? 'ok' : up > 0.9 ? 'some' : 'down');
const when = (at: number) => new Date(at * 1000).toLocaleString(locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const duration = (seconds: number) => (seconds < 3600 ? `${Math.max(1, Math.round(seconds / 60))} min` : `${Math.floor(seconds / 3600)} h ${Math.round((seconds % 3600) / 60)} min`);

/** Response time as a line, bad stretches as upright marks. */
function Curve({ buckets }: { buckets: MonitorState['buckets'] }) {
  const peak = Math.max(1, ...buckets.map((b) => b.ms ?? 0));
  const n = buckets.length;
  return (
    <svg className="curve" viewBox={`0 0 ${n} 30`} preserveAspectRatio="none" aria-hidden="true">
      <polyline
        fill="none" stroke="var(--ice)" strokeWidth="1.3" vectorEffect="non-scaling-stroke"
        points={buckets.flatMap((b, i) => (b.ms === null ? [] : `${i + 0.5},${28 - (b.ms / peak) * 25}`)).join(' ')}
      />
      {buckets.map((b, i) => (b.up !== null && b.up < 1 ? <rect key={i} x={i + 0.2} width="0.6" height="30" data-level={level(b.up)} /> : null))}
    </svg>
  );
}

function Picture({ m, view }: { m: MonitorState; view: View }) {
  if (view === 'response') return <Curve buckets={m.buckets} />;
  return (
    <span className={view === 'timeline' ? 'line' : 'blocks'} aria-hidden="true">
      {m.buckets.map((b, i) => <i key={i} data-level={level(b.up)} />)}
    </span>
  );
}

export function Uptime({ containers: local, machines }: { containers: Tasks['containers']; machines: Machine[] }) {
  const all = places(local, machines);
  const containers = all.flatMap((p) => p.containers.map((c) => (p.name ? { ...c, title: `${c.title} (${p.name})` } : c)));
  const [view, setView] = useState<View>('blocks');
  const [range, setRange] = useState<(typeof RANGES)[number]>('30d');
  const [selected, setSelected] = useState<string>();
  const [kind, setKind] = useState<MonitorKind>('http');
  const [message, setMessage] = useState('');
  const [armed, setArmed] = useState(false);
  const { data, failed, reload } = usePoll<Data>(() => api.uptime(range), range, 30_000);

  if (!data) return <p className="mu">{failed ? t('error.failed') : t('service.loading')}</p>;

  const down = data.monitors.filter((m) => m.up === false).length;
  const known = data.monitors.filter((m) => m.percent !== undefined);
  const average = known.length ? known.reduce((a, m) => a + m.percent!, 0) / known.length : undefined;
  const current = data.monitors.find((m) => m.id === selected) ?? data.monitors[0];
  const lastOutage = data.outages.filter((o) => o.monitor === current?.id).sort((a, b) => b.from - a.from)[0];

  // Running containers that nothing watches yet need no typing at all.
  const unchecked = (list: Tasks['containers']) => list
    .filter((c) => c.state === 'running' && !data.monitors.some((m) => m.kind === 'container' && m.target === c.key))
    .sort((a, b) => Number(!!b.known) - Number(!!a.known) || a.title.localeCompare(b.title));
  const offers = all.map((p) => ({ name: p.name, list: unchecked(containers.filter((c) => p.containers.some((x) => x.key === c.key))) })).filter((o) => o.list.length);
  const watch = async (list: Tasks['containers']) => {
    setMessage('');
    try {
      for (const c of list) await api.addMonitor({ kind: 'container', target: c.key, name: c.title, group: 'services' });
    } catch {
      setMessage(t('uptime.refused'));
    }
    reload();
  };

  const add = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const f = Object.fromEntries(new FormData(form)) as Record<string, string>;
    const container = containers.find((c) => c.key === f.target);
    setMessage('');
    try {
      await api.addMonitor({ kind, target: f.target!, name: f.name || container?.title || '', group: f.group as 'services' | 'sites' });
      form.reset();
      reload();
    } catch {
      setMessage(t('uptime.refused'));
    }
  };

  const pick = (m: MonitorState) => ({ onClick: () => { setSelected(m.id); setArmed(false); }, 'aria-pressed': m.id === current?.id });
  const nowText = (m: MonitorState) => (m.up === false ? t('uptime.down') : m.up === undefined ? '–' : m.ms === undefined ? t('uptime.up') : millis(m.ms));

  return (
    <>
      <div>
        <h1 className="h1">{!data.monitors.length ? t('uptime.nothing') : down ? t('uptime.headlineDown', { down, total: data.monitors.length }) : t('uptime.allUp', { total: data.monitors.length })}</h1>
        {data.monitors.length > 0 && <p className="mu lead">{t('uptime.summary', { percent: share(average) })}</p>}
      </div>
      <div className="toolbar">
        <div className="chips" role="group" aria-label={t('uptime.view')}>
          {VIEWS.map((v) => <button key={v} className="chip" data-on={view === v ? '1' : '0'} aria-pressed={view === v} onClick={() => setView(v)}>{t(`uptime.${v}`)}</button>)}
        </div>
        <div className="chips" role="group" aria-label={t('uptime.range')}>
          {RANGES.map((r) => <button key={r} className="chip" data-on={range === r ? '1' : '0'} aria-pressed={range === r} onClick={() => setRange(r)}>{t(`range.${r}`)}</button>)}
        </div>
      </div>
      <div className="split">
        <div className="column">
          {(['services', 'sites'] as const).map((group) => {
            const list = data.monitors.filter((m) => m.group === group);
            if (!list.length) return null;
            return (
              <section key={group} className="pn">
                <h2 className="h2">{t(`uptime.${group}`)}</h2>
                <div className={`monitors as-${view}`}>
                  {list.map((m) =>
                    view === 'tiles' ? (
                      <button key={m.id} className="tile-m" {...pick(m)}>
                        <span><i className="dot" data-level={m.up === false ? 'down' : m.up ? 'ok' : 'none'} /> {m.name}</span>
                        <strong>{nowText(m)}</strong>
                        <Curve buckets={m.buckets} />
                      </button>
                    ) : view === 'calendar' ? (
                      <button key={m.id} className="month" {...pick(m)}>
                        <span className="row-line"><strong className="el">{m.name}</strong><span className="mu">{share(m.percent)}</span></span>
                        <Picture m={m} view={view} />
                      </button>
                    ) : (
                      <button key={m.id} className="monitor" {...pick(m)}>
                        <span><strong className="el">{m.name}</strong><span className="sm" data-down={m.up === false ? '1' : '0'}>{nowText(m)}</span></span>
                        <Picture m={m} view={view} />
                        <strong>{share(m.percent)}</strong>
                      </button>
                    ),
                  )}
                </div>
                {(view === 'blocks' || view === 'response' || view === 'timeline') && (
                  <div className="row-line mu sm axis"><span>{t(`uptime.ago.${range}`)}</span><span>{t('chart.now')}</span></div>
                )}
              </section>
            );
          })}
          {offers.map((offer) => (
            <section key={offer.name} className="pn">
              <h2 className="h2">{offer.name ? t('uptime.foundOn', { name: offer.name }) : t('uptime.found')}</h2>
              <p className="mu sm">{t('uptime.foundHelp')}</p>
              <div className="chips">
                <button className="b p" onClick={() => watch(offer.list)}>{t('uptime.addAll', { count: offer.list.length })}</button>
                {offer.list.map((c) => <button key={c.key} className="chip" aria-label={`${t('uptime.add')} ${c.title}`} onClick={() => watch([c])}>+ {c.title}</button>)}
              </div>
            </section>
          ))}
          <section className="pn">
            <h2 className="h2">{t('uptime.add')}</h2>
            {message && <p role="alert" className="notice">{message}</p>}
            <form className="connect" onSubmit={add}>
              <div className="chips">
                {(['http', 'tcp', 'container'] as const).map((k) => (
                  <button type="button" key={k} className="chip" data-on={kind === k ? '1' : '0'} aria-pressed={kind === k} onClick={() => setKind(k)}>{t(`uptime.kind.${k}`)}</button>
                ))}
              </div>
              <label>
                <span className="label">{t(`uptime.target.${kind}`)}</span>
                {kind === 'container' ? (
                  <select className="fld" name="target" required>
                    {containers.map((c) => <option key={c.key} value={c.key}>{c.title}</option>)}
                  </select>
                ) : (
                  <input key={kind} className="fld" name="target" required placeholder={kind === 'http' ? 'http://192.0.2.10:8096' : '192.0.2.10:25565'} />
                )}
              </label>
              <label><span className="label">{t('services.name')} ({t('services.optional')})</span><input className="fld" name="name" maxLength={80} /></label>
              <label>
                <span className="label">{t('uptime.group')}</span>
                <select className="fld" name="group"><option value="services">{t('uptime.services')}</option><option value="sites">{t('uptime.sites')}</option></select>
              </label>
              <div className="chips"><button className="b p">{t('uptime.add')}</button></div>
            </form>
          </section>
        </div>
        <aside className="column">
          {current && (
            <section className="pn detail">
              <h2 className="h2">{current.name}</h2>
              <Curve buckets={current.buckets} />
              <dl>
                {[
                  [t('uptime.now'), nowText(current)], [t('uptime.average'), millis(current.average)], [t('uptime.slowest'), millis(current.slowest)],
                  [t('uptime.percent'), share(current.percent)],
                  [t('uptime.last'), lastOutage ? when(lastOutage.from) : t('uptime.never')],
                ].map(([k, v]) => <div key={k}><dt className="mu">{k}</dt><dd>{v}</dd></div>)}
              </dl>
              <button
                className={`b s${armed ? ' danger' : ''}`} onBlur={() => setArmed(false)}
                onClick={async (e) => {
                  e.currentTarget.focus();
                  if (!armed) return setArmed(true);
                  await api.removeMonitor(current.id).catch(() => setMessage(t('error.failed')));
                  setArmed(false);
                  reload();
                }}
              >
                {t(armed ? 'services.confirmRemove' : 'services.remove')}
              </button>
            </section>
          )}
          <section className="pn">
            <h2 className="h2">{t('uptime.outages')}</h2>
            {!data.outages.length && <p className="mu">{t('uptime.noOutages')}</p>}
            {data.outages.slice(0, 20).map((o) => (
              <div key={`${o.monitor}-${o.from}`} className="outage">
                <div className="row-line"><strong className="el">{o.name}</strong><span className={o.to ? 'mu' : 'bad'}>{duration((o.to ?? data.to) - o.from)}</span></div>
                <div>{o.reason}</div>
                <div className="mu sm">{when(o.from)}</div>
              </div>
            ))}
          </section>
        </aside>
      </div>
    </>
  );
}
