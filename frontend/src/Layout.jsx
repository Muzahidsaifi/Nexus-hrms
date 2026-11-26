import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Bell, CalendarDays, Clock, LayoutDashboard, Users, Wallet, Briefcase, Target, FolderKanban, GraduationCap, Laptop, BarChart3, Megaphone, ShieldCheck, Search, Menu, Sun, Moon,
  LogOut, UserCircle, Network, Receipt, Grid2x2, Check } from 'lucide-react';
import { api } from './api.js';
import { useAuth, HR, FIN, REC, ADMIN, ROLE_LABEL } from './auth.jsx';
import { Avatar, ago } from './ui.jsx';

const NAV = [
  ['Core', [
    ['/app', 'Dashboard', LayoutDashboard], ['/employees', 'Employees', Users], ['/org', 'Org chart', Network],
    ['/attendance', 'Attendance', Clock], ['/leaves', 'Leaves', CalendarDays],
  ]],
  ['Finance', [['/payroll', 'Payroll', Wallet], ['/expenses', 'Expenses', Receipt]]],
  ['Talent', [['/recruitment', 'Recruitment', Briefcase, REC], ['/performance', 'Performance', Target]]],
  ['Work', [['/projects', 'Projects', FolderKanban], ['/learning', 'Learning', GraduationCap], ['/assets', 'Assets', Laptop]]],
  ['Company', [['/reports', 'Reports', BarChart3, [...HR, 'finance_manager', 'recruiter']], ['/company', 'Announcements', Megaphone], ['/admin', 'Admin', ShieldCheck, ADMIN]]],
];

