export const PLANS = [
  { drives: 2, level: 1, data: 1 },
  { drives: 3, level: 5, data: 2 },
  { drives: 4, level: 5, data: 3 },
  { drives: 4, level: 6, data: 2 },
] as const;

/** The size of one drive, from what an array of them holds. */
export function driveSize(usable: number, level: string, drives: number): number | undefined {
  const data = level === 'raid1' ? 1 : level === 'raid5' ? drives - 1 : level === 'raid6' ? drives - 2 : 0;
  return data > 0 ? usable / data : undefined;
}
