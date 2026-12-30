import type { Look } from '@lamplight/schema';

/** A logo, or the first letter where there is none. */
export function Icon({ name, logo, mode }: { name: string; logo?: string; mode: Look['icons'] }) {
  if (mode === 'off') return null;
  const plate = mode === 'plate' ? ' pl' : '';
  return (
    <span className={`ic${logo ? ' img' : ''}${plate}`} aria-hidden="true">
      {logo ? <img src={logo} alt="" /> : name.charAt(0).toUpperCase()}
    </span>
  );
}
