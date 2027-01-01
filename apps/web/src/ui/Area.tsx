/** A line over a quiet fill; `null` leaves a gap. `length` is how many values fill the whole width, the newest at the right. */
export function Area({ values, length = values.length, children }: { values: (number | null)[]; length?: number; children?: React.ReactNode }) {
  const peak = Math.max(1, ...values.map((v) => v ?? 0)) * 1.1;
  const from = length - values.length;
  const points = values.flatMap((v, i) => (v === null ? [] : [[from + i + 0.5, 60 - (v / peak) * 56] as const]));
  const line = points.map(([x, y]) => `${x},${y}`).join('L');
  return (
    <svg className="curve" viewBox={`0 0 ${Math.max(1, length)} 60`} preserveAspectRatio="none" aria-hidden="true">
      {children}
      {points.length > 1 && <path className="area" d={`M${line}L${points.at(-1)![0]},60L${points[0]![0]},60Z`} />}
      {points.length > 1 && <path fill="none" stroke="var(--ice)" strokeWidth="1.6" vectorEffect="non-scaling-stroke" d={`M${line}`} />}
    </svg>
  );
}
