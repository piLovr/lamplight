import type { Box } from './treemap.ts';

/** Circles whose areas follow the values, packed around the middle and scaled into the area. Largest first. */
export function bubbles(values: number[], area: Box): Box[] {
  const stretch = Math.min(3.2, area.w / area.h || 1);
  // Sizes are relative, so that the search below works for any unit.
  const total = values.reduce((a, b) => a + b, 0) || 1;
  const put: { x: number; y: number; r: number }[] = [];
  for (const value of values) {
    const r = Math.sqrt((value / total) * 40_000);
    let best = put.length ? undefined : { x: 0, y: 0 };
    for (let ring = 1; ring < 900 && !best; ring += 1.5) {
      for (let step = 0; step < 40; step++) {
        const angle = (step / 40) * Math.PI * 2 + ring;
        const x = Math.cos(angle) * ring * stretch;
        const y = Math.sin(angle) * ring;
        if (put.every((q) => Math.hypot(q.x - x, q.y - y) >= q.r + r + 1.2) && (!best || Math.hypot(x / stretch, y) < Math.hypot(best.x / stretch, best.y))) best = { x, y };
      }
    }
    put.push({ ...(best ?? { x: 0, y: 0 }), r });
  }
  const left = Math.min(...put.map((p) => p.x - p.r));
  const top = Math.min(...put.map((p) => p.y - p.r));
  const width = Math.max(...put.map((p) => p.x + p.r)) - left;
  const height = Math.max(...put.map((p) => p.y + p.r)) - top;
  const scale = Math.min(area.w / width, area.h / height) || 0;
  return put.map((p) => ({
    x: area.x + (area.w - width * scale) / 2 + (p.x - p.r - left) * scale,
    y: area.y + (area.h - height * scale) / 2 + (p.y - p.r - top) * scale,
    w: 2 * p.r * scale,
    h: 2 * p.r * scale,
  }));
}