export default function Layout() {
  const { user, logout, can } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const [open, setOpen] = useState(false);
  const [theme, setTheme] = useState(() => localStorage.getItem('nx_theme') || 'dark');
  const [notif, setNotif] = useState({ data: [], unread: 0 });
  const [showN, setShowN] = useState(false);
  const [showU, setShowU] = useState(false);
  const [q, setQ] = useState('');
  const [res, setRes] = useState(null);
  const [mSearch, setMSearch] = useState(false);
  const [pendingLeaves, setPending] = useState(0);
  const nRef = useRef(); const uRef = useRef(); const sRef = useRef();

  useEffect(() => { document.documentElement.dataset.theme = theme; localStorage.setItem('nx_theme', theme); }, [theme]);
  useEffect(() => { setOpen(false); setShowN(false); setShowU(false); setMSearch(false); window.scrollTo(0, 0); }, [loc.pathname]);

  const loadN = async () => { try { setNotif(await api.get('/notifications')); } catch { /* offline */ } };
  useEffect(() => { loadN(); const t = setInterval(loadN, 30000); return () => clearInterval(t); }, []);
  useEffect(() => { // pending-approval badge for approvers
    if (can(...HR, 'team_lead')) api.get('/leaves?status=pending').then((l) => setPending(l.length)).catch(() => {});
  }, [loc.pathname]); // eslint-disable-line

  useEffect(() => {
    const click = (e) => {
      if (nRef.current && !nRef.current.contains(e.target)) setShowN(false);
      if (uRef.current && !uRef.current.contains(e.target)) setShowU(false);
      if (sRef.current && !sRef.current.contains(e.target)) setRes(null);
    };
    const key = (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); document.getElementById('gsearch')?.focus(); setMSearch(true); } };
    document.addEventListener('mousedown', click); document.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', click); document.removeEventListener('keydown', key); };
  }, []);

  useEffect(() => {
    if (q.trim().length < 3) { setRes(null); return undefined; }
    const t = setTimeout(() => api.get(`/search?q=${encodeURIComponent(q.trim())}`).then(setRes).catch(() => {}), 250);
    return () => clearTimeout(t);
  }, [q]);

  const readAll = async () => { await api.put('/notifications/read-all'); loadN(); };
  const clickN = async (n) => { if (!n.is_read) await api.put(`/notifications/${n.id}/read`); setShowN(false); loadN(); if (n.link) nav(n.link === '/dashboard' ? '/app' : n.link); };

  return (
    <div className="shell">
      {open && <div className="overlay" onClick={() => setOpen(false)} />}
      <aside className={`sidebar ${open ? 'open' : ''}`} aria-label="Main navigation">
        <div className="brand"><div className="logo">N</div>Nexus HRM</div>
        <nav className="nav">
          {NAV.map(([group, items]) => {
            const vis = items.filter(([, , , roles]) => !roles || can(roles));
            if (!vis.length) return null;
            return (
              <div key={group}>
                <div className="nav-label">{group}</div>
                {vis.map(([to, name, Icon]) => (
                  <NavLink key={to} to={to} end={to === '/app'} className={({ isActive }) => (isActive ? 'active' : '')}>
                    <Icon size={18} />{name}{to === '/leaves' && pendingLeaves > 0 && <span className="count">{pendingLeaves}</span>}
                  </NavLink>
                ))}
              </div>
            );
          })}
        </nav>
        <div className="side-user">
          <Avatar name={user.name} />
          <div className="grow"><div className="ellipsis" style={{ fontWeight: 600 }}>{user.name}</div><div className="tiny muted">{ROLE_LABEL[user.role]}</div></div>
          <button className="icon-btn" onClick={logout} aria-label="Sign out" title="Sign out"><LogOut size={17} /></button>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <button className="icon-btn hamburger" onClick={() => setOpen(true)} aria-label="Open menu"><Menu size={19} /></button>
          <div className={`search ${mSearch ? 'open' : ''}`} ref={sRef}>
            <Search size={17} />
            <input id="gsearch" className="input" placeholder="Search people, jobs, projects…  (Ctrl K)" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Global search" />
            {res && (
              <div className="dropdown">
                {!res.employees.length && !res.jobs.length && !res.projects.length && <div className="dd-item muted">No results</div>}
                {res.employees.map((e) => <button key={'e' + e.id} className="dd-item" onClick={() => { nav(`/employees?open=${e.id}`); setRes(null); setQ(''); }}><b>{e.name}</b> <span className="muted tiny">· {e.designation} · {e.emp_code}</span></button>)}
                {res.jobs.map((j) => <button key={'j' + j.id} className="dd-item" onClick={() => { nav('/recruitment'); setRes(null); setQ(''); }}>💼 {j.title}</button>)}
                {res.projects.map((p) => <button key={'p' + p.id} className="dd-item" onClick={() => { nav('/projects'); setRes(null); setQ(''); }}>📁 {p.name}</button>)}
              </div>
            )}
          </div>
          <div className="grow" />
          <button className="icon-btn search-toggle" onClick={() => setMSearch((v) => !v)} aria-label="Search"><Search size={17} /></button>
          <button className="icon-btn" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} aria-label="Toggle theme">{theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}</button>
          <div ref={nRef} style={{ position: 'relative' }}>
            <button className="icon-btn" onClick={() => { setShowN(!showN); setShowU(false); }} aria-label={`Notifications, ${notif.unread} unread`}>
              <Bell size={17} />{notif.unread > 0 && <span className="dot">{notif.unread > 9 ? '9+' : notif.unread}</span>}
            </button>
            {showN && (
              <div className="dropdown">
                <div className="row between" style={{ padding: '12px 14px', borderBottom: '1px solid var(--line)' }}><b>Notifications</b><button className="btn sm ghost" onClick={readAll}><Check size={14} /> Mark all read</button></div>
                {!notif.data.length && <div className="empty">You're all caught up</div>}
                {notif.data.slice(0, 20).map((n) => (
                  <button key={n.id} className={`dd-item ${n.is_read ? '' : 'unread'}`} onClick={() => clickN(n)}>
                    <div style={{ fontWeight: 600 }}>{n.title}</div>{n.body && <div className="small muted">{n.body}</div>}<div className="tiny muted">{ago(n.created_at)}</div>
                  </button>
                ))}
              </div>
            )}
          </div>
          <div ref={uRef} style={{ position: 'relative' }}>
            <button className="icon-btn" style={{ border: 0, background: 'none' }} onClick={() => { setShowU(!showU); setShowN(false); }} aria-label="Account menu"><Avatar name={user.name} /></button>
            {showU && (
              <div className="dropdown" style={{ width: 230 }}>
                <div style={{ padding: '12px 14px', borderBottom: '1px solid var(--line)' }}><b>{user.name}</b><div className="tiny muted">{user.email}</div></div>
                <button className="dd-item" onClick={() => nav('/profile')}><UserCircle size={15} style={{ verticalAlign: -3 }} /> My profile</button>
                <button className="dd-item" onClick={logout}><LogOut size={15} style={{ verticalAlign: -3 }} /> Sign out</button>
              </div>
            )}
          </div>
        </header>
        <main className="page"><Outlet /></main>
      </div>

      <nav className="bottom-nav" aria-label="Quick navigation">
        <NavLink to="/app" end className={({ isActive }) => (isActive ? 'active' : '')}><LayoutDashboard size={20} />Home</NavLink>
        <NavLink to="/attendance" className={({ isActive }) => (isActive ? 'active' : '')}><Clock size={20} />Attendance</NavLink>
        <NavLink to="/leaves" className={({ isActive }) => (isActive ? 'active' : '')}><CalendarDays size={20} />Leaves</NavLink>
        <NavLink to="/payroll" className={({ isActive }) => (isActive ? 'active' : '')}><Wallet size={20} />Payroll</NavLink>
        <button onClick={() => setOpen(true)}><Grid2x2 size={20} />More</button>
      </nav>
    </div>
  );
}
