import type { Group } from './types';

// Session tabs: the sessions kept in front of you, across the top of the main area. A tab
// is a conversation kept at hand, running or not. Closing a tab never stops a session.
//
// Where this lives: the list of open tabs is kept in the browser's storage for this app
// (it is window layout, like VS Code's own tabs). The server only lists the 30 most recent
// sessions plus any session that is in a group, so tabbed sessions that are in no group are
// also written to one hidden group (KEEP_LISTED). That is what keeps an old conversation
// available for as long as its tab is open. The hidden group never shows in the list.

export const DRAG_TYPE = 'application/x-rcc-session'; // a session being dragged (row or tab)
export const KEEP_LISTED = 'tabs-keep-listed';
export const VSCODE_TABS = 'vscode-open-tabs'; // the group the VS Code import created; becomes the first tabs

const TABS_KEY = 'tabs', CLOSED_KEY = 'tabsClosedWhileRunning';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function read(key: string): string[] | null {
  try {
    const v = JSON.parse(localStorage.getItem(key) || 'null');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : null;
  } catch { return null; }
}
function write(key: string, ids: string[]) {
  try { localStorage.setItem(key, JSON.stringify(ids)); } catch { /* kept for this window only */ }
}

export const TABS_STORAGE_KEY = TABS_KEY;
export const loadTabs = () => read(TABS_KEY); // null until tabs have been set up once
export const saveTabs = (ids: string[]) => write(TABS_KEY, ids);
export const loadClosed = () => read(CLOSED_KEY) || [];
export const saveClosed = (ids: string[]) => write(CLOSED_KEY, ids);

// The groups the person made, without the hidden one.
export const userGroups = (groups: Group[]) => groups.filter((g) => g.id !== KEEP_LISTED && g.id !== VSCODE_TABS);

// What the hidden group should hold: tabbed sessions that no real group already lists.
export function keepListed(tabs: string[], groups: Group[]): string[] {
  const grouped = new Set(userGroups(groups).flatMap((g) => g.sessionIds));
  return tabs.filter((id) => UUID.test(id) && !grouped.has(id));
}

// The full list to store: the person's groups plus the hidden one when it is needed.
export function withKeepListed(groups: Group[], tabs: string[]): Group[] {
  const mine = userGroups(groups), ids = keepListed(tabs, mine);
  return ids.length ? [...mine, { id: KEEP_LISTED, name: 'Tabs (kept listed)', collapsed: true, sessionIds: ids }] : mine;
}

export const sameIds = (a: string[], b: string[]) => a.length === b.length && a.every((id) => b.includes(id));

// Move `id` so it sits just before `beforeId`, or at the end. Adds it when it is not a tab yet.
export function placeTab(tabs: string[], id: string, beforeId: string | null): string[] {
  const rest = tabs.filter((x) => x !== id);
  const at = beforeId && beforeId !== id ? rest.indexOf(beforeId) : -1;
  if (at < 0) rest.push(id); else rest.splice(at, 0, id);
  return rest;
}
