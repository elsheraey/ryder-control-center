import { useEffect, useRef } from 'react';

// Butterflies: decoration only. A few of them flutter around over the tab strip, now and
// then settling for a moment before taking off again. They sit in a layer on top of the tabs
// that ignores the mouse, so they never get in the way of a click.
const WINGS = [
  { wing: '#f7c92f', spot: '#fff3b0' }, // yellow
  { wing: '#ff7a7f', spot: '#ffd0d2' }, // red
  { wing: '#4db5ff', spot: '#d4eeff' }, // blue
  { wing: '#ff8fc7', spot: '#ffe0f0' }, // pink
  { wing: '#ff9f43', spot: '#ffe2c2' }, // orange
];

// Drawn from above, head up. One wing is drawn; the other is its mirror image.
function Wing({ side, wing, spot }: { side: 'l' | 'r'; wing: string; spot: string }) {
  return (
    <g className={'wing ' + side}>
      <path d="M12 9.5 C8.5 1.5 1.5 2.5 2.2 8 C2.6 11 8 11.2 12 10.2 Z" fill={wing} />
      <path d="M12 10.4 C7.5 11 3.6 13.6 5.2 16.8 C6.8 19.4 10.8 15.2 12 11.2 Z" fill={wing} opacity="0.85" />
      <circle cx="6.2" cy="6.8" r="1.5" fill={spot} />
    </g>
  );
}

function Butterfly({ wing, spot, slot }: { wing: string; spot: string; slot: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const fly = ref.current!, sky = fly.parentElement!;
    const drawing = fly.firstElementChild as HTMLElement;
    const room = () => ({ w: Math.max(0, sky.clientWidth - 24), h: Math.max(0, sky.clientHeight - 20) });
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { // settled in its own spot, wings still
      fly.style.transform = `translate(${Math.round(slot * room().w)}px, ${Math.round(room().h / 2)}px)`;
      return;
    }
    const rand = (a: number, b: number) => a + Math.random() * (b - a);
    const timers = new Set<number>();
    const later = (fn: () => void, ms: number) => { const t = window.setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); };
    let x = rand(0, room().w), y = rand(0, room().h);
    fly.style.transform = `translate(${x}px, ${y}px)`;
    const hop = () => {
      const { w, h } = room();
      const tx = rand(0, w), ty = rand(0, h);
      const ms = Math.max(600, (Math.hypot(tx - x, ty - y) / rand(45, 95)) * 1000);
      // head points up in the drawing, so turn it toward where it is going
      drawing.style.rotate = Math.round((Math.atan2(ty - y, tx - x) * 180) / Math.PI + 90) + 'deg';
      fly.classList.remove('rest');
      fly.style.transitionDuration = ms + 'ms';
      fly.style.transform = `translate(${tx}px, ${ty}px)`;
      x = tx; y = ty;
      later(() => {
        if (Math.random() < 0.35) { fly.classList.add('rest'); later(hop, rand(2000, 7000)); } // settle for a while
        else later(hop, rand(0, 500));
      }, ms);
    };
    later(hop, rand(200, 2500));
    return () => { timers.forEach(clearTimeout); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <span className="fly" ref={ref}>
      <span className="flyturn">
        <svg viewBox="0 0 24 20" width="22" height="18">
          <Wing side="l" wing={wing} spot={spot} />
          <Wing side="r" wing={wing} spot={spot} />
          <path d="M11.5 6 Q10 3.2 9 2.6 M12.5 6 Q14 3.2 15 2.6" fill="none" stroke="#20263a" strokeWidth="0.6" strokeLinecap="round" />
          <rect x="11.25" y="5.6" width="1.5" height="9.4" rx="0.75" fill="#20263a" />
        </svg>
      </span>
    </span>
  );
}

export function Butterflies() {
  return (
    <div className="flutter" aria-hidden="true">
      {WINGS.map((c, i) => <Butterfly key={i} {...c} slot={(i + 0.5) / WINGS.length} />)}
    </div>
  );
}
