import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { Store } from './store.ts';

const derive = promisify(scrypt) as (password: string, salt: Buffer, length: number) => Promise<Buffer>;

export const SESSION_DAYS = 30;
export const MIN_PASSWORD = 8;

const digest = (token: string) => createHash('sha256').update(token).digest('hex');

/** One password for the whole dashboard. Only hashes are stored. */
export class Auth {
  #store: Store;
  #attempts = new Map<string, { count: number; since: number }>();
  #settingUp = false;

  constructor(store: Store) {
    this.#store = store;
  }

  get needsSetup(): boolean {
    return this.#store.get('password') === undefined;
  }

  /** Sets the first password. Returns false if there already is one. */
  async setup(password: string): Promise<boolean> {
    if (!this.needsSetup || this.#settingUp) return false;
    this.#settingUp = true;
    try {
      const salt = randomBytes(16);
      const hash = await derive(password, salt, 32);
      this.#store.set('password', { salt: salt.toString('hex'), hash: hash.toString('hex') });
      return true;
    } finally {
      this.#settingUp = false;
    }
  }

  /** At most five tries a minute from one address. */
  limited(address: string): boolean {
    const now = Date.now();
    const a = this.#attempts.get(address);
    if (!a || now - a.since > 60_000) {
      this.#attempts.set(address, { count: 1, since: now });
      return false;
    }
    return ++a.count > 5;
  }

  async check(password: string): Promise<boolean> {
    const stored = this.#store.get<{ salt: string; hash: string }>('password');
    if (!stored) return false;
    const hash = await derive(password, Buffer.from(stored.salt, 'hex'), 32);
    return timingSafeEqual(hash, Buffer.from(stored.hash, 'hex'));
  }

  open(): string {
    const token = randomBytes(32).toString('base64url');
    this.#store.addSession(digest(token), Date.now() + SESSION_DAYS * 86_400_000);
    return token;
  }

  valid(token: string | undefined): boolean {
    return !!token && this.#store.hasSession(digest(token));
  }

  end(token: string | undefined): void {
    if (token) this.#store.removeSession(digest(token));
  }
}
