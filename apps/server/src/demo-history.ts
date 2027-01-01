// Invented drive history and checks for the demo mode.
import type { Monitor, Storage, StorageReport } from '@lamplight/schema';
import { StorageHistory } from './storage.ts';
import { Store } from './store.ts';
import { UptimeChecks } from './uptime.ts';

const TB = 1000 ** 4;
const HOUR = 3600;

/** A day and a half of drive life, written the way an agent would report it. */
export function demoStorage(now = Math.floor(Date.now() / 1000)): (range: number) => Omit<Storage, 'now'> {
  const history = new StorageHistory(new Store(':memory:'));
  const minute = now - (now % 60);
  const report: StorageReport = {
    volumes: [
      { name: 'big', type: 'btrfs', total: 16 * TB, used: 11.4 * TB, disks: [{ name: 'sda', rotational: true }, { name: 'sdb', rotational: true }] },
      { name: 'fast', type: 'btrfs', total: 2 * TB, used: 0.76 * TB, disks: [{ name: 'nvme0n1', rotational: false }, { name: 'nvme1n1', rotational: false }] },
    ],
    raid: [
      { name: 'md1', level: 'raid1', members: ['sda', 'sdb'], total: 2, active: 2 },
      { name: 'md2', level: 'raid1', members: ['nvme0n1', 'nvme1n1'], total: 2, active: 2 },
    ],
    activity: [],
    wakes: [],
    minutes: [],
  };
  const stretch = (hoursAgo: number, minutes: number, who: string, woke: boolean, path: string, disks = ['sda', 'sdb']) => {
    const start = minute - Math.round(hoursAgo * 60) * 60;
    for (const disk of disks) {
      for (let m = 0; m < minutes; m++) report.activity.push({ disk, minute: start + m * 60, who, bytes: 1e6, requests: 5 });
      if (woke) report.wakes.push({ disk, at: start, idle: HOUR, who, causes: [{ kind: 'open', who, path }] });
    }
  };
  for (const h of [3, 7, 11, 15]) stretch(h, 21, 'uploader', true, '/mnt/big/documents/inbox');
  stretch(20, 140, 'sabnzbd', true, '/mnt/big/downloads');
  stretch(17, 40, 'jellyfin', true, '/mnt/big/media/films');
  stretch(1, 55, 'jellyfin', true, '/mnt/big/media/series');
  for (const h of [2, 5, 9, 13, 17, 21]) stretch(h, 4, h % 2 ? 'game-meadow' : 'notes-db-1', false, '', ['nvme0n1', 'nvme1n1']);
  for (let m = minute - 36 * HOUR; m <= minute; m += 60) history.report({ ...report, activity: [], wakes: [], minutes: [m] }, m);
  history.report(report, now);
  return (range) => history.read(range, now);
}

export function demoUptime(now = Math.floor(Date.now() / 1000)): UptimeChecks {
  const store = new Store(':memory:');
  const checks = new UptimeChecks(store, async (m: Monitor) => (m.name === 'Chat bot' ? { up: false, reason: 'no answer' } : { up: true, ms: 12 + m.name.length * 3 }));
  const names = ['Jellyfin', 'Chat bot', 'Palworld', 'Home Assistant', 'Nextcloud', 'Pi-hole', 'Seerr', 'SABnzbd', 'media.example.net', 'files.example.net'];
  names.forEach((name, i) => {
    const site = name.includes('.');
    const monitor = checks.add({ name, kind: 'http', target: `http://${site ? name : `demo-${i}.example.net`}`, group: site ? 'sites' : 'services' })!;
    // Half-hourly values are enough to fill the pictures.
    // The services answer at different speeds and stumble at different times.
    store.db.exec('BEGIN');
    for (let at = now - 90 * 86_400; at < now - 60; at += 1800) {
      const down = (Math.floor(at / 1800) + i * 131) % 701 < 2;
      checks.record(monitor.id, down ? { up: false, reason: 'no answer' } : { up: true, ms: 12 + i * 9 + ((Math.floor(at / 1800) * 13 + i) % 11) + ((Math.floor(at / 86_400) * 5 + i) % 9 === 0 ? 40 : 0) }, at);
    }
    if (name === 'Chat bot') for (const at of [now - 7200, now - 7170]) checks.record(monitor.id, { up: false, reason: 'no answer' }, at);
    store.db.exec('COMMIT');
  });
  return checks;
}
