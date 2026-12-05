import { useEffect, useRef } from 'react';

// Pups: decoration only, one per open session. A pup trots in when a session opens, then
// walks to a random spot on the bottom strip, rests, repeats, and is gone when its session
// ends. They are small drawings (not emoji) so they can have their own coat and collar
// colors, legs that step while walking and a tail that wags. The drawing faces right.
const MAX_PUPS = 24; // beyond this the strip is just a crowd
const COATS = [
  { fur: '#c98b4f', ear: '#8f5c2e', muzzle: '#ecd2b0', collar: '#dc232b' }, // tan, red collar
  { fur: '#f1f1f1', ear: '#b9bcc6', muzzle: '#ffffff', collar: '#2f7de1' }, // white, blue collar
  { fur: '#8f93a0', ear: '#5d616e', muzzle: '#c9ccd6', collar: '#45c46a' }, // grey, green collar
  { fur: '#e6ad45', ear: '#b47a1c', muzzle: '#f6dfae', collar: '#ff6fae' }, // golden, pink collar
  { fur: '#7a5238', ear: '#4f3322', muzzle: '#c9a585', collar: '#f7c92f' }, // brown, yellow collar
  { fur: '#ddd3bf', ear: '#a89a7c', muzzle: '#f7f1e3', collar: '#ff8a3d' }, // cream, orange collar
];

// The same session always gets the same coat.
function coatFor(id: string) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return COATS[h % COATS.length];
}

// `slot` (0 to 1) is where the pup stands when motion is turned off.
function Pup({ coat, slot }: { coat: (typeof COATS)[number]; slot: number }) {
  const { fur, ear, muzzle, collar } = coat;
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const pup = ref.current!, strip = pup.parentElement!;
    const drawing = pup.firstElementChild as SVGElement;
    const room = () => Math.max(0, strip.clientWidth - 40);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { // stand still in its own spot
      pup.style.transform = `translateX(${Math.round(slot * room())}px)`;
      return;
    }
    const rand = (a: number, b: number) => a + Math.random() * (b - a);
    const timers = new Set<number>();
    const later = (fn: () => void, ms: number) => { const t = window.setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); };
    let x = -40; // starts just off the left edge and trots in
    pup.style.transform = `translateX(${x}px)`;
    const step = () => {
      const to = rand(0, room()), ms = (Math.abs(to - x) / rand(30, 75)) * 1000;
      drawing.style.scale = to < x ? '-1 1' : ''; // turn around to walk left
      pup.classList.add('walk');
      pup.style.transitionDuration = ms + 'ms';
      pup.style.transform = `translateX(${to}px)`;
      x = to;
      later(() => { pup.classList.remove('walk'); later(step, rand(2000, 12000)); }, ms);
    };
    later(step, rand(100, 1500));
    return () => { timers.forEach(clearTimeout); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <span className="pup" ref={ref}>
      <svg viewBox="0 0 34 26" width="34" height="26">
        <path className="tail" d="M6.5 13 Q2.5 10.5 3.2 5.5" fill="none" stroke={fur} strokeWidth="2.6" strokeLinecap="round" />
        <rect className="leg b" x="7.2" y="16" width="2.8" height="8.6" rx="1.4" fill={ear} />
        <rect className="leg a" x="19.2" y="16" width="2.8" height="8.6" rx="1.4" fill={ear} />
        <rect x="5" y="10" width="20" height="9.6" rx="4.8" fill={fur} />
        <rect className="leg a" x="10.4" y="16" width="2.8" height="8.6" rx="1.4" fill={fur} />
        <rect className="leg b" x="22.2" y="16" width="2.8" height="8.6" rx="1.4" fill={fur} />
        <path d="M22.6 10.6 L24.6 15.4" stroke={collar} strokeWidth="2.4" strokeLinecap="round" />
        <circle cx="26.6" cy="8.6" r="5.6" fill={fur} />
        <rect x="28.2" y="8.4" width="5.4" height="4.4" rx="2.2" fill={muzzle} />
        <circle cx="32.6" cy="9.4" r="1.05" fill="#1b1f2e" />
        <circle cx="27.9" cy="7.2" r="0.95" fill="#1b1f2e" />
        <ellipse className="ear" cx="23.4" cy="9.4" rx="2.2" ry="4" fill={ear} />
      </svg>
    </span>
  );
}

// `ids` are the open sessions' ids. Keyed by id, so a pup stays with its session.
export function Pups({ ids }: { ids: string[] }) {
  const shown = ids.slice(0, MAX_PUPS);
  return (
    <footer id="pups" aria-hidden="true">
      {shown.map((id, i) => <Pup key={id} coat={coatFor(id)} slot={(i + 0.5) / shown.length} />)}
    </footer>
  );
}
