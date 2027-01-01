import { DEFAULT_PROXY } from '@lamplight/schema';
import type { Look, ProxyRoute, ProxyState, ProxyTemplate, Settings } from '@lamplight/schema';
import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '../api.ts';
import { t } from '../i18n.ts';
import { mainPort } from '../launch.ts';
import { origin } from '../origin.ts';
import { certificateFor, leads, likelyDomain, propose, usualHost, validName } from '../proxy.ts';
import type { Box } from '../proxy.ts';
import { address, siteUrl } from '../target.ts';
import { Choices } from './Choices.tsx';
import { Icon } from './Icon.tsx';
import { useApps } from './useApps.ts';

interface Props {
  settings: Settings;
  look: Look;
  boxes: Box[];
  known: Map<string, string>;
  onChange: (settings: Settings) => void;
  onConnect: () => void;
}

const SWITCHES = ['websockets', 'exploits', 'cache', 'force', 'http2', 'hsts', 'hstsSub', 'trust'] as const;
/** These say something about https only. */
const SAFE = new Set<string>(['force', 'http2', 'hsts', 'hstsSub', 'trust']);

function Flag({ label, hint, on, onChange }: { label: string; hint?: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <div className="flag">
      <span>{label}{hint && <span className="mu sm">{hint}</span>}</span>
      <button type="button" className="switch" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)}><i /></button>
    </div>
  );
}

function Remove({ onRemove }: { onRemove: () => Promise<void> }) {
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <button className="b s" disabled={busy} onBlur={() => setArmed(false)} onClick={async () => { if (!armed) return setArmed(true); setBusy(true); await onRemove(); setBusy(false); setArmed(false); }}>
      {t(armed ? 'services.confirmRemove' : 'services.remove')}
    </button>
  );
}

