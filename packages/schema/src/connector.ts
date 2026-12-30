// What a folder in services/ exports to show live data. Types only.
import type { Level, Size, Text, Widget } from './index.ts';

export interface Field {
  id: string;
  /** Stored encrypted and never sent back to the browser. */
  secret?: boolean;
  optional?: boolean;
}

export interface Request {
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  /** Sent as JSON, a string as it is. */
  body?: unknown;
}

export interface Context {
  /** What the person entered, secrets included. */
  fields: Record<string, string>;
  /** Asks the service; `path` is appended to its address. Throws unless it answers with success. */
  json<T = any>(path: string, request?: Request): Promise<T>;
  text(path: string, request?: Request): Promise<string>;
  /** A string from the folder's language file. */
  t(key: string, params?: Record<string, string | number>): Text;
  /** Survives from one poll to the next, until a restart. */
  memory: Record<string, unknown>;
  now: number;
}

export interface Alert {
  /** Unique within this service. */
  id: string;
  level: Level;
  title: Text;
  text: Text;
  actions?: { id: string; label: Text }[];
}

export interface Data {
  active: boolean;
  views: Widget['views'];
  alerts?: Alert[];
  /** How many things wait for a person. */
  waiting?: number;
}

export interface Connector {
  fields: Field[];
  size: Size;
  sizes: Size[];
  poll(context: Context): Promise<Data>;
  /** Runs an action this service offered in its last answer. */
  act?(context: Context, action: string): Promise<void>;
}
