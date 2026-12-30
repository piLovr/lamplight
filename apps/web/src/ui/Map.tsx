import type { Container } from '@lamplight/schema';
import { useEffect, useRef, useState } from 'react';
import { t } from '../i18n.ts';
import { treemap } from '../treemap.ts';

const HEIGHT = 300;
const HEAD = 24;
/** CPU in percent of the machine: the color steps of the map. */
const step = (cpu: number) => (cpu < 1 ? 0 : cpu < 4 ? 1 : cpu < 10 ? 2 : 3);

export interface MapGroup { key: string; name: string; kids: Container[] }

interface Props {
  groups: MapGroup[];
  value: (c: Container) => number;
  format: (n: number) => string;
  metric: string;
  selected?: string;
  onSelect: (key: string) => void;
}

/** Every container as a tile: its size is the chosen value, its color the CPU load. */
export function Map({ groups, value, format, metric, selected, onSelect }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const watch = new ResizeObserver(([entry]) => setWidth(entry!.contentRect.width));
    watch.observe(ref.current!);
    return () => watch.disconnect();
  }, []);

  const total = (list: Container[]) => list.reduce((sum, c) => sum + value(c), 0);
  const shown = groups
    .map((g) => ({ ...g, kids: g.kids.filter((c) => value(c) > 0).sort((a, b) => value(b) - value(a)) }))
    .filter((g) => g.kids.length)
    .sort((a, b) => total(b.kids) - total(a.kids));
  const boxes = treemap(shown.map((g) => total(g.kids)), { x: 0, y: 0, w: width, h: HEIGHT });

  return (
    <section className="pn map">
      <div ref={ref} style={{ position: 'relative', height: HEIGHT }}>
        {shown.length === 0 && <p className="mu">{t('tasks.mapEmpty', { metric })}</p>}
        {shown.map((g, i) => {
          const box = boxes[i]!;
          const head = g.kids.length > 1 && box.h > HEAD * 2 ? HEAD : 0;
          const tiles = treemap(g.kids.map(value), { x: 0, y: head, w: box.w, h: box.h - head });
          return (
            <div key={g.key} className={g.kids.length > 1 ? 'map-group' : undefined} style={{ position: 'absolute', left: box.x, top: box.y, width: box.w, height: box.h }}>
              {head > 0 && <div className="map-head el">{g.name}, {format(total(g.kids))}</div>}
              {g.kids.map((c, j) => {
                const tile = tiles[j]!;
                return (
                  <button
                    key={c.key} className="tile" data-step={step(c.cpu)} data-sel={c.key === selected ? '1' : undefined}
                    title={`${c.title}, ${format(value(c))}`} aria-label={`${c.title}, ${format(value(c))}`}
                    onClick={() => onSelect(c.key)}
                    style={{ left: tile.x + 2, top: tile.y + 2, width: Math.max(tile.w - 4, 1), height: Math.max(tile.h - 4, 1) }}
                  >
                    {tile.w > 64 && tile.h > 40 && (<><span className="el">{c.title}</span><span className="el">{format(value(c))}</span></>)}
                  </button>
                );
              })}
            </div>
          );
        })}
      </div>
      <div className="legend mu sm">
        <span>{t('tasks.mapSize', { metric })}</span>
        <span>{t('tasks.mapColor')} {[0, 1, 2, 3].map((n) => <i key={n} data-step={n} />)} {t('tasks.mapHigh')}</span>
      </div>
    </section>
  );
}
