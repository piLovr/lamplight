import type { Look } from '@lamplight/schema';
import { pictureUrl } from '../wallpaper.ts';

const SKY = { none: '#10100f', ridge: 'linear-gradient(#f2a27f 0 38%, #a8456f 70%, #2b1d3f)', tide: 'linear-gradient(#8fd8d2 0 38%, #1c7f97 70%, #0b3a58)', shapes: '#1c1826', own: '#10100f' };

export function Wallpaper({ look }: { look: Look }) {
  if (look.wallpaper === 'none' && look.surface !== 'glass') return null;
  const wall = look.wallpaper;
  return (
    <div aria-hidden="true" className="wall">
      <div style={{ background: wall === 'own' ? `${SKY.own} center / cover no-repeat url("${pictureUrl()}")` : SKY[wall] }}>
        {wall !== 'none' && wall !== 'own' && (
          <svg viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice">
            {wall === 'ridge' && (
              <>
                <circle cx="1010" cy="300" r="150" fill="#ffd9a0" />
                <path d="M0 430C180 330 300 400 470 350S820 300 980 390s300 20 460-60V900H0Z" fill="#e0697a" />
                <path d="M0 540c210-90 330-10 540-70s420-50 560 20 230 10 340-40V900H0Z" fill="#a8456f" />
                <path d="M0 660c160-60 350 30 560-30s360-80 560-10 220 30 320 0V900H0Z" fill="#5f3263" />
                <path d="M0 780c240-70 420 20 700-30s500-10 740 10V900H0Z" fill="#2b1d3f" />
              </>
            )}
            {wall === 'tide' && (
              <>
                <circle cx="330" cy="210" r="110" fill="#fff0b8" />
                <path d="M0 380c200 60 380-40 620 0s520 50 820-20V900H0Z" fill="#33a6b0" />
                <path d="M0 510c260-50 460 50 720 10s480-60 720 0V900H0Z" fill="#1c7f97" />
                <path d="M0 650c200 50 480-30 760 10s460 40 680-10V900H0Z" fill="#125c7c" />
                <path d="M0 790c300-40 500 30 780 0s440-20 660 10V900H0Z" fill="#0b3a58" />
              </>
            )}
            {wall === 'shapes' && (
              <>
                <circle cx="220" cy="190" r="270" fill="#ff6f4d" />
                <circle cx="760" cy="560" r="330" fill="#f7c948" />
                <circle cx="1280" cy="180" r="260" fill="#3f7fe0" />
                <circle cx="1220" cy="800" r="280" fill="#3fb98a" />
                <circle cx="180" cy="800" r="230" fill="#d977b0" />
              </>
            )}
          </svg>
        )}
        {wall !== 'none' && <div style={{ background: look.theme === 'light' ? 'rgba(255,255,255,.25)' : 'rgba(10,10,14,.3)' }} />}
      </div>
    </div>
  );
}
