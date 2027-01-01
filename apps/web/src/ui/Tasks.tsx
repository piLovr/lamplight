import { address } from '../target.ts';
import type { Container, ContainerAction, Look, Machine, Tasks as Data } from '@lamplight/schema';
import { Fragment, useState } from 'react';
import type { Changes } from '../api.ts';
import { bitrate, bytes, percent, rate } from '../format.ts';
import { t } from '../i18n.ts';
import { Editor } from './Editor.tsx';
import { Icon } from './Icon.tsx';
import { Map as LoadMap, MODES } from './Map.tsx';
import type { Mode } from './Map.tsx';

const METRICS = ['cpu', 'ram', 'disk', 'net'] as const;
type Metric = (typeof METRICS)[number];
const FORMAT: Record<Metric, (n: number) => string> = { cpu: percent, ram: bytes, disk: rate, net: bitrate };
type By = 'groups' | 'stacks' | 'types';
type Sort = 'name' | 'status' | Metric;

/** What fills a cell completely; more looks the same. */
const HOT: Record<Metric, number> = { cpu: 20, ram: 8e9, disk: 50e6, net: 50e6 };
/** A cell is tinted the more, the higher its value. */
const heat = (value: number, m: Metric) => (value > 0 ? { background: `color-mix(in srgb, var(--ice) ${(Math.min(1, Math.sqrt(value / HOT[m])) * 36).toFixed(1)}%, transparent)` } : undefined);
const SHOWN = 15;

const sum = (list: Container[], m: Metric) => list.reduce((total, c) => total + c[m], 0);
const state = (c: Container) => (c.unhealthy ? 'unhealthy' : c.state);

interface Props {
  /** The container to start on. */
  focus?: string;
  hostName?: string;
  tasks?: Data;
  /** Those with containers can be chosen. */
  machines: Machine[];
  icons: Look['icons'];
  onAction: (id: string, action: ContainerAction) => void;
  onChange: (changes: Changes) => void;
  containerPage?: string;
}

/** Stopping is asked twice; starting and restarting are harmless enough. */
function ActionButton({ c, action, onAction }: { c: Container; action: ContainerAction; onAction: Props['onAction'] }) {
  const [armed, setArmed] = useState(false);
  return (
    <button
      className={`b s${armed ? ' danger' : ''}`} onBlur={() => setArmed(false)}
      aria-label={`${t(`action.${action}`)} ${c.title}`}
      onClick={(e) => {
        e.stopPropagation();
        if (action === 'stop' && !armed) {
          e.currentTarget.focus();
          return setArmed(true);
        }
        setArmed(false);
        onAction(c.id, action);
      }}
    >
      {armed ? t('tasks.confirmStop') : t(`action.${action}`)}
    </button>
  );
}

