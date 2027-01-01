import type { Series, Text } from '@lamplight/schema';

/** What a stacked widget draws: the chosen series, with everything left out added to the rest. */
export function stack(series: Series[], points: number[][], out: string[], say: (text: Text) => string): { series: Series[]; points: number[][] } {
  const left = series.map((s) => out.includes(say(s.name)));
  const rest = series.findIndex((s) => s.rest);
  const folded = rest < 0 || left[rest] ? [] : series.flatMap((_, i) => (left[i] && i !== rest ? [i] : []));
  const value = (p: number[], i: number) => (p[i] ?? 0) + (i === rest ? folded.reduce((n, j) => n + (p[j] ?? 0), 0) : 0);
  const now = folded.reduce((n, i) => n + Number(series[i]!.now), Number(series[rest]?.now ?? 0));
  // The rest comes after those with a name, and only if there is any.
  const some = now > 0 || points.some((p) => value(p, rest) > 0);
  const kept = series.flatMap((_, i) => (left[i] || i === rest ? [] : [i]));
  const order = rest >= 0 && !left[rest] && some ? [...kept, rest] : kept;
  return {
    series: order.map((i) => (i === rest ? { ...series[i]!, now: typeof series[i]!.now === 'number' ? now : now >= 10 ? String(Math.round(now)) : now.toFixed(1) } : series[i]!)),
    points: points.map((p) => order.map((i) => value(p, i))),
  };
}
