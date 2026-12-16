import { useCallback, useState } from 'react';
import type { DragEvent } from 'react';
import type { Group, Session, State } from '../types';
import { ago, base, tilde, tok } from '../format';
import { canGroup, isBg, sortSessions, statusOf, termOf } from '../sessions';
import { addGroup, deleteGroup, groupOf, moveToGroup, renameGroup, toggleGroup } from '../groups';
import { Bar } from './Usage';
import { Menu } from './Menu';
import type { MenuItem } from './Menu';
import { NameDialog } from './NameDialog';
import { DRAG_TYPE } from '../tabs';

type MenuState = { kind: 'session' | 'group'; id: string; rect: DOMRect } | null;
type Naming = { kind: 'new'; sessionId?: string } | { kind: 'rename'; group: Group } | null;
// Where a dragged session is hovering: a group id, the ungrouped list, or the "+ Group" button.
type DropTarget = string | null;
const LOOSE = 'loose', NEW = 'new';

function Row({ st, s, selected, dragging, onSelect, onKeep, onMenu, onDrag }: {
  st: State; s: Session; selected: boolean; dragging: boolean; onSelect: () => void; onKeep: () => void;
  onMenu?: (rect: DOMRect) => void; onDrag?: (id: string | null) => void;
}) {
  const [, cls] = statusOf(st, s);
  return (
    <div className={'rowwrap' + (selected ? ' sel' : '') + (dragging ? ' dragging' : '')} draggable={!!onDrag}
      onDragStart={onDrag && ((ev) => {
        ev.dataTransfer.setData(DRAG_TYPE, s.sessionId);
        ev.dataTransfer.effectAllowed = 'move';
        onDrag(s.sessionId);
      })}
      onDragEnd={onDrag && (() => onDrag(null))}>
      <button className="row" title="Click to look, double-click to keep it open as a tab" onClick={onSelect} onDoubleClick={onKeep}>
        <span className={'dot ' + cls} />
        <span className="t">{s.title}</span>
        <span className="when">{s.updatedAt ? ago(s.updatedAt) : ''}</span>
        <span className="m">
          <span className="dir">{base(s.cwd)}</span>
          {termOf(st, s) && <span className="tag" title="Running in a terminal in this app">&gt;_</span>}
          {isBg(s) && <span className="tag">background</span>}
          {s.entrypoint === 'claude-vscode' && <span className="tag">VS Code</span>}
          {s.ctx && (s.ctx.exact
            ? <span className="ctx" title="Context window used"><Bar pct={s.ctx.pct || 0} />{Math.round(s.ctx.pct || 0)}%</span>
            : <span className="ctx" title="Tokens in context, estimated from the transcript">{tok(s.ctx.tokens || 0)}</span>)}
        </span>
      </button>
      {onMenu && (
        <button className="more" title="Group…" aria-label={'Group options for ' + s.title}
          onClick={(ev) => onMenu(ev.currentTarget.getBoundingClientRect())}>⋯</button>
      )}
    </div>
  );
}

