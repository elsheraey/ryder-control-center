import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { FileRef } from '../types';
import { api, message } from '../api';
import { tilde } from '../format';
import { Dir } from './FilesPane';

// Which project folder the explorer and the search look in.
function FolderPick({ folder, folders, home, onFolder }: { folder: string; folders: string[]; home: string; onFolder: (f: string) => void }) {
  return (
    <select className="folder" aria-label="Project folder" title={'Follows the session in front. ' + folder} value={folder}
      onChange={(ev) => onFolder(ev.target.value)}>
      {[...new Set([folder, ...folders])].map((f) => <option key={f} value={f}>{tilde(f, home)}</option>)}
    </select>
  );
}

interface PanelProps {
  active: boolean; // on screen; the panels stay loaded while another one shows
  folder: string; folders: string[]; home: string; onFolder: (f: string) => void;
  onOpen: (f: FileRef, line?: number) => void; // one click: preview
  onKeep: (f: FileRef) => void;                // double-click: keep as a tab
}

export function Explorer({ active, folder, folders, home, onFolder, current, onOpen, onKeep }: PanelProps & { current: FileRef | null }) {
  // Claude adds and removes files all the time, so read the open folders again every few seconds.
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!active) return;
    setTick((n) => n + 1);
    const timer = setInterval(() => { if (!document.hidden) setTick((n) => n + 1); }, 5000);
    return () => clearInterval(timer);
  }, [active]);
  return (
    <div className="side" hidden={!active}>
      <div className="shead"><h2>Explorer</h2><FolderPick {...{ folder, folders, home, onFolder }} /></div>
      <div className="sbody tree">
        <Dir key={folder} root={folder} rel="" depth={0} tick={tick} current={current && current.root === folder ? current.path : null}
          onOpen={(path) => onOpen({ root: folder, path })} onKeep={(path) => onKeep({ root: folder, path })} />
      </div>
    </div>
  );
}

interface Found { files: { path: string; hits: [number, string][] }[]; total: number; stopped: 'count' | 'time' | null }
const TOGGLES = [['case', 'Aa', 'Match case'], ['word', 'ab', 'Match whole word'], ['regex', '.*', 'Use a regular expression']] as const;
type Options = Record<'case' | 'word' | 'regex', boolean>;

// The matching parts of a result line, marked.
function marked(text: string, re: RegExp | null): ReactNode {
  if (!re) return text;
  const out: ReactNode[] = [];
  let i = 0;
  for (const m of text.matchAll(re)) {
    if (!m[0]) continue;
    out.push(text.slice(i, m.index), <mark key={m.index}>{m[0]}</mark>);
    i = m.index + m[0].length;
  }
  return [...out, text.slice(i)];
}

export function Search({ active, focus, folder, folders, home, onFolder, onOpen, onKeep }: PanelProps & { focus: number }) {
  const [text, setText] = useState('');
  const [opts, setOpts] = useState<Options>({ case: false, word: false, regex: false });
  const [found, setFound] = useState<Found | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [again, setAgain] = useState(0); // Enter searches again
  const [folded, setFolded] = useState<Set<string>>(new Set());
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => { if (active) { input.current?.focus(); input.current?.select(); } }, [active, focus]);

  const ready = text.trim().length > 1; // one letter matches nearly everything
  useEffect(() => {
    setError(null);
    if (!ready) { setFound(null); setBusy(false); return; }
    const stop = new AbortController();
    setBusy(true);
    const timer = setTimeout(() => {
      const query = new URLSearchParams({ root: folder, text });
      for (const [k] of TOGGLES) if (opts[k]) query.set(k, '1');
      api<Found>('/api/search?' + query, undefined, stop.signal).then(
        (r) => { if (!stop.signal.aborted) { setFound(r); setFolded(new Set()); setBusy(false); } },
        (e) => { if (!stop.signal.aborted) { setFound(null); setError(message(e)); setBusy(false); } });
    }, 250);
    return () => { clearTimeout(timer); stop.abort(); };
  }, [text, opts, folder, again, ready]);

  const re = useMemo(() => {
    const body = opts.regex ? text : text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    try { return ready ? new RegExp(opts.word ? `\\b(?:${body})\\b` : body, opts.case ? 'g' : 'gi') : null; } catch { return null; }
  }, [text, opts, ready]);
  const fold = (path: string) => setFolded((f) => { const n = new Set(f); if (!n.delete(path)) n.add(path); return n; });

  return (
    <div className="side" hidden={!active}>
      <div className="shead">
        <h2>Search</h2><FolderPick {...{ folder, folders, home, onFolder }} />
        <div className="sbox">
          <input ref={input} value={text} placeholder="Search in files" aria-label="Search in files" spellCheck={false}
            onChange={(ev) => setText(ev.target.value)} onKeyDown={(ev) => { if (ev.key === 'Enter') setAgain((n) => n + 1); }} />
          {TOGGLES.map(([k, sign, label]) => (
            <button key={k} className={opts[k] ? 'on' : ''} aria-pressed={opts[k]} title={label} aria-label={label}
              onClick={() => setOpts((o) => ({ ...o, [k]: !o[k] }))}>{sign}</button>
          ))}
        </div>
        <div className="hint" role="status">
          {error || (busy ? 'Searching…' : !found ? 'Skips what git ignores. Outside a repository, also hidden folders and files over 2 MB.'
            : !found.total ? 'No results.'
            : `${found.total} result${found.total > 1 ? 's' : ''} in ${found.files.length} file${found.files.length > 1 ? 's' : ''}`
              + (found.stopped === 'count' ? '. There are more: narrow the search.' : found.stopped === 'time' ? '. It took too long and was stopped.' : ''))}
        </div>
      </div>
      <div className="sbody">
        {found?.files.map(({ path, hits }) => {
          const cut = path.lastIndexOf('/'), open = !folded.has(path);
          return (
            <div key={path}>
              <button className={'node sfile' + (open ? ' open' : '')} title={path} aria-expanded={open} onClick={() => fold(path)}>
                <span className="tw">▸</span><b>{path.slice(cut + 1)}</b><span className="sdir">{cut > 0 ? path.slice(0, cut) : ''}</span><span className="n">{hits.length}</span>
              </button>
              {open && hits.map(([line, shown]) => (
                <button key={line} className="node hit" title={`Line ${line}`} onClick={() => onOpen({ root: folder, path }, line)}
                  onDoubleClick={() => onKeep({ root: folder, path })}>{marked(shown, re)}</button>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}
