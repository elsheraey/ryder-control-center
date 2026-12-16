import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FileRef, Group, LaunchSpec, Session, Side, State, Tab, Term, Ui } from './types';
import { api, message } from './api';
import { allSessions, bgId, isLive, statusOf, termOf } from './sessions';
import { pruneTerminals } from './terminal';
import { Toast, copy, toast } from './toast';
import { APP_NAME, SidebarFooter } from './components/Usage';
import { SessionList } from './components/SessionList';
import { SessionHead, tabsFor } from './components/SessionHead';
import { SessionTabs } from './components/SessionTabs';
import { KEEP_LISTED, VSCODE_TABS, clearBrowserState, placeTab, sameIds, sameOrder, takeBrowserState, userGroups } from './tabs';
import { ChatPane, LogsPane, TerminalPane } from './components/Panes';
import { FileView, FilesPane } from './components/FilesPane';
import { ActivityBar } from './components/ActivityBar';
import { Explorer, Search } from './components/SidePanels';
import { fileKey, hasFile, sameFile } from './files';
import { LaunchDialog } from './components/LaunchDialog';
import { Bears } from './components/Bears';

// Deep link: #<session id>/<tab>[/<file path>]
const [hashSel, hashTab, ...hashFile] = decodeURIComponent(location.hash.slice(1)).split('/');
const START = { sel: hashSel || null, tab: (hashTab || 'chat') as Tab, file: hashFile.join('/') };

