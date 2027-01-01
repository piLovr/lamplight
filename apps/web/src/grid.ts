// The arithmetic of the widget grid. Widgets with a fixed place are "big",
// the others "flow" into the free cells in order. Nothing here touches the page.
import type { Layout, Size } from '@lamplight/schema';

export const GAP = 12;
export const ROW = 174;
export const DIM: Record<Size, [number, number]> = { s: [1, 1], w: [2, 1], l: [2, 2], x: [3, 2] };

export type Cols = 2 | 4 | 6;
export type Sizes = Record<string, Size>;
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const columns = (width: number): Cols => (width > 1080 ? 6 : width > 660 ? 4 : 2);

export const dim = (size: Size, cols: Cols) => ({ w: Math.min(DIM[size][0], cols), h: DIM[size][1] });

/** A drag this long counts; anything shorter is a shaky hand. */
const SLACK = 30;

/** The size a corner drag asks for: every started cell counts in its direction. */
export function dragged(current: Size, allowed: Size[], cols: Cols, dx: number, dy: number, cell: number, row: number): Size {
  const start = dim(current, cols);
  const steps = (d: number, unit: number) => Math.sign(d) * Math.ceil(Math.max(0, Math.abs(d) - SLACK) / unit);
  const w = start.w + steps(dx, cell);
  const h = start.h + steps(dy, row);
  if (w === start.w && h === start.h) return current;
  const off = (s: Size) => Math.hypot(dim(s, cols).w - w, dim(s, cols).h - h);
  // On a tie the drag meant a change.
  return [...allowed].sort((a, b) => off(a) - off(b) || Number(a === current) - Number(b === current))[0]!;
}

const hit = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

const copy = (l: Layout): Layout => ({
  big: Object.fromEntries(Object.entries(l.big).map(([k, v]) => [k, { ...v }])),
  flow: l.flow.slice(),
});

/** Where every widget ends up, and how many rows that takes. */
export function solve(layout: Layout, sizes: Sizes, cols: Cols) {
  const pos: Record<string, Box> = {};
  const taken = new Set<string>();
  let rows = 0;
  const put = (id: string, x: number, y: number, d: { w: number; h: number }) => {
    pos[id] = { x, y, ...d };
    for (let i = 0; i < d.w; i++) for (let j = 0; j < d.h; j++) taken.add(`${x + i},${y + j}`);
    rows = Math.max(rows, y + d.h);
  };
  for (const [id, at] of Object.entries(layout.big)) {
    const d = dim(sizes[id] ?? 's', cols);
    put(id, Math.min(at.x, cols - d.w), at.y, d);
  }
  let c = 0;
  for (const id of layout.flow) {
    while (taken.has(`${c % cols},${Math.floor(c / cols)}`)) c++;
    put(id, c % cols, Math.floor(c / cols), { w: 1, h: 1 });
  }
  return { pos, rows };
}

/** Places widgets, in the given order, into the first place they fit. */
export function arrange(ids: string[], sizes: Sizes, cols: Cols, keep = false): Layout {
  const layout: Layout = { big: {}, flow: [] };
  const taken: Box[] = [];
  for (const id of ids) {
    const size = sizes[id] ?? 's';
    const d = dim(size, cols);
    search: for (let y = 0; ; y++) {
      for (let x = 0; x + d.w <= cols; x++) {
        const box = { x, y, ...d };
        if (taken.some((o) => hit(box, o))) continue;
        taken.push(box);
        if (size === 's' && !keep) layout.flow.push(id);
        else layout.big[id] = { x, y };
        break search;
      }
    }
  }
  return layout;
}

/** Removes rows that nothing uses. */
export function tidy(layout: Layout, sizes: Sizes, cols: Cols): Layout {
  const { pos, rows } = solve(layout, sizes, cols);
  const used = new Set<number>();
  for (const p of Object.values(pos)) for (let j = 0; j < p.h; j++) used.add(p.y + j);
  const big: Layout['big'] = {};
  for (const [id, at] of Object.entries(layout.big)) {
    let empty = 0;
    for (let y = 0; y < at.y; y++) if (!used.has(y) && y < rows) empty++;
    big[id] = { x: at.x, y: at.y - empty };
  }
  return { big, flow: layout.flow };
}

/** Pushes aside whatever the widget `id` now covers, as little as possible. */
function settle(layout: Layout, id: string, sizes: Sizes, cols: Cols, from?: { x: number; y: number }): Layout {
  const box = (k: string): Box => ({ ...layout.big[k]!, ...dim(sizes[k] ?? 's', cols) });
  const others = (k: string) => Object.keys(layout.big).filter((o) => o !== k);
  const free = (b: Box, k: string) => b.x >= 0 && b.x + b.w <= cols && b.y >= 0 && !others(k).some((o) => hit(b, box(o)));
  const push = (k: string, depth: number) => {
    const covered = others(k).filter((o) => hit(box(k), box(o))).sort((a, b) => layout.big[a]!.y - layout.big[b]!.y);
    for (const o of covered) {
      if (!hit(box(k), box(o))) continue;
      const d = dim(sizes[o] ?? 's', cols);
      const at = layout.big[o]!;
      let best: { b: Box; cost: number } | undefined;
      // The place the moved widget came from is the natural one to swap into.
      if (from && depth === 0 && free({ ...from, ...d }, o)) best = { b: { ...from, ...d }, cost: 0 };
      if (!best) {
        for (let y = Math.max(0, at.y - 2); y <= at.y + 3; y++) {
          for (let x = 0; x + d.w <= cols; x++) {
            const cost = Math.abs(y - at.y) * 1.4 + Math.abs(x - at.x);
            const b = { x, y, ...d };
            if (cost <= 3.5 && (!best || cost < best.cost) && free(b, o)) best = { b, cost };
          }
        }
      }
      if (best) layout.big[o] = { x: best.b.x, y: best.b.y };
      else {
        layout.big[o] = { x: at.x, y: layout.big[k]!.y + box(k).h };
        push(o, depth + 1);
      }
    }
  };
  push(id, 0);
  return layout;
}

