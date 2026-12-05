import type { Group } from './types';

// Session tabs: the sessions kept in front of you, across the top of the main area. A tab
// is a conversation kept at hand, running or not. Closing a tab never stops a session.
//
// Where this lives: in the server's window-state file (`~/.config/ryder-control-center/ui.json`,
// see "window state" in server.js), together with the selected session and where new sessions
// open. Nothing is kept in the browser. The server lists every tabbed session, however old.

export const DRAG_TYPE = 'application/x-rcc-session'; // a session being dragged (row or tab)
// Two group ids that are not real groups. KEEP_LISTED is left over from when tabs were kept in
// the browser; VSCODE_TABS is written by the VS Code import. Both are turned into tabs, then removed.
export const KEEP_LISTED = 'tabs-keep-listed';
export const VSCODE_TABS = 'vscode-open-tabs';

// One-time move out of the browser: read what earlier versions kept there.
export function takeBrowserState(): { tabs: string[] | null; closed: string[]; selected: string | null; openIn: string | null } {
  const out = { tabs: null as string[] | null, closed: [] as string[], selected: null as string | null, openIn: null as string | null };
  try {
    const list = (key: string) => { const v = JSON.parse(localStorage.getItem(key) || 'null'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : null; };
    out.tabs = list('tabs');
    out.closed = list('tabsClosedWhileRunning') || [];
    out.selected = localStorage.getItem('sel');
    out.openIn = localStorage.getItem('where');
  } catch { /* nothing to move */ }
  return out;
}
// Called once the server has the state, so nothing is deleted before it is safely stored.
export function clearBrowserState() {
  try { for (const key of ['tabs', 'tabsClosedWhileRunning', 'sel', 'where']) localStorage.removeItem(key); } catch { /* nothing there */ }
}

// The groups the person made, without the two that are not real groups.
export const userGroups = (groups: Group[]) => groups.filter((g) => g.id !== KEEP_LISTED && g.id !== VSCODE_TABS);

export const sameIds = (a: string[], b: string[]) => a.length === b.length && a.every((id) => b.includes(id));
export const sameOrder = (a: string[], b: string[]) => a.length === b.length && a.every((id, i) => b[i] === id);

// Move `id` so it sits just before `beforeId`, or at the end. Adds it when it is not a tab yet.
export function placeTab(tabs: string[], id: string, beforeId: string | null): string[] {
  const rest = tabs.filter((x) => x !== id);
  const at = beforeId && beforeId !== id ? rest.indexOf(beforeId) : -1;
  if (at < 0) rest.push(id); else rest.splice(at, 0, id);
  return rest;
}
