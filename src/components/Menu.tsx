import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';

export interface MenuItem { label: ReactNode; onPick?: () => void; checked?: boolean; danger?: boolean; heading?: boolean }

// A small popup menu placed under the button that opened it. Closes on a pick, a click
// outside, or Escape.
export function Menu({ anchor, items, onClose }: { anchor: DOMRect; items: MenuItem[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const down = (ev: MouseEvent) => { if (!ref.current?.contains(ev.target as Node)) onClose(); };
    const key = (ev: KeyboardEvent) => { if (ev.key === 'Escape') onClose(); };
    document.addEventListener('mousedown', down);
    document.addEventListener('keydown', key);
    ref.current?.querySelector('button')?.focus();
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key); };
  }, [onClose]);

  const height = items.length * 30 + 12;
  const top = Math.max(8, Math.min(anchor.bottom + 4, window.innerHeight - height - 8));
  const left = Math.max(8, Math.min(anchor.left, window.innerWidth - 240));
  return (
    <div className="menu" role="menu" ref={ref} style={{ top, left }}>
      {items.map((it, i) => it.heading
        ? <div className="mhead" key={i}>{it.label}</div>
        : (
          <button key={i} role="menuitem" className={it.danger ? 'danger' : ''}
            onClick={() => { onClose(); it.onPick?.(); }}>
            <span className="check">{it.checked ? '✓' : ''}</span>{it.label}
          </button>
        ))}
    </div>
  );
}
