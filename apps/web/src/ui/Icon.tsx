import type { Look } from '@lamplight/schema';

/** Symbols have one color, which is taken from the text around them. */
export function Picture({ logo }: { logo: string }) {
  if (!logo.startsWith('/icons/mdi/')) return <img src={logo} alt="" loading="lazy" />;
  return <i className="mono" style={{ maskImage: `url("${logo}")` }} />;
}

/** A logo, or the first letter where there is none. */
export function Icon({ name, logo, mode }: { name: string; logo?: string; mode: Look['icons'] }) {
  if (mode === 'off') return null;
  const plate = mode === 'plate' ? ' pl' : '';
  return (
    <span className={`ic${logo ? ' img' : ''}${plate}`} aria-hidden="true">
      {logo ? <Picture logo={logo} /> : name.charAt(0).toUpperCase()}
    </span>
  );
}
