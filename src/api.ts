declare global {
  interface Window { RCC_TOKEN: string; RCC_RELOADING?: boolean }
}

export const TOKEN = window.RCC_TOKEN;

// GET when there is no body, POST with JSON when there is one.
export async function api<T = unknown>(url: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const r = await fetch(url, {
    method: body ? 'POST' : 'GET',
    headers: { 'x-rcc-token': TOKEN, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal,
  });
  if (r.status === 401) { // the server restarted and has a new token
    window.RCC_RELOADING = true;
    location.reload();
    throw new Error('Reloading');
  }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j as T;
}

export const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
