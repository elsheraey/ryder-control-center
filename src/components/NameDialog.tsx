import { useEffect, useRef, useState } from 'react';

// Asks for one short name (a new group, or a new name for one).
export function NameDialog({ title, initial, action, onSubmit, onClose }: {
  title: string; initial: string; action: string; onSubmit: (name: string) => void; onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(initial);
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} onClose={onClose}>
      <form onSubmit={(ev) => { ev.preventDefault(); if (name.trim()) { onSubmit(name.trim()); onClose(); } }}>
        <h2>{title}</h2>
        <label htmlFor="g-name">Name</label>
        <input id="g-name" autoComplete="off" maxLength={60} value={name} autoFocus
          onChange={(ev) => setName(ev.target.value)} onFocus={(ev) => ev.target.select()} />
        <div className="actions">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn go" disabled={!name.trim()}>{action}</button>
        </div>
      </form>
    </dialog>
  );
}
