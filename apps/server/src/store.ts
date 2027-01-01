import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

/** A small key-value store plus the login sessions. */
export class Store {
  #db: DatabaseSync;
  /** For the histories, which bring their own tables. */
  get db(): DatabaseSync {
    return this.#db;
  }

  /** `dir` is the data folder, or ':memory:' for tests. */
  constructor(dir: string) {
    if (dir !== ':memory:') mkdirSync(dir, { recursive: true });
    this.#db = new DatabaseSync(dir === ':memory:' ? dir : join(dir, 'lamplight.sqlite'));
    this.#db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS session (token TEXT PRIMARY KEY, expires INTEGER NOT NULL);
    `);
  }

  get<T>(key: string): T | undefined {
    const row = this.#db.prepare('SELECT value FROM kv WHERE key = ?').get(key);
    return row ? (JSON.parse(row.value as string) as T) : undefined;
  }

  /** `undefined` removes what was there. */
  set(key: string, value: unknown): void {
    if (value === undefined) {
      this.#db.prepare('DELETE FROM kv WHERE key = ?').run(key);
      return;
    }
    this.#db
      .prepare('INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value')
      .run(key, JSON.stringify(value));
  }

  addSession(token: string, expires: number): void {
    this.#db.prepare('DELETE FROM session WHERE expires < ?').run(Date.now());
    this.#db.prepare('INSERT INTO session (token, expires) VALUES (?, ?)').run(token, expires);
  }

  hasSession(token: string): boolean {
    return !!this.#db.prepare('SELECT 1 FROM session WHERE token = ? AND expires > ?').get(token, Date.now());
  }

  removeSession(token: string): void {
    this.#db.prepare('DELETE FROM session WHERE token = ?').run(token);
  }

  close(): void {
    this.#db.close();
  }
}
