// Shapes of what server.js returns. Fields that come from Claude Code's own files are
// optional, since those formats can change.

export interface Ctx { pct?: number; size?: number; tokens?: number; exact: boolean }

export interface Session {
  sessionId: string;
  termId?: string;
  title: string;
  cwd: string | null;
  kind?: string;
  status?: string; // missing at times, see statusOf
  state?: string;
  live: boolean;
  startedAt?: number;
  updatedAt?: number | null;
  entrypoint?: string | null;
  pid?: number;
  id?: string;
  shortId?: string;
  model?: string | null;
  effort?: string | null;
  branch?: string | null;
  pr?: { url?: string; number?: number } | null;
  cost?: { total_cost_usd?: number; total_lines_added?: number; total_lines_removed?: number } | null;
  ctx?: Ctx | null;
}

export interface Term {
  id: string;
  cwd: string;
  title: string;
  kind: string;
  sessionId: string | null;
  startedAt: number;
  exited: boolean;
}

export interface Limit { used_percentage: number; resets_at?: number; used_usd?: number; limit_usd?: number }
export interface ModelLimit extends Limit { name: string } // a per-model weekly limit, such as Fable
export interface Usage { updatedAt: number; five_hour?: Limit; seven_day?: Limit; spend_limit?: Limit; models?: ModelLimit[] }

export interface Group { id: string; name: string; collapsed: boolean; sessionIds: string[] }

// The window state the server keeps (see "window state" in server.js).
export interface Ui {
  tabs: string[] | null; closedWhileRunning: string[]; selected: string | null; openIn: 'here' | 'wt' | null;
  files: FileRef[]; file: FileRef | null; side: Side | null;
}
export interface FileRef { root: string; path: string } // a file in a project folder, path relative to it
export type Side = 'explorer' | 'search' | 'agents' | 'none'; // what the left bar shows

// The Windows drive Claude Code needs to start, under WSL (see wsl.js).
export interface Drive { ok: boolean; drive?: string; problem?: string; command?: string | null }

export interface State {
  now: number;
  home: string;
  usage: Usage | null;
  statusLine: 'ours' | 'other' | 'none';
  sessions: Session[];
  recent: Session[];
  terms: Term[];
  groups: Group[];
  ui: Ui;
  windowsTerminal: boolean;
  drive: Drive;
}

export type Tab = 'term' | 'chat' | 'files' | 'logs';

export interface Part { t: 'text' | 'tool'; text?: string; name?: string; hint?: string }
export interface Message { role: 'user' | 'assistant'; ts?: string; parts: Part[] }

export interface LaunchSpec {
  kind: 'self' | 'claude' | 'resume' | 'attach' | 'shell' | 'repair';
  cwd?: string | null;
  name?: string;
  prompt?: string;
  sessionId?: string;
  bgId?: string;
}
