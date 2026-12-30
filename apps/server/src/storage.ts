// The volumes as the agent last saw them, and what happened on the drives.
import type { Attention, Storage, StorageReport, VolumeInfo } from '@lamplight/schema';
import type { Store } from './store.ts';

const KEEP = 90 * 86_400;
/** Quiet this long, two stretches of activity are drawn apart. */
const JOIN = 120;
/** The agent reports once a minute; after this much silence there is a gap. */
const GAP = 180;

const t = (key: string, params: Record<string, string | number> = {}) => ({ t: key, ...params });

export class StorageHistory {
  #store: Store;

  constructor(store: Store) {
    this.#store = store;
    store.db.exec(`
      CREATE TABLE IF NOT EXISTS activity (disk TEXT, minute INTEGER, who TEXT, bytes INTEGER, requests INTEGER, PRIMARY KEY (disk, minute, who));
      CREATE TABLE IF NOT EXISTS wake (disk TEXT, at INTEGER, idle INTEGER, who TEXT, causes TEXT, PRIMARY KEY (disk, at));
      CREATE TABLE IF NOT EXISTS heard (minute INTEGER PRIMARY KEY);
    `);
  }

  report(report: StorageReport, now = Math.floor(Date.now() / 1000)): void {
    const db = this.#store.db;
    db.exec('BEGIN');
    try {
      // A minute can arrive in two parts, so amounts are added.
      const activity = db.prepare(`INSERT INTO activity VALUES (?, ?, ?, ?, ?)
        ON CONFLICT DO UPDATE SET bytes = bytes + excluded.bytes, requests = requests + excluded.requests`);
      for (const a of report.activity) activity.run(a.disk, a.minute, a.who, a.bytes, a.requests);
      const wake = db.prepare('INSERT OR IGNORE INTO wake VALUES (?, ?, ?, ?, ?)');
      for (const w of report.wakes) wake.run(w.disk, w.at, w.idle, w.who, JSON.stringify(w.causes));
      const heard = db.prepare('INSERT OR IGNORE INTO heard VALUES (?)');
      for (const minute of report.minutes) heard.run(minute);
      for (const [table, column] of [['activity', 'minute'], ['wake', 'at'], ['heard', 'minute']]) {
        db.prepare(`DELETE FROM ${table} WHERE ${column} < ?`).run(now - KEEP);
      }
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    this.#store.set('volumes', { volumes: report.volumes, raid: report.raid });
  }

  volumes(): VolumeInfo[] {
    const last = this.#store.get<Pick<StorageReport, 'volumes' | 'raid'>>('volumes');
    return (last?.volumes ?? []).map((v) => {
      // The array all of whose members lie below this volume.
      const raid = last!.raid.find((r) => r.members.length && r.members.every((m) => v.disks.some((d) => d.name === m)));
      return raid ? { ...v, raid: { level: raid.level, total: raid.total, active: raid.active } } : v;
    });
  }

  read(seconds: number, now = Math.floor(Date.now() / 1000)): Omit<Storage, 'now'> {
    const db = this.#store.db;
    const from = now - seconds;
    const disks = new Map<string, Storage['disks'][number] & { share: Map<string, number> }>();
    const disk = (name: string) => {
      let d = disks.get(name);
      if (!d) disks.set(name, (d = { name, busy: [], wakes: [], share: new Map() }));
      return d;
    };
    for (const v of this.volumes()) for (const d of v.disks) disk(d.name);

    const rows = db.prepare('SELECT disk, minute, who, requests FROM activity WHERE minute >= ? ORDER BY disk, minute').all(from);
    for (const row of rows as { disk: string; minute: number; who: string; requests: number }[]) {
      const d = disk(row.disk);
      let last = d.busy.at(-1);
      if (!last || row.minute - last.to > JOIN) {
        d.busy.push((last = { from: row.minute, to: row.minute + 60, who: row.who }));
        d.share.clear();
      }
      last.to = Math.max(last.to, row.minute + 60);
      d.share.set(row.who, (d.share.get(row.who) ?? 0) + row.requests);
      last.who = [...d.share].sort((a, b) => b[1] - a[1])[0]![0];
    }

    const counts = new Map<string, number>();
    const wakes = db.prepare('SELECT * FROM wake WHERE at >= ? ORDER BY at').all(from) as
      { disk: string; at: number; idle: number; who: string; causes: string }[];
    const seen: { at: number; who: string }[] = [];
    for (const w of wakes) {
      const causes = JSON.parse(w.causes) as Storage['disks'][number]['wakes'][number]['causes'];
      // The kernel writes on behalf of someone; a file access says who.
      const who = w.who.startsWith('kernel') ? (causes[0]?.who ?? w.who) : w.who;
      disk(w.disk).wakes.push({ at: w.at, idle: w.idle, who, causes });
      // Both drives of a mirror waking together are one wake-up.
      if (!seen.some((s) => s.who === who && Math.abs(s.at - w.at) < 30)) {
        seen.push({ at: w.at, who });
        counts.set(who, (counts.get(who) ?? 0) + 1);
      }
    }

    const gaps: Storage['gaps'] = [];
    const first = (db.prepare('SELECT MIN(minute) AS m FROM heard').get() as { m: number | null }).m;
    if (first !== null) {
      let previous = Math.max(from, first);
      for (const { minute } of db.prepare('SELECT minute FROM heard WHERE minute >= ? ORDER BY minute').all(previous) as { minute: number }[]) {
        if (minute - previous > GAP) gaps.push({ from: previous, to: minute });
        previous = minute;
      }
      if (now - previous > GAP) gaps.push({ from: previous, to: now });
    }

    return {
      from, to: now, volumes: this.volumes(), gaps,
      disks: [...disks.values()].map(({ share: _, ...d }) => d).sort((a, b) => a.name.localeCompare(b.name)),
      wakers: [...counts].map(([who, count]) => ({ who, count })).sort((a, b) => b.count - a.count),
    };
  }

  attention(): Attention[] {
    return warnings(this.volumes());
  }
}

export function warnings(volumes: VolumeInfo[]): Attention[] {
  return volumes.flatMap((v) => {
    const out: Attention[] = [];
    if (v.raid && v.raid.active < v.raid.total) {
      out.push({ id: `raid.${v.name}`, level: 'error', title: t('alert.raid', { name: v.name }), text: t('alert.raidText', { active: v.raid.active, total: v.raid.total }), actions: [] });
    }
    const used = v.total ? Math.floor((v.used / v.total) * 100) : 0;
    if (used >= 90) {
      out.push({ id: `full.${v.name}`, level: used >= 97 ? 'error' : 'warning', title: t('alert.full', { name: v.name, percent: used }), text: t('alert.fullText'), actions: [] });
    }
    return out;
  });
}
