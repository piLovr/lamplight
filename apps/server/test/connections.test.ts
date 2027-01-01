import { byAddress, page } from '../src/connections.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadCatalog } from '../src/catalog.ts';
import { Connections, loadConnectors, secretKey } from '../src/connections.ts';
import type { Fetch } from '../src/connections.ts';
import { Store } from '../src/store.ts';

const dir = fileURLToPath(new URL('../../../services', import.meta.url));
const connectors = await loadConnectors(dir, loadCatalog(dir));
const queue = { queue: { paused: false, kbpersec: '0', noofslots: 0, slots: [] } };

test('secrets are stored encrypted and never listed', async () => {
  const store = new Store(':memory:');
  const request: Fetch = async () => new Response(JSON.stringify(queue));
  const connections = new Connections(store, connectors, secretKey(), request);
  const added = await connections.add('sabnzbd', '', { url: 'http://service', apiKey: 'very-secret' });
  assert.equal(added!.error, undefined);
  assert.ok(!JSON.stringify(store.get('connections')).includes('very-secret'));
  assert.ok(!JSON.stringify(connections.list()).includes('very-secret'));
  assert.equal(connections.state(Date.now()).widgets[0]!.title, 'SABnzbd');
  assert.equal(await connections.run(added!.id, 'pause'), 'ok');
  assert.equal(await connections.run(added!.id, 'delete'), 'unknown');
  connections.remove(added!.id);
  assert.equal(connections.state(Date.now()).widgets.length, 0);
});

test('a service that fails says so, without address or key', async () => {
  const request: Fetch = async (url) => {
    if (url.startsWith('http://down')) throw new Error(`cannot reach ${url}`);
    return new Response(JSON.stringify(queue));
  };
  const connections = new Connections(new Store(':memory:'), connectors, secretKey(), request);
  await connections.add('sabnzbd', 'Good', { url: 'http://up', apiKey: 'k' });
  const bad = await connections.add('sabnzbd', 'Bad', { url: 'http://down', apiKey: 'very-secret' });
  assert.equal(bad!.error, 'no answer');
  const { widgets } = connections.state(Date.now());
  assert.deepEqual(widgets.map((w) => w.level), [undefined, 'warning']);
  assert.ok(!JSON.stringify(widgets).includes('very-secret'));
});

test('incomplete or odd access data is refused', async () => {
  const connections = new Connections(new Store(':memory:'), connectors, secretKey());
  assert.equal(await connections.add('sabnzbd', '', { url: 'http://service' }), undefined);
  assert.equal(await connections.add('sabnzbd', '', { url: 'file:///etc/passwd', apiKey: 'k' }), undefined);
  assert.equal(await connections.add('nothing', '', { url: 'http://service' }), undefined);
});

test('the host name Docker gives is asked for by address', async () => {
  const find = async () => '192.0.2.7';
  assert.equal(await byAddress('http://host.docker.internal:8080/api?a=1', find), 'http://192.0.2.7:8080/api?a=1');
  assert.equal(await byAddress('http://nas:8080/api', find), 'http://nas:8080/api');
  assert.equal(await byAddress('https://host.docker.internal/api', find), 'https://host.docker.internal/api');
});

test('how often a service is asked can be set, within limits', () => {
  const store = new Store(':memory:');
  store.set('connections', [{ id: 'a', service: 'x', name: 'x', sealed: '' }]);
  const connections = new Connections(store, new Map(), Buffer.alloc(32));
  assert.equal(connections.fastest(), 10_000);
  assert.ok(connections.setRefresh('a', 100));
  assert.equal(connections.fastest(), 500);
  assert.equal(connections.setRefresh('b', 1000), false);
});

test('a page address carries no password and no question', () => {
  assert.equal(page('http://me:pw@nas:8096/web/?key=1'), 'http://nas:8096/web');
  assert.equal(page('javascript:alert(1)'), undefined);
});