export function move(base: Layout, sizes: Sizes, id: string, x: number, y: number, cols: Cols): Layout {
  const layout = copy(base);
  const start = solve(base, sizes, cols).pos;
  const d = dim(sizes[id] ?? 's', cols);
  x = Math.max(0, Math.min(cols - d.w, x));
  y = Math.max(0, y);
  const from = layout.big[id];
  if (from) {
    layout.big[id] = { x, y };
    return tidy(settle(layout, id, sizes, cols, { ...from }), sizes, cols);
  }
  const at = layout.flow.find((f) => start[f]!.x === x && start[f]!.y === y);
  if (at && at !== id) {
    const i = layout.flow.indexOf(at);
    layout.flow = layout.flow.filter((f) => f !== id);
    layout.flow.splice(i, 0, id);
  } else if (!at && !Object.keys(layout.big).some((b) => hit(start[b]!, { x, y, w: 1, h: 1 }))) {
    layout.flow = [...layout.flow.filter((f) => f !== id), id];
  }
  return layout;
}

export function resize(base: Layout, sizes: Sizes, id: string, size: Size, cols: Cols, keep: boolean): { layout: Layout; sizes: Sizes } {
  const next = { ...sizes, [id]: size };
  const layout = copy(base);
  const start = solve(base, sizes, cols).pos;
  const at = start[id]!;
  layout.flow = layout.flow.filter((f) => f !== id);
  if (size === 's' && !keep) {
    delete layout.big[id];
    const i = layout.flow.filter((f) => start[f]!.y < at.y || (start[f]!.y === at.y && start[f]!.x < at.x)).length;
    layout.flow.splice(i, 0, id);
    return { layout: tidy(layout, next, cols), sizes: next };
  }
  layout.big[id] = { x: Math.min(at.x, cols - dim(size, cols).w), y: at.y };
  return { layout: tidy(settle(layout, id, next, cols), next, cols), sizes: next };
}

/** Switches between flowing small widgets and fixed places for all. */
export function setGaps(base: Layout, sizes: Sizes, cols: Cols, keep: boolean): Layout {
  const { pos } = solve(base, sizes, cols);
  const layout = copy(base);
  if (keep) {
    for (const id of layout.flow) layout.big[id] = { x: pos[id]!.x, y: pos[id]!.y };
    layout.flow = [];
  } else {
    layout.flow = Object.keys(pos)
      .filter((id) => (sizes[id] ?? 's') === 's')
      .sort((a, b) => pos[a]!.y - pos[b]!.y || pos[a]!.x - pos[b]!.x);
    for (const id of layout.flow) delete layout.big[id];
  }
  return layout;
}

/**
 * The layout to show: the saved one for this width, or one derived from the
 * wide layout. Widgets that came or went since it was saved are handled.
 */
export function layoutFor(
  saved: Partial<Record<'2' | '4' | '6', Layout>>, ids: string[], sizes: Sizes, cols: Cols, keep: boolean,
): Layout {
  const present = new Set(ids);
  const own = saved[`${cols}`] ?? saved['6'];
  if (!own) return arrange(ids, sizes, cols, keep);
  const layout: Layout = {
    big: Object.fromEntries(Object.entries(own.big).filter(([id]) => present.has(id))),
    flow: own.flow.filter((id) => present.has(id)),
  };
  if (!saved[`${cols}`]) {
    const { pos } = solve(layout, sizes, 6);
    const order = Object.keys(pos).sort((a, b) => pos[a]!.y - pos[b]!.y || pos[a]!.x - pos[b]!.x);
    return arrange([...order, ...ids.filter((id) => !pos[id])], sizes, cols, keep);
  }
  for (const id of ids) {
    if (layout.big[id] || layout.flow.includes(id)) continue;
    if ((sizes[id] ?? 's') === 's' && !keep) layout.flow.push(id);
    else layout.big[id] = { x: 0, y: solve(layout, sizes, cols).rows };
  }
  return tidy(layout, sizes, cols);
}

/**
 * The layout with the wanted widgets on top, for showing only. Filling up
 * closes ranks; leaving free keeps the others' places below the lifted ones.
 */
export function lift(layout: Layout, sizes: Sizes, cols: Cols, keep: boolean, wanted: ReadonlySet<string>): Layout {
  if (!wanted.size) return layout;
  const { pos } = solve(layout, sizes, cols);
  const order = Object.keys(pos).sort((a, b) => pos[a]!.y - pos[b]!.y || pos[a]!.x - pos[b]!.x);
  const first = order.filter((id) => wanted.has(id));
  const rest = order.filter((id) => !wanted.has(id));
  if (!keep) return arrange([...first, ...rest], sizes, cols);
  const top = arrange(first, sizes, cols, true);
  const below = solve(top, sizes, cols).rows;
  for (const id of rest) top.big[id] = { x: pos[id]!.x, y: pos[id]!.y + below };
  return tidy(top, sizes, cols);
}
