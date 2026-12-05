import type { Group } from './types';

// Pure helpers for session groups. Each returns a new list; the server stores whatever list
// the page sends and enforces the same rules (one group per session, name length).

export const groupOf = (groups: Group[], sessionId: string) => groups.find((g) => g.sessionIds.includes(sessionId)) || null;

// Put a session in a group, or take it out of every group when groupId is null.
export function moveToGroup(groups: Group[], sessionId: string, groupId: string | null): Group[] {
  return groups.map((g) => {
    const rest = g.sessionIds.filter((id) => id !== sessionId);
    return { ...g, sessionIds: g.id === groupId ? [...rest, sessionId] : rest };
  });
}

export function addGroup(groups: Group[], name: string, sessionId?: string): Group[] {
  const id = crypto.randomUUID();
  const next = [...groups, { id, name: name.trim() || 'New group', collapsed: false, sessionIds: [] }];
  return sessionId ? moveToGroup(next, sessionId, id) : next;
}

export const renameGroup = (groups: Group[], id: string, name: string): Group[] =>
  groups.map((g) => (g.id === id ? { ...g, name: name.trim() || g.name } : g));

export const deleteGroup = (groups: Group[], id: string): Group[] => groups.filter((g) => g.id !== id);

export const toggleGroup = (groups: Group[], id: string): Group[] =>
  groups.map((g) => (g.id === id ? { ...g, collapsed: !g.collapsed } : g));
