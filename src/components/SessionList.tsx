import { useCallback, useState } from 'react';
import type { DragEvent } from 'react';
import type { DialogMode, Group, Session, State } from '../types';
import { ago, base, tilde, tok } from '../format';
import { canGroup, isBg, isLive, sortSessions, statusOf, termOf } from '../sessions';
import { addGroup, deleteGroup, groupOf, moveToGroup, renameGroup, toggleGroup } from '../groups';
import { Bar } from './Header';
import { Menu } from './Menu';
import type { MenuItem } from './Menu';
import { NameDialog } from './NameDialog';

type MenuState = { kind: 'session' | 'group'; id: string; rect: DOMRect } | null;
type Naming = { kind: 'new'; sessionId?: string } | { kind: 'rename'; group: Group } | null;
// Where a dragged session is hovering: a group id, the ungrouped list, or the "+ Group" button.
type DropTarget = string | null;
const LOOSE = 'loose', NEW = 'new';
const DRAG_TYPE = 'application/x-rcc-session';

function Row({ st, s, selected, dragging, onSelect, onMenu, onDrag, group }: {
  st: State; s: Session; selected: boolean; dragging: boolean; onSelect: () => void;
  onMenu?: (rect: DOMRect) => void; onDrag?: (id: string | null) => void;
  group?: string; // shown as a chip when the row is listed outside its group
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
      <button className="row" onClick={onSelect}>
        <span className={'dot ' + cls} />
        <span className="t">{s.title}</span>
        <span className="when">{s.updatedAt ? ago(s.updatedAt) : ''}</span>
        <span className="m">
          <span className="dir">{base(s.cwd)}</span>
          {group && <span className="tag gtag" title={'In the group ' + group}>{group}</span>}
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

export function SessionList({ st, rows, sel, onSelect, onNew, onShell, onGroups }: {
  st: State; rows: Session[]; sel: string | null;
  onSelect: (id: string) => void; onNew: (mode: DialogMode) => void; onShell: (cwd: string) => void;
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
      if (!dragging) return;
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

  // The list has two zones. "Active" holds every session that is running right now, whichever
  // group it belongs to. "Not active" holds the rest: groups (showing only their sessions
  // that are not running) and then recent ungrouped sessions. A session is listed once: it
  // moves up to Active when it starts and back to its group when it stops.
  const byId = new Map(rows.map((s) => [s.sessionId, s]));
  const grouped = new Set(groups.flatMap((g) => g.sessionIds));
  const active = sortSessions(st, rows.filter((s) => isLive(st, s)));
  const past = sortSessions(st, rows.filter((s) => !isLive(st, s) && !grouped.has(s.sessionId)));
  const current = rows.find((s) => s.sessionId === sel);
  const here = (current && current.cwd) || st.home;

  const row = (s: Session, showGroup = false) => (
    <Row key={s.sessionId} st={st} s={s} selected={s.sessionId === sel} dragging={s.sessionId === dragging}
      group={showGroup ? groupOf(groups, s.sessionId)?.name : undefined}
      onSelect={() => onSelect(s.sessionId)}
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
    <aside>
      <div className="top">
        <button className="new" onClick={() => onNew('term')}>+ New session</button>
        <button className="btn" title="Start a session that works on its own in the background" onClick={() => onNew('bg')}>Background</button>
        <button className="btn" title={'Open a plain shell in ' + tilde(here, st.home)} onClick={() => onShell(here)}>Shell</button>
      </div>

      <div className="zone on">
        <span>Active</span><span className="zcount">{active.length}</span>
        <span className="zhint">running now</span>
      </div>
      {active.length ? active.map((s) => row(s, true)) : <div className="hint pad">Nothing is running.</div>}

      <div className="zone">
        <span>Not active</span>
        <button className={'gadd' + (over === NEW ? ' drop' : '')} title="Create a group. You can also drop a session here."
          onClick={() => setNaming({ kind: 'new' })}
          {...dropOn(NEW, (id) => setNaming({ kind: 'new', sessionId: id }))}>+ Group</button>
      </div>

      {groups.map((g) => {
        const members = g.sessionIds.map((id) => byId.get(id)).filter((s): s is Session => !!s);
        const parked = sortSessions(st, members.filter((s) => !isLive(st, s)));
        const running = members.length - parked.length;
        return (
          <div className={'gsec' + (over === g.id ? ' drop' : '')} key={g.id}
            {...dropOn(g.id, (id) => { if (!g.sessionIds.includes(id)) onGroups(moveToGroup(groups, id, g.id)); })}>
            <div className={'ghead' + (g.collapsed ? '' : ' open')}>
              <button className="gtoggle" aria-expanded={!g.collapsed} title="Click to fold, double-click to rename"
                onClick={(ev) => { if (ev.detail <= 1) onGroups(toggleGroup(groups, g.id)); /* 0 is the keyboard, 2 is a double-click */ }}
                onDoubleClick={() => { onGroups(toggleGroup(groups, g.id)); /* undo the first click's fold */ setNaming({ kind: 'rename', group: g }); }}>
                <span className="tw">▸</span>
                <span className="gname">{g.name}</span>
                <span className="gcount">{parked.length}</span>
                {running > 0 && <span className="gactive" title="Listed under Active while they run">+{running} active</span>}
              </button>
              <button className="more" title="Group options" aria-label={'Options for group ' + g.name}
                onClick={(ev) => setMenu({ kind: 'group', id: g.id, rect: ev.currentTarget.getBoundingClientRect() })}>⋯</button>
            </div>
            {!g.collapsed && (parked.length ? parked.map((s) => row(s))
              : <div className="hint pad">{running ? 'All of its sessions are running, see Active.' : 'Empty. Drag a session here.'}</div>)}
          </div>
        );
      })}

      {/* Dropping a grouped session on the recent list takes it out of its group. */}
      <div className={'loose' + (over === LOOSE && dragging && groupOf(groups, dragging) ? ' drop' : '')}
        {...dropOn(LOOSE, (id) => { if (groupOf(groups, id)) onGroups(moveToGroup(groups, id, null)); })}>
        <div className="group"><span>{groups.length ? 'Recent, ungrouped' : 'Recent'}</span></div>
        {past.length ? past.map((s) => row(s)) : <div className="hint pad">No other recent sessions.</div>}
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
    </aside>
  );
}
