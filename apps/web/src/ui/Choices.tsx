/** Quiet buttons of which one is chosen. */
export function Choices<T extends string>({ label, list, chosen, text, onPick }: { label: string; list: readonly T[]; chosen: T; text: (x: T) => string; onPick: (x: T) => void }) {
  return (
    <div className="choices" role="group" aria-label={label}>
      {list.map((x) => <button key={x} className="nav" data-on={chosen === x ? '1' : '0'} aria-pressed={chosen === x} onClick={() => onPick(x)}>{text(x)}</button>)}
    </div>
  );
}

/** A name, a figure and a bar that compares it with the others. */
export function Meter({ name, value, sub, share, level }: { name: string; value: string; sub?: string; share: number; level?: 'top' | 'some' }) {
  return (
    <div className="meter" data-tone={level}>
      <div className="row-line"><span className="el strong">{name}</span><span className="mu nowrap">{value}</span></div>
      {sub && <div className="mu sm">{sub}</div>}
      <div className="bar"><i style={{ width: `${Math.min(1, share) * 100}%` }} /></div>
    </div>
  );
}
