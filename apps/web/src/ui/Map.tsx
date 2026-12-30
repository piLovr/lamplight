import type { Container } from '@lamplight/schema';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { bubbles } from '../bubbles.ts';
import { t } from '../i18n.ts';
import { fitted } from '../treemap.ts';
import type { Box } from '../treemap.ts';

const HEIGHT = 320;
const HEAD = 24;
const BARS = 24;
export const MODES = ['groups', 'blocks', 'bubbles', 'bars'] as const;
export type Mode = (typeof MODES)[number];
/** CPU in percent of the machine: the color steps of the map. */
const step = (cpu: number) => (cpu < 1 ? 0 : cpu < 4 ? 1 : cpu < 10 ? 2 : 3);

/** A container, or a program that runs outside of Docker. */
export type Tile = Pick<Container, 'key' | 'title' | 'cpu' | 'ram' | 'disk' | 'net'>;
export interface MapGroup { key: string; name: string; kids: Tile[] }

interface Props {
  mode: Mode;
  groups: MapGroup[];
  value: (c: Tile) => number;
  format: (n: number) => string;
  metric: string;
  selected?: string;
  onSelect: (key: string) => void;
  /** The choices above the map. */
  children: ReactNode;
}

/** Every container and program: its size is the chosen value, its color the CPU load. */
export function Map({ mode, groups, value, format, metric, selected, onSelect, children }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const watch = new ResizeObserver(([entry]) => setWidth(entry!.contentRect.width));
    watch.observe(ref.current!);
    return () => watch.disconnect();
  }, []);

  const total = (list: Tile[]) => list.reduce((sum, c) => sum + value(c), 0);
  const largest = (list: Tile[]) => [...list].sort((a, b) => value(b) - value(a));
  const shown = groups
    .map((g) => ({ ...g, kids: largest(g.kids.filter((c) => value(c) > 0)) }))
    .filter((g) => g.kids.length)
    .sort((a, b) => total(b.kids) - total(a.kids));
  const every = largest(shown.flatMap((g) => g.kids));
  // The smallest still get a tile that can be hit.
  const floor = total(every) * 0.0012;
  const weight = (c: Tile) => Math.max(value(c), floor);
  const area = { x: 0, y: 0, w: width, h: HEIGHT };

  const tile = (c: Tile, box: Box, round = false) => (
    <button
      key={c.key} className={`tile${round ? ' round' : ''}`} data-step={step(c.cpu)} data-sel={c.key === selected ? '1' : undefined}
      title={`${c.title}, ${format(value(c))}`} aria-label={`${c.title}, ${format(value(c))}`}
      onClick={() => onSelect(c.key)}
      style={{ left: box.x + 2, top: box.y + 2, width: Math.max(box.w - 4, 1), height: Math.max(box.h - 4, 1) }}
    >
      {box.w > 44 && box.h > 26 && <span className="el">{c.title}</span>}
      {box.w > 44 && box.h > 40 && <span className="el">{format(value(c))}</span>}
    </button>
  );

  // What would be too small to read, counted in one tile; the table below lists it.
  const others = (list: Tile[], box: Box) => (
    <div
      key="others" className="tile others" title={list.map((c) => `${c.title}, ${format(value(c))}`).join('\n')}
      style={{ left: box.x + 2, top: box.y + 2, width: Math.max(box.w - 4, 1), height: Math.max(box.h - 4, 1) }}
    >
      <span className="el">+{list.length}</span>
      {box.h > 40 && <span className="el">{format(total(list))}</span>}
    </div>
  );
  const tiles = (list: Tile[], weights: number[], within: Box) => {
    const { boxes, rest } = fitted(weights, within);
    return [...boxes.map((box, i) => tile(list[i]!, box)), rest && others(list.slice(boxes.length), rest)];
  };

  const picture = () => {
    if (mode === 'blocks') return tiles(every, every.map(weight), area);
    if (mode === 'bubbles') return bubbles(every.map(weight), area).map((box, i) => tile(every[i]!, box, true));
    const groups = fitted(shown.map((g) => total(g.kids)), area, { w: 72, h: 44 });
    const drawn = groups.boxes.map((box, i) => {
      const g = shown[i]!;
      const head = g.kids.length > 1 && box.h > HEAD * 2 ? HEAD : 0;
      return (
        <div key={g.key} className={g.kids.length > 1 ? 'map-group' : undefined} style={{ position: 'absolute', left: box.x, top: box.y, width: box.w, height: box.h }}>
          {head > 0 && <div className="map-head el">{g.name}, {format(total(g.kids))}</div>}
          {tiles(g.kids, g.kids.map(value), { x: 0, y: head, w: box.w, h: box.h - head })}
        </div>
      );
    });
    return [...drawn, groups.rest && others(shown.slice(groups.boxes.length).flatMap((g) => g.kids), groups.rest)];
  };

  return (
    <section className="pn map">
      {children}
      {/* One element in every mode, so that it keeps being measured. */}
      <div ref={ref} className={mode === 'bars' ? 'bars' : undefined} style={mode === 'bars' ? undefined : { position: 'relative', height: HEIGHT }}>
        {every.length === 0 && <p className="mu">{t('tasks.mapEmpty', { metric })}</p>}
        {every.length > 0 && (mode !== 'bars' ? picture() : every.slice(0, BARS).map((c) => (
          <button key={c.key} className="bar-row" data-sel={c.key === selected ? '1' : undefined} onClick={() => onSelect(c.key)}>
            <span className="el">{c.title}</span>
            <span className="track"><i data-step={step(c.cpu)} style={{ width: `${(value(c) / value(every[0]!)) * 100}%` }} /></span>
            <span>{format(value(c))}</span>
          </button>
        )))}
      </div>
      <div className="legend mu sm">
        <span>{t('tasks.mapSize', { metric })}</span>
        <span>{t('tasks.mapColor')} {[0, 1, 2, 3].map((n) => <i key={n} data-step={n} />)} {t('tasks.mapHigh')}</span>
      </div>
    </section>
  );
}
