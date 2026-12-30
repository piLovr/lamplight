import type { State } from '@lamplight/schema';

/** Where the dashboard's content comes from. */
export interface Source {
  state(now: number): State;
  /** Returns false if there is no such action. */
  run(target: string, action: string): boolean;
}

/** Used until real services can be added: it has nothing to show and says so. */
export const emptySource: Source = {
  state: () => ({ attention: [], widgets: [] }),
  run: () => false,
};
