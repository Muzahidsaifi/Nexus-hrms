import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth, HR, ADMIN, FIN, REC } from './auth.jsx';
import { Loading } from './ui.jsx';
import Layout from './Layout.jsx';
import { Landing, Careers } from './pages/Public.jsx';
import { Login, Signup, Forgot, Reset } from './pages/Auth.jsx';

const Dashboard = lazy(() => import('./pages/Dashboard.jsx'));
const Employees = lazy(() => import('./pages/Employees.jsx'));
const OrgChart = lazy(() => import('./pages/Employees.jsx').then((m) => ({ default: m.OrgChart })));
const Attendance = lazy(() => import('./pages/Attendance.jsx'));
const Leaves = lazy(() => import('./pages/Leaves.jsx'));
const Payroll = lazy(() => import('./pages/Payroll.jsx'));
const Expenses = lazy(() => import('./pages/Payroll.jsx').then((m) => ({ default: m.Expenses })));
const Recruitment = lazy(() => import('./pages/Recruitment.jsx'));
const Performance = lazy(() => import('./pages/Performance.jsx'));
const Projects = lazy(() => import('./pages/Projects.jsx'));
const Learning = lazy(() => import('./pages/Learning.jsx'));
const Assets = lazy(() => import('./pages/Assets.jsx'));
const Reports = lazy(() => import('./pages/Reports.jsx'));
const Company = lazy(() => import('./pages/Company.jsx'));
const Admin = lazy(() => import('./pages/Admin.jsx'));
const Profile = lazy(() => import('./pages/Profile.jsx'));

function Guard({ children }) {
  const { user, ready } = useAuth();
  const loc = useLocation();
  if (!ready) return <Loading />;
  if (!user) return <Navigate to="/login" replace state={{ from: loc.pathname }} />;
  return children;
}
function Role({ roles, children }) {
  const { can } = useAuth();
  return can(roles) ? children : <Navigate to="/app" replace />;
}
function Home() {
  const { user, ready } = useAuth();
  if (!ready) return <Loading />;
  return user ? <Navigate to="/app" replace /> : <Landing />;
}

export default function App() {
  return (
    <Suspense fallback={<Loading />}>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/careers" element={<Careers />} />
        <Route path="/login" element={<Login />} />
        <Route path="/signup" element={<Signup />} />
        <Route path="/forgot" element={<Forgot />} />
        <Route path="/reset" element={<Reset />} />
        <Route element={<Guard><Layout /></Guard>}>
          <Route path="/app" element={<Dashboard />} />
          <Route path="/employees" element={<Employees />} />
          <Route path="/org" element={<OrgChart />} />
          <Route path="/attendance" element={<Attendance />} />
          <Route path="/leaves" element={<Leaves />} />
          <Route path="/payroll" element={<Payroll />} />
          <Route path="/expenses" element={<Expenses />} />
          <Route path="/recruitment" element={<Role roles={REC}><Recruitment /></Role>} />
          <Route path="/performance" element={<Performance />} />
          <Route path="/projects" element={<Projects />} />
          <Route path="/learning" element={<Learning />} />
          <Route path="/assets" element={<Assets />} />
          <Route path="/reports" element={<Role roles={[...HR, 'finance_manager', 'recruiter']}><Reports /></Role>} />
          <Route path="/company" element={<Company />} />
          <Route path="/announcements" element={<Navigate to="/company" replace />} />
          <Route path="/admin" element={<Role roles={ADMIN}><Admin /></Role>} />
          <Route path="/profile" element={<Profile />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}
