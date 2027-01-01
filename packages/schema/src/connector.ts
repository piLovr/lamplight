// What a folder in services/ exports to show live data. Types only.
import type { CalendarEvent, Home, Level, Size, Text, Widget } from './index.ts';

export interface Field {
  id: string;
  /** Stored encrypted and never sent back to the browser. */
  secret?: boolean;
  optional?: boolean;
  /** Several lines of text. */
  multiline?: boolean;
}

export interface Request {
  /** PROPFIND lists what a CalDAV server holds. */
  method?: 'GET' | 'POST' | 'PROPFIND';
  headers?: Record<string, string>;
  /** Sent as JSON, a string as it is. */
  body?: unknown;
  /** Another port on the same host, for a device that answers on two. */
  port?: number;
  /** Follow redirects. Never with a key in the headers. */
  follow?: boolean;
}

/** A conversation in lines of text over an encrypted connection, for what does not speak HTTP. */
export interface Talk {
  /** Sends a line, if one is given, and waits until what has arrived matches. */
  say(line: string | undefined, until: RegExp): Promise<string>;
  close(): void;
}

/** A connection without encryption, for a database that speaks its own protocol on the home network. */
export interface Socket {
  write(data: Uint8Array | string): void;
  /** Exactly this many bytes. */
  read(length: number): Promise<Uint8Array>;
  /** Up to the next line end, without it. */
  line(): Promise<string>;
  close(): void;
}

export interface Context {
  /** What the person entered, secrets included. */
  fields: Record<string, string>;
  /** Asks the service; `path` is appended to its address. Throws unless it answers with success. */
  json<T = any>(path: string, request?: Request): Promise<T>;
  text(path: string, request?: Request): Promise<string>;
  /** A picture. */
  bytes(path: string, request?: Request): Promise<{ type: string; data: Uint8Array }>;
  /** `certificate` is the name the certificate is for, where the address is another. */
  talk(host: string, port: number, certificate?: string): Promise<Talk>;
  socket(host: string, port: number): Promise<Socket>;
  /** The events of an iCal file from a week ago to two months ahead. */
  events(ics: string, color?: string): CalendarEvent[];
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
  /** Where the service's own logo is, as a path on it; `image` fetches it. */
  icon?: string;
  views: Widget['views'];
  /** Where this service shows one container, as a path with "{id}" for the container. */
  containerPage?: string;
  alerts?: Alert[];
  /** How many things wait for a person. */
  waiting?: number;
}

export interface Connector {
  fields: Field[];
  size: Size;
  sizes: Size[];
  poll(context: Context): Promise<Data>;
  /** A cover that `poll` named in its last answer. */
  image?(context: Context, ref: string): Promise<{ type: string; data: Uint8Array }>;
  /** Rooms and switches for the Home page. */
  home?(context: Context): Promise<Home>;
  /** Switches something `home` offered in its last answer. */
  control?(context: Context, id: string): Promise<void>;
  /** Runs an action this service offered in its last answer. */
  act?(context: Context, action: string): Promise<void>;
}