test('several calendars become one widget, each with its name', async () => {
  const day = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10).replaceAll('-', '');
  const request: Fetch = async (url) => new Response(
    `BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:1\r\nDTSTART;VALUE=DATE:${day}\r\nSUMMARY:${url.includes('one') ? 'Dentist' : 'Lecture'}\r\nEND:VEVENT\r\nEND:VCALENDAR`);
  const connections = new Connections(new Store(':memory:'), connectors, secretKey(), request);
  await connections.add('calendar', 'Private', { url: 'https://one.example.net/a.ics' });
  assert.deepEqual(connections.state(Date.now()).widgets.map((w) => w.id), ['calendar']);
  await connections.add('calendar', 'Work', { url: 'webcal://two.example.net/b.ics' });
  const merged = connections.state(Date.now()).widgets.find((w) => w.id === 'calendar')!;
  const body = merged.views[0]!.body;
  assert.ok(body.type === 'calendar');
  assert.deepEqual(body.events.map((e) => [e.title, e.source]).sort(), [['Dentist', 'Private'], ['Lecture', 'Work']]);
  assert.deepEqual(body.calendars!.map((c) => c.name), ['Private', 'Work']);
  assert.notEqual(body.calendars![0]!.color, body.calendars![1]!.color);
});

test('hiding something on the Home page takes it off the widget at once', async () => {
  const store = new Store(':memory:');
  const states = ['light.desk', 'light.shelf'].map((entity_id) => ({ entity_id, state: 'on', attributes: { friendly_name: entity_id } }));
  const all = new Connections(store, connectors, secretKey(), async () => new Response(JSON.stringify(states)));
  await all.add('home-assistant', '', { url: 'http://home:8123', token: 'x' });
  const titles = () => {
    const body = all.state(Date.now()).widgets[0]!.views[0]!.body;
    return body.type === 'list' && body.rows.map((r) => r.title);
  };
  assert.deepEqual(titles(), ['light.desk', 'light.shelf']);
  store.set('home.hidden', ['light.shelf']);
  await all.rehide();
  assert.deepEqual(titles(), ['light.desk']);
});

test('each calendar of Radicale, each subscription and Sonarr can be told apart', async () => {
  const day = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  const ics = (title: string) => `BEGIN:VCALENDAR\r\nX-WR-CALNAME:Family\r\nBEGIN:VEVENT\r\nUID:1\r\nDTSTART;VALUE=DATE:${day.replaceAll('-', '')}\r\nSUMMARY:${title}\r\nEND:VEVENT\r\nEND:VCALENDAR`;
  const entry = (path: string, name: string, color = '') => `<response><href>/sam/${path}/</href><propstat><prop><resourcetype><C:calendar/></resourcetype><displayname>${name}</displayname>${color}</prop></propstat></response>`;
  const request: Fetch = async (url) => {
    const { hostname, pathname } = new URL(url);
    if (hostname === 'broken.example.net') return new Response('', { status: 404 });
    if (hostname === 'feed.example.net') return new Response(ics('Dentist'));
    if (hostname === 'sonarr') return Response.json(pathname.endsWith('/calendar') ? [{ airDateUtc: `${day}T20:00:00Z`, seasonNumber: 1, episodeNumber: 2, series: { title: 'Northern Light' } }] : pathname.endsWith('/series') ? [] : { totalRecords: 0, records: [] });
    if (pathname === '/sam/') return new Response(`<multistatus>${entry('a', 'Family', '<I:calendar-color>#112233FF</I:calendar-color>')}${entry('b', 'Empty')}</multistatus>`);
    return new Response(pathname === '/sam/a/' ? ics('Party') : 'BEGIN:VCALENDAR\r\nEND:VCALENDAR');
  };
  const connections = new Connections(new Store(':memory:'), connectors, secretKey(), request);
  await connections.add('radicale', '', { url: 'http://radicale:5232', user: 'sam', password: 'x' });
  await connections.add('calendar', '', { url: 'https://feed.example.net/a.ics' });
  await connections.add('sonarr', '', { url: 'http://sonarr:8989', apiKey: 'x' });
  await connections.add('calendar', 'School', { url: 'https://broken.example.net/b.ics' });
  const { widgets } = connections.state(Date.now());
  assert.deepEqual(widgets.map((w) => w.title), [{ t: 'widget.calendar' }, 'Radicale', 'Sonarr']);
  const body = widgets[0]!.views[0]!.body;
  assert.ok(body.type === 'calendar');
  // Two calendars of one name stay apart, an empty one is there, and a broken one says so.
  assert.deepEqual(body.calendars!.map((c) => [c.name, c.error]), [['Family', undefined], ['Empty', undefined], ['Family 2', undefined], ['Sonarr', undefined], ['School', 'answered 404']]);
  assert.equal(body.calendars![0]!.color, '#112233');
  assert.deepEqual(body.events.map((e) => [e.title, e.source]), [['Party', 'Family'], ['Dentist', 'Family 2'], ['Northern Light S01E02', 'Sonarr']]);
});
