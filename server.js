'use strict';

require('dotenv').config();
const express = require('express');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');
const path = require('path');
const crypto = require('crypto');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const API_URL = 'https://api.abliteration.ai/v1/chat/completions';
const API_KEY = process.env.ABLITERATION_API_KEY;
const MODEL = process.env.ABLITERATION_MODEL || 'abliterated-model';
const AUTH_USERNAME = process.env.AUTH_USERNAME;
const AUTH_PASSWORD = process.env.AUTH_PASSWORD;
const SESSION_SECRET = process.env.SESSION_SECRET;
const COOKIE_NAME = 'neura_session';
const SESSION_TTL_SECONDS = 12 * 60 * 60;

app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '32kb' }));
app.use(express.static(path.join(__dirname, 'public')));

function safeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}
function sign(value) {
  return crypto.createHmac('sha256', SESSION_SECRET).update(value).digest('base64url');
}
function makeSession(username) {
  const payload = Buffer.from(JSON.stringify({ username, exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS })).toString('base64url');
  return `${payload}.${sign(payload)}`;
}
function readCookie(req) {
  const raw = req.headers.cookie || '';
  const part = raw.split(';').map(v => v.trim()).find(v => v.startsWith(COOKIE_NAME + '='));
  return part ? decodeURIComponent(part.slice(COOKIE_NAME.length + 1)) : '';
}
function isAuthenticated(req) {
  if (!AUTH_USERNAME || !AUTH_PASSWORD || !SESSION_SECRET) return false;
  const token = readCookie(req);
  const [payload, signature, extra] = token.split('.');
  if (!payload || !signature || extra) return false;
  if (!safeEqual(signature, sign(payload))) return false;
  try {
    const session = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return session.username === AUTH_USERNAME && Number.isInteger(session.exp) && session.exp > Math.floor(Date.now() / 1000);
  } catch { return false; }
}
function setSessionCookie(res, value) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${COOKIE_NAME}=${encodeURIComponent(value)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_TTL_SECONDS}${secure}`);
}
function clearSessionCookie(res) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${COOKIE_NAME}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secure}`);
}

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'बहुत अधिक login प्रयास हुए। 15 मिनट बाद फिर कोशिश करें।' }
});
const chatLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'आपकी ओर से बहुत तेज़ requests आई हैं। एक मिनट बाद फिर कोशिश करें।' }
});

app.get('/api/auth/status', (_req, res) => {
  res.json({ configured: Boolean(AUTH_USERNAME && AUTH_PASSWORD && SESSION_SECRET), authenticated: isAuthenticated(_req) });
});
app.post('/api/login', loginLimiter, (req, res) => {
  if (!AUTH_USERNAME || !AUTH_PASSWORD || !SESSION_SECRET) {
    return res.status(503).json({ error: 'Login सेटअप अधूरा है। Hosting Environment Variables जाँचें।' });
  }
  const username = req.body?.username;
  const password = req.body?.password;
  if (typeof username !== 'string' || typeof password !== 'string' || !safeEqual(username, AUTH_USERNAME) || !safeEqual(password, AUTH_PASSWORD)) {
    return res.status(401).json({ error: 'Username या password सही नहीं है।' });
  }
  setSessionCookie(res, makeSession(AUTH_USERNAME));
  res.json({ ok: true });
});
app.post('/api/logout', (_req, res) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});
app.use('/api', (req, res, next) => {
  if (!isAuthenticated(req)) return res.status(401).json({ error: 'आपका session समाप्त हो गया है। कृपया फिर login करें।' });
  next();
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, configured: Boolean(API_KEY), model: MODEL });
});
app.post('/api/chat', chatLimiter, async (req, res) => {
  if (!API_KEY || API_KEY === 'replace_with_your_new_key') {
    return res.status(503).json({ error: 'Backend में API key सेट नहीं है। Hosting के Environment Variables में ABLITERATION_API_KEY जोड़ें।' });
  }
  const messages = req.body && req.body.messages;
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > 30) {
    return res.status(400).json({ error: 'Messages की सूची खाली है या बहुत लंबी है (अधिकतम 30)।' });
  }
  const cleanMessages = [];
  for (const item of messages) {
    if (!item || !['user', 'assistant'].includes(item.role) || typeof item.content !== 'string') {
      return res.status(400).json({ error: 'Message format सही नहीं है।' });
    }
    const content = item.content.trim();
    if (!content || content.length > 6000) {
      return res.status(400).json({ error: 'हर message 1 से 6000 characters के बीच होना चाहिए।' });
    }
    cleanMessages.push({ role: item.role, content });
  }
  try {
    const upstream = await fetch(API_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: MODEL, messages: cleanMessages }),
      signal: AbortSignal.timeout(45000)
    });
    const raw = await upstream.text();
    let data;
    try { data = JSON.parse(raw); } catch { data = { error: raw.slice(0, 1000) }; }
    if (!upstream.ok) {
      const providerMessage = data?.error?.message || data?.message || `Provider ने HTTP ${upstream.status} लौटाया।`;
      return res.status(upstream.status === 429 ? 429 : 502).json({ error: providerMessage });
    }
    const answer = data?.choices?.[0]?.message?.content;
    if (typeof answer !== 'string' || !answer.trim()) {
      return res.status(502).json({ error: 'Provider से जवाब मिला, लेकिन उसमें chat text नहीं मिला। Model/API response format जाँचें।' });
    }
    return res.json({ reply: answer, model: data.model || MODEL, usage: data.usage || null });
  } catch (error) {
    const timedOut = error.name === 'TimeoutError' || error.name === 'AbortError';
    return res.status(502).json({ error: timedOut ? 'API request का समय समाप्त हो गया। फिर कोशिश करें।' : 'API से कनेक्शन नहीं हो पाया। Hosting logs जाँचें।' });
  }
});
app.use((err, _req, res, _next) => {
  if (err instanceof SyntaxError && 'body' in err) return res.status(400).json({ error: 'JSON request सही नहीं है।' });
  return res.status(500).json({ error: 'Server में समस्या आई।' });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Personal AI server listening on port ${PORT}`);
  if (!API_KEY) console.warn('Missing ABLITERATION_API_KEY environment variable.');
  if (!AUTH_USERNAME || !AUTH_PASSWORD || !SESSION_SECRET) console.warn('Login is not configured; set AUTH_USERNAME, AUTH_PASSWORD and SESSION_SECRET.');
});
