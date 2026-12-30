export interface Box { x: number; y: number; w: number; h: number }

/** Squarified treemap: areas follow the values, tiles stay close to square. Values must be sorted, largest first. */
export function treemap(values: number[], area: Box): Box[] {
  const total = values.reduce((a, b) => a + b, 0);
  const sizes = values.map((v) => (total ? (v / total) * area.w * area.h : 0));
  const out: Box[] = [];
  let { x, y, w, h } = area;
  const worst = (row: number[], side: number) => {
    const sum = row.reduce((a, b) => a + b, 0);
    return Math.max((side * side * Math.max(...row)) / (sum * sum), (sum * sum) / (side * side * Math.min(...row)));
  };
  for (let i = 0; i < sizes.length; ) {
    const side = Math.min(w, h);
    const row = [sizes[i++]!];
    while (i < sizes.length && worst([...row, sizes[i]!], side) <= worst(row, side)) row.push(sizes[i++]!);
    const sum = row.reduce((a, b) => a + b, 0);
    const thick = side ? sum / side : 0;
    let along = 0;
    for (const size of row) {
      const length = thick ? size / thick : 0;
      out.push(w >= h ? { x, y: y + along, w: thick, h: length } : { x: x + along, y, w: length, h: thick });
      along += length;
    }
    if (w >= h) { x += thick; w -= thick; } else { y += thick; h -= thick; }
  }
  return out;
}

export interface Fitted { boxes: Box[]; rest?: Box }

/**
 * A treemap in which every tile can be read: the smallest values share one tile
 * until all others are at least `min` large. `boxes` match the first values.
 */
export function fitted(values: number[], area: Box, min = { w: 52, h: 32 }): Fitted {
  const total = values.reduce((a, b) => a + b, 0);
  for (let kept = values.length; ; kept--) {
    const left = values.slice(kept).reduce((a, b) => a + b, 0);
    const list = values.slice(0, kept).map((value, i) => ({ value, i }));
    // The shared tile needs room for its own label too.
    if (kept < values.length) list.push({ value: Math.max(left, total * 0.02), i: kept });
    list.sort((a, b) => b.value - a.value);
    const boxes = treemap(list.map((x) => x.value), area);
    if (kept > 0 && !boxes.every((b) => b.w >= min.w && b.h >= min.h)) continue;
    const out: Box[] = [];
    list.forEach((x, n) => (out[x.i] = boxes[n]!));
    return { boxes: out.slice(0, kept), rest: kept < values.length ? out[kept] : undefined };
  }
}
