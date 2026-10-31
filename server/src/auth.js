// Optional team password. Set APP_PASSWORD and everyone has to enter it once per browser.
import { createHmac, timingSafeEqual } from 'crypto';

const COOKIE = 'pd_session';
const MONTH = 30 * 24 * 3600;

export function createAuth(password, log) {
  const enabled = !!password;
  // The token changes whenever the password changes, which signs everyone out.
  const token = enabled ? createHmac('sha256', password).update('paperdesk-session-v1').digest('hex') : '';
  const attempts = new Map();

  const readCookie = (req) => {
    const raw = req.headers.cookie || '';
    for (const part of raw.split(';')) {
      const [k, ...v] = part.trim().split('=');
      if (k === COOKIE) return decodeURIComponent(v.join('='));
    }
    return '';
  };

  const isAuthed = (req) => {
    if (!enabled) return true;
    const c = Buffer.from(readCookie(req));
    const t = Buffer.from(token);
    return c.length === t.length && timingSafeEqual(c, t);
  };

  const setCookie = (req, res, value, maxAge) => {
    const secure = req.secure ? '; Secure' : '';
    res.setHeader('Set-Cookie', `${COOKIE}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`);
  };

  return {
    enabled,
    routes(app) {
      app.get('/api/session', (req, res) => res.json({ required: enabled, authed: isAuthed(req) }));

      app.post('/api/login', (req, res) => {
        if (!enabled) return res.json({ ok: true });
        // Slow down guessing: 10 tries per 10 minutes per address.
        const ip = req.ip || 'x';
        const now = Date.now();
        const a = (attempts.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
        if (a.length >= 10) return res.status(429).json({ error: 'Too many tries. Wait a few minutes and try again.' });
        const given = String(req.body?.password || '');
        const ok = given.length === password.length && timingSafeEqual(Buffer.from(given), Buffer.from(password));
        if (!ok) {
          a.push(now);
          attempts.set(ip, a);
          log(`🔒 Wrong password from ${ip}`);
          return res.status(401).json({ error: 'That password is not right.' });
        }
        attempts.delete(ip);
        setCookie(req, res, token, MONTH);
        log(`🔓 Signed in from ${ip}`);
        res.json({ ok: true });
      });

      app.post('/api/logout', (req, res) => {
        setCookie(req, res, '', 0);
        res.json({ ok: true });
      });
    },
    // For the live-editing WebSocket handshake, which has no Express response to send.
    check: isAuthed,
    // Everything else under /api and /uploads needs the password.
    guard(req, res, next) {
      if (isAuthed(req)) return next();
      res.status(401).json({ error: 'Sign in first.' });
    },
  };
}