/** Which services have a public name, and names for the others, many at once. */
export function Proxy({ settings, look, boxes, known, onChange, onConnect }: Props) {
  const [proxies, setProxies] = useState<ProxyState[]>();
  const [failed, setFailed] = useState(false);
  const [which, setWhich] = useState<string>();
  const { list } = useApps(boxes.map((b) => `${b.id}${b.address}${b.containers.map((c) => c.key + c.state)}`).join());
  const [unfolded, setUnfolded] = useState(!settings.proxy);
  const [show, setShow] = useState<'all' | 'without' | 'with'>('all');
  const [every, setEvery] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [ports, setPorts] = useState<Record<string, number>>({});
  const [wrong, setWrong] = useState<Record<string, string>>({});
  const [progress, setProgress] = useState<{ done: number; of: number }>();

  const load = useCallback(() => api.proxies().then((next) => { setProxies(next); setFailed(false); }, () => setFailed(true)), []);
  useEffect(() => void load(), [load]);

  const proxy = proxies?.find((p) => p.id === which) ?? proxies?.[0];
  const head = (sub?: string) => (
    <div className="page-head">
      <div><h1 className="h1">{t('proxy.title')}</h1>{sub && <p className="mu">{sub}</p>}</div>
      {proxy?.open && <a className="b" href={address(proxy.open, location.hostname)} target="_blank" rel="noopener noreferrer">{t('proxy.open', { name: proxy.name })}</a>}
    </div>
  );
  if (!proxies) return <div className="proxy">{head()}<p className={failed ? 'pn' : 'mu'}>{t(failed ? 'error.failed' : 'proxy.loading')}</p></div>;
  if (!proxy) {
    return (
      <div className="proxy">
        {head()}
        <div className="pn another"><p>{t('proxy.none')}</p><div><button className="b p" onClick={onConnect}>{t('proxy.connect')}</button></div></div>
      </div>
    );
  }

  const template: ProxyTemplate = { ...DEFAULT_PROXY, ...(settings.proxy ?? { domain: likelyDomain(proxy) }) };
  const set = (change: Partial<ProxyTemplate>) => onChange({ ...settings, proxy: { ...template, ...change } });
  const sites = proxy.routes.flatMap((r) => r.names.map((name) => ({ name, host: r.host, port: r.port, secure: r.secure })));
  const here = /^(localhost|127\.|\[)/.test(location.hostname) || sites.some((s) => s.name === location.hostname) ? '' : location.hostname;
  const hostFor = (b: Box) => usualHost(b.id, sites, known, template.hosts, b.id ? b.address : here);

  const rows = (list?.apps ?? []).flatMap((a) => {
    const box = boxes.find((b) => b.id === a.machine);
    const c = box?.containers.find((x) => x.key === a.key);
    if (!box || !c || !a.ports.length) return [];
    const key = `${a.machine}|${a.key}`;
    const routes = proxy.routes.filter((r) => a.ports.some((p) => leads(r, a.machine, c, p, known)));
    const port = a.ports.find((p) => p.port === ports[key]) ?? mainPort(a.ports, () => false)!;
    return [{ key, box, c, routes, port, ports: a.ports, page: a.ports.some((p) => p.page), host: hostFor(box) }];
  }).sort((a, b) => a.c.title.localeCompare(b.c.title));

  // Those with a page choose their names first.
  const taken = new Set(proxy.routes.flatMap((r) => r.names));
  const names = new Map<string, string>();
  for (const page of [true, false]) {
    const wishes = rows.filter((r) => !r.routes.length && r.page === page).map((r) => ({ key: r.key, title: r.c.title, stack: r.c.stack, box: r.c.name, machine: r.box.name, port: r.port.port }));
    for (const [key, name] of propose(wishes, template, new Set([...taken, ...names.values()]))) names.set(key, name);
  }
  const nameOf = (key: string) => edits[key] ?? names.get(key) ?? '';
  const chosen = rows.filter((r) => picked.has(r.key) && !r.routes.length);
  const trouble = (r: (typeof rows)[number]): string | undefined => {
    const name = nameOf(r.key);
    if (!template.domain && template.pattern.includes('{domain}') && edits[r.key] === undefined) return t('proxy.noDomain');
    if (!validName(name)) return t('proxy.badName');
    if (taken.has(name)) return t('proxy.taken');
    if (chosen.some((o) => o.key !== r.key && nameOf(o.key) === name)) return t('proxy.twice');
    if (!r.host) return t('proxy.noHost', { machine: r.box.name });
    return undefined;
  };
  const visible = rows.filter((r) => (r.routes.length ? show !== 'without' : show !== 'with' && (r.page || every)));
  const free = visible.filter((r) => !r.routes.length);
  const without = rows.filter((r) => r.page && !r.routes.length).length;
  const other = proxy.routes.filter((r) => !rows.some((x) => x.routes.includes(r)));
  const bad = chosen.filter((r) => trouble(r));

  const pick = (keys: string[], on: boolean) => setPicked((old) => { const next = new Set(old); for (const k of keys) if (on) next.add(k); else next.delete(k); return next; });

  // One after the other: the proxy loads its configuration anew for each.
  const create = async () => {
    const jobs = chosen.map((r) => ({ key: r.key, name: nameOf(r.key), scheme: template.scheme === 'auto' ? (r.port.scheme ?? 'http') : template.scheme, host: r.host, port: r.port.port }));
    const { domain: _d, pattern: _p, hosts: _h, links: _l, scheme: _s, certificate, ...options } = template;
    setWrong({});
    setProgress({ done: 0, of: jobs.length });
    for (const [i, { key, ...job }] of jobs.entries()) {
      try {
        await api.addRoute(proxy.id, { ...options, ...job, certificate: certificateFor(job.name, certificate, proxy.certificates) });
        pick([key], false);
      } catch (error) {
        const code = error instanceof ApiError ? error.code : '';
        setWrong((old) => ({ ...old, [key]: t(code === 'exists' ? 'proxy.taken' : 'proxy.refused') }));
      }
      setProgress({ done: i + 1, of: jobs.length });
    }
    await load();
    setProgress(undefined);
  };
  const remove = async (r: ProxyRoute) => {
    await api.removeRoute(proxy.id, r.id).catch(() => setFailed(true));
    await load();
  };
  const routeLine = (r: ProxyRoute) => (
    <div className="route" key={r.id}>
      <span className="to">
        {r.names.map((n) => <a key={n} className="el" href={siteUrl({ name: n, secure: r.secure })} target="_blank" rel="noopener noreferrer">{n}</a>)}
        <span className="mu sm">{[`${r.scheme}://${r.host}:${r.port}`, !r.secure && t('proxy.plain'), !r.on && t('proxy.off')].filter(Boolean).join(' · ')}</span>
      </span>
      <Remove onRemove={() => remove(r)} />
    </div>
  );
  const machines = boxes.filter((b) => rows.some((r) => r.box === b));

  return (
    <div className="proxy">
      {head(t('proxy.sum', { with: rows.filter((r) => r.routes.length).length, without }))}
      {proxies.length > 1 && <Choices label={t('proxy.title')} list={proxies.map((p) => p.id)} chosen={proxy.id} text={(x) => proxies.find((p) => p.id === x)!.name} onPick={setWhich} />}
      {failed && <p role="alert" className="notice">{t('error.failed')}</p>}
      {proxy.error && <p role="alert" className="notice">{t('proxy.error', { name: proxy.name, error: proxy.error })}</p>}

      <details className="pn template" open={unfolded} onToggle={(e) => setUnfolded(e.currentTarget.open)}>
        <summary>
          <span className="h2">{t('proxy.template')}</span>
          <span className="mu sm">{t('proxy.templateHint')}</span>
        </summary>
        <div className="sheet">
          <label><span className="label">{t('proxy.domain')}</span>
            <input className="fld" value={template.domain} placeholder="home.example.net" autoCapitalize="none" spellCheck={false}
              onChange={(e) => set({ domain: e.target.value.toLowerCase().replace(/^https?:\/\//, '').replace(/^\*\./, '').replace(/[^\w.-]/g, '') })} /></label>
          <label><span className="label">{t('proxy.pattern')}</span>
            <input className="fld" value={template.pattern} autoCapitalize="none" spellCheck={false} onChange={(e) => set({ pattern: e.target.value.replace(/[^\w.{}-]/g, '') })} />
            <span className="mu sm">{t('proxy.patternHint', { parts: '{name} {domain} {stack} {machine} {port}' })}</span></label>
          <label><span className="label">{t('proxy.certificate')}</span>
            <select className="fld" value={template.certificate} onChange={(e) => set({ certificate: e.target.value })}>
              <option value="auto">{t('proxy.certificateAuto')}</option>
              {proxy.certificates.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              <option value="">{t('proxy.certificateNone')}</option>
            </select></label>
          <label><span className="label">{t('proxy.access')}</span>
            <select className="fld" value={template.access} onChange={(e) => set({ access: e.target.value })}>
              <option value="">{t('proxy.accessAll')}</option>
              {proxy.access.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select></label>
          <label><span className="label">{t('proxy.scheme')}</span>
            <select className="fld" value={template.scheme} onChange={(e) => set({ scheme: e.target.value as ProxyTemplate['scheme'] })}>
              <option value="auto">{t('proxy.schemeAuto')}</option><option value="http">http</option><option value="https">https</option>
            </select></label>
          {machines.map((b) => (
            <label key={b.id}><span className="label">{t('proxy.host', { machine: b.name })}</span>
              <input className="fld" value={template.hosts[b.id] ?? ''} placeholder={usualHost(b.id, sites, known, {}, b.id ? b.address : here)} autoCapitalize="none" spellCheck={false}
                onChange={(e) => set({ hosts: { ...template.hosts, [b.id]: e.target.value.replace(/[^\w.:-]/g, '') } })} /></label>
          ))}
        </div>
        <p className="mu sm">{t('proxy.hostHint')}</p>
        <div className="sheet flags">
          {SWITCHES.map((k) => (
            <Flag key={k} label={t(`proxy.${k}`)} on={template[k] && !(SAFE.has(k) && template.certificate === '')} onChange={(on) => set({ [k]: on })} />
          ))}
          <Flag label={t('proxy.links')} hint={t('proxy.linksHint')} on={template.links} onChange={(links) => set({ links })} />
        </div>
        <label><span className="label">{t('proxy.extra')}</span>
          <textarea className="fld" rows={3} maxLength={10_000} value={template.extra} spellCheck={false} onChange={(e) => set({ extra: e.target.value })} /></label>
      </details>

      <div className="choices-row">
        <Choices label={t('proxy.which')} list={['all', 'without', 'with'] as const} chosen={show} text={(x) => t(`proxy.show.${x}`)} onPick={setShow} />
        <button className="nav" aria-pressed={every} data-on={every ? '1' : '0'} onClick={() => setEvery(!every)}>{t('proxy.every')}</button>
      </div>
      {!list && <p className="mu">{t('apps.looking')}</p>}
      {list?.checking && <p role="status" className="mu sm">{t('apps.looking')}</p>}
      {free.length > 0 && (
        <label className="pick-all">
          <input type="checkbox" checked={free.every((r) => picked.has(r.key))} onChange={(e) => pick(free.map((r) => r.key), e.target.checked)} />
          {t('proxy.pickAll', { count: free.length })}
        </label>
      )}
      {machines.map((b) => {
        const mine = visible.filter((r) => r.box === b);
        if (!mine.length) return null;
        return (
          <section key={b.id} className="pn" aria-label={b.name}>
            <h2 className="h2">{b.name}</h2>
            {mine.map((r) => {
              const on = picked.has(r.key);
              const problem = wrong[r.key] ?? (on ? trouble(r) : undefined);
              const name = nameOf(r.key);
              return (
                <div key={r.key} className="proxied" data-has={r.routes.length ? '' : undefined}>
                  {r.routes.length
                    ? <span className="tick" role="img" aria-label={t('proxy.has')}>✓</span>
                    : <input type="checkbox" checked={on} aria-label={t('proxy.pick', { name: r.c.title })} onChange={(e) => pick([r.key], e.target.checked)} />}
                  <span className="who"><Icon name={r.c.title} logo={r.c.logo} mode={look.icons} /><span><span className="el strong">{r.c.title}</span><span className="el mu sm">{origin(r.c)}</span></span></span>
                  {r.routes.length ? <div className="routes">{r.routes.map(routeLine)}</div> : (
                    <div className="wish">
                      <input className="fld" value={name} aria-label={t('proxy.nameOf', { name: r.c.title })} aria-invalid={!!problem} autoCapitalize="none" spellCheck={false}
                        onChange={(e) => { const value = e.target.value.toLowerCase().trim(); setEdits((old) => ({ ...old, [r.key]: value })); }} />
                      <span className="mu sm leads">→ {r.host || '?'}:
                        {r.ports.length > 1
                          ? <select value={r.port.port} aria-label={t('proxy.portOf', { name: r.c.title })} onChange={(e) => setPorts((old) => ({ ...old, [r.key]: Number(e.target.value) }))}>{r.ports.map((p) => <option key={p.port} value={p.port}>{p.port}{p.page ? ` · ${t('proxy.hasPage')}` : ''}</option>)}</select>
                          : r.port.port}
                      </span>
                      {problem ? <span role="alert" className="sm problem">{problem}</span>
                        : on && !certificateFor(name, template.certificate, proxy.certificates) && <span className="mu sm">{t('proxy.noCertificate')}</span>}
                    </div>
                  )}
                </div>
              );
            })}
          </section>
        );
      })}
      {list && !visible.length && <p className="pn">{t(show === 'without' ? 'proxy.allDone' : 'proxy.nothing')}</p>}
      {show !== 'without' && other.length > 0 && (
        <section className="pn" aria-label={t('proxy.other')}>
          <h2 className="h2">{t('proxy.other')}</h2>
          <p className="mu sm">{t('proxy.otherHint')}</p>
          {other.map(routeLine)}
        </section>
      )}
      {(chosen.length > 0 || progress) && (
        <div className="create pn">
          <span role="status">{progress ? t('proxy.progress', progress) : bad.length ? t('proxy.fix', { count: bad.length }) : t('proxy.ready', { count: chosen.length })}</span>
          <button className="b p" disabled={!!progress || bad.length > 0} onClick={create}>{t(chosen.length === 1 ? 'proxy.create.one' : 'proxy.create.many', { count: chosen.length })}</button>
        </div>
      )}
    </div>
  );
}
