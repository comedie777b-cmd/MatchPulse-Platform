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
const SPORTAPI_KEY = process.env.SPORTAPI_KEY || '';
const SPORTAPI_BASE = 'https://sportapi.ai/api';
const footballCache = new Map();
const FOOTBALL_CACHE_MAX = 500;

// Always produce a real YYYY-MM-DD date using Dakar's calendar date.
function dakarDate(offsetDays = 0) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone:'Africa/Dakar', year:'numeric', month:'2-digit', day:'2-digit' }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  const date = new Date(Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day) + offsetDays));
  return date.toISOString().slice(0, 10);
}

function normalizeFootballDate(value) {
  const input = String(value || '').trim();
  if (!input) return dakarDate();
  if (/^\d{4}-\d{2}-\d{2}$/.test(input)) {
    const parsed = new Date(input + 'T00:00:00Z');
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === input ? input : null;
  }
  // Also accept common day-first dates entered by users or browser controls.
  const dayFirst = input.match(/^(\d{1,2})[/. -](\d{1,2})[/. -](\d{4})$/);
  if (dayFirst) {
    const [, day, month, year] = dayFirst;
    const candidate = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
    return candidate.getUTCFullYear() === Number(year) && candidate.getUTCMonth() === Number(month) - 1 && candidate.getUTCDate() === Number(day)
      ? candidate.toISOString().slice(0, 10) : null;
  }
  const parsed = new Date(input);
  return !Number.isNaN(parsed.getTime()) ? parsed.toISOString().slice(0, 10) : null;
}

async function sportApi(endpoint, ttl = 60 * 1000) {
  if (!SPORTAPI_KEY) {
    const err = new Error('SPORTAPI_KEY is not configured on Render. Add your SportAPI key in Render → Environment.');
    err.statusCode = 503;
    throw err;
  }
  const url = SPORTAPI_BASE + endpoint;
  const cached = footballCache.get(url);
  if (cached && Date.now() - cached.at < ttl) return cached.data;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: { 'X-Api-Key': SPORTAPI_KEY, 'Accept': 'application/json' },
      signal: controller.signal,
    });
    let data = {};
    try { data = await response.json(); } catch {}
    if (!response.ok || data.success === false) {
      const detail = data.error || data.message || `HTTP ${response.status}`;
      const err = new Error(`SportAPI: ${detail}`);
      err.statusCode = response.status === 429 ? 429 : response.status === 401 ? 503 : 502;
      throw err;
    }
    if (footballCache.size >= FOOTBALL_CACHE_MAX) {
      const oldest = footballCache.keys().next().value;
      if (oldest) footballCache.delete(oldest);
    }
    footballCache.set(url, { at: Date.now(), data });
    return data;
  } finally {
    clearTimeout(timeout);
  }
}


const FOOTBALL_DATA_KEY = process.env.FOOTBALL_DATA_KEY || '';
const FOOTBALL_DATA_BASE = 'https://api.football-data.org/v4';
const providerCooldown = new Map();

function providerOrder() {
  const configured = String(process.env.FOOTBALL_PROVIDER_ORDER || 'football-data,sportapi')
    .split(',').map(x => x.trim().toLowerCase()).filter(Boolean);
  return configured.filter((x, i) => ['sportapi','football-data'].includes(x) && configured.indexOf(x) === i);
}

async function cachedProviderFetch(cacheKey, ttl, request) {
  const cached = footballCache.get(cacheKey);
  if (cached && Date.now() - cached.at < ttl) return cached.data;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const data = await request(controller.signal);
    if (footballCache.size >= FOOTBALL_CACHE_MAX) {
      const oldest = footballCache.keys().next().value;
      if (oldest) footballCache.delete(oldest);
    }
    footballCache.set(cacheKey, { at: Date.now(), data });
    return data;
  } finally {
    clearTimeout(timeout);
  }
}

