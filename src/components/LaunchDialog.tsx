import { useEffect, useRef, useState } from 'react';
import type { DialogMode, LaunchSpec } from '../types';
import { api, message } from '../api';
import { toast } from '../toast';

// Remembered between openings, so the next session starts where the last one did.
let lastFolder = '';

const TEXT: Record<DialogMode, [string, string]> = {
  term: ['New session', 'Claude opens in a terminal, in the folder you pick.'],
  bg: ['New background session', 'Claude starts working right away. Open it whenever you want to step in.'],
  self: ['Change this app', "Describe what to add, move or change. Claude opens in the app's own folder, and this page reloads as its files change."],
};

export function LaunchDialog({ mode, folders, defaultFolder, windowsTerminal, onOpen, onStarted, onClose }: {
  mode: DialogMode; folders: string[]; defaultFolder: string; windowsTerminal: boolean;
  onOpen: (spec: LaunchSpec, external: boolean) => Promise<void>;
  onStarted: () => void;
  onClose: () => void;
}) {
  const bg = mode === 'bg', self = mode === 'self';
  const ref = useRef<HTMLDialogElement>(null);
  const [cwd, setCwd] = useState(lastFolder || defaultFolder);
  const [name, setName] = useState('');
  const [prompt, setPrompt] = useState('');
  const [where, setWhere] = useState(() => { try { return localStorage.getItem('where') || 'wt'; } catch { return 'wt'; } });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { ref.current?.showModal(); }, []);

  async function submit() {
    setBusy(true); setError('');
    try {
      if (!self) lastFolder = cwd;
      if (bg) {
        await api('/api/bg', { cwd, name, prompt });
        toast('Background session started');
        setTimeout(onStarted, 800);
      } else {
        try { localStorage.setItem('where', where); } catch { /* not remembered */ }
        await onOpen(self ? { kind: 'self', prompt } : { kind: 'claude', cwd, name }, windowsTerminal && where === 'wt');
      }
      onClose();
    } catch (e) {
      setError(message(e));
      setBusy(false);
    }
  }

  return (
    <dialog ref={ref} onClose={onClose}>
      <form onSubmit={(ev) => { ev.preventDefault(); submit(); }}>
        <h2>{TEXT[mode][0]}</h2>
        <p>{TEXT[mode][1]}</p>
        {!self && (
          <>
            <label htmlFor="f-cwd">Folder</label>
            <input id="f-cwd" list="dirs" autoComplete="off" required value={cwd} onChange={(ev) => setCwd(ev.target.value)} />
            <datalist id="dirs">{folders.map((d) => <option value={d} key={d} />)}</datalist>
            <label htmlFor="f-name">Name (optional)</label>
            <input id="f-name" autoComplete="off" value={name} autoFocus={!bg} onChange={(ev) => setName(ev.target.value)} />
          </>
        )}
        {!bg && windowsTerminal && (
          <>
            <label htmlFor="f-where">Open in</label>
            <select id="f-where" value={where} onChange={(ev) => setWhere(ev.target.value)}>
              <option value="wt">Windows Terminal (fastest on large output)</option>
              <option value="here">This app</option>
            </select>
          </>
        )}
        {(bg || self) && (
          <>
            <label htmlFor="f-prompt">Prompt</label>
            <textarea id="f-prompt" required autoFocus value={prompt} onChange={(ev) => setPrompt(ev.target.value)} />
          </>
        )}
        <div className="err">{error}</div>
        <div className="actions">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn go" disabled={busy}>{busy ? 'Starting…' : 'Start'}</button>
        </div>
      </form>
    </dialog>
  );
}
