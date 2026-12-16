import { useEffect, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import type { FileRef, Session, State } from '../types';
import { base } from '../format';
import { statusOf } from '../sessions';
import { groupOf } from '../groups';
import { DRAG_TYPE } from '../tabs';
import { fileKey, hasFile, sameFile } from '../files';

// The tab strip across the top of the main area. `tabs` are the kept tabs. When the selected
// session is not one of them it shows as one extra tab in italics (a preview, as in VS Code):
// it is replaced by the next thing you look at unless you keep it. File tabs come after the
// sessions and work the same way; `file` is the file in front, if a file is.
export function SessionTabs({ st, rows, tabs, sel, files, file, onSelect, onClose, onKeep, onPlace, onNew, onFile, onCloseFile, onKeepFile }: {
  st: State; rows: Session[]; tabs: string[]; sel: string | null; files: FileRef[]; file: FileRef | null;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
  onKeep: (id: string) => void;
  onPlace: (id: string, beforeId: string | null) => void; // drop: reorder, or add a session as a tab
  onNew: () => void;
  onFile: (f: FileRef) => void; onCloseFile: (f: FileRef) => void; onKeepFile: (f: FileRef) => void;
}) {
  const strip = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState<string | null>(null); // tab id, or 'end'
  const byId = new Map(rows.map((s) => [s.sessionId, s]));
  const preview = sel && !tabs.includes(sel) && byId.has(sel) ? sel : null;
  const shown = preview ? [...tabs, preview] : tabs;
  const shownFiles = file && !hasFile(files, file) ? [...files, file] : files;

  useEffect(() => { // keep the selected tab in view
    strip.current?.querySelector('.stab.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [sel, file, shown.length]);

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
          <div key={id} role="tab" tabIndex={0} aria-selected={id === sel && !file} data-id={id} title={tip}
            className={'stab' + (id === sel && !file ? ' on' : '') + (isPreview ? ' preview' : '') + (over === id ? ' dragover' : '')}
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
      {shownFiles.map((f) => {
        const on = sameFile(f, file), isPreview = !hasFile(files, f), name = f.path.split('/').pop();
        return (
          <div key={fileKey(f)} role="tab" tabIndex={0} aria-selected={on} title={fileKey(f) + (isPreview ? ' · double-click to keep this tab' : '')}
            className={'stab' + (on ? ' on' : '') + (isPreview ? ' preview' : '')}
            onClick={() => onFile(f)}
            onDoubleClick={() => onKeepFile(f)}
            onAuxClick={(ev) => { if (ev.button === 1) { ev.preventDefault(); onCloseFile(f); } }}
            onKeyDown={(ev) => { if (ev.target === ev.currentTarget && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); onFile(f); } }}>
            <svg className="fico" viewBox="0 0 12 14" width="11" height="13" aria-hidden="true"><path d="M1.5 1h6l3 3v9h-9z M7.5 1v3h3" /></svg>
            <span className="st">{name}</span>
            <button className="x" title="Close tab" aria-label={'Close tab ' + name}
              onClick={(ev) => { ev.stopPropagation(); onCloseFile(f); }}>×</button>
          </div>
        );
      })}
      {!shown.length && !shownFiles.length && <span className="stabs-empty">No tabs open. Pick a session on the left.</span>}
      <button className={'plus' + (over === 'end' ? ' dragover' : '')} title="New session" aria-label="New session" onClick={onNew}>+</button>
    </div>
  );
}
