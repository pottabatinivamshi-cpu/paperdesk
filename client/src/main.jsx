import React, { useEffect, useState } from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import 'katex/dist/katex.min.css';
import './styles/app.css';
import './styles/paper.css';
import Home from './pages/Home.jsx';
import Editor from './pages/Editor.jsx';
import Login from './pages/Login.jsx';
import { ToastProvider } from './components/ui.jsx';

// Shows the sign-in screen when the server has a team password and this browser hasn't entered it.
function Gate() {
  const [session, setSession] = useState(null);
  const check = () =>
    fetch('/api/session')
      .then((r) => r.json())
      .then(setSession)
      .catch(() => setSession({ required: false, authed: true }));
  useEffect(() => {
    check();
    const onExpired = () => check();
    window.addEventListener('paperdesk:signed-out', onExpired);
    return () => window.removeEventListener('paperdesk:signed-out', onExpired);
  }, []);

  if (!session) return <div className="center-msg"><Loader2 className="spin" size={26} /></div>;
  if (session.required && !session.authed) return <Login onDone={check} />;
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Home signedIn={session.required} />} />
        <Route path="/d/:id" element={<Editor />} />
        <Route path="*" element={<Home signedIn={session.required} />} />
      </Routes>
    </BrowserRouter>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ToastProvider>
      <Gate />
    </ToastProvider>
  </React.StrictMode>,
);
