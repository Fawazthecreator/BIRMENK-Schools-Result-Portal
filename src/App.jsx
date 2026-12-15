import { useState } from 'react';
import { GraduationCap, Eye, EyeOff, ArrowRight, ShieldCheck } from 'lucide-react';

const roles = ['Student', 'Teacher', 'Admin'];

export default function App() {
  const [role, setRole] = useState('Student');
  const [showPassword, setShowPassword] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [notice, setNotice] = useState('');

  function handleSubmit(event) {
    event.preventDefault();
    setNotice('The login screen is ready. Secure Supabase authentication will be connected in the next stage.');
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
          <div className="card-heading">
            <h2>Welcome back</h2>
            <p>Sign in to continue to your account</p>
          </div>

          <div className="role-switch" aria-label="Choose account type">
            {roles.map((item) => (
              <button key={item} type="button" className={role === item ? 'role active' : 'role'} onClick={() => { setRole(item); setNotice(''); }}>
                {item}
              </button>
            ))}
          </div>

          <form onSubmit={handleSubmit}>
            <label htmlFor="email">{role === 'Student' ? 'Student email or ID' : 'Email address'}</label>
            <input id="email" type="text" autoComplete="username" placeholder={role === 'Student' ? 'Enter your student email or ID' : 'Enter your email address'} value={email} onChange={(e) => setEmail(e.target.value)} required />

            <div className="password-label">
              <label htmlFor="password">Password</label>
              <button className="text-button" type="button" onClick={() => setNotice('Password recovery will be enabled when authentication is connected.')}>Forgot password?</button>
            </div>
            <div className="password-wrap">
              <input id="password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" placeholder="Enter your password" value={password} onChange={(e) => setPassword(e.target.value)} required />
              <button className="eye-button" type="button" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword(!showPassword)}>
                {showPassword ? <EyeOff size={19} /> : <Eye size={19} />}
              </button>
            </div>

            <button className="submit-button" type="submit">Sign in <ArrowRight size={18} /></button>
            {notice && <p className="notice" role="status">{notice}</p>}
          </form>
          <p className="help-text">Having trouble signing in? Contact your school administrator.</p>
        </section>
      </section>

      <footer className="page-footer">
        <span>© {new Date().getFullYear()} BIRMENK Schools</span>
        <span>Learning • Growth • Excellence</span>
      </footer>
    </main>
  );
}