async function request(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) window.dispatchEvent(new Event('paperdesk:signed-out'));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export const api = {
  listDocs: (q = '') => request('GET', `/api/docs${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  createDoc: (name, paper) => request('POST', '/api/docs', { name, paper }),
  getDoc: (id) => request('GET', `/api/docs/${id}`),
  saveDoc: (id, paper, baseRev) => request('PUT', `/api/docs/${id}`, { paper, baseRev }),
  renameDoc: (id, name) => request('PATCH', `/api/docs/${id}`, { name }),
  starDoc: (id, starred) => request('PATCH', `/api/docs/${id}`, { starred }),
  copyDoc: (id, name) => request('POST', `/api/docs/${id}/copy`, { name }),
  deleteDoc: (id) => request('DELETE', `/api/docs/${id}`),
  revisions: (id) => request('GET', `/api/docs/${id}/revisions`),
  revision: (id, rid) => request('GET', `/api/docs/${id}/revisions/${rid}`),
  nameVersion: (id, label) => request('POST', `/api/docs/${id}/revisions`, { label }),
  restore: (id, rid) => request('POST', `/api/docs/${id}/revisions/${rid}/restore`),
  logout: () => request('POST', '/api/logout'),
  latexSource: (id) => request('GET', `/api/docs/${id}/latex/source`),
  uploadFromUrl: (url) => request('POST', '/api/uploads/from-url', { url }).then((d) => d.url),
  async upload(file) {
    const fd = new FormData();
    fd.append('file', file);
    const res = await fetch('/api/uploads', { method: 'POST', body: fd });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Upload failed');
    return data.url;
  },
};
