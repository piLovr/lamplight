// What the server sends and the interface draws. A widget is always built from
// the same few blocks, so a service never ships its own user interface.

/** A point in time in Unix milliseconds. The browser knows the time zone, so it finds the words. */
export interface Moment {
  at: number;
  /** Days other than today keep the time of day: "Fri 18:30". */
  clock?: boolean;
}

/** Plain data such as a file name, a number, a moment, or a key into the language files. */
export type Text = string | number | Moment | { t: string; [param: string]: string | number | Moment };

export type Level = 'error' | 'warning' | 'info';
export type Size = 's' | 'w' | 'l' | 'x';

export interface Action {
  id: string;
  label: Text;
  /** Asked twice before it runs. */
  confirm?: boolean;
  /** What is asked then, such as "3 online, stop anyway?". */
  ask?: Text;
  /** Leads somewhere instead of running: a page of Lamplight ("#storage") or an address. */
  href?: string;
}

/** More than fits a row, shown in a dialog. */
export interface Details {
  text: string;
  /** Kind, year and the like, below the title. */
  meta?: Text;
  image?: string;
  facts: { label: Text; value: Text }[];
  /** The first one is the obvious choice. */
  actions?: Action[];
}

export interface Row {
  title: Text;
  value?: Text;
  detail?: Text;
  /** 0 to 1 */
  progress?: number;
  dot?: string;
  action?: Action;
  /** Whether it is switched on; the action is then drawn as a switch. */
  on?: boolean;
  /** Only shown where there is a lot of room. */
  late?: boolean;
  /** The address of a program in a container of its own, which can then be stopped and started from here. */
  container?: string;
  /** What is asked before that container is stopped. */
  ask?: Text;
  /** A page this row leads to; http or https only. */
  href?: string;
  /** What the widget's filter sorts it by, such as a person. */
  group?: string;
  details?: Details;
}

/** `at` is "2027-01-05" for a whole day, otherwise an ISO time. */
export interface CalendarEvent {
  at: string;
  title: string;
  color?: string;
  /** Which calendar it is from, where several are shown together. */
  source?: string;
  /** A further day of something that began earlier. */
  more?: boolean;
}

export interface Series {
  name: Text;
  color: string;
  now: number | string;
  rest?: boolean;
}

/** One of the calendars shown together. */
export interface CalendarSource {
  name: string;
  color: string;
  /** Why it cannot be read right now. */
  error?: string;
}

export interface Dot {
  id: string;
  title: string;
  color: string;
  opacity: number;
}

export type Block =
  | { type: 'list'; number?: Text; unit?: Text; sub?: Text; action?: Action; rows: Row[]; filters?: string[]; dots?: Dot[]; note?: string;
      /** The rows say it all; the number only stands in where they do not fit. */
      brief?: boolean;
      /** A person may hide single rows in the widget's settings. */
      choose?: boolean }
  | { type: 'calendar'; mode: 'week' | 'month' | 'agenda'; events: CalendarEvent[]; calendars?: CalendarSource[] }
  | {
      type: 'system';
      bays: { label: string; kind: 'hdd' | 'ssd' | 'empty'; fill?: number; temperature?: number }[];
      gauges: { label: Text; value: string; unit: string; progress: number }[];
      foot: Text;
    }
  /** `points` has a value for each of the first series; those after them are quiet. What a person leaves out is added to the one marked `rest`. */
  | { type: 'stacked'; number: string; unit: string; sub: Text; series: Series[]; points: number[][] }
  /** Curves over the same time, each under a figure of its own; a figure without a curve may follow. */
  | { type: 'lines'; figures: { value: string; unit: string; label: Text }[]; lines: number[][] }
  /** The same thing in several ways, such as three periods, with a switch inside the widget. */
  | { type: 'options'; options: { id: string; label: Text; body: Block }[] }
  | { type: 'spark'; number: string; sub: Text; action?: Action; points: number[]; from: Text }
  | { type: 'covers'; items: { title: string; sub: Text; background: string; image?: string; href?: string }[] };

export interface Widget {
  id: string;
  title: Text;
  color: string;
  /** URL of a logo; without one the first letter stands in. */
  logo?: string;
  /** The service behind a connected widget, and where its own page is. */
  service?: string;
  open?: string;
  /** Something is happening right now. */
  active: boolean;
  level?: Level;
  /** How many things wait for a person, for level "info". */
  waiting?: number;
  sizes: Size[];
  size: Size;
  views: { id: string; label: Text; body: Block }[];
  /** Offered under "Add widget" and shown only once a person adds it. */
  optional?: { device: Text | string; label: Text };
}

