import { useEffect, useRef } from 'react';

// Pups: decoration only. Each one walks to a random spot on the bottom strip, rests, repeats.
// Plain DOM inside one effect, since nothing else in the app reads or changes them.
export function Pups() {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const strip = ref.current!;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const rand = (a: number, b: number) => a + Math.random() * (b - a);
    const spot = () => rand(0, Math.max(0, strip.clientWidth - 24));
    const timers = new Set<number>();
    const later = (fn: () => void, ms: number) => { const t = window.setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); };
    // One emoji, tinted, so the pups look different without depending on newer emoji.
    for (const look of ['', 'grayscale(1)', 'sepia(1) saturate(3)', 'grayscale(1) brightness(1.6)', 'hue-rotate(160deg)']) {
      const face = document.createElement('i');
      face.textContent = '🐕';
      if (look) face.style.filter = look;
      const pup = document.createElement('span');
      pup.className = 'pup';
      pup.append(face);
      let x = spot();
      pup.style.transform = `translateX(${x}px)`;
      strip.append(pup);
      if (still) continue;
      const step = () => {
        const to = spot(), ms = Math.abs(to - x) / rand(25, 70) * 1000;
        face.style.scale = to > x ? '-1 1' : ''; // the emoji faces left
        pup.classList.add('walk');
        pup.style.transitionDuration = ms + 'ms';
        pup.style.transform = `translateX(${to}px)`;
        x = to;
        later(() => { pup.classList.remove('walk'); later(step, rand(2000, 12000)); }, ms);
      };
      later(step, rand(300, 5000));
    }
    return () => { timers.forEach(clearTimeout); strip.replaceChildren(); };
  }, []);
  return <footer id="pups" aria-hidden="true" ref={ref} />;
}
