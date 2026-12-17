// SportPredict server: no dependencies, Node 18+. Run: ADMIN_PASSWORD=yourpassword node server.js
const http = require('http');
const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');
const crypto = require('crypto');

// ---------- CONFIG (edit here) ----------
const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const IS_PRODUCTION = process.env.NODE_ENV === 'production';
const WHATSAPP = '221707589447'; // +221 70 758 94 47
const WHATSAPP_DISPLAY = '+221 70 758 94 47';
const TRIAL_DAYS = 3;
const PLANS = {
  monthly:   { label: 'Premium 1 month',  price: 5000,  days: 30 },
  quarterly: { label: 'Premium 3 months', price: 12000, days: 90 },
  yearly:    { label: 'Premium 12 months', price: 40000, days: 365 },
};
const PAY_NUMBERS = { // Wave and Orange Money receiving number
  wave: '+221 77 037 08 27',
  orange: '+221 77 037 08 27',
};
const CURRENCY = 'FCFA';
const API_FOOTBALL_KEY = process.env.API_FOOTBALL_KEY || '';
const API_FOOTBALL_BASE = 'https://v3.football.api-sports.io';
const footballCache = new Map();
const FOOTBALL_CACHE_TTL = 30 * 1000;

async function footballApi(endpoint, params = {}, ttl = FOOTBALL_CACHE_TTL) {
  if (!API_FOOTBALL_KEY) {
    const err = new Error('API_FOOTBALL_KEY is not configured on Render.');
    err.statusCode = 503;
    throw err;
  }
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && String(value).trim() !== '') query.set(key, String(value));
  }
  const queryString = query.toString();
  const url = `${API_FOOTBALL_BASE}/${endpoint}${queryString ? `?${queryString}` : ''}`;
  const cacheKey = url;
  const cached = footballCache.get(cacheKey);
  if (cached && Date.now() - cached.at < ttl) return cached.data;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: { 'x-apisports-key': API_FOOTBALL_KEY },
      signal: controller.signal,
    });
    const data = await response.json();
    const hasApiErrors = data.errors && (Array.isArray(data.errors) ? data.errors.length > 0 : Object.keys(data.errors).length > 0);
    if (!response.ok || hasApiErrors) {
      const detail = hasApiErrors ? (Array.isArray(data.errors) ? data.errors.join('; ') : JSON.stringify(data.errors)) : (data.message || `HTTP ${response.status}`);
      const err = new Error(`API-Football: ${detail}`);
      err.statusCode = response.status === 429 ? 429 : 502;
      throw err;
    }
    footballCache.set(cacheKey, { at: Date.now(), data });
    return data;
  } finally {
    clearTimeout(timeout);
  }
}
// ----------------------------------------

// PostgreSQL is the source of truth. The in-memory object preserves the existing API logic.
function validateDatabaseUrl(value) {
  if (!value) throw new Error('DATABASE_URL is missing. In Render, set it to the full Neon PostgreSQL connection string.');
  let parsed;
  try { parsed = new URL(value); } catch { throw new Error('DATABASE_URL is not a valid URL. Copy the pooled connection string from Neon → Connect.'); }
  if (!['postgres:', 'postgresql:'].includes(parsed.protocol)) throw new Error('DATABASE_URL must start with postgres:// or postgresql://.');
  if (!parsed.hostname || parsed.hostname.toLowerCase() === 'base' || !parsed.hostname.includes('.')) {
    throw new Error(`DATABASE_URL has an invalid database hostname (${parsed.hostname || 'empty'}). Replace it with the real Neon hostname, usually ending in .neon.tech.`);
  }
  return value;
}
const DATABASE_URL = validateDatabaseUrl(process.env.DATABASE_URL);
const pool = new Pool({
  connectionString: DATABASE_URL,
  // Neon requires TLS. rejectUnauthorized:false supports Neon certificates on hosted Node runtimes.
  ssl: process.env.PGSSL === 'disable' ? false : { rejectUnauthorized: false },
  max: Math.min(Math.max(Number(process.env.PGPOOL_MAX || 5), 1), 10),
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 15000,
  keepAlive: true,
});
pool.on('error', (err) => console.error('Unexpected PostgreSQL pool error:', err.message));
let db = { users: {}, sessions: {}, adminSessions: {}, predictions: [], requests: [] };
// Session IDs are hashed before persistence so a database read does not reveal usable cookies.
const sessionKey = value => 'sha256:' + crypto.createHash('sha256').update(String(value || '')).digest('hex');
const storedSessionKey = value => String(value).startsWith('sha256:') ? String(value) : sessionKey(value);
let saveQueue = Promise.resolve();