export interface Attention {
  id: string;
  level: Level;
  title: Text;
  text: Text;
  actions: Action[];
  details?: Details;
  /** The container it is about, as its key in Tasks. */
  container?: string;
}

export interface State {
  headsub?: Text;
  /** Missing until an agent has reported. */
  tasks?: Tasks;
  /** Further machines that were paired. */
  machines?: Machine[];
  /** What a person calls the machine Lamplight runs on. */
  hostName?: string;
  /** Where a connected manager shows one container of this host; "{id}" stands for it. */
  containerPage?: string;
  /** Public names that a reverse proxy leads to a port. */
  sites?: Site[];
  attention: Attention[];
  widgets: Widget[];
}

/** A public name that leads to a port. */
export interface Site {
  name: string;
  port: number;
  /** Where the proxy finds it, as the proxy calls it. */
  host?: string;
  /** Answers over https. */
  secure?: boolean;
}

export interface ProxyRoute {
  id: string;
  names: string[];
  scheme: 'http' | 'https';
  host: string;
  port: number;
  secure: boolean;
  /** False while it is switched off in the proxy. */
  on: boolean;
}

/** What a connected reverse proxy has and offers. */
export interface ProxyState {
  /** The connection. */
  id: string;
  service: string;
  name: string;
  /** Its own page. */
  open?: string;
  error?: string;
  routes: ProxyRoute[];
  certificates: { id: string; name: string; names: string[] }[];
  /** Lists of who may come in. */
  access: { id: string; name: string }[];
}

/** What new names have in common. Set once, used for every service. */
export interface ProxyTemplate {
  domain: string;
  /** Such as "{name}.{domain}"; also {stack}, {machine} and {port}. */
  pattern: string;
  /** "auto" takes the one that fits the name, "" none. */
  certificate: string;
  access: string;
  scheme: 'auto' | 'http' | 'https';
  websockets: boolean;
  cache: boolean;
  exploits: boolean;
  force: boolean;
  http2: boolean;
  hsts: boolean;
  hstsSub: boolean;
  /** Believe what a proxy in front of this one says about https. */
  trust: boolean;
  /** Further lines for the proxy's configuration. */
  extra: string;
  /** How the proxy reaches each machine, by its id; "" is the one Lamplight runs on. */
  hosts: Record<string, string>;
  /** Links lead to the public name where there is one. */
  links: boolean;
}

export const DEFAULT_PROXY: ProxyTemplate = {
  domain: '', pattern: '{name}.{domain}', certificate: 'auto', access: '', scheme: 'auto', websockets: true, cache: false, exploits: false,
  force: true, http2: true, hsts: false, hstsSub: false, trust: false, extra: '', hosts: {}, links: true,
};

/** A published port of a container. `scheme` is missing while nothing answered there. */
export interface AppPort {
  port: number;
  /** The port inside the container. */
  inner: number;
  scheme?: 'http' | 'https';
  /** It shows a page rather than being there for other programs. */
  page?: boolean;
}

export interface AppList {
  /** `machine` is "" for the one Lamplight runs on. */
  apps: { machine: string; key: string; ports: AppPort[] }[];
  /** Ports are being tried; ask again in a moment. */
  checking: boolean;
}

export interface Look {
  theme: 'dark' | 'light';
  surface: 'solid' | 'glass';
  wallpaper: 'none' | 'ridge' | 'tide' | 'shapes' | 'own';
  color: 'active' | 'service' | 'full' | 'none';
  icons: 'logo' | 'plate' | 'off';
  text: 'full' | 'minimal';
  attention: 'cards' | 'bar' | 'badges';
  /** The marks at a widget's corner. */
  badges: boolean;
  grow: boolean;
  gaps: 'fill' | 'keep';
  /** Widgets that do something right now, or fail, move to the top. */
  activeFirst: boolean;
  corners: 8 | 16 | 26;
}

export const DEFAULT_LOOK: Look = {
  theme: 'dark', surface: 'solid', wallpaper: 'none', color: 'active', icons: 'logo',
  text: 'full', attention: 'cards', badges: true, grow: false, gaps: 'fill', activeFirst: false, corners: 16,
};

export interface Layout {
  /** Widgets with a fixed place. */
  big: Record<string, { x: number; y: number }>;
  /** Small widgets, filled into the free cells in this order. */
  flow: string[];
}

