import { useEffect } from 'react';
import type { Limit, Session, State } from '../types';
import { ago, level, until } from '../format';
import { isLive, statusOf } from '../sessions';

export const APP_NAME = 'Ryder Control Center';

export function Bar({ pct }: { pct: number }) {
  return <div className={'bar' + level(pct)}><i style={{ width: Math.min(100, pct) + '%' }} /></div>;
}

function Meter({ label, limit, extra }: { label: string; limit?: Limit; extra?: string | false }) {
  if (!limit) return null;
  const sub = [limit.resets_at && 'resets in ' + until(limit.resets_at), extra].filter(Boolean).join(' · ');
  return (
    <div className="meter">
      <span className="lbl">{label}</span>
      <Bar pct={limit.used_percentage} />
      <span className="pct">{Math.round(limit.used_percentage)}%</span>
      <span className="sub">{sub}</span>
    </div>
  );
}

function PlanUsage({ st }: { st: State }) {
  const u = st.usage;
  if (u && (u.five_hour || u.seven_day || u.spend_limit)) {
    const spend = u.spend_limit;
    return (
      <div className="usage" title={'Plan usage as of ' + ago(u.updatedAt) + (ago(u.updatedAt) === 'now' ? '' : ' ago')}>
        <Meter label="5-hour limit" limit={u.five_hour} />
        <Meter label="Weekly limit" limit={u.seven_day} />
        <Meter label="Spend limit" limit={spend}
          extra={!!spend && spend.limit_usd != null && `$${Math.round(spend.used_usd || 0)} of $${spend.limit_usd}`} />
      </div>
    );
  }
  if (st.statusLine === 'ours') {
    return <div className="usage"><span className="hint">Plan usage appears after the next reply in a terminal session.</span></div>;
  }
  return (
    <div className="usage">
      <span className="hint">
        To see plan usage, run <code>node server.js install</code>
        {st.statusLine === 'other' ? ' --force (replaces your current status line).' : ' once.'}
      </span>
    </div>
  );
}

// `current` is the title of the session on screen. It goes in the window title, which is how
// notify.js knows not to notify about a session you are already looking at.
export function Header({ st, rows, current, onChangeApp }: { st: State; rows: Session[]; current?: string; onChangeApp: () => void }) {
  const live = rows.filter((s) => isLive(st, s));
  const need = live.filter((s) => statusOf(st, s)[1] === 'wait').length;
  const busy = live.filter((s) => statusOf(st, s)[1] === 'busy').length;
  useEffect(() => { document.title = (need ? `(${need}) ` : '') + (current ? current + ' · ' : '') + APP_NAME; }, [need, current]);
  return (
    <header>
      <div className="brand">
        {/* a plain paw print, drawn here so it can take the theme's yellow */}
        <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="currentColor">
          <ellipse cx="12" cy="16.2" rx="5.4" ry="4.3" />
          <ellipse cx="4.9" cy="10.6" rx="2.1" ry="2.7" />
          <ellipse cx="9.2" cy="6" rx="2.1" ry="2.8" />
          <ellipse cx="14.8" cy="6" rx="2.1" ry="2.8" />
          <ellipse cx="19.1" cy="10.6" rx="2.1" ry="2.7" />
        </svg>
        {APP_NAME}
      </div>
      <div className="counts">{`${live.length} open · ${busy} working` + (need ? ` · ${need} need you` : '')}</div>
      <button className="btn" title="Describe a change and Claude edits this app" onClick={onChangeApp}>Change this app</button>
      <PlanUsage st={st} />
    </header>
  );
}
