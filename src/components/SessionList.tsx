import { useCallback, useState } from 'react';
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

function Row({ st, s, selected, onSelect, onMenu }: {
  st: State; s: Session; selected: boolean; onSelect: () => void; onMenu?: (rect: DOMRect) => void;
}) {
  const [, cls] = statusOf(st, s);
  return (
    <div className={'rowwrap' + (selected ? ' sel' : '')}>
      <button className="row" onClick={onSelect}>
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

export function SessionList({ st, rows, sel, onSelect, onNew, onShell, onGroups }: {
  st: State; rows: Session[]; sel: string | null;
  onSelect: (id: string) => void; onNew: (mode: DialogMode) => void; onShell: (cwd: string) => void;
  onGroups: (groups: Group[]) => void;
}) {
  const [menu, setMenu] = useState<MenuState>(null);
  const [naming, setNaming] = useState<Naming>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const groups = st.groups;

  const byId = new Map(rows.map((s) => [s.sessionId, s]));
  const grouped = new Set(groups.flatMap((g) => g.sessionIds));
  const loose = rows.filter((s) => !grouped.has(s.sessionId));
  const live = sortSessions(st, loose.filter((s) => isLive(st, s)));
  const past = sortSessions(st, loose.filter((s) => !isLive(st, s)));
  const current = rows.find((s) => s.sessionId === sel);
  const here = (current && current.cwd) || st.home;

  const row = (s: Session) => (
    <Row key={s.sessionId} st={st} s={s} selected={s.sessionId === sel} onSelect={() => onSelect(s.sessionId)}
      onMenu={canGroup(s) ? (rect) => setMenu({ kind: 'session', id: s.sessionId, rect }) : undefined} />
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

      {groups.map((g) => {
        const members = sortSessions(st, g.sessionIds.map((id) => byId.get(id)).filter((s): s is Session => !!s));
        const need = members.some((s) => isLive(st, s) && statusOf(st, s)[1] === 'wait');
        const busy = members.some((s) => isLive(st, s) && statusOf(st, s)[1] === 'busy');
        return (
          <div className="gsec" key={g.id}>
            <div className={'ghead' + (g.collapsed ? '' : ' open')}>
              <button className="gtoggle" aria-expanded={!g.collapsed} onClick={() => onGroups(toggleGroup(groups, g.id))}>
                <span className="tw">▸</span>
                <span className="gname">{g.name}</span>
                {g.collapsed && (need || busy) && <span className={'dot ' + (need ? 'wait' : 'busy')} title={need ? 'A session here needs you' : 'A session here is working'} />}
                <span className="gcount">{members.length}</span>
              </button>
              <button className="more" title="Group options" aria-label={'Options for group ' + g.name}
                onClick={(ev) => setMenu({ kind: 'group', id: g.id, rect: ev.currentTarget.getBoundingClientRect() })}>⋯</button>
            </div>
            {!g.collapsed && (members.length ? members.map(row)
              : <div className="hint pad">Empty. Use ⋯ on a session to move it here.</div>)}
          </div>
        );
      })}

      <div className="group">
        <span>{groups.length ? 'Open, ungrouped' : 'Open'}</span>
        <button className="gadd" title="Create a group to organise sessions" onClick={() => setNaming({ kind: 'new' })}>+ Group</button>
      </div>
      {live.length ? live.map(row) : <div className="hint pad">{groups.length ? 'No other sessions are running.' : 'No sessions are running.'}</div>}
      {past.length > 0 && <div className="group"><span>{groups.length ? 'Recent, ungrouped' : 'Recent'}</span></div>}
      {past.map(row)}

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
