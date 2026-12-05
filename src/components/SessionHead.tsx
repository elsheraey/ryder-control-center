import type { LaunchSpec, Session, State, Tab, Term } from '../types';
import { agoLong, modelName, tilde, tok } from '../format';
import { bgId, command, isBg, statusOf, termOf } from '../sessions';
import { groupOf } from '../groups';
import { copy } from '../toast';
import { Bar } from './Header';

export const TAB_LABELS: Record<Tab, string> = { term: 'Terminal', chat: 'Conversation', files: 'Files', logs: 'Background output' };

// Which tabs a session has, in order.
export function tabsFor(st: State, s: Session): Tab[] {
  const t = termOf(st, s);
  return [...(t ? ['term' as Tab] : []), ...(t && !t.sessionId ? [] : ['chat' as Tab]), 'files', ...(isBg(s) ? ['logs' as Tab] : [])];
}

export function SessionHead({ st, s, tab, onTab, onOpen, onCloseTerm, onStop }: {
  st: State; s: Session; tab: Tab;
  onTab: (tab: Tab) => void;
  onOpen: (spec: LaunchSpec, external?: boolean) => void;
  onCloseTerm: (t: Term) => void;
  onStop: (s: Session) => void;
}) {
  const [label, cls] = statusOf(st, s);
  const cmd = command(st, s), t = termOf(st, s), group = groupOf(st.groups, s.sessionId);
  const spec: LaunchSpec = { kind: isBg(s) ? 'attach' : 'resume', cwd: s.cwd, sessionId: s.sessionId, bgId: bgId(s), name: s.title };

  return (
    <>
      <div className="head">
        <h1><span className="ttl">{s.title}</span><span className={'pill ' + cls}>{label}</span></h1>
        <div className="meta">
          <span title={s.cwd || ''}>{tilde(s.cwd, st.home)}</span>
          {group && <span>group {group.name}</span>}
          {s.model && <span>{modelName(s.model) + (s.effort ? ' · ' + s.effort : '')}</span>}
          {s.branch && <span>branch {s.branch}</span>}
          {s.pr && s.pr.url && <a href={s.pr.url} target="_blank" rel="noopener">PR #{s.pr.number}</a>}
          {s.startedAt && <span>started {agoLong(s.startedAt)}</span>}
        </div>
        <div className="cards">
          {s.ctx && (
            <div className="card">
              <div className="k">Context</div>
              {s.ctx.exact ? (
                <>
                  <div className="v">{Math.round(s.ctx.pct || 0)}%<span className="s">{s.ctx.size ? ' of ' + tok(s.ctx.size) : ''}</span></div>
                  <Bar pct={s.ctx.pct || 0} />
                </>
              ) : (
                <>
                  <div className="v">{tok(s.ctx.tokens || 0)} tokens</div>
                  <div className="s">estimate from transcript</div>
                </>
              )}
            </div>
          )}
          {s.cost && s.cost.total_cost_usd != null && (
            <div className="card">
              <div className="k">Session</div>
              <div className="v">${s.cost.total_cost_usd.toFixed(2)}</div>
              <div className="s">+{s.cost.total_lines_added || 0} / -{s.cost.total_lines_removed || 0} lines · list price</div>
            </div>
          )}
          <div className="card cmd">
            <div className="k">{t ? 'Terminal' : cmd ? (isBg(s) ? 'Open this session' : 'Resume this session') : 'Where it runs'}</div>
            <div className="line">
              {t ? (
                <>
                  <span className="s grow">{t.exited ? 'The program in this terminal has exited.' : 'Running in a terminal in this app.'}</span>
                  <button className="btn danger" onClick={() => onCloseTerm(t)}>Close terminal</button>
                </>
              ) : cmd ? (
                <>
                  <code title={cmd}>{cmd}</code>
                  <button className="btn" title="Copy the command" onClick={() => copy(cmd)}>Copy</button>
                  {st.windowsTerminal && <button className="btn primary" title="Fastest on large output" onClick={() => onOpen(spec, true)}>Open in Windows Terminal</button>}
                  <button className="btn" title="Open in a terminal inside this app" onClick={() => onOpen(spec)}>Open here</button>
                </>
              ) : (
                <span className="s">Already open in {s.entrypoint === 'claude-vscode' ? 'VS Code' : 'a terminal'} (process {s.pid}).</span>
              )}
              {isBg(s) && s.live && <button className="btn danger" onClick={() => onStop(s)}>Stop</button>}
            </div>
          </div>
        </div>
      </div>
      <div className="tabs">
        {tabsFor(st, s).map((k) => (
          <button key={k} className={k === tab ? 'on' : ''} onClick={() => onTab(k)}>{TAB_LABELS[k]}</button>
        ))}
      </div>
    </>
  );
}
