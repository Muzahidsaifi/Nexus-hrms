import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, store } from './api.js';

const Ctx = createContext(null);
export const useAuth = () => useContext(Ctx);

export const HR = ['super_admin', 'hr_admin', 'hr_manager'];
export const ADMIN = ['super_admin', 'hr_admin'];
export const FIN = ['super_admin', 'hr_admin', 'finance_manager'];
export const REC = ['super_admin', 'hr_admin', 'hr_manager', 'recruiter'];
export const LEAD = [...HR, 'team_lead'];
export const ROLE_LABEL = { super_admin: 'Super Admin', hr_admin: 'HR Admin', hr_manager: 'HR Manager', recruiter: 'Recruiter', finance_manager: 'Finance Manager', team_lead: 'Team Lead', employee: 'Employee' };

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [employee, setEmployee] = useState(null);
  const [ready, setReady] = useState(false);

  const loadMe = useCallback(async () => {
    const d = await api.get('/auth/me');
    setUser(d.user); setEmployee(d.employee); return d;
  }, []);

  useEffect(() => {
    (async () => { if (store.access || store.refresh) { try { await loadMe(); } catch { store.clear(); } } setReady(true); })();
    const out = () => { setUser(null); setEmployee(null); };
    window.addEventListener('nx-logout', out);
    return () => window.removeEventListener('nx-logout', out);
  }, [loadMe]);

  const value = useMemo(() => ({
    user, employee, ready, reload: loadMe,
    can: (...roles) => !!user && roles.flat().includes(user.role),
    async login(email, password) { const d = await api.post('/auth/login', { email, password }); store.set(d.accessToken, d.refreshToken); await loadMe(); },
    async signup(body) { const d = await api.post('/auth/signup', body); store.set(d.accessToken, d.refreshToken); await loadMe(); },
    async logout() { try { await api.post('/auth/logout', { refreshToken: store.refresh }); } catch { /* ignore */ } store.clear(); setUser(null); setEmployee(null); },
  }), [user, employee, ready, loadMe]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
