import { useState } from 'react';
import { Loader2, Lock } from 'lucide-react';
import { Logo, ThemeButton } from '../components/ui.jsx';
import { useTheme } from '../lib/theme.js';

export default function Login({ onDone }) {
  const [theme, toggleTheme] = useTheme();
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (!pw) return;
    setBusy(true);
    setErr('');
    const res = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: pw }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (res.ok) onDone();
    else setErr(data.error || 'Could not sign in.');
  };

  return (
    <div className="login">
      <div className="login-theme"><ThemeButton theme={theme} toggle={toggleTheme} /></div>
      <form className="login-card" onSubmit={submit}>
        <div className="login-brand"><Logo /> <span>PaperDesk</span></div>
        <h1>Enter the team password</h1>
        <p className="muted">This site is shared by your paper's authors. Ask the person who set it up for the password.</p>
        <label className="field">
          <span>Password</span>
          <input type="password" autoFocus autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} />
        </label>
        {err && <div className="login-err" role="alert">{err}</div>}
        <button className="btn primary login-btn" disabled={busy || !pw}>
          {busy ? <Loader2 className="spin" size={16} /> : <Lock size={15} />} Sign in
        </button>
      </form>
    </div>
  );
}
