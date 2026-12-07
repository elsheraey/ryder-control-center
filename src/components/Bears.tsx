import { useEffect, useRef } from 'react';

// Teddy bears: decoration only, one per open session. A bear waddles in when a session
// opens, then walks to a random spot on the bottom strip, rests, repeats, and is gone when
// its session ends. They are small drawings (not emoji) so each can have its own fur and
// bow colors, and waddle from side to side with its feet and arms swinging as it walks.
// The drawing faces the viewer.
const MAX_BEARS = 24; // beyond this the strip is just a crowd
const FURS = [
  { fur: '#a8723f', inner: '#7a4e28', belly: '#e3c39a', bow: '#d9534f' }, // classic brown, red bow
  { fur: '#d9a55a', inner: '#a8762f', belly: '#f3dcb2', bow: '#4a8fd9' }, // honey, blue bow
  { fur: '#e8ddc8', inner: '#bfae8c', belly: '#faf5ea', bow: '#e07aa8' }, // cream, pink bow
  { fur: '#8d8f99', inner: '#62646e', belly: '#c9cbd3', bow: '#4caf6a' }, // grey, green bow
  { fur: '#6b4630', inner: '#472d1d', belly: '#b98f6d', bow: '#e0b44a' }, // chocolate, amber bow
  { fur: '#c98f6b', inner: '#9a6446', belly: '#f0d2bd', bow: '#8c6fd1' }, // caramel, violet bow
];

// The same session always gets the same bear.
function furFor(id: string) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return FURS[h % FURS.length];
}

const EYE = '#1b1f2e';

// `slot` (0 to 1) is where the bear stands when motion is turned off.
function Bear({ look, slot }: { look: (typeof FURS)[number]; slot: number }) {
  const { fur, inner, belly, bow } = look;
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const bear = ref.current!, strip = bear.parentElement!;
    const room = () => Math.max(0, strip.clientWidth - 30);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { // stand still in its own spot
      bear.style.transform = `translateX(${Math.round(slot * room())}px)`;
      return;
    }
    const rand = (a: number, b: number) => a + Math.random() * (b - a);
    const timers = new Set<number>();
    const later = (fn: () => void, ms: number) => { const t = window.setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); };
    let x = -30; // starts just off the left edge and waddles in
    bear.style.transform = `translateX(${x}px)`;
    const step = () => {
      const to = rand(0, room()), ms = (Math.abs(to - x) / rand(18, 40)) * 1000; // bears are slower than pups
      bear.classList.add('walk');
      bear.style.transitionDuration = ms + 'ms';
      bear.style.transform = `translateX(${to}px)`;
      x = to;
      later(() => { bear.classList.remove('walk'); later(step, rand(3000, 14000)); }, ms);
    };
    later(step, rand(100, 1500));
    return () => { timers.forEach(clearTimeout); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <span className="bear" ref={ref}>
      <svg viewBox="0 0 26 28" width="24" height="26">
        {/* feet */}
        <g className="foot a"><ellipse cx="9" cy="25.2" rx="3.3" ry="2.5" fill={fur} /><ellipse cx="9" cy="25.6" rx="1.8" ry="1.3" fill={belly} /></g>
        <g className="foot b"><ellipse cx="17" cy="25.2" rx="3.3" ry="2.5" fill={fur} /><ellipse cx="17" cy="25.6" rx="1.8" ry="1.3" fill={belly} /></g>
        {/* arms, then body over them */}
        <ellipse className="arm a" cx="6" cy="17.6" rx="2.3" ry="3.8" fill={fur} transform="rotate(28 6 17.6)" />
        <ellipse className="arm b" cx="20" cy="17.6" rx="2.3" ry="3.8" fill={fur} transform="rotate(-28 20 17.6)" />
        <ellipse cx="13" cy="18.6" rx="6.6" ry="6.4" fill={fur} />
        <ellipse cx="13" cy="19.6" rx="4" ry="4.1" fill={belly} />
        {/* ears, then head over them */}
        <circle cx="7.7" cy="3.8" r="2.7" fill={fur} />
        <circle cx="7.7" cy="3.8" r="1.4" fill={inner} />
        <circle cx="18.3" cy="3.8" r="2.7" fill={fur} />
        <circle cx="18.3" cy="3.8" r="1.4" fill={inner} />
        <circle cx="13" cy="8.6" r="6.1" fill={fur} />
        <ellipse cx="13" cy="10.8" rx="2.7" ry="2.1" fill={belly} />
        <ellipse cx="13" cy="10" rx="1.15" ry="0.85" fill={EYE} />
        <path d="M13 10.8 V11.7 M11.9 12.2 Q13 12.9 14.1 12.2" fill="none" stroke={EYE} strokeWidth="0.5" strokeLinecap="round" />
        <circle cx="10.6" cy="7.6" r="0.9" fill={EYE} />
        <circle cx="15.4" cy="7.6" r="0.9" fill={EYE} />
        {/* bow at the neck */}
        <path d="M13 14.4 L9.8 12.9 L9.8 15.9 Z M13 14.4 L16.2 12.9 L16.2 15.9 Z" fill={bow} />
        <circle cx="13" cy="14.4" r="0.9" fill={bow} />
      </svg>
    </span>
  );
}

// `ids` are the open sessions' ids. Keyed by id, so a bear stays with its session.
export function Bears({ ids }: { ids: string[] }) {
  const shown = ids.slice(0, MAX_BEARS);
  return (
    <footer id="bears" aria-hidden="true">
      {shown.map((id, i) => <Bear key={id} look={furFor(id)} slot={(i + 0.5) / shown.length} />)}
    </footer>
  );
}
