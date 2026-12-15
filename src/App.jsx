import { useEffect, useState } from 'react';
import { GraduationCap, Eye, EyeOff, ArrowRight, ShieldCheck, LogOut, Users, BookOpen, ClipboardList, KeyRound, ArrowLeft, UserPlus, RefreshCw, UserX } from 'lucide-react';
import { supabase } from './lib/supabase';

const roles = ['Student', 'Teacher', 'Admin'];
const adminSections = [
  { id: 'users', icon: Users, title: 'User management', description: 'Create and manage student and teacher accounts.' },
  { id: 'classes', icon: BookOpen, title: 'Classes & subjects', description: 'Organise classes, subjects and teacher assignments.' },
  { id: 'results', icon: ClipboardList, title: 'Results management', description: 'Manage assessment marks and publish term results.' },
  { id: 'codes', icon: KeyRound, title: 'Result access codes', description: 'Generate one secure code per student for each term.' },
];

export default function App() {
  const [role, setRole] = useState('Student');
  const [showPassword, setShowPassword] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);
  const [profile, setProfile] = useState(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [section, setSection] = useState('home');
  const [users, setUsers] = useState([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [userForm, setUserForm] = useState({ full_name: '', email: '', password: '', role: 'student', admission_number: '', staff_number: '' });
  const [userNotice, setUserNotice] = useState('');
  const [userBusy, setUserBusy] = useState(false);
  const [userCategory, setUserCategory] = useState('active-students');

  async function loadProfile(user) {
    if (!supabase || !user) { setProfile(null); return; }
    const { data, error } = await supabase.from('profiles')
      .select('id, full_name, email, role, admission_number, staff_number, is_active')
      .eq('id', user.id).single();
    if (error) {
      setProfile(null);
      setNotice('Your account was authenticated, but its school profile could not be loaded. Contact the administrator.');
      return;
    }
    if (data.is_active === false) {
      await supabase.auth.signOut();
      setProfile(null);
      setNotice('This account has been deactivated. Contact the school administrator.');
      return;
    }
    setProfile(data);
    setRole(data.role === 'admin' ? 'Admin' : data.role === 'teacher' ? 'Teacher' : 'Student');
  }

  useEffect(() => {
    if (!supabase) { setCheckingSession(false); return undefined; }
    let active = true;
    supabase.auth.getSession().then(async ({ data }) => {
      if (active && data.session) await loadProfile(data.session.user);
      if (active) setCheckingSession(false);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      if (session?.user) window.setTimeout(() => { if (active) loadProfile(session.user); }, 0);
      else { setProfile(null); setSection('home'); }
    });
    return () => { active = false; listener.subscription.unsubscribe(); };
  }, []);

  async function handleSubmit(event) {
    event.preventDefault(); setNotice('');
    if (!supabase) { setNotice('Supabase is not configured. Check the Vercel environment variables.'); return; }
    setLoading(true);
    const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) { setNotice(error.message === 'Invalid login credentials' ? 'Email or password is incorrect.' : error.message); setLoading(false); return; }
    const { data: userProfile, error: profileError } = await supabase.from('profiles')
      .select('id, full_name, email, role, admission_number, staff_number, is_active').eq('id', data.user.id).single();
    if (profileError || !userProfile || userProfile.is_active === false) {
      await supabase.auth.signOut(); setNotice(userProfile?.is_active === false ? 'This account has been deactivated. Contact the school administrator.' : 'Your login is valid, but no school profile was found. Contact the administrator.');
      setLoading(false); return;
    }
    if (userProfile.role !== role.toLowerCase()) {
      await supabase.auth.signOut(); setNotice(`This account is not registered as ${role}. Choose the correct account type.`);
      setLoading(false); return;
    }
    setProfile(userProfile); setPassword(''); setLoading(false);
  }

  async function handleSignOut() {
    if (supabase) await supabase.auth.signOut();
    setProfile(null); setSection('home'); setNotice('You have signed out.');
  }

  async function loadUsers() {
    if (!supabase) return;
    setUsersLoading(true); setUserNotice('');
    const { data, error } = await supabase.from('profiles')
      .select('id, full_name, email, role, admission_number, staff_number, is_active, created_at')
      .order('created_at', { ascending: false });
    if (error) setUserNotice(error.message);
    else setUsers(data || []);
    setUsersLoading(false);
  }

  useEffect(() => {
    if (profile?.role === 'admin' && section === 'users') loadUsers();
  }, [profile?.id, section]);

  async function deactivateSchoolUser(user) {
    const confirmed = window.confirm(`Deactivate ${user.full_name || user.email || 'this account'}? They will no longer be able to use the school portal. Their academic records will be kept.`);
    if (!confirmed) return;

    setUserNotice('');
    setUserBusy(true);
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      const accessToken = sessionData?.session?.access_token;
      if (sessionError || !accessToken) {
        setUserNotice('Your admin session has expired. Sign out and sign in again.');
        return;
      }

      const { data, error } = await supabase.functions.invoke('admin-deactivate-user', {
        headers: { Authorization: `Bearer ${accessToken}` },
        body: { user_id: user.id },
      });

      if (error || data?.error) {
        const detail = error?.context?.message || error?.message || data?.error;
        setUserNotice(`Could not deactivate account: ${detail || 'Unknown error'}`);
        return;
      }

      setUserNotice(`Account deactivated: ${data.full_name || user.email}.`);
      await loadUsers();
    } catch (error) {
      setUserNotice(`Could not reach the account service: ${error?.message || 'Network error'}`);
    } finally {
      setUserBusy(false);
    }
  }

  async function reactivateSchoolUser(user) {
    const confirmed = window.confirm(`Reactivate ${user.full_name || user.email || 'this account'}? They will be able to sign in to the school portal again.`);
    if (!confirmed) return;

    setUserNotice('');
    setUserBusy(true);
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      const accessToken = sessionData?.session?.access_token;
      if (sessionError || !accessToken) {
        setUserNotice('Your admin session has expired. Sign out and sign in again.');
        return;
      }

      const { data, error } = await supabase.functions.invoke('admin-reactivate-user', {
        headers: { Authorization: `Bearer ${accessToken}` },
        body: { user_id: user.id },
      });

      if (error || data?.error) {
        const detail = error?.context?.message || error?.message || data?.error;
        setUserNotice(`Could not reactivate account: ${detail || 'Unknown error'}`);
        return;
      }

      setUserNotice(`Account reactivated: ${data.full_name || user.email}.`);
      await loadUsers();
    } catch (error) {
      setUserNotice(`Could not reach the account service: ${error?.message || 'Network error'}`);
    } finally {
      setUserBusy(false);
    }
  }

  async function createSchoolUser(event) {
    event.preventDefault();
    setUserNotice('');
    if (!supabase) {
      setUserNotice('Supabase is not configured. Check the Vercel environment variables.');
      return;
    }

    setUserBusy(true);
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      const accessToken = sessionData?.session?.access_token;
      if (sessionError || !accessToken) {
        setUserNotice('Your admin session has expired. Sign out, sign in again, and retry.');
        return;
      }

      const { data, error } = await supabase.functions.invoke('admin-create-user', {
        headers: { Authorization: `Bearer ${accessToken}` },
        body: {
          full_name: userForm.full_name.trim(),
          email: userForm.email.trim(),
          password: userForm.password,
          role: userForm.role,
          admission_number: userForm.role === 'student' ? userForm.admission_number.trim() : null,
          staff_number: userForm.role === 'teacher' ? userForm.staff_number.trim() : null,
        },
      });

      if (error || data?.error) {
        console.error('admin-create-user failed:', error, data);
        const detail = error?.context?.message || error?.message || data?.error;
        setUserNotice(`Account request failed: ${detail || 'Unknown error'}. Check the browser connection and try again.`);
        return;
      }

      setUserNotice(`Account created for ${data.full_name}.`);
      setUserForm({ full_name: '', email: '', password: '', role: 'student', admission_number: '', staff_number: '' });
      await loadUsers();
    } catch (error) {
      console.error('admin-create-user request error:', error);
      setUserNotice(`Could not reach the account service: ${error?.message || 'Network or browser connection error'}.`);
    } finally {
      setUserBusy(false);
    }
  }

  if (checkingSession) return <main className="login-page"><div className="login-card"><p>Checking your secure session…</p></div></main>;

  if (profile) {
    const isAdmin = profile.role === 'admin';
    const displayName = profile.full_name?.trim() || profile.email?.split('@')[0] || 'User';
    const activeSection = adminSections.find(item => item.id === section);
    return (
      <main className="portal-page">
        <header className="portal-header">
          <div className="brand-mark"><GraduationCap size={25} /></div>
          <div className="brand-copy"><span className="brand-name">BIRMENK SCHOOLS</span><span className="brand-subtitle">RESULTS PORTAL</span></div>
          <button className="signout-button" onClick={handleSignOut}><LogOut size={16} /> Sign out</button>
        </header>
        <section className="portal-content">
          {section === 'home' ? <>
            <span className="portal-kicker">{isAdmin ? 'ADMINISTRATOR' : profile.role.toUpperCase()} PORTAL</span>
            <h1>Welcome, {displayName}.</h1>
            <p className="portal-intro">{isAdmin ? 'Your school administration workspace is ready.' : 'Your BIRMENK school portal is ready.'}</p>
            <div className="portal-grid">
              {(isAdmin ? adminSections : [
                { id: 'results', icon: ClipboardList, title: 'My results', description: 'View published assessment and term results.' },
                { id: 'subjects', icon: BookOpen, title: 'My subjects', description: 'See the subjects linked to your class.' },
              ]).map(({ id, icon: Icon, title, description }) => (
                <button className="portal-tile portal-tile-button" key={id} onClick={() => setSection(id)}>
                  <span className="tile-icon"><Icon size={21} /></span>
                  <h2>{title}</h2><p>{description}</p>
                  <span className="tile-status">Open section <ArrowRight size={13} /></span>
                </button>
              ))}
            </div>
            <p className="portal-note"><ShieldCheck size={16} /> Signed in securely through Supabase.</p>
          </> : <>
            <button className="back-button" onClick={() => { setSection('home'); setUserNotice(''); }}><ArrowLeft size={17} /> Back to dashboard</button>
            <span className="portal-kicker">ADMINISTRATION</span>
            <h1>{activeSection?.title || (section === 'subjects' ? 'My subjects' : 'My results')}</h1>
            <p className="portal-intro">{activeSection?.description || 'This section is being connected to your school records.'}</p>
            {section === 'users' ? <div className="admin-panel">
              <div className="panel-heading"><div><h2>Create account</h2><p>Add a student or teacher to BIRMENK Schools.</p></div><button className="refresh-button" onClick={loadUsers} disabled={usersLoading}><RefreshCw size={16} /> Refresh</button></div>
              <form className="admin-form" onSubmit={createSchoolUser}>
                <label>Full name<input value={userForm.full_name} onChange={e => setUserForm({...userForm, full_name:e.target.value})} required placeholder="Enter full name" /></label>
                <label>Email address<input type="email" value={userForm.email} onChange={e => setUserForm({...userForm, email:e.target.value})} required placeholder="name@example.com" /></label>
                <label>Temporary password<input type="password" minLength={8} value={userForm.password} onChange={e => setUserForm({...userForm, password:e.target.value})} required placeholder="At least 8 characters" /></label>
                <label>Account type<select value={userForm.role} onChange={e => setUserForm({...userForm, role:e.target.value})}><option value="student">Student</option><option value="teacher">Teacher</option><option value="admin">Administrator</option></select></label>
                {userForm.role === 'student' ? <label>Admission number<input value={userForm.admission_number} onChange={e => setUserForm({...userForm, admission_number:e.target.value})} placeholder="Optional" /></label> : userForm.role === 'teacher' ? <label>Staff number<input value={userForm.staff_number} onChange={e => setUserForm({...userForm, staff_number:e.target.value})} placeholder="Optional" /></label> : <p className="admin-role-note">Administrator accounts can manage the entire school portal.</p>}
                <button className="submit-button" type="submit" disabled={userBusy}>{userBusy ? 'Creating account…' : 'Create account'} <UserPlus size={17} /></button>
              </form>
              {userNotice && <p className="notice" role="status">{userNotice}</p>}
              <div className="user-list-heading"><h2>Manage accounts</h2><span>{users.length} total</span></div>
              <div className="user-category-tabs">
                {[
                  ['active-students','Active students'],['inactive-students','Inactive students'],
                  ['active-teachers','Active teachers'],['inactive-teachers','Inactive teachers'],['admins','Administrators']
                ].map(([id,label]) => <button type="button" key={id} className={userCategory === id ? 'user-category-tab selected' : 'user-category-tab'} onClick={() => setUserCategory(id)}>{label}<span>{users.filter(u => id === 'admins' ? u.role === 'admin' : u.role === (id.includes('students') ? 'student' : 'teacher') && (u.is_active !== false) === id.startsWith('active')).length}</span></button>)}
              </div>
              {usersLoading ? <p className="empty-state">Loading accounts…</p> : (() => {
                const shownUsers = users.filter(u => userCategory === 'admins' ? u.role === 'admin' : u.role === (userCategory.includes('students') ? 'student' : 'teacher') && (u.is_active !== false) === userCategory.startsWith('active'));
                return shownUsers.length ? <div className="user-list">{shownUsers.map(user => <article className="user-row" key={user.id}><div><strong>{user.full_name || 'Name not set'}</strong><span>{user.email || 'No email'}{user.admission_number ? ` · ${user.admission_number}` : ''}{user.staff_number ? ` · ${user.staff_number}` : ''}</span></div>{user.role === 'admin' ? <span className="role-chip">Administrator</span> : user.is_active === false ? <button className="refresh-button" type="button" disabled={userBusy} onClick={() => reactivateSchoolUser(user)}>Reactivate</button> : <button className="refresh-button" type="button" disabled={userBusy} onClick={() => deactivateSchoolUser(user)}><UserX size={15} /> Deactivate</button>}</article>)}</div> : <p className="empty-state">No accounts in this section yet.</p>;
              })()}
            </div> : <div className="admin-panel"><p className="empty-state">This section is not connected yet. The next development step will add its database actions.</p></div>}
          </>}
        </section>
      </main>
    );
  }

  return (
    <main className="login-page">
      <div className="photo-backdrop" aria-hidden="true"><div className="campus-shape shape-one" /><div className="campus-shape shape-two" /><div className="campus-shape shape-three" /></div>
      <header className="topbar"><div className="brand-mark"><GraduationCap size={25} /></div><div className="brand-copy"><span className="brand-name">BIRMENK SCHOOLS</span><span className="brand-subtitle">RESULTS PORTAL</span></div></header>
      <section className="login-layout">
        <div className="welcome-copy"><span className="eyebrow"><span /> YOUR LEARNING JOURNEY, CLEARLY TRACKED</span><h1>Every result tells a story.</h1><p>Welcome to the BIRMENK Schools Results Portal. Sign in to access academic progress, performance and school updates.</p><div className="trust-note"><ShieldCheck size={17} /> A secure portal for the BIRMENK school community</div></div>
        <section className="login-card">
          <div className="card-emblem"><GraduationCap size={27} /></div><div className="card-heading"><h2>Welcome back</h2><p>Sign in to continue to your account</p></div>
          <div className="role-switch" aria-label="Choose account type">{roles.map(item => <button key={item} type="button" className={role === item ? 'role active' : 'role'} onClick={() => { setRole(item); setNotice(''); }}>{item}</button>)}</div>
          <form onSubmit={handleSubmit}><label htmlFor="email">Email address</label><input id="email" type="email" autoComplete="username" placeholder="Enter your email address" value={email} onChange={e => setEmail(e.target.value)} required />
            <div className="password-label"><label htmlFor="password">Password</label><button className="text-button" type="button" onClick={() => setNotice('Password recovery will be enabled in the next authentication update.')}>Forgot password?</button></div>
            <div className="password-wrap"><input id="password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" placeholder="Enter your password" value={password} onChange={e => setPassword(e.target.value)} required /><button className="eye-button" type="button" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword(!showPassword)}>{showPassword ? <EyeOff size={19} /> : <Eye size={19} />}</button></div>
            <button className="submit-button" type="submit" disabled={loading}>{loading ? 'Signing in…' : 'Sign in'} {!loading && <ArrowRight size={18} />}</button>{notice && <p className="notice" role="status">{notice}</p>}
          </form><p className="help-text">Having trouble signing in? Contact your school administrator.</p>
        </section>
      </section>
      <footer className="page-footer"><span>© {new Date().getFullYear()} BIRMENK Schools</span><span>Learning • Growth • Excellence</span></footer>
    </main>
  );
}