async function initDatabase() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS sp_users (
      id TEXT PRIMARY KEY, phone TEXT NOT NULL UNIQUE, data JSONB NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sp_sessions (
      token TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES sp_users(id) ON DELETE CASCADE,
      expires_at BIGINT NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS sp_admin_sessions (
      token TEXT PRIMARY KEY, data JSONB NOT NULL, expires_at BIGINT NOT NULL DEFAULT 0
    );
    ALTER TABLE sp_sessions ADD COLUMN IF NOT EXISTS expires_at BIGINT NOT NULL DEFAULT 0;
    ALTER TABLE sp_admin_sessions ADD COLUMN IF NOT EXISTS expires_at BIGINT NOT NULL DEFAULT 0;
    CREATE TABLE IF NOT EXISTS sp_predictions (
      id TEXT PRIMARY KEY, kickoff BIGINT NOT NULL, data JSONB NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sp_payment_requests (
      id TEXT PRIMARY KEY, tx_ref TEXT NOT NULL, status TEXT NOT NULL, created BIGINT NOT NULL, data JSONB NOT NULL
    );
    CREATE INDEX IF NOT EXISTS sp_predictions_kickoff_idx ON sp_predictions(kickoff DESC);
    CREATE INDEX IF NOT EXISTS sp_requests_created_idx ON sp_payment_requests(created DESC);
    CREATE INDEX IF NOT EXISTS sp_requests_tx_ref_idx ON sp_payment_requests(LOWER(tx_ref));
  `);
  // Existing sessions receive a bounded migration window; newly issued sessions
  // always carry an explicit server-side expiry.
  await pool.query('UPDATE sp_sessions SET expires_at = $1 WHERE expires_at = 0', [now() + 30 * DAY]);
  await pool.query('UPDATE sp_admin_sessions SET expires_at = $1 WHERE expires_at = 0', [now() + 7 * DAY]);
  const [users, sessions, admins, predictions, requests] = await Promise.all([
    pool.query('SELECT data FROM sp_users'),
    pool.query('SELECT token, user_id, expires_at FROM sp_sessions'),
    pool.query('SELECT token, data, expires_at FROM sp_admin_sessions'),
    pool.query('SELECT data FROM sp_predictions ORDER BY kickoff DESC'),
    pool.query('SELECT data FROM sp_payment_requests ORDER BY created DESC'),
  ]);
  db.users = Object.fromEntries(users.rows.map(r => [r.data.id, r.data]));
  db.sessions = Object.fromEntries(sessions.rows.map(r => [storedSessionKey(r.token), { userId: r.user_id, expiresAt: Number(r.expires_at) }]));
  db.adminSessions = Object.fromEntries(admins.rows.map(r => [storedSessionKey(r.token), { ...r.data, expiresAt: Number(r.expires_at) }]));
  db.predictions = predictions.rows.map(r => r.data);
  db.requests = requests.rows.map(r => r.data);
}

// Keep the current application's data model while committing every change to PostgreSQL.
// A serialized transaction prevents overlapping saves from replacing one another mid-write.
function save() {
  saveQueue = saveQueue.catch(() => {}).then(async () => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('DELETE FROM sp_sessions');
      await client.query('DELETE FROM sp_admin_sessions');
      await client.query('DELETE FROM sp_predictions');
      await client.query('DELETE FROM sp_payment_requests');
      await client.query('DELETE FROM sp_users');
      for (const u of Object.values(db.users)) {
        await client.query('INSERT INTO sp_users(id, phone, data) VALUES($1,$2,$3::jsonb)', [u.id, u.phone, JSON.stringify(u)]);
      }
      for (const [t, v] of Object.entries(db.sessions)) {
        if (db.users[v.userId]) await client.query('INSERT INTO sp_sessions(token,user_id,expires_at) VALUES($1,$2,$3)', [t, v.userId, v.expiresAt || 0]);
      }
      for (const [t, v] of Object.entries(db.adminSessions)) {
        await client.query('INSERT INTO sp_admin_sessions(token,data,expires_at) VALUES($1,$2::jsonb,$3)', [t, JSON.stringify({ at: v.at }), v.expiresAt || 0]);
      }
      for (const p of db.predictions) {
        await client.query('INSERT INTO sp_predictions(id,kickoff,data) VALUES($1,$2,$3::jsonb)', [p.id, p.kickoff || 0, JSON.stringify(p)]);
      }
      for (const q of db.requests) {
        await client.query('INSERT INTO sp_payment_requests(id,tx_ref,status,created,data) VALUES($1,$2,$3,$4,$5::jsonb)', [q.id, q.txRef, q.status, q.created || 0, JSON.stringify(q)]);
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  });
  return saveQueue;
}
const now = () => Date.now();
const DAY = 86400000;
const id = () => crypto.randomBytes(8).toString('hex');
const token = () => crypto.randomBytes(24).toString('hex');

function hash(pw, salt = crypto.randomBytes(16).toString('hex')) {
  return salt + ':' + crypto.scryptSync(pw, salt, 32).toString('hex');
}
function verify(pw, stored) {
  if (typeof stored !== 'string') return false;
  const separator = stored.indexOf(':');
  if (separator < 1) return false;
  const salt = stored.slice(0, separator);
  const expectedHex = stored.slice(separator + 1);
  if (!/^[0-9a-f]{64}$/i.test(expectedHex)) return false;
  const actual = crypto.scryptSync(String(pw), salt, 32);
  const expected = Buffer.from(expectedHex, 'hex');
  return crypto.timingSafeEqual(actual, expected);
}
const normPhone = (p) => String(p || '').replace(/[^\d+]/g, '');

// simple rate limit for login-like routes
const hits = {};
function limited(ip, key, max = 10, windowMs = 600000) {
  const k = ip + key, t = now();
  hits[k] = (hits[k] || []).filter((x) => t - x < windowMs);
  if (hits[k].length >= max) return true;
  hits[k].push(t);
  return false;
}

function userStatus(u) {
  const t = now();
  if (u.premiumUntil && u.premiumUntil > t) return 'premium';
  if (u.trialEnds > t) return 'trial';
  return 'expired';
}
const publicUser = (u) => ({
  id: u.id, name: u.name, phone: u.phone, status: userStatus(u),
  trialEnds: u.trialEnds, premiumUntil: u.premiumUntil || null,
});

function stats() {
  const settled = db.predictions.filter((p) => p.result === 'win' || p.result === 'loss');
  const wins = settled.filter((p) => p.result === 'win').length;
  const voids = db.predictions.filter((p) => p.result === 'void').length;
  return {
    total: db.predictions.length, settled: settled.length, wins,
    losses: settled.length - wins, voids,
    rate: settled.length ? Math.round((wins / settled.length) * 1000) / 10 : null,
  };
}

function cookie(req, name) {
  const m = (req.headers.cookie || '').match(new RegExp('(?:^|; )' + name + '=([^;]+)'));
  return m ? m[1] : null;
}
function userFrom(req) {
  const rawToken = cookie(req, 'sp');
  if (!rawToken) return null;
  const key = sessionKey(rawToken);
  const session = db.sessions[key];
  if (!session) return null;
  if (!Number.isFinite(session.expiresAt) || session.expiresAt <= now()) {
    delete db.sessions[key];
    return null;
  }
  return db.users[session.userId] || null;
}
const isAdmin = (req) => {
  const rawToken = cookie(req, 'spa');
  if (!rawToken) return false;
  const key = sessionKey(rawToken);
  const session = db.adminSessions[key];
  if (!session) return false;
  if (!Number.isFinite(session.expiresAt) || session.expiresAt <= now()) {
    delete db.adminSessions[key];
    return false;
  }
  return true;
};
function sameOriginRequest(req) {
  if (req.headers['sec-fetch-site'] === 'cross-site') return false;
  const origin = req.headers.origin;
  if (!origin) return true; // non-browser API clients may omit Origin
  try {
    const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
    const protocol = forwardedProto || (req.socket.encrypted ? 'https' : 'http');
    return new URL(origin).origin === protocol + '://' + req.headers.host;
  } catch {
    return false;
  }
}

function send(res, code, obj, headers = {}) {
  res.writeHead(code, Object.assign({ 'Content-Type': 'application/json' }, headers));
  res.end(JSON.stringify(obj));
}
function body(req) {
  return new Promise((resolve, reject) => {
    let d = '';
    req.on('data', (c) => { d += c; if (d.length > 1e5) { req.destroy(); reject(); } });
    req.on('end', () => { try { resolve(d ? JSON.parse(d) : {}); } catch { resolve({}); } });
  });
}
const setCookie = (name, val, maxAgeSec) =>
  `${name}=${val}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAgeSec}${IS_PRODUCTION ? '; Secure' : ''}`;

function visiblePredictions(user) {
  const st = user ? userStatus(user) : 'none';
  const canSeePremium = st === 'premium' || st === 'trial';
  return db.predictions
    .slice().sort((a, b) => b.kickoff - a.kickoff)
    .map((p) => {
      const locked = p.tier === 'premium' && !canSeePremium;
      const base = { id: p.id, sport: p.sport, league: p.league, match: p.match, kickoff: p.kickoff, tier: p.tier, result: p.result || 'pending', locked };
      if (locked && p.result === 'pending') return base; // hide the pick until it is settled
      return Object.assign(base, { pick: p.pick, odds: p.odds, confidence: p.confidence, note: p.note });
    });
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon' };

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (req.method === 'GET' && url.pathname === '/health') return send(res, 200, { ok: true, service: 'matchpulse', database: 'connected', footballProvider: API_FOOTBALL_KEY ? 'configured' : 'missing' });
  const ip = req.socket.remoteAddress;
  try {
    if (url.pathname.startsWith('/api/')) {
      const r = url.pathname.slice(5);
      if (req.method === 'POST' && !sameOriginRequest(req)) return send(res, 403, { error: 'Cross-origin request blocked.' });
      const b = req.method === 'POST' ? await body(req) : {};
      const user = userFrom(req);

      if (r === 'config' && req.method === 'GET')
        return send(res, 200, { plans: PLANS, payNumbers: PAY_NUMBERS, whatsapp: WHATSAPP, whatsappDisplay: WHATSAPP_DISPLAY, trialDays: TRIAL_DAYS, currency: CURRENCY });

      // ---------- API-FOOTBALL (read-only public data; key stays on the server) ----------
      if (r.startsWith('football/')) {
        try {
          if (r === 'football/fixtures' && req.method === 'GET') {
            const date = url.searchParams.get('date') || new Date().toISOString().slice(0, 10);
            if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return send(res, 400, { error: 'Date must use YYYY-MM-DD.' });
            const data = await footballApi('fixtures', { date, timezone: 'Africa/Dakar' }, 60 * 1000);
            return send(res, 200, data);
          }
          if (r === 'football/live' && req.method === 'GET') {
            const data = await footballApi('fixtures', { live: 'all', timezone: 'Africa/Dakar' }, 20 * 1000);
            return send(res, 200, data);
          }
          if (r === 'football/featured' && req.method === 'GET') {
            const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Dakar' }).format(new Date());
            const data = await footballApi('fixtures', { date: today, timezone: 'Africa/Dakar' }, 60 * 1000);
            const priority = new Map([[2,1],[3,2],[848,3],[39,4],[140,5],[135,6],[78,7],[61,8],[13,9],[45,10],[143,11],[253,12],[307,13],[6,14]]);
            const available = data.response || [];
            const priorityRows = available.filter(x => priority.has(Number(x.league && x.league.id)));
            const rows = (priorityRows.length ? priorityRows : available).slice().sort((a,b) => {
              const ap=priority.get(Number(a.league&&a.league.id))||99, bp=priority.get(Number(b.league&&b.league.id))||99;
              return ap!==bp ? ap-bp : new Date((a.fixture&&a.fixture.date)||0)-new Date((b.fixture&&b.fixture.date)||0);
            });
            return send(res,200,{...data,response:rows.slice(0,12),featuredCount:Math.min(rows.length,12)});
          }
          if (r === 'football/leagues' && req.method === 'GET') {
            const search = String(url.searchParams.get('search') || '').slice(0, 60);
            const data = await footballApi('leagues', search ? { search } : { current: 'true' }, 6 * 60 * 60 * 1000);
            return send(res, 200, data);
          }
          if (r === 'football/standings' && req.method === 'GET') {
            const league = url.searchParams.get('league');
            const season = url.searchParams.get('season');
            if (!/^\d+$/.test(league || '') || !/^\d{4}$/.test(season || '')) return send(res, 400, { error: 'A numeric league ID and four-digit season are required.' });
            const data = await footballApi('standings', { league, season }, 60 * 60 * 1000);
            return send(res, 200, data);
          }
          if (r === 'football/analysis' && req.method === 'GET') {
            const fixtureId = url.searchParams.get('fixture');
            if (!/^\d+$/.test(fixtureId || '')) return send(res, 400, { error: 'A valid fixture ID is required.' });
            if (limited(ip, 'football-analysis', 12, 60000)) return send(res, 429, { error: 'Too many analysis requests. Please wait a moment.' });
            const fixtureData = await footballApi('fixtures', { id: fixtureId, timezone: 'Africa/Dakar' }, 10 * 60 * 1000);
            const fixture = (fixtureData.response || [])[0];
            if (!fixture || !fixture.teams || !fixture.teams.home || !fixture.teams.away) return send(res, 404, { error: 'This fixture is not available for analysis.' });
            const homeId = Number(fixture.teams.home.id), awayId = Number(fixture.teams.away.id);
            const finished = x => ['FT','AET','PEN'].includes(String(x && x.fixture && x.fixture.status && x.fixture.status.short || ''));
            const compact = x => ({ id:x.fixture && x.fixture.id, date:x.fixture && x.fixture.date, home:x.teams && x.teams.home && x.teams.home.name, away:x.teams && x.teams.away && x.teams.away.name, homeGoals:x.goals && x.goals.home, awayGoals:x.goals && x.goals.away, winner:x.teams && x.teams.home && x.teams.home.winner ? 'home' : x.teams && x.teams.away && x.teams.away.winner ? 'away' : 'draw' });
            const [homeRes, awayRes, h2hRes, oddsRes, statsRes, predictionsRes] = await Promise.allSettled([
              footballApi('fixtures', { team:homeId, last:5, timezone:'Africa/Dakar' }, 10 * 60 * 1000),
              footballApi('fixtures', { team:awayId, last:5, timezone:'Africa/Dakar' }, 10 * 60 * 1000),
              footballApi('fixtures/headtohead', { h2h:`${homeId}-${awayId}`, last:5, timezone:'Africa/Dakar' }, 30 * 60 * 1000),
              footballApi('odds', { fixture:fixtureId }, 30 * 60 * 1000),
              footballApi('fixtures/statistics', { fixture:fixtureId }, 60 * 1000),
              footballApi('predictions', { fixture:fixtureId }, 10 * 60 * 1000)
            ]);
            const recent = result => result.status === 'fulfilled' ? (result.value.response || []).filter(finished).slice(0,5).map(compact) : [];
            const averages = (rows, teamId) => {
              if (!rows.length) return { scored:null, conceded:null };
              let scored=0, conceded=0;
              for (const x of rows) { const isHome=Number(x.teams && x.teams.home && x.teams.home.id)===teamId; scored += Number(isHome?(x.goals&&x.goals.home):(x.goals&&x.goals.away))||0; conceded += Number(isHome?(x.goals&&x.goals.away):(x.goals&&x.goals.home))||0; }
              return { scored:Math.round(scored/rows.length*100)/100, conceded:Math.round(conceded/rows.length*100)/100 };
            };
            const oddsRaw = oddsRes.status === 'fulfilled' ? (oddsRes.value.response || []) : [];
            const odds = oddsRaw.slice(0,2).map(item => ({ bookmaker:item.bookmakers && item.bookmakers[0] && item.bookmakers[0].name || 'Bookmaker', markets:(item.bookmakers && item.bookmakers[0] && item.bookmakers[0].bets || []).slice(0,4).map(bet=>({ market:bet.name, outcomes:(bet.values||[]).slice(0,5).map(v=>({ name:v.value, odd:v.odd })) })) })).filter(x=>x.markets.length);
            const homeRecent=recent(homeRes), awayRecent=recent(awayRes), h2h=h2hRes.status==='fulfilled'?(h2hRes.value.response||[]).filter(finished).slice(0,5).map(compact):[];
            const statistics = statsRes.status==='fulfilled' ? (statsRes.value.response||[]).flatMap(teamRow => (teamRow.statistics||[]).map(stat => ({team:teamRow.team&&teamRow.team.name||'Team',type:stat.type,value:stat.value}))) : [];
            const predictionRow = predictionsRes.status==='fulfilled' ? (predictionsRes.value.response||[])[0] : null;
            const marketPrediction = predictionRow && predictionRow.predictions ? {underOver:predictionRow.predictions.under_over||null,goals:predictionRow.predictions.goals||{},percent:predictionRow.predictions.percent||{},advice:predictionRow.predictions.advice||null} : null;
            return send(res,200,{ fixture, home:{id:homeId,name:fixture.teams.home.name,recent:homeRecent,goals:averages(homeRes.status==='fulfilled'?(homeRes.value.response||[]).filter(finished).slice(0,5):[],homeId)}, away:{id:awayId,name:fixture.teams.away.name,recent:awayRecent,goals:averages(awayRes.status==='fulfilled'?(awayRes.value.response||[]).filter(finished).slice(0,5):[],awayId)},h2h,odds,statistics,marketPrediction,availability:{homeRecent:homeRes.status==='fulfilled',awayRecent:awayRes.status==='fulfilled',h2h:h2hRes.status==='fulfilled',odds:oddsRes.status==='fulfilled' && odds.length>0,statistics:statsRes.status==='fulfilled' && statistics.length>0,predictions:predictionsRes.status==='fulfilled' && !!marketPrediction},source:'API-Football',updatedAt:new Date().toISOString()});
          }
          return send(res, 404, { error: 'Football endpoint not found.' });
        } catch (err) {
          console.error('API-Football request failed:', err.message);
          return send(res, err.statusCode || 502, { error: err.message || 'Football data is temporarily unavailable.' });
        }
      }

      if (r === 'stats') return send(res, 200, stats());

      if (r === 'signup' && req.method === 'POST') {
        if (limited(ip, 'signup', 8)) return send(res, 429, { error: 'Too many attempts. Try later.' });
        const name = String(b.name || '').trim().slice(0, 60), phone = normPhone(b.phone), pw = String(b.password || '');
        if (!name || phone.length < 8 || pw.length < 6) return send(res, 400, { error: 'Name, valid phone and a password of 6+ characters are required.' });
        if (Object.values(db.users).some((u) => u.phone === phone)) return send(res, 409, { error: 'This phone number already has an account.' });
        const u = { id: id(), name, phone, pass: hash(pw), created: now(), trialEnds: now() + TRIAL_DAYS * DAY, premiumUntil: 0 };
        db.users[u.id] = u;
        const t = token(); db.sessions[sessionKey(t)] = { userId: u.id, expiresAt: now() + 30 * DAY };
        await save();
        return send(res, 200, { user: publicUser(u) }, { 'Set-Cookie': setCookie('sp', t, 30 * 86400) });
      }

      if (r === 'login' && req.method === 'POST') {
        if (limited(ip, 'login', 10)) return send(res, 429, { error: 'Too many attempts. Try later.' });
        const u = Object.values(db.users).find((x) => x.phone === normPhone(b.phone));
        if (!u || !verify(String(b.password || ''), u.pass)) return send(res, 401, { error: 'Wrong phone or password.' });
        const t = token(); db.sessions[sessionKey(t)] = { userId: u.id, expiresAt: now() + 30 * DAY }; await save();
        return send(res, 200, { user: publicUser(u) }, { 'Set-Cookie': setCookie('sp', t, 30 * 86400) });
      }

      if (r === 'logout' && req.method === 'POST') {
        delete db.sessions[sessionKey(cookie(req, 'sp') || '')]; await save();
        return send(res, 200, { ok: true }, { 'Set-Cookie': setCookie('sp', '', 0) });
      }

      if (r === 'me') return send(res, 200, { user: user ? publicUser(user) : null, admin: isAdmin(req) });

      if (r === 'predictions') return send(res, 200, { predictions: visiblePredictions(user) });

      if (r === 'my-requests') {
        if (!user) return send(res, 401, { error: 'Sign in first.' });
        return send(res, 200, { requests: db.requests.filter((x) => x.userId === user.id).sort((a, b) => b.created - a.created) });
      }

      if (r === 'upgrade' && req.method === 'POST') {
        if (!user) return send(res, 401, { error: 'Sign in first.' });
        if (limited(ip, 'upgrade', 10)) return send(res, 429, { error: 'Too many requests.' });
        const plan = PLANS[b.plan];
        const method = ['wave', 'orange'].includes(b.method) ? b.method : null;
        const txRef = String(b.txRef || '').trim().slice(0, 40);
        if (!plan || !method || txRef.length < 4) return send(res, 400, { error: 'Choose a plan, a method and enter the transaction ID from your payment SMS.' });
        if (db.requests.some((x) => x.txRef.toLowerCase() === txRef.toLowerCase() && x.status !== 'rejected'))
          return send(res, 409, { error: 'This transaction ID was already submitted.' });
        const reqRow = { id: id(), userId: user.id, name: user.name, phone: user.phone, plan: b.plan, amount: plan.price, method, txRef, payerPhone: normPhone(b.payerPhone), status: 'pending', created: now() };
        db.requests.push(reqRow); await save();
        return send(res, 200, { request: reqRow });
      }

      // ---------- ADMIN ----------
      if (r === 'admin/login' && req.method === 'POST') {
        if (limited(ip, 'admin', 6)) return send(res, 429, { error: 'Too many attempts. Try later.' });
        if (!ADMIN_PASSWORD) return send(res, 503, { error: 'Admin access is not configured. Set ADMIN_PASSWORD in Render environment variables.' });
        const a = Buffer.from(String(b.password || '')), c = Buffer.from(ADMIN_PASSWORD);
        if (a.length !== c.length || !crypto.timingSafeEqual(a, c)) return send(res, 401, { error: 'Wrong admin password.' });
        const t = token(); db.adminSessions[sessionKey(t)] = { at: now(), expiresAt: now() + 7 * DAY }; await save();
        return send(res, 200, { ok: true }, { 'Set-Cookie': setCookie('spa', t, 7 * 86400) });
      }
      if (r === 'admin/logout' && req.method === 'POST') {
        delete db.adminSessions[sessionKey(cookie(req, 'spa') || '')];
        await save();
        return send(res, 200, { ok: true }, { 'Set-Cookie': setCookie('spa', '', 0) });
      }

      if (r.startsWith('admin/')) {
        if (!isAdmin(req)) return send(res, 403, { error: 'Admin only.' });

        if (r === 'admin/requests') return send(res, 200, { requests: db.requests.slice().sort((a, b) => b.created - a.created) });
        if (r === 'admin/users') return send(res, 200, { users: Object.values(db.users).map(publicUser) });

        if (r === 'admin/approve' && req.method === 'POST') {
          const q = db.requests.find((x) => x.id === b.id);
          if (!q || q.status !== 'pending') return send(res, 400, { error: 'Request not found or already handled.' });
          const u = db.users[q.userId];
          if (!u || !PLANS[q.plan]) return send(res, 400, { error: 'The member or payment plan could not be found.' });
          const start = Math.max(now(), u.premiumUntil || 0);
          u.premiumUntil = start + PLANS[q.plan].days * DAY;
          q.status = 'approved'; q.handled = now();
          await save(); return send(res, 200, { ok: true });
        }
        if (r === 'admin/reject' && req.method === 'POST') {
          const q = db.requests.find((x) => x.id === b.id);
          if (!q || q.status !== 'pending') return send(res, 400, { error: 'Request not found or already handled.' });
          q.status = 'rejected'; q.handled = now(); await save(); return send(res, 200, { ok: true });
        }
        if (r === 'admin/grant' && req.method === 'POST') { // manual grant by phone
          const u = Object.values(db.users).find((x) => x.phone === normPhone(b.phone));
          const days = Math.min(Math.max(parseInt(b.days, 10) || 0, 1), 3650);
          if (!u) return send(res, 404, { error: 'No member with that phone.' });
          u.premiumUntil = Math.max(now(), u.premiumUntil || 0) + days * DAY; await save();
          return send(res, 200, { ok: true });
        }
        if (r === 'admin/prediction' && req.method === 'POST') {
          const p = {
            id: id(), sport: String(b.sport || 'Football').slice(0, 30), league: String(b.league || '').slice(0, 60),
            match: String(b.match || '').slice(0, 100), pick: String(b.pick || '').slice(0, 100),
            odds: parseFloat(b.odds) || null, confidence: Math.min(Math.max(parseInt(b.confidence, 10) || 0, 0), 100),
            note: String(b.note || '').slice(0, 300), tier: b.tier === 'free' ? 'free' : 'premium',
            kickoff: Date.parse(b.kickoff) || now(), result: 'pending', created: now(),
          };
          if (!p.match || !p.pick) return send(res, 400, { error: 'Match and pick are required.' });
          db.predictions.push(p); await save(); return send(res, 200, { prediction: p });
        }
        if (r === 'admin/settle' && req.method === 'POST') {
          const p = db.predictions.find((x) => x.id === b.id);
          if (!p || !['win', 'loss', 'void', 'pending'].includes(b.result)) return send(res, 400, { error: 'Invalid.' });
          p.result = b.result; await save(); return send(res, 200, { ok: true });
        }
        if (r === 'admin/delete-prediction' && req.method === 'POST') {
          db.predictions = db.predictions.filter((x) => x.id !== b.id); await save(); return send(res, 200, { ok: true });
        }
      }
      return send(res, 404, { error: 'Not found' });
    }

    // static files
    let f = url.pathname === '/' ? '/index.html' : url.pathname;
    const publicDir = path.resolve(__dirname, 'public');
    const file = path.resolve(publicDir, '.' + path.normalize(f));
    if (!file.startsWith(publicDir + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404); return res.end('Not found');
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) send(res, e.statusCode || 500, { error: e.statusCode ? e.message : 'Server error' });
  }
});

(async () => {
  try {
    if (IS_PRODUCTION && ADMIN_PASSWORD.length < 12) throw new Error('ADMIN_PASSWORD must be at least 12 characters in production. Set a strong password in Render Environment.');
    await initDatabase();
    await pool.query('SELECT 1');
    server.listen(PORT, () => {
      console.log('SportPredict running on port ' + PORT + ' with Neon PostgreSQL');
      console.log('API-Football: ' + (API_FOOTBALL_KEY ? 'configured' : 'NOT CONFIGURED (set API_FOOTBALL_KEY on Render)'));
      if (!ADMIN_PASSWORD) console.log('WARNING: ADMIN_PASSWORD is not set; admin login is disabled.');
    });
  } catch (err) {
    console.error('Could not initialize PostgreSQL:', err.message || err);
    if (err.code === 'ENOTFOUND') console.error('Check DATABASE_URL: its hostname must be the real Neon host, not a placeholder such as base.');
    process.exit(1);
  }
})();
process.on('SIGTERM', () => { server.close(() => pool.end().finally(() => process.exit(0))); });
process.on('SIGINT', () => { server.close(() => pool.end().finally(() => process.exit(0))); });
