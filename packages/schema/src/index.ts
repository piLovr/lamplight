// What the server sends and the interface draws. A widget is always built from
// the same few blocks, so a service never ships its own user interface.

/** Plain data such as a file name, or a key into the language files. */
export type Text = string | { t: string; [param: string]: string | number };

export type Level = 'error' | 'warning' | 'info';
export type Size = 's' | 'w' | 'l' | 'x';

export interface Action {
  id: string;
  label: Text;
}

export interface Row {
  title: Text;
  value?: Text;
  detail?: Text;
  /** 0 to 1 */
  progress?: number;
  dot?: string;
  action?: Action;
}

export type Block =
  | { type: 'list'; number?: Text; unit?: Text; sub?: Text; action?: Action; rows: Row[] }
  | {
      type: 'system';
      bays: { label: string; kind: 'hdd' | 'ssd' | 'empty'; fill?: number; temperature?: number }[];
      gauges: { label: Text; value: string; unit: string; progress: number }[];
      foot: Text;
    }
  | { type: 'stacked'; number: string; unit: string; sub: Text; series: { name: string; color: string; now: number }[]; points: number[][] }
  | { type: 'spark'; number: string; sub: Text; action?: Action; points: number[]; from: Text }
  | { type: 'covers'; items: { title: string; sub: Text; background: string }[] };

export interface Widget {
  id: string;
  title: Text;
  color: string;
  /** Something is happening right now. */
  active: boolean;
  level?: Level;
  /** How many things wait for a person, for level "info". */
  waiting?: number;
  sizes: Size[];
  size: Size;
  views: { id: string; label: Text; body: Block }[];
}

export interface Attention {
  id: string;
  level: Level;
  title: Text;
  text: Text;
  actions: Action[];
}

export interface State {
  headsub?: Text;
  attention: Attention[];
  widgets: Widget[];
}

export interface Look {
  theme: 'dark' | 'light';
  surface: 'solid' | 'glass';
  wallpaper: 'none' | 'ridge' | 'tide' | 'shapes';
  color: 'active' | 'service' | 'full' | 'none';
  icons: 'logo' | 'plate' | 'off';
  text: 'full' | 'minimal';
  attention: 'cards' | 'bar' | 'badges';
  grow: boolean;
  gaps: 'fill' | 'keep';
  corners: 8 | 16 | 26;
}

export const DEFAULT_LOOK: Look = {
  theme: 'dark', surface: 'solid', wallpaper: 'none', color: 'active', icons: 'logo',
  text: 'full', attention: 'cards', grow: false, gaps: 'fill', corners: 16,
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
}