// The Agents panel of the left bar: every session that is not open as a tab. `st.groups` holds only the person's
// own groups here (the app passes a view without the hidden one).
export function SessionList({ active, st, rows, sel, tabs, onSelect, onKeep, onNew, onNewWithOptions, onGroups }: {
  active: boolean; // on screen; it stays loaded while the explorer or the search shows
  st: State; rows: Session[]; sel: string | null; tabs: string[];
  onSelect: (id: string) => void; onKeep: (id: string) => void;
  onNew: (cwd: string) => void; // start a session right away, as a tab
  onNewWithOptions: () => void;  // ask for folder, name and where to run first
  onGroups: (groups: Group[]) => void;
}) {
  const [menu, setMenu] = useState<MenuState>(null);
  const [naming, setNaming] = useState<Naming>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<DropTarget>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const groups = st.groups;

  // Makes an element a place to drop a dragged session. `inner` is for a target that sits
  // inside another one, so the outer one does not also react.
  const dropOn = (target: string, onDropped: (sessionId: string) => void, inner = false) => ({
    onDragOver: (ev: DragEvent) => {
      if (!dragging && !ev.dataTransfer.types.includes(DRAG_TYPE)) return; // a row from here, or a tab
      ev.preventDefault();
      if (inner) ev.stopPropagation();
      ev.dataTransfer.dropEffect = 'move';
      if (over !== target) setOver(target);
    },
    onDragLeave: (ev: DragEvent) => {
      if (!ev.currentTarget.contains(ev.relatedTarget as Node | null)) setOver((o) => (o === target ? null : o));
    },
    onDrop: (ev: DragEvent) => {
      ev.preventDefault();
      if (inner) ev.stopPropagation();
      const id = dragging || ev.dataTransfer.getData(DRAG_TYPE);
      setDragging(null); setOver(null);
      if (id) onDropped(id);
    },
  });
  const endDrag = (id: string | null) => { setDragging(id); if (!id) setOver(null); };

  // Sessions that are open as tabs are not repeated here. Groups show their other sessions,
  // then come the ungrouped ones, running first.
  const byId = new Map(rows.map((s) => [s.sessionId, s]));
  const tabbed = new Set(tabs);
  const grouped = new Set(groups.flatMap((g) => g.sessionIds));
  const others = sortSessions(st, rows.filter((s) => !tabbed.has(s.sessionId) && !grouped.has(s.sessionId)));
  const current = rows.find((s) => s.sessionId === sel);
  const here = (current && current.cwd) || st.home;

  const row = (s: Session) => (
    <Row key={s.sessionId} st={st} s={s} selected={s.sessionId === sel} dragging={s.sessionId === dragging}
      onSelect={() => onSelect(s.sessionId)} onKeep={() => onKeep(s.sessionId)}
      onMenu={canGroup(s) ? (rect) => setMenu({ kind: 'session', id: s.sessionId, rect }) : undefined}
      onDrag={canGroup(s) ? endDrag : undefined} />
  );

  let items: MenuItem[] = [];
  if (menu?.kind === 'session') {
    const id = menu.id, mine = groupOf(groups, id);
    items = [
      ...(groups.length ? [{ label: 'Move to group', heading: true }] : []),
      ...groups.map((g) => ({ label: g.name, checked: g.id === mine?.id, onPick: () => onGroups(moveToGroup(groups, id, g.id)) })),
      { label: 'New group…', onPick: () => setNaming({ kind: 'new', sessionId: id }) },
      ...(mine ? [{ label: 'Remove from group', onPick: () => onGroups(moveToGroup(groups, id, null)) }] : []),
    ];
  } else if (menu?.kind === 'group') {
    const g = groups.find((x) => x.id === menu.id);
    if (g) {
      items = [
        { label: 'Rename group', onPick: () => setNaming({ kind: 'rename', group: g }) },
        { label: 'Delete group', danger: true, onPick: () => {
          if (!g.sessionIds.length || confirm(`Delete the group "${g.name}"? Its sessions are kept and go back to the main list.`)) onGroups(deleteGroup(groups, g.id));
        } },
      ];
    }
  }

  return (
    <div className="side" hidden={!active}>
      <div className="alist">
      <div className="top">
        <button className="new" title={'Start a session right away in ' + tilde(here, st.home)} onClick={() => onNew(here)}>+ New session</button>
        <button className="btn" title="Choose the folder, a name, or run it in Windows Terminal or in the background" aria-label="New session with options"
          onClick={onNewWithOptions}>▾</button>
      </div>

      {groups.map((g) => {
        const members = g.sessionIds.map((id) => byId.get(id)).filter((s): s is Session => !!s);
        const listed = sortSessions(st, members.filter((s) => !tabbed.has(s.sessionId)));
        const inTabs = members.length - listed.length;
        return (
          <div className={'gsec' + (over === g.id ? ' drop' : '')} key={g.id}
            {...dropOn(g.id, (id) => { if (!g.sessionIds.includes(id)) onGroups(moveToGroup(groups, id, g.id)); })}>
            <div className={'ghead' + (g.collapsed ? '' : ' open')}>
              <button className="gtoggle" aria-expanded={!g.collapsed} title="Click to fold, double-click to rename"
                onClick={(ev) => { if (ev.detail <= 1) onGroups(toggleGroup(groups, g.id)); /* 0 is the keyboard, 2 is a double-click */ }}
                onDoubleClick={() => { onGroups(toggleGroup(groups, g.id)); /* undo the first click's fold */ setNaming({ kind: 'rename', group: g }); }}>
                <span className="tw">▸</span>
                <span className="gname">{g.name}</span>
                <span className="gcount">{listed.length}</span>
                {inTabs > 0 && <span className="gactive" title="Open as tabs, so not repeated here">+{inTabs} in tabs</span>}
              </button>
              <button className="more" title="Group options" aria-label={'Options for group ' + g.name}
                onClick={(ev) => setMenu({ kind: 'group', id: g.id, rect: ev.currentTarget.getBoundingClientRect() })}>⋯</button>
            </div>
            {!g.collapsed && (listed.length ? listed.map(row)
              : <div className="hint pad">{inTabs ? 'All of its sessions are open as tabs.' : 'Empty. Drag a session here.'}</div>)}
          </div>
        );
      })}

      {/* Dropping a grouped session on this list takes it out of its group. */}
      <div className={'loose' + (over === LOOSE ? ' drop' : '')}
        {...dropOn(LOOSE, (id) => { if (groupOf(groups, id)) onGroups(moveToGroup(groups, id, null)); })}>
        <div className="group">
          <span>{groups.length ? 'Other sessions' : 'Sessions'}</span>
          <button className={'gadd' + (over === NEW ? ' drop' : '')} title="Create a group. You can also drop a session here."
            onClick={() => setNaming({ kind: 'new' })}
            {...dropOn(NEW, (id) => setNaming({ kind: 'new', sessionId: id }), true)}>+ Group</button>
        </div>
        {others.length ? others.map(row) : <div className="hint pad">Nothing else here. Everything recent is open as a tab.</div>}
      </div>

      </div>

      {menu && items.length > 0 && <Menu anchor={menu.rect} items={items} onClose={closeMenu} />}
      {naming && (
        <NameDialog
          title={naming.kind === 'new' ? 'New group' : 'Rename group'}
          initial={naming.kind === 'new' ? 'New group' : naming.group.name}
          action={naming.kind === 'new' ? 'Create' : 'Rename'}
          onClose={() => setNaming(null)}
          onSubmit={(name) => onGroups(naming.kind === 'new' ? addGroup(groups, name, naming.sessionId) : renameGroup(groups, naming.group.id, name))} />
      )}
    </div>
  );
}