async function footballData(endpoint, params = {}, ttl = 60 * 1000) {
  if (!FOOTBALL_DATA_KEY) throw new Error('FOOTBALL_DATA_KEY is not configured.');
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && String(value).trim() !== '') query.set(key, String(value));
  }
  const url = FOOTBALL_DATA_BASE + endpoint + (query.size ? '?' + query.toString() : '');
  return cachedProviderFetch(url, ttl, async signal => {
    const response = await fetch(url, { headers: { 'X-Auth-Token': FOOTBALL_DATA_KEY, 'Accept': 'application/json' }, signal });
    let data = {};
    try { data = await response.json(); } catch {}
    if (!response.ok) {
      const err = new Error('football-data.org: ' + (data.message || 'HTTP ' + response.status));
      err.statusCode = response.status === 429 ? 429 : 502;
      throw err;
    }
    return data;
  });
}

const fdStatus = status => ({
  FINISHED:'FT', IN_PLAY:'LIVE', PAUSED:'HT', SCHEDULED:'NS', TIMED:'NS',
  POSTPONED:'PST', SUSPENDED:'SUSPENDED', CANCELLED:'CANC', AWARDED:'FT'
}[String(status || '').toUpperCase()] || String(status || 'NS').toUpperCase());

function normalizeFootballDataMatch(m) {
  const score = m.score || {};
  const full = score.fullTime || {};
  const home = m.homeTeam || {}, away = m.awayTeam || {}, competition = m.competition || {};
  const status = String(m.status || 'SCHEDULED').toUpperCase();
  return {
    fixture: { id:m.id, date:m.utcDate || null, status:{ short:fdStatus(status), long:status, elapsed:m.minute || null }, venue:m.venue || null },
    teams: {
      home:{ id:home.id, name:home.name || 'Home', logo:home.crest || null, winner:score.winner === 'HOME_TEAM' },
      away:{ id:away.id, name:away.name || 'Away', logo:away.crest || null, winner:score.winner === 'AWAY_TEAM' }
    },
    goals:{ home:full.home ?? null, away:full.away ?? null },
    league:{ id:competition.id, name:competition.name || 'Football', country:m.area && m.area.name || '' },
    stage:m.stage || ''
  };
}

function providerAvailable(name) {
  return name === 'sportapi' ? !!SPORTAPI_KEY : name === 'football-data' ? !!FOOTBALL_DATA_KEY : false;
}

async function withFootballFallback(task, ttl = 60 * 1000) {
  const errors = [];
  for (const provider of providerOrder()) {
    if (!providerAvailable(provider)) continue;
    const cooldownUntil = providerCooldown.get(provider) || 0;
    if (cooldownUntil > Date.now()) continue;
    try {
      const result = await task(provider, ttl);
      providerCooldown.delete(provider);
      return { ...result, provider };
    } catch (err) {
      errors.push(provider + ': ' + err.message);
      if (err.statusCode === 429 || err.statusCode >= 500 || !err.statusCode) providerCooldown.set(provider, Date.now() + 30 * 1000);
    }
  }
  const err = new Error(errors.length ? 'All configured football providers failed. ' + errors.join(' | ') : 'No football API key is configured. Add SPORTAPI_KEY or FOOTBALL_DATA_KEY in Render Environment.');
  err.statusCode = errors.some(x => /429/.test(x)) ? 429 : 503;
  throw err;
}

async function getFixturesForDate(date, ttl = 60 * 1000) {
  return withFootballFallback(async provider => {
    if (provider === 'sportapi') {
      const data = await sportApi('/fixtures/date/' + date, ttl);
      return { response:(data.data || []).map(normalizeFixture), success:true, date };
    }
    const data = await footballData('/matches', { dateFrom:date, dateTo:date }, ttl);
    return { response:(data.matches || []).map(normalizeFootballDataMatch), resultSet:data.resultSet || {}, date };
  }, ttl);
}

