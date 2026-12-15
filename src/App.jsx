import { useEffect, useState } from 'react';
import { GraduationCap, Eye, EyeOff, ArrowRight, ShieldCheck, LogOut, Users, BookOpen, ClipboardList, KeyRound } from 'lucide-react';
import { supabase } from './lib/supabase';

const roles = ['Student', 'Teacher', 'Admin'];

export default function App() {
  const [role, setRole] = useState('Student');
  const [showPassword, setShowPassword] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);
  const [profile, setProfile] = useState(null);
  const [checkingSession, setCheckingSession] = useState(true);

  async function loadProfile(user) {
    if (!supabase || !user) {
      setProfile(null);
      return;
    }
    const { data, error } = await supabase
      .from('profiles')
      .select('id, full_name, email, role, admission_number, staff_number')
      .eq('id', user.id)
      .single();
    if (error) {
      setProfile(null);
      setNotice('Your account was authenticated, but its school profile could not be loaded. Contact the administrator.');
      return;
    }
    setProfile(data);
    setRole(data.role === 'admin' ? 'Admin' : data.role === 'teacher' ? 'Teacher' : 'Student');
  }

  useEffect(() => {
    if (!supabase) {
      setCheckingSession(false);
      return undefined;
    }
    let active = true;
    supabase.auth.getSession().then(async ({ data }) => {
      if (active && data.session) await loadProfile(data.session.user);
      if (active) setCheckingSession(false);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      if (session?.user) {
        window.setTimeout(() => { if (active) loadProfile(session.user); }, 0);
      } else {
        setProfile(null);
      }
    });
    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  async function handleSubmit(event) {
    event.preventDefault();
    setNotice('');
    if (!supabase) {
      setNotice('Supabase is not configured yet. Add the project URL and publishable key to the app environment before signing in.');
      return;
    }
    setLoading(true);
    const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) {
      setNotice(error.message === 'Invalid login credentials' ? 'Email or password is incorrect.' : error.message);
      setLoading(false);
      return;
    }
    const { data: userProfile, error: profileError } = await supabase
      .from('profiles')
      .select('id, full_name, email, role, admission_number, staff_number')
      .eq('id', data.user.id)
      .single();
    if (profileError || !userProfile) {
      await supabase.auth.signOut();
      setNotice('Your login is valid, but no school profile was found. Contact the administrator.');
      setLoading(false);
      return;
    }
    const expectedRole = role.toLowerCase();
    if (userProfile.role !== expectedRole) {
      await supabase.auth.signOut();
      setNotice(`This account is not registered as ${role}. Choose the correct account type.`);
      setLoading(false);
      return;
    }
    setProfile(userProfile);
    setPassword('');
    setLoading(false);
  }

  async function handleSignOut() {
    if (supabase) await supabase.auth.signOut();
    setProfile(null);
    setNotice('You have signed out.');
  }

  if (checkingSession) {
    return <main className="login-page"><div className="login-card"><p>Checking your secure session…</p></div></main>;
  }

  if (profile) {
    const isAdmin = profile.role === 'admin';
    return (
      <main className="portal-page">
        <header className="portal-header">
          <div className="brand-mark"><GraduationCap size={25} /></div>
          <div className="brand-copy"><span className="brand-name">BIRMENK SCHOOLS</span><span className="brand-subtitle">RESULTS PORTAL</span></div>
          <button className="signout-button" onClick={handleSignOut}><LogOut size={16} /> Sign out</button>
        </header>
        <section className="portal-content">
          <span className="portal-kicker">{isAdmin ? 'ADMINISTRATOR' : profile.role.toUpperCase()} PORTAL</span>
          <h1>Welcome, {profile.full_name || 'User'}.</h1>
          <p className="portal-intro">{isAdmin ? 'Your school administration workspace is ready.' : 'Your BIRMENK school portal is ready.'}</p>
          <div className="portal-grid">
            {(isAdmin ? [
              [Users, 'User management', 'Create and manage student and teacher accounts.'],
              [BookOpen, 'Classes & subjects', 'Organise classes, subjects and teacher assignments.'],
              [ClipboardList, 'Results management', 'Manage assessment marks and publish term results.'],
              [KeyRound, 'Result access codes', 'Generate one secure code per student for each term.']
            ] : [
              [ClipboardList, 'My results', 'View published assessment and term results.'],
              [BookOpen, 'My subjects', 'See the subjects linked to your class.']
            ]).map(([Icon, title, description]) => (
              <article className="portal-tile" key={title}>
                <span className="tile-icon"><Icon size={21} /></span>
                <h2>{title}</h2>
                <p>{description}</p>
                <span className="tile-status">Workspace setup in progress</span>
              </article>
            ))}
          </div>
          <p className="portal-note"><ShieldCheck size={16} /> Signed in securely through Supabase.</p>
        </section>
      </main>
    );
  }

  return (
    <main className="login-page">
      <div className="photo-backdrop" aria-hidden="true">
        <div className="campus-shape shape-one" />
        <div className="campus-shape shape-two" />
        <div className="campus-shape shape-three" />
      </div>
      <header className="topbar">
        <div className="brand-mark"><GraduationCap size={25} /></div>
        <div className="brand-copy">
          <span className="brand-name">BIRMENK SCHOOLS</span>
          <span className="brand-subtitle">RESULTS PORTAL</span>
        </div>
      </header>
      <section className="login-layout">
        <div className="welcome-copy">
          <span className="eyebrow"><span /> YOUR LEARNING JOURNEY, CLEARLY TRACKED</span>
          <h1>Every result tells a story.</h1>
          <p>Welcome to the BIRMENK Schools Results Portal. Sign in to access academic progress, performance and school updates.</p>
          <div className="trust-note"><ShieldCheck size={17} /> A secure portal for the BIRMENK school community</div>
        </div>
        <section className="login-card">
          <div className="card-emblem"><GraduationCap size={27} /></div>
          <div className="card-heading"><h2>Welcome back</h2><p>Sign in to continue to your account</p></div>
          <div className="role-switch" aria-label="Choose account type">
            {roles.map((item) => (
              <button key={item} type="button" className={role === item ? 'role active' : 'role'} onClick={() => { setRole(item); setNotice(''); }}>{item}</button>
            ))}
          </div>
          <form onSubmit={handleSubmit}>
            <label htmlFor="email">Email address</label>
            <input id="email" type="email" autoComplete="username" placeholder="Enter your email address" value={email} onChange={(e) => setEmail(e.target.value)} required />
            <div className="password-label">
              <label htmlFor="password">Password</label>
              <button className="text-button" type="button" onClick={() => setNotice('Password recovery will be enabled in the next authentication update.')}>Forgot password?</button>
            </div>
            <div className="password-wrap">
              <input id="password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" placeholder="Enter your password" value={password} onChange={(e) => setPassword(e.target.value)} required />
              <button className="eye-button" type="button" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword(!showPassword)}>{showPassword ? <EyeOff size={19} /> : <Eye size={19} />}</button>
            </div>
            <button className="submit-button" type="submit" disabled={loading}>{loading ? 'Signing in…' : 'Sign in'} {!loading && <ArrowRight size={18} />}</button>
            {notice && <p className="notice" role="status">{notice}</p>}
          </form>
          <p className="help-text">Having trouble signing in? Contact your school administrator.</p>
        </section>
      </section>
      <footer className="page-footer"><span>© {new Date().getFullYear()} BIRMENK Schools</span><span>Learning • Growth • Excellence</span></footer>
    </main>
  );
}
