import type { ReactNode } from 'react';
import type { Side } from '../types';

const ICONS: Record<'explorer' | 'search' | 'agents', { label: string; keys: string; icon: ReactNode }> = {
  explorer: { label: 'Explorer', keys: 'Ctrl+Shift+E', icon: <><path d="M8 3h7l4 4v10H8z" /><path d="M15 3v4h4" /><path d="M8 7H5v14h10v-4" /></> },
  search: { label: 'Search', keys: 'Ctrl+Shift+F', icon: <><circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5 21 21" /></> },
  agents: { label: 'Agents', keys: 'Ctrl+Shift+A', icon: <><rect x="4" y="8" width="16" height="11" rx="3" /><path d="M12 8V4M9 13v1.5M15 13v1.5" /><circle cx="12" cy="3.5" r=".8" /></> },
};
const ORDER = ['explorer', 'search', 'agents'] as const;

// The icon strip at the far left, as in VS Code: it picks what the left bar shows. Clicking
// the one already showing hides the bar.
export function ActivityBar({ side, needYou, onPick }: { side: Side; needYou: number; onPick: (side: Side) => void }) {
  return (
    <nav className="activity" aria-label="Left bar">
      {ORDER.map((k) => {
        const { label, keys, icon } = ICONS[k], on = k === side;
        const waiting = k === 'agents' && needYou ? `, ${needYou} need you` : '';
        return (
          <button key={k} className={on ? 'on' : ''} aria-pressed={on} aria-label={label + waiting} title={`${label} (${keys})${waiting}`}
            onClick={() => onPick(on ? 'none' : k)}>
            <svg viewBox="0 0 24 24" width="23" height="23" aria-hidden="true">{icon}</svg>
            {waiting && <span className="badge">{needYou}</span>}
          </button>
        );
      })}
    </nav>
  );
}