export function Tasks({ containerPage, focus, hostName, tasks: local, machines, icons, onAction, onChange }: Props) {
  const [host, setHost] = useState('');
  const [by, setBy] = useState<By>('groups');
  const [metric, setMetric] = useState<Metric>('ram');
  const [open, setOpen] = useState(new Set<string>());
  const [selected, setSelected] = useState(focus);
  const [editing, setEditing] = useState(false);
  const [checked, setChecked] = useState(new Set<string>());
  const [groupName, setGroupName] = useState('');
  const [dialog, setDialog] = useState<string>();
  const [mode, setMode] = useState<Mode>('groups');
  const [sort, setSort] = useState<{ by: Sort; down: boolean }>({ by: 'ram', down: true });
  const [docker, setDocker] = useState(true);
  const [allPrograms, setAllPrograms] = useState(false);

  const others = machines.filter((m) => m.tasks);
  const tasks = others.find((m) => m.id === host)?.tasks ?? local ?? others[0]?.tasks;
  if (!tasks) return <p className="pn">{t('tasks.none')}</p>;
  const shown = others.find((m) => m.tasks === tasks)?.id ?? '';
  const here = hostName ?? t('tasks.thisHost');
  const hosts = [...(local ? [{ id: '', name: here }] : []), ...others];
  const machine = hosts.find((h) => h.id === shown)?.name ?? here;
  const all = tasks.containers;
  const groupOf = (c: Container) => (by === 'groups' ? c.group : by === 'stacks' ? c.stack : t(`kind.${c.kind}`));

  const buckets = new Map<string, Container[]>();
  for (const c of all) {
    // A container without a group stands alone.
    const name = groupOf(c);
    const k = name ? `g:${name}` : `c:${c.key}`;
    buckets.set(k, [...(buckets.get(k) ?? []), c]);
  }
  // One comparison for folders, containers and programs.
  type Sortable = { name: string; status: string } & Record<Metric, number>;
  const compare = (a: Sortable, b: Sortable) => {
    const by = sort.by;
    const d = by === 'name' || by === 'status' ? a[by].localeCompare(b[by]) : a[by] - b[by];
    return sort.down ? -d : d;
  };
  const sortable = (name: string, kids: Container[]): Sortable => ({
    name, status: state(kids.find((c) => c.unhealthy) ?? kids.find((c) => c.state !== 'running') ?? kids[0]!),
    cpu: sum(kids, 'cpu'), ram: sum(kids, 'ram'), disk: sum(kids, 'disk'), net: sum(kids, 'net'),
  });
  const rows = [...buckets]
    .map(([k, kids]) => {
      const single = kids.length === 1 && (by !== 'types' || !groupOf(kids[0]!));
      const name = single ? kids[0]!.title : k.slice(2);
      return { k, name, single, kids: [...kids].sort((a, b) => compare(sortable(a.title, [a]), sortable(b.title, [b]))) };
    })
    .sort((a, b) => compare(sortable(a.name, a.kids), sortable(b.name, b.kids)));
  const folders = rows.filter((r) => !r.single);
  // Programs outside of Docker count like containers, so the picture is the whole machine's.
  const programs = (tasks.programs ?? []).map((p) => ({
    key: `p:${p.name}`, title: p.name, count: p.count, cpu: p.cpu, ram: p.ram, disk: p.disk ?? 0, net: 0, known: p.disk !== undefined,
  }));
  const top = [...rows.map((r) => ({ name: r.name, ram: sum(r.kids, 'ram') })), ...programs.map((p) => ({ name: p.title, ram: p.ram }))]
    .sort((a, b) => b.ram - a.ram).slice(0, 3).map((x) => `${x.name} ${bytes(x.ram)}`).join(', ');
  const total = (m: Metric) => sum(all, m) + (m === 'net' ? 0 : programs.reduce((n, p) => n + p[m], 0));
  // The programs shown: the first ones in the chosen order, and Docker takes its place among them.
  const sorted = programs.map((p) => ({ p, v: { name: p.title, status: 'running', cpu: p.cpu, ram: p.ram, disk: p.disk, net: 0 } })).sort((a, b) => compare(a.v, b.v));
  const listed = editing ? [] : allPrograms ? sorted : sorted.slice(0, SHOWN);
  const dockerAt = listed.filter((x) => compare(x.v, sortable('Docker', all)) < 0).length;
  const program = programs.find((p) => p.key === selected);
  const current = program ? undefined : all.find((c) => c.key === selected) ?? all.find((c) => c.key === rows[0]?.kids[0]?.key);
  const groups = [...new Set(all.map((c) => c.group).filter(Boolean))].sort();
  const picked = all.filter((c) => checked.has(c.key));
  const edited = all.find((c) => c.key === dialog);

  const toggle = (set: Set<string>, keys: string[], on: boolean) => {
    const next = new Set(set);
    for (const k of keys) if (on) next.add(k);
    else next.delete(k);
    return next;
  };
  const setGroups = (list: Container[], group: (c: Container) => string | null) => {
    onChange(Object.fromEntries(list.map((c) => [c.key, { group: group(c) }])));
    setChecked(new Set());
  };
  const check = (label: string, keys: string[]) => (
    <input
      type="checkbox" aria-label={t('tasks.select', { name: label })} checked={keys.every((k) => checked.has(k))}
      onClick={(e) => e.stopPropagation()} onChange={(e) => setChecked(toggle(checked, keys, e.target.checked))}
    />
  );
  const cell = (m: Metric, value: number, text = FORMAT[m](value)) => <td key={m} className={`num-col ${m}`} style={heat(value, m)}>{text}</td>;
  const cells = (list: Container[]) => METRICS.map((m) => cell(m, sum(list, m)));
  const status = (list: Container[]) => {
    const bad = list.find((c) => c.unhealthy) ?? list.find((c) => c.state !== 'running') ?? list[0]!;
    return <td className="st" data-state={state(bad)}>{t(`status.${state(bad)}`)}</td>;
  };

  const row = (c: Container, child: number) => (
    <tr key={c.key} data-sel={c.key === current?.key ? '1' : undefined} onClick={() => setSelected(c.key)}>
      <td>
        <div className="cell" data-level={child || undefined}>
          {editing && check(c.title, [c.key])}
          <Icon name={c.title} logo={c.logo} mode={icons} />
          {editing ? (
            <input
              key={c.title} className="fld name" defaultValue={c.title} maxLength={80} aria-label={t('tasks.nameOf', { name: c.name })}
              onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); }}
              onBlur={(e) => { const name = e.currentTarget.value.trim(); if (name !== c.title) onChange({ [c.key]: { name: name || null } }); }}
            />
          ) : (
            <button className="nm el" onClick={() => setSelected(c.key)}>{c.title}</button>
          )}
          <span className="mu sm el tech">{c.name}</span>
        </div>
      </td>
      {cells([c])}
      {status([c])}
      <td className="act"><ActionButton c={c} action={c.state === 'running' ? 'stop' : 'start'} onAction={onAction} /></td>
    </tr>
  );

  // Containers sit below "Docker", one step to the right.
  const level = 1;
  const containerRows = rows.map((r) =>
    r.single ? row(r.kids[0]!, level) : (
      <Fragment key={r.k}>
        <tr className="folder" onClick={() => setOpen(toggle(open, [r.k], !open.has(r.k)))}>
          <td>
            <div className="cell" data-level={level || undefined}>
              {editing && check(r.name, r.kids.map((c) => c.key))}
              <button className="nm el" aria-expanded={open.has(r.k)}>{open.has(r.k) ? '▾' : '▸'} {r.name}</button>
              <span className="mu sm tech">{t('tasks.containers', { count: r.kids.length })}</span>
            </div>
          </td>
          {cells(r.kids)}
          {status(r.kids)}
          <td className="act" />
        </tr>
        {open.has(r.k) && r.kids.map((c) => row(c, level + 1))}
      </Fragment>
    ),
  );
  const programRow = ({ p }: (typeof sorted)[number]) => (
    <tr key={p.key} data-sel={p.key === selected ? '1' : undefined} onClick={() => setSelected(p.key)}>
      <td>
        <div className="cell">
          <button className="nm el">{p.title}</button>
          {p.count > 1 && <span className="mu sm tech">×{p.count}</span>}
        </div>
      </td>
      {cell('cpu', p.cpu)}
      {cell('ram', p.ram)}
      {cell('disk', p.disk, p.known ? rate(p.disk) : '–')}
      {cell('net', 0, '–')}
      <td className="st">{t('status.running')}</td>
      <td className="act" />
    </tr>
  );
  const heading = (by: Sort, label: string, className?: string, sumText?: string) => (
    <th key={by} className={className} aria-sort={sort.by === by ? (sort.down ? 'descending' : 'ascending') : undefined}>
      {sumText !== undefined && <strong className="total">{sumText}</strong>}
      <button className="sort" onClick={() => setSort({ by, down: sort.by === by ? !sort.down : by !== 'name' && by !== 'status' })}>
        {label}{sort.by === by ? (sort.down ? ' ↓' : ' ↑') : ''}
      </button>
    </th>
  );
  const chips = <T extends string>(label: string, list: readonly T[], chosen: T, text: (x: T) => string, pick: (x: T) => void) => (
    <div className="chips" role="group" aria-label={label}>
      {list.map((x) => <button key={x} className="chip" data-on={chosen === x ? '1' : '0'} aria-pressed={chosen === x} onClick={() => pick(x)}>{text(x)}</button>)}
    </div>
  );
  const facts = current ? [
    [t('tasks.status'), t(`status.${state(current)}`)],
    [t('tasks.ram'), bytes(current.ram)],
    [t('tasks.disk'), rate(current.disk)],
    [t('tasks.net'), bitrate(current.net)],
    [t('tasks.port'), current.ports.join(', ') || t('tasks.noStack')],
    [t('tasks.stack'), current.stack || t('tasks.noStack')],
    [t('tasks.type'), t(`kind.${current.kind}`)],
    [t('tasks.image'), current.image],
    [t('tasks.nameFrom'), t(`from.${current.nameFrom}`)],
  ] : program ? [
    [t('tasks.status'), t('status.running')],
    [t('tasks.cpu'), percent(program.cpu)],
    [t('tasks.ram'), bytes(program.ram)],
    [t('tasks.disk'), program.known ? rate(program.disk) : '–'],
    [t('tasks.processes'), String(program.count)],
  ] : [];
  return (
    <>
      {hosts.length > 1 && (
        <div className="chips" role="group" aria-label={t('tasks.host')}>
          {hosts.map((h) => (
            <button key={h.id} className="chip" data-on={shown === h.id ? '1' : '0'} aria-pressed={shown === h.id} onClick={() => { setHost(h.id); setChecked(new Set()); }}>{h.name}</button>
          ))}
        </div>
      )}
      <div>
        <h1 className="h1">{machine}</h1>
        <p className="mu lead">{t('tasks.used', { used: bytes(total('ram')), total: bytes(tasks.memory) })} {t('tasks.most', { list: top })}</p>
      </div>
      <LoadMap
        mode={mode}
        groups={[
          ...rows.map((r) => ({ key: r.k, name: r.name, kids: r.kids })),
          ...(programs.length ? [{ key: 'programs', name: t('tasks.outside'), kids: programs }] : []),
        ]}
        value={(c) => c[metric]} format={FORMAT[metric]} metric={t(`tasks.${metric}`)}
        selected={program?.key ?? current?.key} onSelect={setSelected}
      >
        <div className="toolbar">
          <div className="chips">
            {chips(t('tasks.by'), ['groups', 'stacks', 'types'] as const, by, (x) => t(`tasks.by.${x}`), setBy)}
            {chips(t('tasks.view'), MODES, mode, (x) => t(`tasks.view.${x}`), setMode)}
          </div>
          {chips(t('tasks.show'), METRICS, metric, (x) => t(`tasks.${x}`), setMetric)}
        </div>
      </LoadMap>
      <div className="split">
        <section className="pn list">
          <div className="chips end">
            <button className="b s" onClick={() => setOpen(folders.every((r) => open.has(r.k)) ? new Set() : new Set(folders.map((r) => r.k)))}>
              {t(folders.every((r) => open.has(r.k)) ? 'tasks.collapse' : 'tasks.expand')}
            </button>
            <button className={`b s${editing ? ' p' : ''}`} onClick={() => { setEditing(!editing); setChecked(new Set()); setBy('groups'); }}>
              {t(editing ? 'tasks.done' : 'tasks.edit')}
            </button>
          </div>
          {editing && (
            <div className="editbar">
              {picked.length > 0 ? (
                <form onSubmit={(e) => { e.preventDefault(); if (groupName.trim()) setGroups(picked, () => groupName.trim()); }}>
                  <strong>{t('tasks.selected', { count: picked.length })}</strong>
                  <input className="fld" list="group-names" aria-label={t('tasks.groupName')} placeholder={t('tasks.groupName')} value={groupName} onChange={(e) => setGroupName(e.target.value)} />
                  <datalist id="group-names">{groups.map((g) => <option key={g} value={g} />)}</datalist>
                  <button className="b s p" disabled={!groupName.trim()}>{t('tasks.move')}</button>
                  <button type="button" className="b s" onClick={() => setGroups(picked, () => '')}>{t('tasks.ungroup')}</button>
                </form>
              ) : (
                <div>
                  <span className="mu">{t('tasks.again')}</span>
                  <button className="b s" onClick={() => setGroups(all, () => null)}>{t('tasks.stacks')}</button>
                  <button className="b s" onClick={() => setGroups(all, (c) => t(`kind.${c.kind}`))}>{t('tasks.types')}</button>
                </div>
              )}
            </div>
          )}
          <table>
            <thead>
              <tr>
                {heading('name', t('tasks.name'))}
                {METRICS.map((m) => heading(m, t(`tasks.${m}`), `num-col ${m}`,
                  m === 'ram' ? percent((total('ram') / tasks.memory) * 100) : FORMAT[m](total(m))))}
                {heading('status', t('tasks.status'), 'st')}
                <th className="act">{t('tasks.action')}</th>
              </tr>
            </thead>
            <tbody>
              <>
                  {listed.slice(0, dockerAt).map(programRow)}
                  {all.length > 0 && (
                    <tr className="folder" onClick={() => setDocker(!docker)}>
                      <td>
                        <div className="cell">
                          <button className="nm el" aria-expanded={docker || editing}>{docker || editing ? '▾' : '▸'} Docker</button>
                          <span className="mu sm tech">{t('tasks.containers', { count: all.length })}</span>
                        </div>
                      </td>
                      {cells(all)}
                      {status(all)}
                      <td className="act" />
                    </tr>
                  )}
                  {(docker || editing) && containerRows}
                  {listed.slice(dockerAt).map(programRow)}
              </>
            </tbody>
          </table>
          {!programs.length && <p role="note" className="notice">{t('tasks.noPrograms')}</p>}
          {!editing && programs.length > SHOWN && (
            <button className="b s" onClick={() => setAllPrograms(!allPrograms)}>{t(allPrograms ? 'tasks.fewer' : 'tasks.more', { count: programs.length })}</button>
          )}
        </section>
        {current && (
          <aside className="pn detail">
            <div className="editor-head">
              <Icon name={current.title} logo={current.logo} mode={icons} />
              <div>
                <h2 className="h2">{current.title}</h2>
                <div className="mu sm el">{current.name}</div>
              </div>
            </div>
            <div className="row-line"><span className="mu">{t('tasks.history')}</span><strong>{percent(current.cpu)}</strong></div>
            <svg viewBox="0 0 150 40" preserveAspectRatio="none" aria-hidden="true">
              <polyline
                fill="none" stroke="var(--ice)" strokeWidth="1.5" vectorEffect="non-scaling-stroke"
                points={current.history.map((v, i) => `${150 - current.history.length + i},${39 - (v / Math.max(1, ...current.history)) * 36}`).join(' ')}
              />
            </svg>
            <dl>
              {facts.map(([k, v]) => (
                <div key={k}><dt className="mu">{k}</dt><dd>{v}</dd></div>
              ))}
            </dl>
            <div className="chips">
              {current.state === 'running' && <ActionButton c={current} action="restart" onAction={onAction} />}
              <ActionButton c={current} action={current.state === 'running' ? 'stop' : 'start'} onAction={onAction} />
              <button className="b s" onClick={() => setDialog(current.key)}>{t('tasks.editOne')}</button>
              {containerPage && local?.containers.some((c) => c.id === current.id) && (
                <a className="b s" href={address(containerPage.replace('{id}', current.id), location.hostname)} target="_blank" rel="noopener noreferrer">{t('portainer.edit')}</a>
              )}
            </div>
          </aside>
        )}
        {program && (
          <aside className="pn detail">
            <div>
              <h2 className="h2">{program.title}</h2>
              <div className="mu sm">{t('tasks.outside')}</div>
            </div>
            <dl>
              {facts.map(([k, v]) => (
                <div key={k}><dt className="mu">{k}</dt><dd>{v}</dd></div>
              ))}
            </dl>
          </aside>
        )}
      </div>
      {edited && <Editor key={edited.key} container={edited} library={tasks.library} groups={groups} icons={icons} onSave={onChange} onClose={() => setDialog(undefined)} />}
    </>
  );
}
