import { useEffect, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import type { Session, State } from '../types';
import { base } from '../format';
import { statusOf } from '../sessions';
import { groupOf } from '../groups';
import { DRAG_TYPE } from '../tabs';
import { Butterflies } from './Butterflies';

// The tab strip across the top of the main area. `tabs` are the kept tabs. When the selected
// session is not one of them it shows as one extra tab in italics (a preview, as in VS Code):
// it is replaced by the next thing you look at unless you keep it.
export function SessionTabs({ st, rows, tabs, sel, onSelect, onClose, onKeep, onPlace, onNew }: {
  st: State; rows: Session[]; tabs: string[]; sel: string | null;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
  onKeep: (id: string) => void;
  onPlace: (id: string, beforeId: string | null) => void; // drop: reorder, or add a session as a tab
  onNew: () => void;
}) {
  const strip = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState<string | null>(null); // tab id, or 'end'
  const byId = new Map(rows.map((s) => [s.sessionId, s]));
  const preview = sel && !tabs.includes(sel) && byId.has(sel) ? sel : null;
  const shown = preview ? [...tabs, preview] : tabs;

  useEffect(() => { // keep the selected tab in view
    strip.current?.querySelector('.stab.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [sel, shown.length]);

  const dragging = (ev: DragEvent) => ev.dataTransfer.types.includes(DRAG_TYPE);
  const targetOf = (ev: DragEvent) => (ev.target as HTMLElement).closest<HTMLElement>('.stab')?.dataset.id || 'end';

  return (
    <div className="stabs" role="tablist" ref={strip}
      onDragOver={(ev) => { if (!dragging(ev)) return; ev.preventDefault(); ev.dataTransfer.dropEffect = 'move'; setOver(targetOf(ev)); }}
      onDragLeave={(ev) => { if (!ev.currentTarget.contains(ev.relatedTarget as Node | null)) setOver(null); }}
      onDrop={(ev) => {
        if (!dragging(ev)) return;
        ev.preventDefault();
        const id = ev.dataTransfer.getData(DRAG_TYPE), target = targetOf(ev);
        setOver(null);
        if (id) onPlace(id, target === 'end' || target === preview ? null : target);
      }}>
      {shown.map((id) => {
        const s = byId.get(id), isPreview = id === preview;
        const group = s && groupOf(st.groups, id);
        const tip = s ? [s.title, base(s.cwd), group && 'group ' + group.name, isPreview && 'double-click to keep this tab'].filter(Boolean).join(' · ') : '';
        return (
          <div key={id} role="tab" tabIndex={0} aria-selected={id === sel} data-id={id} title={tip}
            className={'stab' + (id === sel ? ' on' : '') + (isPreview ? ' preview' : '') + (over === id ? ' dragover' : '')}
            draggable={!!s && !id.startsWith('term:')}
            onDragStart={(ev) => { ev.dataTransfer.setData(DRAG_TYPE, id); ev.dataTransfer.effectAllowed = 'move'; }}
            onClick={() => onSelect(id)}
            onDoubleClick={() => onKeep(id)}
            onAuxClick={(ev) => { if (ev.button === 1) { ev.preventDefault(); onClose(id); } }}
            onKeyDown={(ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); onSelect(id); } }}>
            <span className={'dot ' + (s ? statusOf(st, s)[1] : 'ended')} />
            <span className="st">{s ? s.title : 'Loading…'}</span>
            <button className="x" title="Close tab (the session keeps running)" aria-label={'Close tab ' + (s ? s.title : '')}
              onClick={(ev) => { ev.stopPropagation(); onClose(id); }}>×</button>
          </div>
        );
      })}
      {!shown.length && <span className="stabs-empty">No tabs open. Pick a session on the left.</span>}
      <button className={'plus' + (over === 'end' ? ' dragover' : '')} title="New session" aria-label="New session" onClick={onNew}>+</button>
      <Butterflies />
    </div>
  );
}
