import type { Container, ContainerAction, Look, Machine, Tasks as Data } from '@lamplight/schema';
import { Fragment, useState } from 'react';
import type { Changes } from '../api.ts';
import { bitrate, bytes, percent, rate } from '../format.ts';
import { t } from '../i18n.ts';
import { Editor } from './Editor.tsx';
import { Icon } from './Icon.tsx';
import { Map as LoadMap } from './Map.tsx';
import { Programs } from './Programs.tsx';

const METRICS = ['cpu', 'ram', 'disk', 'net'] as const;
type Metric = (typeof METRICS)[number];
const FORMAT: Record<Metric, (n: number) => string> = { cpu: percent, ram: bytes, disk: rate, net: bitrate };
type By = 'groups' | 'stacks' | 'types';

const sum = (list: Container[], m: Metric) => list.reduce((total, c) => total + c[m], 0);
const state = (c: Container) => (c.unhealthy ? 'unhealthy' : c.state);

interface Props {
  tasks?: Data;
  /** Those with containers can be chosen. */
  machines: Machine[];
  icons: Look['icons'];
  onAction: (id: string, action: ContainerAction) => void;
  onChange: (changes: Changes) => void;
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

export function Tasks({ tasks: local, machines, icons, onAction, onChange }: Props) {
  const [host, setHost] = useState('');
  const [by, setBy] = useState<By>('groups');
  const [metric, setMetric] = useState<Metric>('ram');
  const [open, setOpen] = useState(new Set<string>());
  const [selected, setSelected] = useState<string>();
  const [editing, setEditing] = useState(false);
  const [checked, setChecked] = useState(new Set<string>());
  const [groupName, setGroupName] = useState('');
  const [dialog, setDialog] = useState<string>();

  const others = machines.filter((m) => m.tasks);
  const tasks = others.find((m) => m.id === host)?.tasks ?? local ?? others[0]?.tasks;
  if (!tasks) return <p className="pn">{t('tasks.none')}</p>;
  const shown = others.find((m) => m.tasks === tasks)?.id ?? '';
  const hosts = [...(local ? [{ id: '', name: t('tasks.thisHost') }] : []), ...others];
  const all = tasks.containers;
  const groupOf = (c: Container) => (by === 'groups' ? c.group : by === 'stacks' ? c.stack : t(`kind.${c.kind}`));

  const buckets = new Map<string, Container[]>();
  for (const c of all) {
    // A container without a group stands alone.
    const name = groupOf(c);
    const k = name ? `g:${name}` : `c:${c.key}`;
    buckets.set(k, [...(buckets.get(k) ?? []), c]);
  }
  const rows = [...buckets]
    .map(([k, kids]) => ({ k, name: k.slice(2), kids: [...kids].sort((a, b) => b[metric] - a[metric]), single: kids.length === 1 && (by !== 'types' || !groupOf(kids[0]!)) }))
    .sort((a, b) => sum(b.kids, metric) - sum(a.kids, metric));
  const folders = rows.filter((r) => !r.single);
  const top = [...folders, ...rows.filter((r) => r.single)]
    .sort((a, b) => sum(b.kids, 'ram') - sum(a.kids, 'ram')).slice(0, 3)
    .map((r) => `${r.single ? r.kids[0]!.title : r.name} ${bytes(sum(r.kids, 'ram'))}`).join(', ');
  const current = all.find((c) => c.key === selected) ?? all.find((c) => c.key === rows[0]?.kids[0]?.key);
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
  const cells = (list: Container[]) => METRICS.map((m) => <td key={m} className={`num-col ${m}`}>{FORMAT[m](sum(list, m))}</td>);
  const status = (list: Container[]) => {
    const bad = list.find((c) => c.unhealthy) ?? list.find((c) => c.state !== 'running') ?? list[0]!;
    return <td className="st" data-state={state(bad)}>{t(`status.${state(bad)}`)}</td>;
  };

  const row = (c: Container, child: boolean) => (
    <tr key={c.key} data-sel={c.key === current?.key ? '1' : undefined} onClick={() => setSelected(c.key)}>
      <td>
        <div className={`cell${child ? ' child' : ''}`}>
          {editing && check(c.title, [c.key])}
          <Icon name={c.title} logo={c.logo} mode={icons} />
          <button className="nm el" onClick={() => (editing ? setDialog(c.key) : setSelected(c.key))}>{c.title}</button>
          <span className="mu sm el tech">{c.name}</span>
        </div>
      </td>
      {cells([c])}
      {status([c])}
      <td className="act"><ActionButton c={c} action={c.state === 'running' ? 'stop' : 'start'} onAction={onAction} /></td>
    </tr>
  );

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
        <h1 className="h1">{t('tasks.headline', { used: bytes(sum(all, 'ram')), total: bytes(tasks.memory) })}</h1>
        <p className="mu lead">{t('tasks.most', { list: top })}</p>
      </div>
      <div className="toolbar">
        <div className="chips" role="group" aria-label={t('tasks.by')}>
          {(['groups', 'stacks', 'types'] as const).map((x) => (
            <button key={x} className="chip" data-on={by === x ? '1' : '0'} aria-pressed={by === x} onClick={() => setBy(x)}>{t(`tasks.by.${x}`)}</button>
          ))}
        </div>
        <div className="chips" role="group" aria-label={t('tasks.sort')}>
          {METRICS.map((m) => (
            <button key={m} className="chip" data-on={metric === m ? '1' : '0'} aria-pressed={metric === m} onClick={() => setMetric(m)}>{t(`tasks.${m}`)}</button>
          ))}
        </div>
      </div>
      <LoadMap
        groups={rows.map((r) => ({ key: r.k, name: r.single ? r.kids[0]!.title : r.name, kids: r.kids }))}
        value={(c) => c[metric]} format={FORMAT[metric]} metric={t(`tasks.${metric}`)}
        selected={current?.key} onSelect={setSelected}
      />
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
                <th>{t('tasks.name')}</th>
                {METRICS.map((m) => (
                  <th key={m} className={`num-col ${m}`} aria-sort={metric === m ? 'descending' : undefined}>
                    {t(`tasks.${m}`)}{metric === m ? ' ↓' : ''}
                  </th>
                ))}
                <th className="st">{t('tasks.status')}</th>
                <th className="act">{t('tasks.action')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) =>
                r.single ? row(r.kids[0]!, false) : (
                  <Fragment key={r.k}>
                    <tr className="folder" onClick={() => setOpen(toggle(open, [r.k], !open.has(r.k)))}>
                      <td>
                        <div className="cell">
                          {editing && check(r.name, r.kids.map((c) => c.key))}
                          <button className="nm el" aria-expanded={open.has(r.k)}>{open.has(r.k) ? '▾' : '▸'} {r.name}</button>
                          <span className="mu sm tech">{t('tasks.containers', { count: r.kids.length })}</span>
                        </div>
                      </td>
                      {cells(r.kids)}
                      {status(r.kids)}
                      <td className="act" />
                    </tr>
                    {open.has(r.k) && r.kids.map((c) => row(c, true))}
                  </Fragment>
                ),
              )}
            </tbody>
          </table>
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
              {[
                [t('tasks.status'), t(`status.${state(current)}`)],
                [t('tasks.ram'), bytes(current.ram)],
                [t('tasks.disk'), rate(current.disk)],
                [t('tasks.net'), bitrate(current.net)],
                [t('tasks.port'), current.ports.join(', ') || t('tasks.noStack')],
                [t('tasks.stack'), current.stack || t('tasks.noStack')],
                [t('tasks.type'), t(`kind.${current.kind}`)],
                [t('tasks.image'), current.image],
                [t('tasks.nameFrom'), t(`from.${current.nameFrom}`)],
              ].map(([k, v]) => (
                <div key={k}><dt className="mu">{k}</dt><dd>{v}</dd></div>
              ))}
            </dl>
            <div className="chips">
              {current.state === 'running' && <ActionButton c={current} action="restart" onAction={onAction} />}
              <ActionButton c={current} action={current.state === 'running' ? 'stop' : 'start'} onAction={onAction} />
              <button className="b s" onClick={() => setDialog(current.key)}>{t('tasks.editOne')}</button>
            </div>
          </aside>
        )}
      </div>
      {tasks.programs && <Programs programs={tasks.programs} metric={metric} />}
      {edited && <Editor key={edited.key} container={edited} library={tasks.library} groups={groups} icons={icons} onSave={onChange} onClose={() => setDialog(undefined)} />}
    </>
  );
}
