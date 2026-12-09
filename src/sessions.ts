import type { Session, State, Term } from './types';
import { tilde } from './format';

// statusline.js looks up per-model limits by briefly running Claude in this folder. That
// is not a session anyone works in, so it is never listed.
const PROBE_DIR = '/.cache/ryder-control-center/usage-probe';
const isProbe = (st: State, s: { cwd: string | null }) => s.cwd === st.home + PROBE_DIR;

// Every row the list can show: live sessions, past sessions, and terminals that Claude has
// not listed as a session yet (just started, or plain shells).
export function allSessions(st: State): Session[] {
  const rows = [...st.sessions, ...st.recent].filter((s) => !isProbe(st, s));
  const ids = new Set(rows.map((r) => r.sessionId));
  const extra: Session[] = st.terms.filter((t) => !t.sessionId || !ids.has(t.sessionId)).map((t) => ({
    sessionId: t.sessionId || 'term:' + t.id, termId: t.id, title: t.title, cwd: t.cwd, kind: 'terminal',
    status: 'idle', live: true, startedAt: t.startedAt, updatedAt: t.startedAt,
  }));
  return [...extra, ...rows];
}

// The built-in terminal a session is running in, if any.
export const termOf = (st: State, s: Session | null): Term | null =>
  (s && st.terms.find((t) => (s.termId ? t.id === s.termId : t.sessionId === s.sessionId))) || null;

export const isLive = (st: State, s: Session) => { const t = termOf(st, s); return t ? !t.exited : s.live; };
export const isBg = (s: Session) => s.kind === 'background';
export const bgId = (s: Session) => s.id || s.shortId || s.sessionId;
// Only real Claude sessions can go in a group; a plain shell has nothing to come back to.
export const canGroup = (s: Session) => !s.sessionId.startsWith('term:');

// [label, style] where style is one of busy, wait, idle, bad, ended.
export type Status = [string, string];
const STATUS: Record<string, Status> = {
  busy: ['Working', 'busy'], waiting: ['Needs you', 'wait'], idle: ['Idle', 'idle'],
  shell: ['Running a command', 'busy'], ended: ['Ended', 'ended'], done: ['Done', 'idle'],
};

export function statusOf(st: State, s: Session): Status {
  const t = termOf(st, s);
  if (t && t.exited) return ['Exited', 'ended'];
  if (t && (!s.live || s.kind === 'terminal')) return t.sessionId && !s.live ? ['Starting', 'busy'] : ['Open', 'idle'];
  if (!s.live) return STATUS.ended;
  // Background sessions also report a task state (for example "done") once they stop working.
  // Claude Code sometimes lists a session without a status (seen while one is starting), so
  // anything that is not a string counts as idle rather than breaking the page.
  const raw = s.status === 'idle' && s.state ? s.state : s.status;
  const key = typeof raw === 'string' && raw ? raw : 'idle';
  if (STATUS[key]) return STATUS[key];
  const label = key.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
  return [label, /fail|error/.test(key) ? 'bad' : /need|wait|block|input|permission/.test(key) ? 'wait' : 'idle'];
}

// The command that brings a session back in a terminal, when there is one.
export function command(st: State, s: Session): string | null {
  if (isBg(s)) return `claude attach ${bgId(s)}`;
  if (!s.live) return `cd ${tilde(s.cwd, st.home)} && claude --resume ${s.sessionId}`;
  return null;
}

// Needs-you first, then working, then idle; newest first within each.
const ORDER: Record<string, number> = { wait: 0, bad: 0, busy: 1, idle: 2 };
export function sortSessions(st: State, list: Session[]): Session[] {
  const rank = (s: Session) => (isLive(st, s) ? ORDER[statusOf(st, s)[1]] ?? 3 : 4);
  return [...list].sort((a, b) => rank(a) - rank(b) || (b.updatedAt || 0) - (a.updatedAt || 0));
}