export interface Settings {
  look: Look;
  /** By number of columns. */
  layouts: Partial<Record<'2' | '4' | '6', Layout>>;
  sizes: Record<string, Size>;
  hidden: string[];
  /** Optional widgets a person added. */
  added?: string[];
  language?: 'en' | 'de';
  /** The first-start note was closed. */
  welcomed?: boolean;
  widgets?: Record<string, WidgetPref>;
  /** Further widgets of the same thing, such as a second Jellyfin one. */
  copies?: { id: string; of: string }[];
  /** What new public names have in common. */
  proxy?: ProxyTemplate;
  /** Buttons on the Apps page that were shown or hidden by hand, by machine and container. */
  apps?: Record<string, boolean>;
  /** Notices put off, by id, and until when (Unix milliseconds). */
  later?: Record<string, number>;
}

/** What a person chose for one widget. */
export interface WidgetPref {
  /** The address of the logo a person chose, or "letter"; without it the service's own. */
  icon?: string;
  /** Which views are its tabs. */
  tabs?: string[];
  /** The entry of the filter, such as a person; "" for everyone. */
  filter?: string;
  name?: string;
  color?: string;
  /** Rows or calendars that are hidden, by name. */
  without?: string[];
  /** The public name a click on the title opens; "" for the address, missing for what fits. */
  site?: string;
}

/** What the agent reports about one container. Nothing else leaves the host. */
export interface RawContainer {
  id: string;
  name: string;
  image: string;
  /** Docker's state, such as "running" or "exited". */
  state: string;
  unhealthy: boolean;
  project: string;
  service: string;
  /** Only the `lamplight.*` labels. */
  labels: Record<string, string>;
  ports: number[];
  /** Published TCP ports and where they lead. */
  tcp?: { private: number; public: number }[];
  /** The container whose network it uses, such as a VPN. */
  via?: string;
  /** A newer image is waiting; missing while nobody asked. */
  update?: boolean;
  /** Percent of the whole machine. */
  cpu: number;
  /** Bytes. */
  ram: number;
  /** Bytes per second. */
  disk: number;
  net: number;
}

export interface AgentReport {
  cpus: number;
  memory: number;
  containers: RawContainer[];
  /** Sent by further machines. */
  system?: SystemInfo;
  limits?: Limit[];
  /** What runs outside of Docker. */
  processes?: Program[];
  /** When newer images were last looked for, in Unix milliseconds. */
  checked?: number;
}

/** All processes of one name. */
export interface Program {
  name: string;
  count: number;
  /** Percent of the whole machine. */
  cpu: number;
  /** Bytes. */
  ram: number;
  /** Bytes per second; missing where it cannot be read. */
  disk?: number;
}

export type ContainerAction = 'start' | 'stop' | 'restart';

export interface AgentCommand {
  /** "updates" looks for newer images of every container; it changes nothing. */
  action: ContainerAction | 'updates';
  id: string;
}

/** What a person changed about a container. */
export interface Override {
  name?: string;
  /** "" means: in no group. */
  group?: string;
  /** "letter", or the id of a service whose logo to use. */
  icon?: string;
  color?: string;
}

export interface Container extends Omit<RawContainer, 'labels' | 'project' | 'service'> {
  /** Stays the same when the container is rebuilt. Overrides hang on it. */
  key: string;
  title: string;
  stack: string;
  /** "" if it stands alone. */
  group: string;
  kind: string;
  color: string;
  logo?: string;
  nameFrom: 'you' | 'label' | 'catalog' | 'image' | 'container';
  /** The id of the service it was recognised as. */
  known?: string;
  /** Where an app of one's own answers inside its container, from its `lamplight.port` label. */
  appPort?: number;
  /** CPU in percent, the latest last. */
  history: number[];
}

export interface Tasks {
  system?: SystemInfo;
  /** When newer images were last looked for, in Unix milliseconds. */
  checked?: number;
  programs?: Program[];
  cpus: number;
  memory: number;
  containers: Container[];
  /** Logos that can be chosen. */
  library: { id: string; name: string; logo: string }[];
}

export interface ServiceList {
  available: {
    id: string;
    name: string;
    logo?: string;
    /** The port it usually listens on. */
    port?: number;
    /** Links, a note or the like: not a program that runs somewhere. */
    tile?: boolean;
    fields: { id: string; secret?: boolean; optional?: boolean; multiline?: boolean }[];
    /** The folder's language file. */
    strings: Record<string, string>;
    german?: Record<string, string>;
  }[];
  /** `refresh` is how often it is asked while someone looks, in milliseconds. */
  /** `host` is where a service without a web address answers, such as a database. */
  connected: { id: string; service: string; name: string; address?: string; host?: string; error?: string; refresh: number }[];
}

