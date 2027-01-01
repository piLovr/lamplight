/** Black or white, whichever reads on the color. */
export function ink(color: string): string {
  // The text stands at the bottom: where a gradient ends, or where a round one begins.
  const hex = color.match(/#[0-9a-f]{6}/gi)?.at(color.startsWith('radial') ? 0 : -1) ?? '#14130f';
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! > 0.2 ? '#14130f' : '#ffffff';
}
