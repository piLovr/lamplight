// An invented flat for the demo.
import type { Home } from '@lamplight/schema';

export function demoHome() {
  const home: Home = {
    scenes: [{ id: 'scene.evening', name: 'Evening' }, { id: 'scene.night', name: 'Good night' }],
    rooms: [
      { name: 'Living room', value: '21.4 °C', items: [{ id: 'light.lamp', name: 'Lamp', on: true, level: 0.6 }, { id: 'cover.blinds', name: 'Blinds', on: true, level: 0.4 }, { id: 'sensor.humidity', name: 'Humidity', value: '48 %' }] },
      { name: 'Kitchen', value: '20.1 °C', items: [{ id: 'light.ceiling', name: 'Ceiling light', on: false }, { id: 'switch.coffee', name: 'Coffee machine', on: true }, { id: 'binary_sensor.window', name: 'Window', value: 'closed' }] },
      { name: 'Hall', items: [{ id: 'light.hall', name: 'Hall light', on: true, level: 1 }, { id: 'lock.front', name: 'Front door', value: 'locked' }] },
    ],
  };
  return {
    read: () => ({ connected: true, ...home }),
    control: (id: string): 'ok' | 'unknown' => {
      if (home.scenes.some((s) => s.id === id)) return 'ok';
      const item = home.rooms.flatMap((r) => r.items).find((i) => i.id === id && i.on !== undefined);
      if (!item) return 'unknown';
      item.on = !item.on;
      return 'ok';
    },
  };
}
