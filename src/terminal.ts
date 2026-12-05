import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { WebglAddon } from '@xterm/addon-webgl';
import '@xterm/xterm/css/xterm.css';
import { TOKEN } from './api';
import { copy } from './toast';

// Built-in terminals live outside React: each keeps its xterm instance, its connection and
// its element for as long as the server keeps the terminal, so switching tabs or sessions
// does not redraw or reconnect anything. <TerminalPane> only puts the element on screen.

interface View { term: Terminal; fit: FitAddon; ws: WebSocket; el: HTMLDivElement; onLost: () => void }
const views = new Map<string, View>();

// Show terminal `id` inside `host`. `onLost` is called if its connection drops.
export function attachTerminal(host: HTMLElement, id: string, onLost: () => void) {
  const existing = views.get(id);
  if (existing) {
    existing.onLost = onLost;
    host.replaceChildren(existing.el);
    existing.fit.fit();
    existing.term.focus();
    return;
  }

  const el = document.createElement('div');
  el.className = 'term';
  host.replaceChildren(el);
  const term = new Terminal({
    fontFamily: getComputedStyle(document.documentElement).getPropertyValue('--mono'), fontSize: 13, lineHeight: 1.15,
    cursorBlink: true, scrollback: 20000, allowProposedApi: true,
    theme: { background: '#0d1422', foreground: '#cdd6ea', cursor: '#d6b560', selectionBackground: '#2d4270' }, // matches --term in styles.css
  });
  const fit = new FitAddon();
  term.loadAddon(fit);
  term.open(el);
  try { // GPU rendering when the browser offers it; the default renderer otherwise
    const gl = new WebglAddon();
    gl.onContextLoss(() => gl.dispose());
    term.loadAddon(gl);
  } catch { /* default renderer */ }
  fit.fit();

  const ws = new WebSocket(`ws://${location.host}/ws/term?id=${id}&token=${TOKEN}`);
  ws.binaryType = 'arraybuffer';
  const send = (msg: string) => { if (ws.readyState === 1) ws.send(msg); };
  const size = () => send(`r${term.cols},${term.rows}`);
  ws.onopen = size;
  let drawn = 0;
  ws.onmessage = (ev) => {
    const data = new Uint8Array(ev.data as ArrayBuffer);
    term.write(data, () => { // tell the server how much has been drawn, so it can pace the program
      if ((drawn += data.length) >= 65536) { send('a' + drawn); drawn = 0; }
    });
  };
  const view: View = { term, fit, ws, el, onLost };
  ws.onclose = () => { // drop this view; if the terminal still exists the pane reconnects and replays
    if (views.get(id) !== view) return;
    views.delete(id);
    term.dispose();
    view.onLost();
  };
  term.onData((d) => send('i' + d));
  term.onBinary((d) => send('b' + d));
  term.onResize(size);
  term.attachCustomKeyEventHandler((ev) => {
    const down = ev.type === 'keydown', ctrl = ev.ctrlKey || ev.metaKey;
    // Recognise a letter by its physical key, its character or its key number. Programs that
    // type for you (dictation tools such as Wispr Flow) send Ctrl+V with no physical key code;
    // matching on `code` alone let that through to the program as a raw Ctrl+V, and Claude
    // then read the clipboard itself, too late, after the tool had put the old contents back.
    const letter = (c: string) => ev.code === 'Key' + c || ev.key.toUpperCase() === c || ev.keyCode === c.charCodeAt(0);
    if (ev.key === 'Enter' && ev.shiftKey) { if (down) send('i\x1b\r'); return false; } // new line in Claude
    if (ctrl && letter('V')) return false;                                               // let the browser paste
    if (ctrl && letter('C') && (ev.shiftKey || term.hasSelection())) {                   // copy instead of interrupt
      if (down) { copy(term.getSelection()); term.clearSelection(); }
      ev.preventDefault();
      return false;
    }
    return true;
  });
  new ResizeObserver(() => { if (el.isConnected && el.clientWidth) requestAnimationFrame(() => fit.fit()); }).observe(el);
  views.set(id, view);
  term.focus();
}

// Forget terminals the server has closed.
export function pruneTerminals(liveIds: string[]) {
  for (const [id, v] of views) {
    if (liveIds.includes(id)) continue;
    views.delete(id);
    v.ws.close();
    v.term.dispose();
  }
}
