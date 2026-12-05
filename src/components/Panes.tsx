import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import type { Message, Term } from '../types';
import { api, message } from '../api';
import { attachTerminal } from '../terminal';

// Keeps a scrolling pane at the bottom as content arrives, unless the reader scrolled up.
function usePinned(ref: RefObject<HTMLDivElement | null>, signature: string) {
  const pinned = useRef(true);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [ref, signature]);
  return (el: HTMLDivElement) => { pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60; };
}

// ---------- terminal ----------

export function TerminalPane({ term, onLost }: { term: Term; onLost: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [generation, setGeneration] = useState(0);
  useEffect(() => {
    let mounted = true;
    // If the connection drops, wait a moment and attach again: the server replays the screen.
    attachTerminal(ref.current!, term.id, () => setTimeout(() => {
      if (mounted) { setGeneration((g) => g + 1); onLost(); }
    }, 600));
    return () => { mounted = false; };
  }, [term.id, generation]); // eslint-disable-line react-hooks/exhaustive-deps
  return <div className="pane fixed" ref={ref} />;
}

// ---------- conversation ----------

// Just enough markdown to read a transcript: code fences, inline code, bold, headings.
function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [], re = /`([^`\n]+)`|\*\*([^*\n]+)\*\*/g;
  let i = 0, m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > i) out.push(text.slice(i, m.index));
    out.push(m[1] != null ? <code key={m.index}>{m[1]}</code> : <b key={m.index}>{m[2]}</b>);
    i = re.lastIndex;
  }
  out.push(text.slice(i));
  return out;
}

function Rich({ text }: { text: string }) {
  return (
    <div className="text">
      {text.split(/^```[^\n]*\n?/m).map((chunk, i) => i % 2
        ? <pre className="fence" key={i}>{chunk.replace(/\n$/, '')}</pre>
        : <Fragment key={i}>{inline(chunk.replace(/^\n+|\n+$/g, '').replace(/^#{1,4}\s+(.+)$/gm, '**$1**'))}</Fragment>)}
    </div>
  );
}

function Msg({ m }: { m: Message }) {
  // Consecutive tool calls are shown as one compact block.
  const blocks: ReactNode[] = [];
  let tools: ReactNode[] | null = null;
  m.parts.forEach((p, i) => {
    if (p.t === 'tool') {
      if (!tools) { tools = []; blocks.push(<div className="tools" key={'t' + i}>{tools}</div>); }
      tools.push(<div className="tool" title={p.hint} key={i}><b>{p.name}</b>{p.hint}</div>);
    } else {
      tools = null;
      blocks.push(<Rich text={p.text || ''} key={i} />);
    }
  });
  return (
    <div className={'msg ' + m.role}>
      <div className="who">{m.role === 'user' ? 'You' : 'Claude'}</div>
      <div className="body">{blocks}</div>
    </div>
  );
}

// Fetches `url` again on every tick and keeps the last good answer.
function usePolled<T>(url: string, tick: number): { data: T | null; error: string | null } {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const last = useRef('');
  useEffect(() => {
    let current = true;
    api<T>(url).then((d) => {
      if (!current) return;
      const sig = JSON.stringify(d);
      if (sig !== last.current) { last.current = sig; setData(d); } // unchanged answers do not re-render
      setError(null);
    }, (e) => { if (current) setError(message(e)); });
    return () => { current = false; };
  }, [url, tick]);
  return { data, error };
}

export function ChatPane({ id, tick }: { id: string; tick: number }) {
  const { data, error } = usePolled<{ messages: Message[] }>('/api/session?id=' + encodeURIComponent(id), tick);
  const ref = useRef<HTMLDivElement>(null);
  const messages = data ? data.messages : null;
  const onScroll = usePinned(ref, messages ? messages.length + ':' + JSON.stringify(messages.at(-1) || '').length : '');
  return (
    <div className="pane" ref={ref} onScroll={(ev) => onScroll(ev.currentTarget)}>
      {messages == null ? <div className="empty">{error || 'Loading…'}</div>
        : messages.length ? <div className="chat">{messages.map((m, i) => <Msg m={m} key={i} />)}</div>
        : <div className="empty">No messages yet.</div>}
    </div>
  );
}

// ---------- background output ----------

export function LogsPane({ id, tick }: { id: string; tick: number }) {
  const { data, error } = usePolled<{ text: string }>('/api/logs?id=' + encodeURIComponent(id), tick);
  const ref = useRef<HTMLDivElement>(null);
  const onScroll = usePinned(ref, data ? data.text.length + ':' + data.text.slice(-80) : '');
  return (
    <div className="pane" ref={ref} onScroll={(ev) => onScroll(ev.currentTarget)}>
      {data == null ? <div className="empty">{error || 'Loading…'}</div> : <pre className="out">{data.text || 'No output yet.'}</pre>}
    </div>
  );
}
