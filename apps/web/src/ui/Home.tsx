import type { HomeItem } from '@lamplight/schema';
import { useState } from 'react';
import { api } from '../api.ts';
import { count, t } from '../i18n.ts';
import { usePoll } from '../usePoll.ts';

/** What Home Assistant says in one fixed word. */
const STATES = new Set(['open', 'closed', 'locked', 'unlocked', 'motion', 'quiet', 'opening', 'closing', 'locking', 'unlocking', 'jammed']);

/** Rooms, switches and scenes from Home Assistant. */
export function Home() {
  const [choosing, setChoosing] = useState(false);
  const [failed, setFailed] = useState(false);
  const { data, reload } = usePoll(() => api.home(), 'home', 5000);

  if (!data) return <p className="mu">{t('service.loading')}</p>;
  if (!data.connected) {
    return (
      <>
        <h1 className="h1">{t('nav.home')}</h1>
        <p className="pn">{t('home.connect')} <a href="#services">{t('nav.services')}</a></p>
      </>
    );
  }

  const hidden = new Set(data.hidden);
  const things = data.rooms.flatMap((room) => room.items.filter((i) => !hidden.has(i.id)).map((i) => ({ ...i, room: room.name })));
  // What lets someone in comes first, then what stands open.
  const doors = things.filter((i) => i.id.startsWith('lock.') || i.open).sort((a, b) => Number(b.id.startsWith('lock.')) - Number(a.id.startsWith('lock.')));
  const closed = !doors.length && things.some((i) => i.open !== undefined || i.value === 'closed');
  const lights = data.rooms.flatMap((r) => r.items).filter((i) => i.id.startsWith('light.') && i.on).length;
  const send = async (request: Promise<unknown>) => {
    setFailed(false);
    await request.catch(() => setFailed(true));
    reload();
  };
  const value = (i: HomeItem) =>
    i.on === undefined ? (STATES.has(i.value ?? '') ? t(`home.is.${i.value}`) : i.value) : i.level !== undefined ? `${Math.round(i.level * 100)}%` : t(i.on ? 'home.on' : 'home.off');

  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="h1">{data.error ? t('home.failed') : lights ? count('home.lights', lights) : t('home.dark')}</h1>
          <p className="mu lead">
            {data.error ?? (choosing ? t('home.choosing') : closed ? t('home.closed') : doors.slice(0, 4).map((i) => `${i.name}${i.room ? ` (${i.room})` : ''} ${value(i)}`).join(', '))}
          </p>
        </div>
        <button className="b" onClick={() => setChoosing(!choosing)}>{t(choosing ? 'edit.done' : 'home.choose')}</button>
      </div>
      {failed && <p role="alert" className="notice">{t('error.failed')}</p>}
      {data.scenes.length > 0 && (
        <div className="scenes">
          {data.scenes.filter((s) => choosing || !hidden.has(s.id)).map((s) => (
            <button key={s.id} className="pn scene" aria-pressed={!!s.on} data-off={hidden.has(s.id) ? '1' : undefined}
              onClick={() => send(choosing ? api.hideHome(hidden.has(s.id) ? data.hidden.filter((h) => h !== s.id) : [...data.hidden, s.id]) : api.control(s.id))}>
              {s.name}
            </button>
          ))}
        </div>
      )}
      <div className="cards">
        {data.rooms.map((room) => {
          const items = room.items.filter((i) => choosing || !hidden.has(i.id));
          if (!items.length && !room.value) return null;
          return (
            <section key={room.energy ? 'energy' : room.name} className="pn">
              <div className="row-line baseline"><h2 className="h2">{room.energy ? t('home.energy') : room.name || t('home.other')}</h2><strong className="mid">{room.value}</strong></div>
              {items.map((i) => (
                <div key={i.id} className="thing" data-off={hidden.has(i.id) ? '1' : undefined}>
                  <div className="row-main">
                    <div className="row-line"><span className="el">{i.name}</span><span className="mu">{value(i)}</span></div>
                    {i.level !== undefined && <div className="bar"><i style={{ width: `${i.level * 100}%` }} /></div>}
                  </div>
                  {choosing ? (
                    <button className="b s" onClick={() => send(api.hideHome(hidden.has(i.id) ? data.hidden.filter((h) => h !== i.id) : [...data.hidden, i.id]))}>
                      {t(hidden.has(i.id) ? 'home.show' : 'home.hide')}
                    </button>
                  ) : i.on !== undefined && (
                    <button className="switch" role="switch" aria-checked={i.on} aria-label={i.name} onClick={() => send(api.control(i.id))}><i /></button>
                  )}
                </div>
              ))}
            </section>
          );
        })}
      </div>
    </>
  );
}
