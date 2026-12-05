import { useEffect, useState } from 'react';

// A short message at the bottom of the window. Callable from anywhere, shown by <Toast />.
let show: (msg: string) => void = () => {};
export const toast = (msg: string) => show(msg);

export const copy = (text: string) =>
  navigator.clipboard.writeText(text).then(() => toast('Copied'), () => toast('Copy failed'));

export function Toast() {
  const [msg, setMsg] = useState('');
  const [on, setOn] = useState(false);
  useEffect(() => {
    let timer = 0;
    show = (m) => {
      setMsg(m); setOn(true);
      clearTimeout(timer);
      timer = window.setTimeout(() => setOn(false), 1600);
    };
    return () => { show = () => {}; clearTimeout(timer); };
  }, []);
  return <div id="toast" role="status" className={on ? 'on' : ''}>{msg}</div>;
}
