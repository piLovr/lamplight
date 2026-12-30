// The look as a short text, to keep or to give to someone.
import type { Look } from '@lamplight/schema';

export const themeText = (look: Look, name: string) => [
  `name: ${name}`, `base: ${look.theme}`, `material: ${look.surface}`, `color: ${look.color}`, `icons: ${look.icons}`,
  `radius: ${look.corners}`, `wallpaper: ${look.wallpaper === 'own' ? 'my-picture.jpg' : look.wallpaper}`, `text: ${look.text}`, `attention: ${look.attention}`, `badges: ${look.badges ? 'on' : 'off'}`,
].join('\n');

export const themeBrief = (look: Look) =>
  `Design a Lamplight look: [DESCRIBE IT IN YOUR WORDS].
Reply with these lines only, changed to fit. Allowed values: base dark|light, material solid|glass, color active|service|full|none,
icons logo|plate|off, radius 8|16|26, wallpaper none|ridge|tide|shapes, text full|minimal, attention cards|bar|badges, badges on|off.

${themeText(look, 'My look')}`;

/** Reads such a text back; lines that make no sense are left as they are. */
export function readTheme(text: string, look: Look): Look {
  const allowed: Record<string, [keyof Look, readonly string[]]> = {
    base: ['theme', ['dark', 'light']], material: ['surface', ['solid', 'glass']], color: ['color', ['active', 'service', 'full', 'none']],
    icons: ['icons', ['logo', 'plate', 'off']], radius: ['corners', ['8', '16', '26']], wallpaper: ['wallpaper', ['none', 'ridge', 'tide', 'shapes']],
    text: ['text', ['full', 'minimal']], attention: ['attention', ['cards', 'bar', 'badges']], badges: ['badges', ['on', 'off']],
  };
  const next: Record<string, unknown> = { ...look };
  for (const line of text.split('\n')) {
    const [key = '', value = ''] = line.split(':').map((x) => x.trim());
    const entry = allowed[key];
    if (entry?.[1].includes(value)) next[entry[0]] = entry[0] === 'corners' ? Number(value) : entry[0] === 'badges' ? value === 'on' : value;
  }
  return next as unknown as Look;
}

/** The clipboard is closed to pages opened over plain http, so there is a second way. */
export async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const box = document.createElement('textarea');
    box.value = text;
    (document.querySelector('dialog[open]') ?? document.body).append(box);
    box.select();
    const done = document.execCommand('copy');
    box.remove();
    return done;
  }
}
