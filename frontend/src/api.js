// API client: JWT in localStorage, automatic refresh-token rotation on 401, helpers for downloads.
const BASE = '/api/v1';
const store = {
  get access() { return localStorage.getItem('nx_access'); },
  get refresh() { return localStorage.getItem('nx_refresh'); },
  set(a, r) { localStorage.setItem('nx_access', a); localStorage.setItem('nx_refresh', r); },
  clear() { localStorage.removeItem('nx_access'); localStorage.removeItem('nx_refresh'); },
};

let refreshing = null;
async function refreshTokens() {
  if (!store.refresh) throw new Error('No session');
  refreshing ||= fetch(`${BASE}/auth/refresh`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken: store.refresh }) })
    .then(async (r) => { if (!r.ok) throw new Error('Session expired'); const d = await r.json(); store.set(d.accessToken, d.refreshToken); return d; })
    .finally(() => { refreshing = null; });
  return refreshing;
}

export class ApiError extends Error {
  constructor(message, status, details) { super(message); this.status = status; this.details = details; }
}

async function request(method, url, body, opts = {}) {
  const doFetch = () => {
    const headers = {};
    if (store.access) headers.Authorization = `Bearer ${store.access}`;
    let payload;
    if (body instanceof FormData) payload = body;
    else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
    return fetch(BASE + url, { method, headers, body: payload });
  };
  let res;
  try { res = await doFetch(); } catch { throw new ApiError('Cannot reach the server. Check your connection.', 0); }
  if (res.status === 401 && store.refresh && !opts.noRetry && !url.startsWith('/auth/login')) {
    try { await refreshTokens(); res = await doFetch(); }
    catch { store.clear(); window.dispatchEvent(new Event('nx-logout')); throw new ApiError('Session expired, please sign in again.', 401); }
  }
  if (opts.blob) {
    if (!res.ok) { let m = 'Download failed'; try { m = (await res.json()).error || m; } catch {} throw new ApiError(m, res.status); }
    return res.blob();
  }
  let data = null;
  try { data = await res.json(); } catch { /* empty body */ }
  if (!res.ok) throw new ApiError(data?.error || `Request failed (${res.status})`, res.status, data?.details);
  return data;
}

export const api = {
  get: (u) => request('GET', u),
  post: (u, b) => request('POST', u, b ?? {}),
  put: (u, b) => request('PUT', u, b ?? {}),
  del: (u) => request('DELETE', u),
  // save a protected file (PDF/CSV) through the browser
  async download(url, filename) {
    const blob = await request('GET', url, undefined, { blob: true });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = filename; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  },
  async openFile(name) { // view an uploaded file
    const blob = await request('GET', `/files/${name}`, undefined, { blob: true });
    window.open(URL.createObjectURL(blob), '_blank');
  },
};
export { store };
