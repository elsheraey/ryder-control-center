import { useEffect, useRef, useState } from 'react';
import { api, message } from '../api';
import { copy, toast } from '../toast';

interface Entry { name: string; dir: boolean }
interface FileData { size: number; text?: string; binary?: boolean; truncated?: boolean }

const q = encodeURIComponent;

// Folders left open in a tree, so it looks the same when you come back to it.
const unfolded = new Set<string>();

// One folder's entries. Sub-folders load when first opened. A new `tick` reads it again.
export function Dir({ root, rel, depth, current, tick = 0, onOpen, onKeep }: {
  root: string; rel: string; depth: number; current: string | null; tick?: number;
  onOpen: (rel: string) => void; onKeep?: (rel: string) => void;
}) {
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [, redraw] = useState(0);
  const loaded = useRef('');
  useEffect(() => {
    let live = true;
    api<{ entries: Entry[] }>(`/api/tree?root=${q(root)}&path=${q(rel)}`).then(
      (r) => {
        const now = JSON.stringify(r.entries);
        if (live && now !== loaded.current) { loaded.current = now; setEntries(r.entries); }
      },
      (e) => { if (live && !loaded.current) { setEntries([]); toast(message(e)); } });
    return () => { live = false; };
  }, [root, rel, tick]);
  const toggle = (path: string) => {
    const key = root + '/' + path;
    if (!unfolded.delete(key)) unfolded.add(key);
    redraw((n) => n + 1);
  };

  const pad = { paddingLeft: 10 + depth * 14 };
  if (!entries) return <div className="hint" style={{ ...pad, paddingTop: 2, paddingBottom: 2 }}>Loading…</div>;
  if (!entries.length) return <div className="hint" style={{ ...pad, paddingTop: 2, paddingBottom: 2 }}>Empty</div>;
  return (
    <>
      {entries.map((e) => {
        const path = rel ? rel + '/' + e.name : e.name;
        const isOpen = e.dir && unfolded.has(root + '/' + path);
        return (
          <div key={e.name}>
            <button title={path} style={pad}
              className={'node' + (e.dir ? ' dir' : '') + (isOpen ? ' open' : '') + (path === current ? ' cur' : '')}
              onClick={() => (e.dir ? toggle(path) : onOpen(path))}
              onDoubleClick={() => { if (!e.dir) onKeep?.(path); }}>
              <span className="tw">{e.dir ? '▸' : ''}</span>{e.name}
            </button>
            {isOpen && <Dir root={root} rel={path} depth={depth + 1} current={current} tick={tick} onOpen={onOpen} onKeep={onKeep} />}
          </div>
        );
      })}
    </>
  );
}

// `at` is a line to bring into view and mark; a new object moves there again.
export function FileView({ root, rel, at }: { root: string; rel: string; at?: { line: number } | null }) {
  const code = useRef<HTMLDivElement>(null);
  const [file, setFile] = useState<FileData | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setFile(null); setError(null);
    api<FileData>(`/api/file?root=${q(root)}&path=${q(rel)}`).then(
      (r) => { if (live) setFile(r); },
      (e) => { if (live) setError(message(e)); });
    return () => { live = false; };
  }, [root, rel]);

  useEffect(() => {
    if (at && file?.text != null) code.current?.querySelector('.mark')?.scrollIntoView({ block: 'center' });
  }, [at, file]);

  if (error) return <div className="view"><div className="empty">{error}</div></div>;
  if (!file) return <div className="view"><div className="empty">Loading…</div></div>;
  const size = file.size >= 1024 ? Math.round(file.size / 1024) + ' KB' : file.size + ' B';
  const lines = file.text == null ? 0 : file.text.split('\n').length;
  return (
    <div className="view">
      <div className="bar2">
        <b>{rel}</b><span>{size}</span>
        {file.truncated && <span>showing the first 400 KB</span>}
        <button className="btn push" onClick={() => copy(root + '/' + rel)}>Copy path</button>
      </div>
      {file.binary ? <div className="empty">Binary file, not shown.</div> : (
        <div className="code" ref={code}>
          {at && at.line <= lines && <div className="mark" style={{ top: `calc(10px + ${at.line - 1} * 1.5 * 12.5px)` }} />}
          <pre className="ln">{Array.from({ length: lines }, (_, i) => i + 1).join('\n')}</pre>
          <pre className="src">{file.text}</pre>
        </div>
      )}
    </div>
  );
}

export function FilesPane({ root, startFile }: { root: string; startFile?: string }) {
  const [current, setCurrent] = useState<string | null>(startFile || null);
  return (
    <div className="pane fixed">
      <div className="files">
        <div className="tree"><Dir root={root} rel="" depth={0} current={current} onOpen={setCurrent} /></div>
        {current ? <FileView root={root} rel={current} /> : <div className="view"><div className="empty">Pick a file to view it.</div></div>}
      </div>
    </div>
  );
}