export function App() {
  const [st, setSt] = useState<State | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sel, setSel] = useState<string | null>(START.sel);
  const [tab, setTab] = useState<Tab>(START.tab);
  const [dialog, setDialog] = useState(false); // the "new session with options" dialog
  const wanted = useRef<string | null>(null); // a session started in Windows Terminal, selected once it appears
  // Session tabs (see tabs.ts). null until the server's saved window state has been read.
  const [openTabs, setOpenTabs] = useState<string[] | null>(null);
  const [openIn, setOpenIn] = useState<Ui['openIn']>(null); // where "new session with options" opens by default
  // File tabs (see files.ts), and the file in front. While a file is in front the selected
  // session stays selected behind it, which is what the explorer and the search follow.
  const [files, setFiles] = useState<FileRef[]>([]);
  const [file, setFile] = useState<FileRef | null>(null);
  const [line, setLine] = useState<{ line: number } | null>(null); // where a search result points
  const [side, setSide] = useState<Side>('agents');
  const [searchFocus, setSearchFocus] = useState(0);
  const [folderPick, setFolderPick] = useState<{ folder: string; sel: string | null } | null>(null); // chosen by hand, until another session is in front
  const closedWhileRunning = useRef(new Set<string>()); // running sessions whose tab was closed on purpose
  const started = useRef(false);
  const lastSelected = useRef<string | null>(null); // the session that was in front last time
  const missingSince = useRef(new Map<string, number>()); // tabs whose session the server does not list, and since when
  // Window state is saved on the server. After a change made here, answers that were already
  // on their way are not allowed to undo it for a few seconds.
  const uiWrite = useRef(0);
  const browserCleared = useRef(false);
  const pushUi = (patch: Partial<Ui>) => {
    uiWrite.current = Date.now();
    api('/api/ui', patch).catch((e) => toast(message(e)));
  };
  const setTabs = (ids: string[]) => { setOpenTabs(ids); pushUi({ tabs: ids, closedWhileRunning: [...closedWhileRunning.current] }); };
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

  // Keep the tabs in step with what is running.
  useEffect(() => {
    if (!st) return;
    const listed = new Set(rows.map((r) => r.sessionId));
    const running = rows.filter((r) => isLive(st, r)).map((r) => r.sessionId);
    const fromGroups = (ids: string[]) => st.groups.filter((g) => ids.includes(g.id)).flatMap((g) => g.sessionIds).filter((id) => listed.has(id));
    const closed = closedWhileRunning.current;
    let before: string[];
    if (openTabs === null) {
      if (st.ui.tabs) { // the saved window state
        clearBrowserState(); // the server has it: nothing needs to stay in the browser
        for (const id of st.ui.closedWhileRunning) closed.add(id);
        lastSelected.current = st.ui.selected;
        setOpenIn(st.ui.openIn);
        setFiles(st.ui.files || []);
        setFile(st.ui.file || null);
        setSide(st.ui.side || 'agents');
        setOpenTabs(st.ui.tabs);
        return;
      }
      // Nothing saved yet. Move over what earlier versions kept in the browser, or start from
      // the tabs the VS Code import left, plus whatever is running.
      const old = takeBrowserState();
      for (const id of old.closed) closed.add(id);
      lastSelected.current = old.selected;
      const where = old.openIn === 'wt' || old.openIn === 'here' ? old.openIn : null;
      setOpenIn(where);
      pushUi({ openIn: where, selected: old.selected });
      before = old.tabs || fromGroups([VSCODE_TABS, KEEP_LISTED]);
    } else {
      if (st.ui.tabs && !browserCleared.current) { browserCleared.current = true; clearBrowserState(); } // safely stored now
      // Another window of the app changed the tabs: follow it, so two windows do not disagree.
      if (st.ui.tabs && Date.now() - uiWrite.current > 4000 && !sameOrder(st.ui.tabs, openTabs)) {
        closed.clear();
        for (const id of st.ui.closedWhileRunning) closed.add(id);
        setOpenTabs(st.ui.tabs);
        return;
      }
      const imported = fromGroups([VSCODE_TABS]); // a fresh VS Code import: its tabs join the ones already open
      before = [...openTabs, ...imported.filter((id) => !openTabs.includes(id))];
    }
    const closedCount = closed.size;
    for (const id of [...closed]) if (!running.includes(id)) closed.delete(id); // it stopped: forget the dismissal
    // A tab whose session stays unlisted has nothing behind it (a session closed before it said
    // anything, or a conversation that was deleted). Give it a moment, since a session that was
    // just started or just tabbed can take a few seconds to be listed, then drop the tab.
    const missing = missingSince.current, now = Date.now();
    for (const id of [...missing.keys()]) if (listed.has(id) || !before.includes(id)) missing.delete(id);
    for (const id of before) if (!listed.has(id) && !missing.has(id)) missing.set(id, now);
    const gone = (id: string) => !listed.has(id) && (id.startsWith('term:') || now - (missing.get(id) || now) > 15000);
    const next = [
      ...before.filter((id) => !gone(id)),
      ...running.filter((id) => !before.includes(id) && !closed.has(id)), // a session that starts gets a tab
    ];
    if (openTabs === null || !sameIds(next, openTabs)) setTabs(next);
    else if (closed.size !== closedCount) pushUi({ closedWhileRunning: [...closed] });
  }, [st, rows, openTabs]); // eslint-disable-line react-hooks/exhaustive-deps

  // The two groups that are not real groups have been turned into tabs by now: remove them.
  useEffect(() => {
    if (!st || openTabs === null) return;
    if (st.groups.some((g) => g.id === VSCODE_TABS || g.id === KEEP_LISTED)) saveGroups(userGroups(st.groups));
  }, [st, openTabs]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the selection valid as sessions come and go.
  useEffect(() => {
    if (!st || openTabs === null) return;
    pruneTerminals(st.terms.map((t) => t.id));
    const exists = (id: string | null) => !!id && rows.some((r) => r.sessionId === id);
    if (wanted.current && exists(wanted.current)) {
      setSel(wanted.current);
      showFile(null);
      wanted.current = null;
    } else if (!started.current) { // on load: the linked or last session, else the first tab
      started.current = true;
      if (!exists(sel)) setSel([START.sel, lastSelected.current, ...openTabs].find(exists) || null);
    } else if (sel && !exists(sel)) {
      setSel(openTabs.find(exists) || null);
    }
  }, [st, rows, sel, openTabs]);

  // Remember the session in front, so the window comes back on it.
  useEffect(() => {
    if (sel && started.current && sel !== lastSelected.current) { lastSelected.current = sel; pushUi({ selected: sel }); }
  }, [sel]); // eslint-disable-line react-hooks/exhaustive-deps

  const s = rows.find((r) => r.sessionId === sel) || null;
  const tabs = st && s ? tabsFor(st, s) : [];
  const activeTab = tabs.includes(tab) ? tab : tabs[0];

  useEffect(() => {
    if (sel && activeTab) history.replaceState(null, '', '#' + [sel, activeTab].join('/'));
  }, [sel, activeTab]);

  // The window title carries the session on screen. notify.js reads it to stay quiet about a
  // session you are already looking at, so keep the session title in it.
  const needYou = st ? rows.filter((r) => isLive(st, r) && statusOf(st, r)[1] === 'wait').length : 0;
  const currentTitle = file ? file.path.split('/').pop()! : s ? s.title : '';
  useEffect(() => {
    document.title = (needYou ? `(${needYou}) ` : '') + (currentTitle ? currentTitle + ' · ' : '') + APP_NAME;
  }, [needYou, currentTitle]);

  // Left bar. The shortcuts are caught before the terminal sees them.
  const pickSide = (next: Side) => { setSide(next); pushUi({ side: next }); };
  useEffect(() => {
    const keys: Record<string, Side> = { KeyE: 'explorer', KeyF: 'search', KeyA: 'agents' };
    const onKey = (ev: KeyboardEvent) => {
      const next = ev.ctrlKey && ev.shiftKey && !ev.altKey && !ev.metaKey && keys[ev.code];
      if (!next) return;
      ev.preventDefault(); ev.stopPropagation();
      pickSide(next);
      if (next === 'search') setSearchFocus((n) => n + 1);
    };
    addEventListener('keydown', onKey, true);
    return () => removeEventListener('keydown', onKey, true);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Files. `null` puts the session back in front.
  function showFile(f: FileRef | null, at?: number) {
    setLine(f && at ? { line: at } : null);
    if (f ? sameFile(f, file) : !file) return;
    setFile(f);
    pushUi({ file: f });
  }
  function keepFile(f: FileRef) {
    if (hasFile(files, f)) return;
    setFiles([...files, f]);
    pushUi({ files: [...files, f] });
  }
  function closeFile(f: FileRef) {
    const at = files.findIndex((x) => sameFile(x, f)), rest = files.filter((x) => !sameFile(x, f));
    if (sameFile(f, file)) showFile((at < 0 ? rest[rest.length - 1] : rest[Math.min(at, rest.length - 1)]) || null);
    if (at >= 0) { setFiles(rest); pushUi({ files: rest }); }
  }

  function select(id: string) {
    showFile(null);
    if (id === sel || !st) return;
    setSel(id);
    if (termOf(st, rows.find((r) => r.sessionId === id) || null)) setTab('term');
  }

  // Keep a session open as a tab (it stops being a preview and leaves the left bar).
  function keepTab(id: string) {
    if (!openTabs) return;
    closedWhileRunning.current.delete(id);
    if (!openTabs.includes(id)) setTabs([...openTabs, id]);
  }

  // Closing a tab only puts the session back in the left bar. It keeps running if it was.
  function closeTab(id: string) {
    if (!openTabs || !st) return;
    const target = rows.find((r) => r.sessionId === id);
    if (target && isLive(st, target)) closedWhileRunning.current.add(id); // saved with the tabs just below
    if (id === sel) { // move to the tab on the right, else the one on the left
      const at = openTabs.indexOf(id), rest = openTabs.filter((x) => x !== id);
      setSel(at < 0 ? rest[rest.length - 1] || null : rest[Math.min(at, rest.length - 1)] || null);
    }
    setTabs(openTabs.filter((x) => x !== id));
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
    const id = t.sessionId || 'term:' + t.id;
    setSel(id);
    showFile(null);
    setTab('term');
    keepTab(id);
  }
  const openQuietly = (spec: LaunchSpec, external?: boolean) => { open(spec, external).catch((e) => toast(message(e))); };
  // One click: a new Claude session in `cwd`, in a terminal tab in this app.
  const newSession = (cwd: string) => openQuietly({ kind: 'claude', cwd });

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

  if (!st || openTabs === null) return <div className="empty">{error || 'Loading…'}</div>;

  const view = { ...st, groups: userGroups(st.groups) }; // what the components see: the person's own groups
  const term = s ? termOf(st, s) : null;
  const folders = [...new Set(rows.map((r) => r.cwd).filter((d): d is string => !!d))];
  const folder = (folderPick && folderPick.sel === sel && folderPick.folder) || (s && s.cwd) || folders[0] || '';
  const panel = { folder, folders, home: st.home, onFolder: (f: string) => setFolderPick({ folder: f, sel }), onOpen: showFile, onKeep: keepFile };
  return (
    <>
      {st.drive && !st.drive.ok && (
        <div className="drive" role="alert">
          <span><b>WSL has lost its connection to {st.drive.drive}.</b> Claude Code cannot start until it is back, here or in any other terminal. ({st.drive.problem})</span>
          <button className="btn" onClick={() => openQuietly({ kind: 'repair' })}>Repair</button>
          {st.drive.command && <button className="btn" onClick={() => copy(st.drive.command!)}>Copy PowerShell command</button>}
        </div>
      )}
      <main className={side === 'none' ? 'noside' : ''}>
        <ActivityBar side={side} needYou={needYou} onPick={pickSide} />
        <aside hidden={side === 'none'}>
        {folder && <Explorer {...panel} active={side === 'explorer'} current={file} />}
        {folder && <Search {...panel} active={side === 'search'} focus={searchFocus} />}
        <SessionList active={side === 'agents'} st={view} rows={rows} sel={sel} tabs={openTabs} onSelect={select} onKeep={keepTab}
          onNew={newSession} onNewWithOptions={() => setDialog(true)} onGroups={saveGroups} />
        <SidebarFooter st={st} />
        </aside>
        <section>
          <SessionTabs st={view} rows={rows} tabs={openTabs} sel={sel} files={files} file={file} onSelect={select} onClose={closeTab}
            onFile={showFile} onCloseFile={closeFile} onKeepFile={keepFile}
            onKeep={keepTab} onNew={() => newSession((s && s.cwd) || folders[0] || st.home)}
            onPlace={(id, beforeId) => { closedWhileRunning.current.delete(id); setTabs(placeTab(openTabs, id, beforeId)); }} />
          {file ? <div className="pane fixed"><FileView key={fileKey(file)} root={file.root} rel={file.path} at={line} /></div>
          : !s || !activeTab ? <div className="pane"><div className="empty">Pick a session on the left, or open a tab.</div></div> : (
            <>
              <SessionHead st={view} s={s} tab={activeTab} onTab={setTab} onOpen={openQuietly} onCloseTerm={closeTerm} onStop={stop} />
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
      <Bears ids={rows.filter((r) => isLive(st, r)).map((r) => r.sessionId)} />
      {dialog && (
        <LaunchDialog openIn={openIn} onOpenIn={(v) => { setOpenIn(v); pushUi({ openIn: v }); }} folders={folders} defaultFolder={(s && s.cwd) || folders[0] || ''}
          windowsTerminal={st.windowsTerminal} onOpen={open} onStarted={refresh} onClose={() => setDialog(false)} />
      )}
      <Toast />
    </>
  );
}