/** A usual port that answers on a machine. */
export interface Answering {
  service: string;
  /** The machine's id, "" for the one Lamplight runs on. */
  machine: string;
  port: number;
}

export interface VolumeInfo {
  name: string;
  type: string;
  total: number;
  used: number;
  disks: { name: string; rotational: boolean }[];
  raid?: { level: string; total: number; active: number };
}

/** What the agent sends about the drives. */
export interface StorageReport {
  volumes: Omit<VolumeInfo, 'raid'>[];
  raid: { name: string; level: string; members: string[]; total: number; active: number }[];
  activity: { disk: string; minute: number; who: string; bytes: number; requests: number }[];
  wakes: { disk: string; at: number; idle: number; who: string; causes: { kind: string; who: string; path: string }[] }[];
  /** Minutes in which the drives were watched. */
  minutes: number[];
}

export interface Storage {
  /** Unix seconds. */
  from: number;
  to: number;
  volumes: VolumeInfo[];
  disks: {
    name: string;
    /** Stretches with requests, and who asked most. */
    busy: { from: number; to: number; who: string }[];
    wakes: { at: number; idle: number; who: string; causes: { kind: string; who: string; path: string }[] }[];
  }[];
  wakers: { who: string; count: number }[];
  /** Stretches in which no agent reported, since the first report. */
  gaps: { from: number; to: number }[];
  /** Containers moving data right now, in bytes per second. */
  now: { name: string; rate: number }[];
}

export type MonitorKind = 'http' | 'tcp' | 'container';

export interface Monitor {
  id: string;
  name: string;
  kind: MonitorKind;
  /** An address, host:port, or a container. */
  target: string;
  group: 'services' | 'sites';
}

export interface MonitorState extends Monitor {
  /** Missing while nothing is known. */
  up?: boolean;
  ms?: number;
  /** 0 to 100 */
  percent?: number;
  average?: number;
  slowest?: number;
  /** Equal stretches of the range: share of good checks and response time. */
  buckets: { up: number | null; ms: number | null }[];
}

export interface Outage {
  monitor: string;
  name: string;
  from: number;
  to?: number;
  reason: string;
}

export interface Uptime {
  from: number;
  to: number;
  monitors: MonitorState[];
  outages: Outage[];
}

export interface SystemInfo {
  cpus: number;
  /** Percent. */
  cpu: number;
  memory: number;
  used: number;
  /** Bytes per second. */
  net: number;
  /** Seconds. */
  uptime: number;
  disks: { path: string; total: number; used: number }[];
  /** Of the processor, in degrees Celsius. */
  temperature?: number;
  /** Percent. */
  gpu?: number;
  /** Name of the operating system. */
  os?: string;
  /** SSDs by device name. Never spinning drives: asking could wake them. */
  ssds?: Record<string, number>;
}

/** One window of one AI subscription, as the companion read it. */
export interface Limit {
  tool: string;
  /** Minutes. */
  window: number;
  percent: number;
  /** Unix seconds; 0 if unknown. */
  resets: number;
  /** When it was measured. */
  at: number;
}

export type MachineKind = 'server' | 'pc';

export interface Machine {
  id: string;
  name: string;
  kind: MachineKind;
  online: boolean;
  /** Unix milliseconds of the last report since the server started. */
  seen?: number;
  system?: SystemInfo;
  tasks?: Tasks;
  /** Where it calls from, if that says how to reach it. */
  address?: string;
}

export interface HomeItem {
  id: string;
  name: string;
  /** A reading, such as "48 %" or "closed". */
  value?: string;
  /** Set for what can be switched. */
  on?: boolean;
  /** 0 to 1: brightness, position, or a share of the whole. */
  level?: number;
  /** Open doors and windows and unlocked locks are worth a word at the top. */
  open?: boolean;
}

export interface HomeRoom {
  /** "" for what is in no area. */
  name: string;
  /** Not a room: what the flat uses. Named by the interface. */
  energy?: boolean;
  /** The room's temperature. */
  value?: string;
  items: HomeItem[];
}

/** What the Home page shows. */
export interface Home {
  rooms: HomeRoom[];
  /** `on` is the one chosen last. */
  scenes: { id: string; name: string; on?: boolean }[];
}

export interface HomeState extends Home {
  connected: boolean;
  error?: string;
  /** Items a person chose not to see. */
  hidden: string[];
}
