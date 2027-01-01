// An invented flat for the demo.
import type { Home } from '@lamplight/schema';

export function demoHome() {
  const home: Home = {
    scenes: [{ id: 'scene.evening', name: 'Evening', on: true }, { id: 'scene.film', name: 'Film' }, { id: 'scene.night', name: 'Good night' }, { id: 'scene.away', name: 'Away' }],
    rooms: [
      { name: 'Living room', value: '21.4 °C', items: [{ id: 'light.lamp', name: 'Lamp', on: true, level: 0.6 }, { id: 'cover.blinds', name: 'Blinds', on: true, level: 0.4 }, { id: 'sensor.humidity', name: 'Humidity', value: '48 %' }] },
      { name: 'Kitchen', value: '20.1 °C', items: [{ id: 'light.ceiling', name: 'Ceiling light', on: false }, { id: 'switch.coffee', name: 'Coffee machine', on: true }, { id: 'binary_sensor.window', name: 'Window', value: 'closed' }] },
      { name: 'Office', value: '22.8 °C', items: [{ id: 'light.desk', name: 'Desk lamp', on: true, level: 0.8 }, { id: 'sensor.air', name: 'Air quality', value: '640 ppm' }] },
      { name: 'Bedroom', value: '18.6 °C', items: [{ id: 'light.bedside', name: 'Bedside lamp', on: false }, { id: 'binary_sensor.bedroom', name: 'Window', value: 'open', open: true }, { id: 'sensor.bedroom', name: 'Humidity', value: '52 %' }] },
      { name: 'Hall', items: [{ id: 'light.hall', name: 'Hall light', on: true, level: 1 }, { id: 'lock.front', name: 'Front door', value: 'locked' }] },
      { name: '', energy: true, value: '412 W', items: [{ id: 'sensor.server', name: 'Server', value: '148 W', level: 0.36 }, { id: 'sensor.washing', name: 'Washing machine', value: '4 W', level: 0.01 }, { id: 'sensor.today', name: 'Today', value: '6.8 kWh' }] },
    ],
  };
  return {
    read: () => ({ connected: true, ...home }),
    control: (id: string): 'ok' | 'unknown' => {
      if (home.scenes.some((s) => s.id === id)) {
        home.scenes = home.scenes.map(({ on: _, ...s }) => (s.id === id ? { ...s, on: true } : s));
        return 'ok';
      }
      const item = home.rooms.flatMap((r) => r.items).find((i) => i.id === id && i.on !== undefined);
      if (!item) return 'unknown';
      item.on = !item.on;
      return 'ok';
    },
  };
}
