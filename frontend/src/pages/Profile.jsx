import { useState } from 'react';
import { Monitor, LogOut } from 'lucide-react';
import { api } from '../api.js';
import { useAuth, ROLE_LABEL } from '../auth.jsx';
import { PageHead, useFetch, Async, Input, useAction, useForm, Avatar, Badge, fdt, fdate, Empty, Confirm } from '../ui.jsx';

export default function Profile() {
  const { user, employee } = useAuth();
  const sessions = useFetch(() => api.get('/auth/sessions'), []);
  const hist = useFetch(() => api.get('/auth/login-history'), []);
  const f = useForm({ currentPassword: '', newPassword: '', confirm: '' });
  const [run, busy] = useAction();
  const [revoke, setRevoke] = useState(null);
  const change = async () => {
    if (f.v.newPassword.length < 8 || !/[A-Za-z]/.test(f.v.newPassword) || !/\d/.test(f.v.newPassword)) throw new Error('New password needs 8+ characters with letters and digits');
    if (f.v.newPassword !== f.v.confirm) throw new Error('Passwords do not match');
    await api.post('/auth/change-password', { currentPassword: f.v.currentPassword, newPassword: f.v.newPassword });
    f.setV({ currentPassword: '', newPassword: '', confirm: '' });
  };
  return (
    <>
      <PageHead title="My profile" sub="Account, security and devices" />
      <div className="grid g2">
        <div className="card card-b"><div className="row"><Avatar name={user.name} size="lg" /><div><h2 style={{ margin: 0 }}>{user.name}</h2><div className="muted">{user.email}</div><Badge tone="purple">{ROLE_LABEL[user.role]}</Badge></div></div>
          {employee ? <div className="mt small" style={{ display: 'grid', gridTemplateColumns: '120px 1fr', gap: 6 }}>
            <span className="muted">Employee ID</span><b>{employee.emp_code}</b><span className="muted">Designation</span><span>{employee.designation || '—'}</span>
            <span className="muted">Department</span><span>{employee.department || '—'}</span><span className="muted">Joined</span><span>{fdate(employee.joining_date)}</span><span className="muted">Phone</span><span>{employee.phone || '—'}</span></div> : <div className="mt small muted">No employee profile linked to this account.</div>}</div>
        <div className="card card-b"><h3>Change password</h3>
          <div className="form-grid"><Input full type="password" label="Current password" autoComplete="current-password" {...f.bind('currentPassword')} /><Input type="password" label="New password" autoComplete="new-password" {...f.bind('newPassword')} /><Input type="password" label="Confirm" autoComplete="new-password" {...f.bind('confirm')} /></div>
          <button className="btn primary mt" disabled={busy} onClick={() => run(change, 'Password updated')}>Update password</button></div>
      </div>
      <div className="grid g2 mt">
        <div className="card"><div className="card-h"><h3>Active sessions</h3></div><Async state={sessions} empty={<Empty text="No active sessions" />}>{(rows) => <div className="card-b">{rows.map((s) => <div key={s.id} className="row between" style={{ padding: '8px 0', gap: 8 }}><div className="row" style={{ minWidth: 0 }}><Monitor size={18} style={{ flexShrink: 0 }} /><div style={{ minWidth: 0, wordBreak: 'break-word' }}><div className="small">{(s.device || 'Unknown device').slice(0, 60)}</div><div className="tiny muted">{s.ip} · since {fdt(s.created_at)}</div></div></div><button className="btn sm ghost danger" onClick={() => setRevoke(s)}><LogOut size={14} /> Revoke</button></div>)}</div>}</Async></div>
        <div className="card"><div className="card-h"><h3>Login history</h3></div><Async state={hist} empty={<Empty text="No logins recorded" />}>{(rows) => <div className="table-wrap"><table><thead><tr><th>When</th><th>IP</th><th>Device</th></tr></thead><tbody>{rows.map((r, i) => <tr key={i}><td className="nowrap">{fdt(r.created_at)}</td><td>{r.ip}</td><td className="tiny muted" style={{ wordBreak: "break-word" }}>{(r.device || "").slice(0, 50)}</td></tr>)}</tbody></table></div>}</Async></div>
      </div>
      {revoke && <Confirm title="Revoke session" message="This device will be signed out when its access token expires (≤30 min)." danger confirmText="Revoke" onClose={() => setRevoke(null)} onConfirm={async () => { await api.del(`/auth/sessions/${revoke.id}`); sessions.reload(); }} />}
    </>
  );
}
