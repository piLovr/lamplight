// Invented containers for the demo mode. The images are public software.
import type { AgentReport, ContainerAction, RawContainer } from '@lamplight/schema';
import { DEMO_PORTS } from './demo-proxy.ts';

const GB = 1024 ** 3;
const MB = 1024 ** 2;

// name, image, stack, cpu %, RAM MB, disk MB/s, net MB/s
const LIST: [string, string, string, number, number, number, number][] = [
  ['jellyfin', 'jellyfin/jellyfin:latest', 'media', 14, 1400, 2.4, 4.2],
  ['sabnzbd', 'lscr.io/linuxserver/sabnzbd:latest', 'media', 7.8, 310, 41, 43],
  ['sonarr', 'lscr.io/linuxserver/sonarr:latest', 'media', 0.5, 240, 0, 0],
  ['radarr', 'lscr.io/linuxserver/radarr:latest', 'media', 0.4, 230, 0, 0],
  ['seerr', 'ghcr.io/seerr-team/seerr:latest', 'media', 0.3, 260, 0, 0],
  ['game-meadow', 'thijsvanloef/palworld-server-docker:latest', 'games', 9, 5200, 0.4, 0.3],
  ['game-quarry', 'thijsvanloef/palworld-server-docker:latest', 'games', 3, 3400, 0.1, 0.1],
  ['pihole', 'pihole/pihole:latest', 'network', 0.4, 140, 0, 0],
  ['proxy', 'jc21/nginx-proxy-manager:latest', 'network', 0.2, 110, 0, 0.1],
  ['notes-web-1', 'ghcr.io/example/notes:latest', 'notes', 0.1, 40, 0, 0],
  ['notes-db-1', 'postgres:17-alpine', 'notes', 0.2, 80, 0, 0],
  ['chat-bot', 'ghcr.io/example/chat-bot:latest', 'bot', 0, 210, 0, 0],
  ['uploader', 'python:3.13-slim', '', 0.1, 40, 0, 0],
];

export class DemoContainers {
  #stopped = new Set<string>();
  #broken = new Set(['chat-bot']);

  run(id: string, action: ContainerAction): void {
    if (action === 'stop') this.#stopped.add(id);
    else this.#stopped.delete(id);
    this.#broken.delete(id);
  }

  report(seconds: number): AgentReport {
    const containers: RawContainer[] = LIST.map(([name, image, project, cpu, ram, disk, net], i) => {
      const up = !this.#stopped.has(name);
      const wave = 1 + 0.25 * Math.sin(seconds * 0.4 + i * 1.9);
      return {
        id: name, name, image, project, service: project ? name : '', labels: {}, ports: (DEMO_PORTS[name] ?? []).map(([, port]) => port), tcp: (DEMO_PORTS[name] ?? []).map(([inner, port]) => ({ private: inner, public: port })), unhealthy: up && this.#broken.has(name),
        state: up ? 'running' : 'exited',
        cpu: up ? cpu * wave : 0, ram: up ? ram * MB : 0, disk: up ? disk * MB * wave : 0, net: up ? net * MB * wave : 0,
      };
    });
    // What runs beside Docker, invented like the rest.
    const processes = [['smbd', 3, 0.6, 420], ['systemd', 4, 0.2, 180], ['dockerd', 1, 0.9, 160], ['nginx', 5, 0.1, 90], ['sshd', 2, 0, 24]]
      .map(([name, count, cpu, ram]) => ({ name: String(name), count: Number(count), cpu: Number(cpu), ram: Number(ram) * MB, disk: 0 }));
    return { cpus: 8, memory: 32 * GB, containers, processes };
  }
}
