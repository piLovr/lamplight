// The drive history as single events: one per program and stretch of activity, for all drives of a volume together.
import type { Storage } from '@lamplight/schema';

export interface DriveEvent {
  id: string;
  /** Device names. */
  disks: string[];
  who: string;
  from: number;
  /** The same as `from` where only the wake-up itself was seen. */
  to: number;
  woke: boolean;
  /** Seconds the drive had rested before it was woken. */
  idle?: number;
  kind?: string;
  path?: string;
}

type Disk = Storage['disks'][number];

/** Activity is counted per minute, so a wake-up may lie a little before it. */
const NEAR = 120;

export function driveEvents(disks: Disk[]): DriveEvent[] {
  const events: DriveEvent[] = [];
  const add = (disk: string, e: Omit<DriveEvent, 'id' | 'disks'>) => {
    // Mirrored drives do the same at the same time; that is one event.
    const same = events.find((x) => x.who === e.who && e.from <= x.to + NEAR && e.to >= x.from - NEAR);
    if (!same) return void events.push({ ...e, id: `${disk}-${e.from}-${e.who}`, disks: [disk] });
    if (!same.disks.includes(disk)) same.disks.push(disk);
    same.from = Math.min(same.from, e.from);
    same.to = Math.max(same.to, e.to);
    if (e.woke && !same.woke) Object.assign(same, { woke: true, idle: e.idle, kind: e.kind, path: e.path });
  };
  for (const d of disks) for (const b of d.busy) add(d.name, { who: b.who, from: b.from, to: b.to, woke: false });
  for (const d of disks) for (const w of d.wakes) add(d.name, { who: w.who, from: w.at, to: w.at, woke: true, idle: w.idle, kind: w.causes[0]?.kind, path: w.causes[0]?.path });
  return events.sort((a, b) => a.from - b.from);
}

/** "HDD 1", "HDD 2", "SSD 1": what a person calls the drives, by device name. */
export function driveNames(volumes: Storage['volumes'], disks: Disk[]): Map<string, string> {
  const names = new Map<string, string>();
  const count = { HDD: 0, SSD: 0 };
  for (const d of volumes.flatMap((v) => v.disks)) {
    if (names.has(d.name)) continue;
    const kind = d.rotational ? 'HDD' : 'SSD';
    names.set(d.name, `${kind} ${++count[kind]}`);
  }
  for (const d of disks) if (!names.has(d.name)) names.set(d.name, d.name);
  return names;
}

/** The folder a program woke the drives for most often, and how many seconds lay between two times. */
export function habit(events: DriveEvent[], who: string): { path: string; every: number } | undefined {
  const mine = events.filter((e) => e.woke && e.who === who && e.path);
  const times = new Map<string, number[]>();
  for (const e of mine) times.set(e.path!, [...(times.get(e.path!) ?? []), e.from]);
  const [path, at] = [...times].sort((a, b) => b[1].length - a[1].length)[0] ?? [];
  if (!path || !at || at.length < 2) return undefined;
  return { path, every: (at[at.length - 1]! - at[0]!) / (at.length - 1) };
}
