import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DialogMode, Group, LaunchSpec, Session, State, Tab, Term } from './types';
import { api, message } from './api';
import { allSessions, bgId, isLive, termOf } from './sessions';
import { pruneTerminals } from './terminal';
import { Toast, toast } from './toast';
import { Header } from './components/Header';
import { SessionList } from './components/SessionList';
import { SessionHead, tabsFor } from './components/SessionHead';
import { ChatPane, LogsPane, TerminalPane } from './components/Panes';
import { FilesPane } from './components/FilesPane';
import { LaunchDialog } from './components/LaunchDialog';
import { Pups } from './components/Pups';

// Deep link: #<session id>/<tab>[/<file path>]
const [hashSel, hashTab, ...hashFile] = decodeURIComponent(location.hash.slice(1)).split('/');
const START = { sel: hashSel || null, tab: (hashTab || 'chat') as Tab, file: hashFile.join('/') };

const saved = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };

export function App() {
  const [st, setSt] = useState<State | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sel, setSel] = useState<string | null>(START.sel);
  const [tab, setTab] = useState<Tab>(START.tab);
  const [dialog, setDialog] = useState<DialogMode | null>(null);
  const wanted = useRef<string | null>(null); // a session started in Windows Terminal, selected once it appears
  const localGroups = useRef<{ groups: Group[]; until: number } | null>(null);

  const refresh = useCallback(async () => {
    try {
      const next = await api<State>('/api/state');
      // A group change made here wins over answers that were already on their way.
      const mine = localGroups.current;
      setSt(mine && Date.now() < mine.until ? { ...next, groups: mine.groups } : next);
      setError(null);
    } catch (e) {
      setError(message(e));
    }
  }, []);

  useEffect(() => {
    refresh();
    const timer = setInterval(() => { if (!document.hidden) refresh(); }, 2500);
    const visible = () => { if (!document.hidden) refresh(); };
    document.addEventListener('visibilitychange', visible);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', visible); };
  }, [refresh]);

  // Closing the window does not stop terminals (they keep running in the server), but ask
  // first so a stray Ctrl+W in a terminal does not close the page unnoticed.
  const stRef = useRef(st);
  stRef.current = st;
  useEffect(() => {
    const guard = (ev: BeforeUnloadEvent) => {
      if (!window.RCC_RELOADING && stRef.current?.terms.some((t) => !t.exited)) ev.preventDefault();
    };
    addEventListener('beforeunload', guard);
    return () => removeEventListener('beforeunload', guard);
  }, []);

  const rows = useMemo(() => (st ? allSessions(st) : []), [st]);

  // Keep the selection valid as sessions come and go.
  useEffect(() => {
    if (!st) return;
    pruneTerminals(st.terms.map((t) => t.id));
    if (wanted.current && rows.some((s) => s.sessionId === wanted.current)) {
      setSel(wanted.current);
      wanted.current = null;
    } else if (!rows.some((s) => s.sessionId === sel)) {
      const want = START.sel || saved('sel');
      const pick = rows.find((s) => s.sessionId === want) || rows[0];
      setSel(pick ? pick.sessionId : null);
    }
  }, [st, rows, sel]);

  const s = rows.find((r) => r.sessionId === sel) || null;
  const tabs = st && s ? tabsFor(st, s) : [];
  const activeTab = tabs.includes(tab) ? tab : tabs[0];

  useEffect(() => {
    if (sel && activeTab) history.replaceState(null, '', '#' + [sel, activeTab].join('/'));
  }, [sel, activeTab]);

  function select(id: string) {
    if (id === sel || !st) return;
    setSel(id);
    if (termOf(st, rows.find((r) => r.sessionId === id) || null)) setTab('term');
    try { localStorage.setItem('sel', id); } catch { /* not remembered */ }
  }

  // Start, resume or attach. In Windows Terminal, or in a terminal inside this app.
  async function open(spec: LaunchSpec, external?: boolean) {
    if (external) { // it shows up in the list once Claude has started; select it then
      wanted.current = (await api<{ sessionId: string }>('/api/external', spec)).sessionId;
      toast('Opening in Windows Terminal');
      return;
    }
    const t = await api<Term>('/api/term', spec);
    setSt((prev) => prev && { ...prev, terms: [...prev.terms.filter((x) => x.id !== t.id), t] });
    setSel(t.sessionId || 'term:' + t.id);
    setTab('term');
  }
  const openQuietly = (spec: LaunchSpec, external?: boolean) => { open(spec, external).catch((e) => toast(message(e))); };

  async function closeTerm(t: Term) {
    const ask = t.sessionId ? 'Close this terminal? The session stops, and its conversation can be resumed later.' : 'Close this shell?';
    if (!t.exited && !confirm(ask)) return;
    try { await api('/api/term/close', { id: t.id }); refresh(); } catch (e) { toast(message(e)); }
  }

  async function stop(target: Session) {
    if (!confirm(`Stop "${target.title}"? Its conversation is kept and can be resumed.`)) return;
    try { await api('/api/stop', { id: bgId(target) }); toast('Stopped'); refresh(); } catch (e) { toast(message(e)); }
  }

  function saveGroups(groups: Group[]) {
    localGroups.current = { groups, until: Date.now() + 4000 };
    setSt((prev) => prev && { ...prev, groups });
    api<{ groups: Group[] }>('/api/groups', { groups }).then(
      (r) => { localGroups.current = { groups: r.groups, until: Date.now() + 4000 }; },
      (e) => { localGroups.current = null; toast(message(e)); refresh(); });
  }

  if (!st) return <div className="empty">{error || 'Loading…'}</div>;

  const term = s ? termOf(st, s) : null;
  const folders = [...new Set(rows.map((r) => r.cwd).filter((d): d is string => !!d))];
  return (
    <>
      <Header st={st} rows={rows} onChangeApp={() => setDialog('self')} />
      <main>
        <SessionList st={st} rows={rows} sel={sel} onSelect={select} onNew={setDialog}
          onShell={(cwd) => openQuietly({ kind: 'shell', cwd })} onGroups={saveGroups} />
        <section>
          {!s || !activeTab ? <div className="pane"><div className="empty">Pick a session on the left.</div></div> : (
            <>
              <SessionHead st={st} s={s} tab={activeTab} onTab={setTab} onOpen={openQuietly} onCloseTerm={closeTerm} onStop={stop} />
              {activeTab === 'term' && term && <TerminalPane key={term.id} term={term} onLost={refresh} />}
              {activeTab === 'chat' && <ChatPane key={s.sessionId} id={s.sessionId} tick={st.now} />}
              {activeTab === 'logs' && <LogsPane key={s.sessionId} id={bgId(s)} tick={st.now} />}
              {activeTab === 'files' && (s.cwd
                ? <FilesPane key={s.cwd} root={s.cwd} startFile={s.sessionId === START.sel ? START.file : undefined} />
                : <div className="pane"><div className="empty">This session has no folder.</div></div>)}
            </>
          )}
        </section>
      </main>
      <Pups ids={rows.filter((r) => isLive(st, r)).map((r) => r.sessionId)} />
      {dialog && (
        <LaunchDialog mode={dialog} folders={folders} defaultFolder={(s && s.cwd) || folders[0] || ''}
          windowsTerminal={st.windowsTerminal} onOpen={open} onStarted={refresh} onClose={() => setDialog(null)} />
      )}
      <Toast />
    </>
  );
}
