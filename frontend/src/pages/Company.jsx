import { useState } from 'react';
import { Plus, Trash2, Megaphone } from 'lucide-react';
import { api } from '../api.js';
import { useAuth, HR } from '../auth.jsx';
import { PageHead, useFetch, Async, Badge, Modal, Input, Select, Textarea, useAction, Empty, useForm, Confirm, ago } from '../ui.jsx';

export default function Company() {
  const { can } = useAuth();
  const [add, setAdd] = useState(false); const [del, setDel] = useState(null);
  const d = useFetch(() => api.get('/announcements'), []);
  return (
    <>
      <PageHead title="Announcements" sub="Company news, policies and events">{can(HR) && <button className="btn primary" onClick={() => setAdd(true)}><Plus size={16} /> New announcement</button>}</PageHead>
      <Async state={d} empty={<div className="card"><Empty icon={Megaphone} text="No announcements yet" /></div>}>{(rows) => <div className="grid" style={{ maxWidth: 820 }}>{rows.map((a) => (
        <div key={a.id} className="card card-b"><div className="row between"><div className="row"><h3 style={{ margin: 0 }}>{a.title}</h3><Badge>{a.kind}</Badge></div>{can(HR) && <button className="btn sm ghost danger" onClick={() => setDel(a)}><Trash2 size={14} /></button>}</div>
          <p style={{ whiteSpace: 'pre-wrap' }}>{a.body}</p><div className="tiny muted">{a.author} · {ago(a.created_at)}</div></div>))}</div>}</Async>
      {add && <Form onClose={() => setAdd(false)} onSaved={() => { setAdd(false); d.reload(); }} />}
      {del && <Confirm title="Delete announcement" message={`Delete "${del.title}"?`} danger confirmText="Delete" onClose={() => setDel(null)} onConfirm={async () => { await api.del(`/announcements/${del.id}`); d.reload(); }} />}
    </>
  );
}
function Form({ onClose, onSaved }) {
  const f = useForm({ title: '', body: '', kind: 'general' });
  const [run, busy] = useAction();
  return (
    <Modal title="New announcement" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={async () => { if (await run(async () => { await api.post('/announcements', f.v); return true; }, 'Announcement published')) onSaved(); }}>Publish</button></>}>
      <div className="form-grid"><Input full label="Title" {...f.bind('title')} /><Select label="Type" options={['general', 'urgent', 'policy', 'event']} {...f.bind('kind')} /><Textarea full label="Message" rows={5} {...f.bind('body')} /></div>
      <div className="tiny muted">Everyone gets a notification.</div>
    </Modal>
  );
}