async function getLeagues(search = '') {
  return withFootballFallback(async provider => {
    if (provider === 'sportapi') {
      const data = await sportApi('/standings/leagues', 6 * 60 * 60 * 1000);
      const term = search.toLowerCase();
      const rows = (data.data || []).filter(x => !term || (x.name + ' ' + x.zone).toLowerCase().includes(term));
      return { response:rows.map(x => ({ league:{ id:x.id, name:x.name, country:{ name:x.zone || '' } }, seasons:[{ year:new Date().getUTCFullYear() }] })) };
    }
    const data = await footballData('/competitions', {}, 6 * 60 * 60 * 1000);
    const term = search.toLowerCase();
    return { response:(data.competitions || []).filter(x => !term || (x.name + ' ' + (x.area && x.area.name || '')).toLowerCase().includes(term)).map(x => ({ league:{ id:x.id, name:x.name, country:{ name:x.area && x.area.name || '' } }, seasons:x.currentSeason ? [{ year:Number(String(x.currentSeason.startDate || '').slice(0,4)) || new Date().getUTCFullYear() }] : [] })) };
  }, 6 * 60 * 60 * 1000);
}

async function getStandings(league, season) {
  return withFootballFallback(async provider => {
    if (provider === 'sportapi') {
      const data = await sportApi('/standings/' + encodeURIComponent(league), 30 * 60 * 1000);
      const rows = data.data || [];
      const table = rows.map(x => ({ rank:x.position, team:{ name:x.team && x.team.name, logo:x.team && x.team.logo ? 'https://sportapi.ai/api/teams/' + x.team.id + '/logo' : null }, all:{ played:x.played }, goalsDiff:x.goal_difference, points:x.points }));
      const groups = (data.groups || []).map(group => (group.data || group.rows || []).map(x => ({ rank:x.position, team:{ name:x.team && x.team.name, logo:x.team && x.team.id ? 'https://sportapi.ai/api/teams/' + x.team.id + '/logo' : null }, all:{ played:x.played }, goalsDiff:x.goal_difference, points:x.points })));
      return { response:[{ league:{ name:data.league && data.league.name, standings:groups.length ? groups : (table.length ? [table] : []) } }], season:data.season };
    }
    const data = await footballData('/competitions/' + encodeURIComponent(league) + '/standings', season ? { season } : {}, 30 * 60 * 1000);
    return { response:[{ league:{ name:data.competition && data.competition.name, standings:(data.standings || []).map(group => (group.table || []).map(row => ({ rank:row.position, team:{ name:row.team && row.team.name, logo:row.team && row.team.crest || null }, all:{ played:row.playedGames }, goalsDiff:row.goalDifference, points:row.points }))) } }] };
  }, 30 * 60 * 1000);
}

