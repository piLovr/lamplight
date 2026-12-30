import type { Program } from '@lamplight/schema';
import { useState } from 'react';
import { bytes, percent, rate } from '../format.ts';
import { t } from '../i18n.ts';

const SHOWN = 15;

/** What runs outside of Docker, sorted like the table above it. */
export function Programs({ programs, metric }: { programs: Program[]; metric: 'cpu' | 'ram' | 'disk' | 'net' }) {
  const [all, setAll] = useState(false);
  // Traffic cannot be told apart by program.
  const by = metric === 'net' ? 'ram' : metric;
  const sorted = [...programs].sort((a, b) => (b[by] ?? 0) - (a[by] ?? 0));
  const disk = programs.some((p) => p.disk !== undefined);
  return (
    <section className="pn list">
      <h2 className="h2">{t('tasks.outside')}</h2>
      <table>
        <thead>
          <tr>
            <th>{t('tasks.name')}</th>
            <th className="num-col">{t('tasks.cpu')}</th>
            <th className="num-col">{t('tasks.ram')}</th>
            {disk && <th className="num-col">{t('tasks.disk')}</th>}
          </tr>
        </thead>
        <tbody>
          {sorted.slice(0, all ? sorted.length : SHOWN).map((p) => (
            <tr key={p.name}>
              <td className="el">{p.name}{p.count > 1 && <span className="mu"> ×{p.count}</span>}</td>
              <td>{percent(p.cpu)}</td>
              <td>{bytes(p.ram)}</td>
              {disk && <td>{p.disk === undefined ? '–' : rate(p.disk)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      {sorted.length > SHOWN && <button className="b s" onClick={() => setAll(!all)}>{t(all ? 'tasks.fewer' : 'tasks.more', { count: sorted.length })}</button>}
    </section>
  );
}