const isFinishedStatus = status => ['FT', 'AET', 'PENS', 'PEN'].includes(String(status || '').toUpperCase());
const normalizeFixture = row => {
  const status = String(row.status || 'Scheduled');
  const short = status.toUpperCase() === 'SCHEDULED' ? 'NS' : status.toUpperCase();
  const kickoff = row.kickoff_utc || row.datetime || row.date || null;
  return {
    fixture: { id: row.id, date: kickoff, status: { short, long: status, elapsed: row.minute || null }, venue: null },
    teams: {
      home: { id: row.home_id, name: row.home_team || 'Home', logo: null, winner: row.winner === 'home' },
      away: { id: row.away_id, name: row.away_team || 'Away', logo: null, winner: row.winner === 'away' }
    },
    goals: { home: row.home_score ?? null, away: row.away_score ?? null },
    league: { id: row.league_id, name: row.league_name || 'Football', country: row.league_zone || row.league_geo || '' },
    stage: row.stage || ''
  };
};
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
  if (req.method === 'GET' && url.pathname === '/health') return send(res, 200, { ok: true, service: 'matchpulse', database: 'connected', footballProviders: { sportapi:!!SPORTAPI_KEY, footballData:!!FOOTBALL_DATA_KEY } });
  const ip = req.socket.remoteAddress;
  try {
    if (url.pathname.startsWith('/api/')) {
      const r = url.pathname.slice(5);
      if (req.method === 'POST' && !sameOriginRequest(req)) return send(res, 403, { error: 'Cross-origin request blocked.' });
      const b = req.method === 'POST' ? await body(req) : {};
      const user = userFrom(req);

      if (r === 'config' && req.method === 'GET')
        return send(res, 200, { plans: PLANS, payNumbers: PAY_NUMBERS, whatsapp: WHATSAPP, whatsappDisplay: WHATSAPP_DISPLAY, trialDays: TRIAL_DAYS, currency: CURRENCY });

      // ---------- MULTI-PROVIDER FOOTBALL DATA (API keys remain server-side) ----------
      if (r.startsWith('football/')) {
        try {
          if (r === 'football/providers' && req.method === 'GET') {
            return send(res, 200, { providers:providerOrder().map(name => ({ id:name, configured:providerAvailable(name), coolingDown:(providerCooldown.get(name)||0)>Date.now() })), primaryOrder:providerOrder() });
          }
          if (r === 'football/fixtures' && req.method === 'GET') {
            const rawDate = url.searchParams.get('date');
            const date = normalizeFootballDate(rawDate);
            if (!date) return send(res, 400, { error:'Invalid date. Use YYYY-MM-DD (example: 2026-12-18).' });
            const result = await getFixturesForDate(date, 60 * 1000);
            return send(res, 200, { ...result, success:true, date, provider:result.provider });
          }
          if (r === 'football/live' && req.method === 'GET') {
            const today = dakarDate();
            let result;
            let freshness = 'unknown';
            // Prefer SportAPI for live scores: its free tier advertises minute-level
            // updates. football-data.org's free tier provides delayed scores, so use
            // it only as a clearly-labelled fallback when SportAPI is unavailable.
            if (SPORTAPI_KEY) {
              try {
                const data = await sportApi('/fixtures/date/' + today, 60 * 1000);
                result = { response:(data.data || []).map(normalizeFixture), provider:'sportapi' };
                freshness = 'live-minute-updates';
              } catch (liveError) {
                console.warn('SportAPI live feed unavailable; trying configured fallback:', liveError.message);
              }
            }
            if (!result) {
              result = await getFixturesForDate(today, 60 * 1000);
              freshness = result.provider === 'sportapi' ? 'live-minute-updates' : 'delayed-provider-data';
            }
            const liveStatuses = ['1H','2H','HT','ET','BT','P','LIVE','IN_PLAY','PAUSED','SUSP','INT'];
            const live = (result.response || []).filter(x => liveStatuses.includes(String(x.fixture && x.fixture.status && x.fixture.status.short || '').toUpperCase()));
            return send(res, 200, { success:true, response:live, provider:result.provider, freshness, updatedAt:new Date().toISOString() });
          }
          if (r === 'football/featured' && req.method === 'GET') {
            const today = dakarDate();
            const result = await getFixturesForDate(today, 60 * 1000);
            const priorityNames = ['Premier League','UEFA Champions League','La Liga','Spanish La Liga','Serie A','Bundesliga','Ligue 1','CAF Champions League'];
            const rows = (result.response || []).slice().sort((a,b) => {
              const an = String(a.league && a.league.name || '').toLowerCase(), bn = String(b.league && b.league.name || '').toLowerCase();
              const ai = priorityNames.findIndex(n => an.includes(n.toLowerCase())), bi = priorityNames.findIndex(n => bn.includes(n.toLowerCase()));
              return (ai < 0 ? 99 : ai) - (bi < 0 ? 99 : bi);
            }).slice(0,12);
            return send(res, 200, { success:true, response:rows, featuredCount:rows.length, provider:result.provider });
          }
          if (r === 'football/leagues' && req.method === 'GET') {
            const search = String(url.searchParams.get('search') || '').trim().slice(0,60);
            const result = await getLeagues(search);
            return send(res, 200, { success:true, response:result.response || [], provider:result.provider });
          }
          if (r === 'football/standings' && req.method === 'GET') {
            const league = String(url.searchParams.get('league') || '');
            const season = String(url.searchParams.get('season') || '');
            if (!/^\d+$/.test(league)) return send(res, 400, { error:'A numeric league ID is required.' });
            if (season && !/^\d{4}$/.test(season)) return send(res, 400, { error:'Season must be a four-digit year.' });
            const result = await getStandings(league, season);
            return send(res, 200, { success:true, response:result.response || [], season:result.season, provider:result.provider });
          }
          if (r === 'football/analysis' && req.method === 'GET') {
            if (!SPORTAPI_KEY) return send(res, 503, { error:'Detailed form, head-to-head and match-statistics analysis currently requires SPORTAPI_KEY. Fixtures, live scores, leagues and standings can use the other configured providers.' });
            const fixtureId = url.searchParams.get('fixture');
            if (!/^\d+$/.test(fixtureId || '')) return send(res, 400, { error:'A valid fixture ID is required.' });
            if (limited(ip, 'football-analysis', 8, 60000)) return send(res, 429, { error:'Too many analysis requests. Please wait a moment.' });
            const detail = await sportApi('/fixtures/' + fixtureId, 10 * 60 * 1000);
            const rawFixture = detail.fixture || detail.data || detail;
            if (!rawFixture || !rawFixture.home_team || !rawFixture.away_team) return send(res, 404, { error:'This fixture is not available for analysis.' });
            const homeId = Number(rawFixture.home_id), awayId = Number(rawFixture.away_id);
            const [homeTeamRes, awayTeamRes, h2hRes, statsRes] = await Promise.allSettled([
              homeId ? sportApi('/teams/' + homeId, 30 * 60 * 1000) : Promise.resolve({}),
              awayId ? sportApi('/teams/' + awayId, 30 * 60 * 1000) : Promise.resolve({}),
              homeId && awayId ? sportApi('/fixtures/h2h/' + homeId + '/' + awayId, 60 * 60 * 1000) : Promise.resolve({ data:[] }),
              sportApi('/fixtures/' + fixtureId + '/stats', 5 * 60 * 1000)
            ]);
            const finishedRows = result => result.status === 'fulfilled' ? (result.value.matches || result.value.data || []).filter(x => isFinishedStatus(x.status)).slice(0,5) : [];
            const compact = x => ({ id:x.id, date:x.kickoff_utc || x.datetime || x.date, home:x.home_team || '', away:x.away_team || '', homeGoals:x.home_score ?? null, awayGoals:x.away_score ?? null, winner:x.result === 1 ? 'home' : x.result === -1 ? 'away' : 'draw' });
            const homeRecent = finishedRows(homeTeamRes).map(compact), awayRecent = finishedRows(awayTeamRes).map(compact);
            const h2hRows = h2hRes.status === 'fulfilled' ? (h2hRes.value.data || []).filter(x => isFinishedStatus(x.status)).slice(0,5).map(compact) : [];
            const averages = (rows, teamName) => {
              if (!rows.length) return { scored:null, conceded:null };
              const scored = rows.reduce((n,x) => n + Number(x.homeGoals || 0) + Number(x.awayGoals || 0), 0);
              const teamScored = rows.reduce((n,x) => n + Number(x.home === teamName ? x.homeGoals : x.awayGoals), 0);
              const teamConceded = rows.reduce((n,x) => n + Number(x.home === teamName ? x.awayGoals : x.homeGoals), 0);
              return { scored:Math.round(teamScored/rows.length*100)/100, conceded:Math.round(teamConceded/rows.length*100)/100, totalGoals:Math.round(scored/rows.length*100)/100 };
            };
            const homeGoals = averages(homeRecent, rawFixture.home_team), awayGoals = averages(awayRecent, rawFixture.away_team);
            const expectedHome = homeGoals.scored == null || awayGoals.conceded == null ? null : (homeGoals.scored + awayGoals.conceded)/2;
            const expectedAway = awayGoals.scored == null || homeGoals.conceded == null ? null : (awayGoals.scored + homeGoals.conceded)/2;
            const expectedTotal = expectedHome == null || expectedAway == null ? null : Math.round((expectedHome + expectedAway)*100)/100;
            // Transparent Poisson forecast: only publish when both teams have at least
            // three completed recent matches. This is a statistical estimate, not a tip.
            const poisson = lambda => Array.from({length:9},(_,k) => Math.exp(-lambda) * Math.pow(lambda,k) / factorial(k));
            const factorial = n => n < 2 ? 1 : n * factorial(n-1);
            let forecast = null;
            if (homeRecent.length >= 3 && awayRecent.length >= 3 && expectedHome != null && expectedAway != null) {
              const hp = poisson(Math.min(4.5,Math.max(0.15,expectedHome)));
              const ap = poisson(Math.min(4.5,Math.max(0.15,expectedAway)));
              let homeWin=0, draw=0, awayWin=0, btts=0, over25=0;
              for(let h=0;h<9;h++) for(let a=0;a<9;a++) {
                const probability=hp[h]*ap[a];
                if(h>a) homeWin+=probability; else if(h===a) draw+=probability; else awayWin+=probability;
                if(h>0&&a>0) btts+=probability;
                if(h+a>2) over25+=probability;
              }
              const pct=value=>Math.round(value*100);
              const outcomes=[{pick:'Home win',probability:pct(homeWin)},{pick:'Draw',probability:pct(draw)},{pick:'Away win',probability:pct(awayWin)}].sort((a,b)=>b.probability-a.probability);
              forecast={
                model:'Poisson goals model v1',
                generatedAt:new Date().toISOString(),
                sample:{home:homeRecent.length,away:awayRecent.length},
                expectedGoals:{home:Math.round(expectedHome*100)/100,away:Math.round(expectedAway*100)/100},
                oneXTwo:outcomes,
                btts:{yes:pct(btts),no:pct(1-btts)},
                overUnder25:{over:pct(over25),under:pct(1-over25)},
                strongestOutcome:outcomes[0],
                note:'Estimated from recent completed matches. Probabilities are model estimates, not guarantees or bookmaker odds.'
              };
            }
            const statsData = statsRes.status === 'fulfilled' ? (statsRes.value.data || {}) : {};
            const statistics = [];
            for (const side of ['home','away']) for (const [type,value] of Object.entries(statsData[side] || {})) statistics.push({ team:side === 'home' ? rawFixture.home_team : rawFixture.away_team, type, value });
            const normalized = normalizeFixture(rawFixture);
            const fixture = { ...normalized, fixture:{ ...normalized.fixture, date:rawFixture.kickoff_utc || rawFixture.datetime || rawFixture.date }, teams:normalized.teams, league:normalized.league };
            const marketPrediction = expectedTotal == null ? null : { underOver:expectedTotal >= 2.5 ? 'Historical estimate: Over 2.5 goals' : 'Historical estimate: Under 2.5 goals', goals:{ home:expectedHome == null ? null : Math.round(expectedHome*100)/100, away:expectedAway == null ? null : Math.round(expectedAway*100)/100 }, advice:'A simple estimate from recent team scoring and conceding averages. This is not a bookmaker market, provider prediction or guarantee.' };
            return send(res, 200, { fixture, forecast, home:{ id:homeId, name:rawFixture.home_team, recent:homeRecent, goals:homeGoals }, away:{ id:awayId, name:rawFixture.away_team, recent:awayRecent, goals:awayGoals }, h2h:h2hRows, odds:[], statistics, marketPrediction, availability:{ homeRecent:homeTeamRes.status === 'fulfilled' && homeRecent.length>0, awayRecent:awayTeamRes.status === 'fulfilled' && awayRecent.length>0, h2h:h2hRes.status === 'fulfilled' && h2hRows.length>0, odds:false, statistics:statsRes.status === 'fulfilled' && statistics.length>0, predictions:!!marketPrediction }, source:'SportAPI', updatedAt:new Date().toISOString() });
          }
          return send(res, 404, { error:'Football endpoint not found.' });
        } catch (err) {
          console.error('Football provider request failed:', err.message);
          return send(res, err.statusCode || 502, { error:err.message || 'Football data is temporarily unavailable.' });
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
      console.log('Football providers: ' + JSON.stringify({ sportapi:!!SPORTAPI_KEY, footballData:!!FOOTBALL_DATA_KEY, order:providerOrder() }));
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
