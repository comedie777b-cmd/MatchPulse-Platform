'use strict';
// MatchPulse server: Node + Neon PostgreSQL + football-data.org. One dependency (pg).
// Env: DATABASE_URL, ADMIN_PASSWORD, FOOTBALL_DATA_KEY, (optional) SPORTAPI_KEY, NODE_ENV=production

const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { promisify } = require('util');
const { Pool } = require('pg');
const scrypt = promisify(crypto.scrypt);

// ---------- CONFIG (edit here) ----------
const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const IS_PRODUCTION = process.env.NODE_ENV === 'production';
const WHATSAPP = '221707589447'; // +221 70 758 94 47 (payment confirmations)
const WHATSAPP_DISPLAY = '+221 70 758 94 47';
const TRIAL_DAYS = 3;
const PLANS = {
  monthly:   { label: 'Premium 1 month',   price: 5000,  days: 30 },
  quarterly: { label: 'Premium 3 months',  price: 12000, days: 90 },
  yearly:    { label: 'Premium 12 months', price: 40000, days: 365 },
};
const PAY_NUMBERS = { // Wave and Orange Money receiving number
  wave: '+221 77 037 08 27',
  orange: '+221 77 037 08 27',
};
const CURRENCY = 'FCFA';
const TZ = 'Africa/Dakar';
// The 12 competitions included in the football-data.org FREE plan (ids are football-data.org competition ids).
const crestOf = (code) => `https://crests.football-data.org/${code}.png`;
const TOP_LEAGUES = [
  { id: 2021, name: 'Premier League', country: 'England', logo: crestOf('PL') }, { id: 2014, name: 'La Liga', country: 'Spain', logo: crestOf('PD') },
  { id: 2019, name: 'Serie A', country: 'Italy', logo: crestOf('SA') }, { id: 2002, name: 'Bundesliga', country: 'Germany', logo: crestOf('BL1') },
  { id: 2015, name: 'Ligue 1', country: 'France', logo: crestOf('FL1') }, { id: 2001, name: 'Champions League', country: 'Europe', logo: crestOf('CL') },
  { id: 2003, name: 'Eredivisie', country: 'Netherlands', logo: crestOf('DED') }, { id: 2017, name: 'Primeira Liga', country: 'Portugal', logo: crestOf('PPL') },
  { id: 2016, name: 'Championship', country: 'England', logo: crestOf('ELC') }, { id: 2013, name: 'Brasileirão Série A', country: 'Brazil', logo: crestOf('BSA') },
  { id: 2000, name: 'World Cup', country: 'World', logo: crestOf('WC') }, { id: 2018, name: 'European Championship', country: 'Europe', logo: crestOf('EC') },
];
// ----------------------------------------

function validateDatabaseUrl(value) {
  if (!value) throw new Error('DATABASE_URL is missing. In Render, set it to the full Neon PostgreSQL connection string.');
  let parsed;
  try { parsed = new URL(value); } catch { throw new Error('DATABASE_URL is not a valid URL. Copy the connection string from Neon > Connect.'); }
  if (!['postgres:', 'postgresql:'].includes(parsed.protocol)) throw new Error('DATABASE_URL must start with postgres:// or postgresql://.');
  if (!parsed.hostname || parsed.hostname.toLowerCase() === 'base' || (!parsed.hostname.includes('.') && parsed.hostname !== 'localhost'))
    throw new Error(`DATABASE_URL has an invalid database hostname (${parsed.hostname || 'empty'}). Use the real Neon host, usually ending in .neon.tech.`);
  return value;
}
let pool;
const q = (text, params) => pool.query(text, params);

const DAY = 86400000;
const now = () => Date.now();
const rid = () => crypto.randomBytes(8).toString('hex');
const tok = () => crypto.randomBytes(24).toString('hex');
const normTx = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
// Always "+<country code><number>". A 9-digit Senegal number starting with 7 gets +221, so
// "77 111 22 33", "221771112233" and "+221 77 111 22 33" are the same member (stops duplicate free trials).
const normPhone = (p) => {
  let d = String(p || '').replace(/\D/g, '').replace(/^00/, '');
  if (d.length === 9 && d[0] === '7') d = '221' + d;
  return d ? '+' + d : '';
};

// ---------- DATABASE (same tables as before, so existing data keeps working) ----------
async function initDatabase() {
  await q(`
    CREATE TABLE IF NOT EXISTS sp_users (id TEXT PRIMARY KEY, phone TEXT NOT NULL UNIQUE, data JSONB NOT NULL);
    CREATE TABLE IF NOT EXISTS sp_sessions (token TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES sp_users(id) ON DELETE CASCADE);
    CREATE TABLE IF NOT EXISTS sp_admin_sessions (token TEXT PRIMARY KEY, data JSONB NOT NULL);
    CREATE TABLE IF NOT EXISTS sp_predictions (id TEXT PRIMARY KEY, kickoff BIGINT NOT NULL, data JSONB NOT NULL);
    CREATE TABLE IF NOT EXISTS sp_payment_requests (id TEXT PRIMARY KEY, tx_ref TEXT NOT NULL, status TEXT NOT NULL, created BIGINT NOT NULL, data JSONB NOT NULL);
    CREATE INDEX IF NOT EXISTS sp_predictions_kickoff_idx ON sp_predictions(kickoff DESC);
    CREATE INDEX IF NOT EXISTS sp_requests_created_idx ON sp_payment_requests(created DESC);
    ALTER TABLE sp_sessions ADD COLUMN IF NOT EXISTS expires BIGINT;
    CREATE INDEX IF NOT EXISTS sp_sessions_user_idx ON sp_sessions(user_id);
  `);
  try { // one active payment request per transaction ID; skipped if old data already holds duplicates
    await q(`CREATE UNIQUE INDEX IF NOT EXISTS sp_requests_tx_active ON sp_payment_requests ((regexp_replace(lower(tx_ref),'[^a-z0-9]','','g'))) WHERE status <> 'rejected'`);
  } catch (e) { console.warn('Could not create the unique transaction index (old duplicates?):', e.message); }
  await q('DELETE FROM sp_sessions WHERE expires IS NOT NULL AND expires < $1', [now()]);
  await q(`DELETE FROM sp_admin_sessions WHERE COALESCE((data->>'at')::bigint,0) < $1`, [now() - 7 * DAY]);
}
const rows = (r) => r.rows.map((x) => x.data);
const getUserByPhone = async (phone) => (await q(
  `SELECT data FROM sp_users WHERE phone=$1 OR regexp_replace(phone,'[^0-9]','','g')=$2 LIMIT 1`, [phone, phone.replace(/\D/g, '')])).rows[0]?.data || null;
const saveUser = (u, c = pool) => c.query(
  'INSERT INTO sp_users(id,phone,data) VALUES($1,$2,$3::jsonb) ON CONFLICT (id) DO UPDATE SET data=EXCLUDED.data', [u.id, u.phone, JSON.stringify(u)]);
const savePred = (p, c = pool) => c.query(
  'INSERT INTO sp_predictions(id,kickoff,data) VALUES($1,$2,$3::jsonb) ON CONFLICT (id) DO UPDATE SET kickoff=EXCLUDED.kickoff, data=EXCLUDED.data', [p.id, p.kickoff || 0, JSON.stringify(p)]);
const saveReq = (r, c = pool) => c.query(
  'INSERT INTO sp_payment_requests(id,tx_ref,status,created,data) VALUES($1,$2,$3,$4,$5::jsonb) ON CONFLICT (id) DO UPDATE SET status=EXCLUDED.status, data=EXCLUDED.data', [r.id, r.txRef, r.status, r.created || 0, JSON.stringify(r)]);
async function withTx(fn) {
  const c = await pool.connect();
  try { await c.query('BEGIN'); const out = await fn(c); await c.query('COMMIT'); return out; }
  catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; }
  finally { c.release(); }
}

// ---------- PASSWORDS ----------
async function hashPw(pw, salt = crypto.randomBytes(16).toString('hex')) { return salt + ':' + (await scrypt(pw, salt, 32)).toString('hex'); }
async function verifyPw(pw, stored) {
  const [salt, h] = String(stored).split(':');
  const a = await scrypt(pw, salt, 32), b = Buffer.from(h || '', 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest();

// ---------- RATE LIMIT: per real visitor IP (behind Render's proxy), plus a global cap on admin login ----------
const hits = new Map();
function limited(ip, key, max = 10, windowMs = 600000) {
  const k = ip + '|' + key, t = now();
  const arr = (hits.get(k) || []).filter((x) => t - x < windowMs);
  if (arr.length >= max) { hits.set(k, arr); return true; }
  arr.push(t); hits.set(k, arr); return false;
}
setInterval(() => { const t = now(); for (const [k, v] of hits) if (!v.some((x) => t - x < 600000)) hits.delete(k); }, 600000).unref();
const clientIp = (req) => String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();

// ---------- USERS / SESSIONS ----------
function userStatus(u) { const t = now(); if (u.premiumUntil && u.premiumUntil > t) return 'premium'; if (u.trialEnds > t) return 'trial'; return 'expired'; }
const publicUser = (u) => ({ id: u.id, name: u.name, phone: u.phone, status: userStatus(u), trialEnds: u.trialEnds, premiumUntil: u.premiumUntil || null });
function cookie(req, name) { const m = (req.headers.cookie || '').match(new RegExp('(?:^|; )' + name + '=([^;]+)')); return m ? m[1] : null; }
async function userFrom(req) {
  const t = cookie(req, 'sp'); if (!t) return null;
  return (await q('SELECT u.data FROM sp_sessions s JOIN sp_users u ON u.id=s.user_id WHERE s.token=$1 AND (s.expires IS NULL OR s.expires > $2)', [t, now()])).rows[0]?.data || null;
}
async function isAdmin(req) {
  const t = cookie(req, 'spa'); if (!t) return false;
  const r = await q('SELECT data FROM sp_admin_sessions WHERE token=$1', [t]);
  return !!r.rows[0] && now() - (r.rows[0].data.at || 0) < 7 * DAY;
}
const isHttps = (req) => IS_PRODUCTION || (req.headers['x-forwarded-proto'] || '') === 'https';
const setCookie = (req, name, val, maxAgeSec) => `${name}=${val}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAgeSec}${isHttps(req) ? '; Secure' : ''}`;

// No Content-Security-Policy on purpose: the advertising script needs to load third-party content.
const SEC_HEADERS = { 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'SAMEORIGIN', 'Referrer-Policy': 'strict-origin-when-cross-origin' };
function send(req, res, code, obj, headers = {}) {
  let out = Buffer.from(JSON.stringify(obj));
  const h = Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, SEC_HEADERS, headers);
  if (out.length > 1024 && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) { out = zlib.gzipSync(out); h['Content-Encoding'] = 'gzip'; h['Vary'] = 'Accept-Encoding'; }
  res.writeHead(code, h); res.end(out);
}
function body(req) {
  return new Promise((resolve) => {
    let d = '';
    req.on('data', (c) => { d += c; if (d.length > 1e5) { req.destroy(); resolve({}); } });
    req.on('end', () => { try { resolve(d ? JSON.parse(d) : {}); } catch { resolve({}); } });
  });
}

// ---------- FOOTBALL DATA ----------
// Main source: football-data.org FREE plan (12 competitions, 10 requests/minute, scores can be a few minutes late, no odds).
// Optional: SportAPI (RapidAPI) free plan, used ONLY for bookmaker odds on a match you open, under a small request budget.
// Everything is cached and shared between visitors, and the last good answer is served if the provider is down.
const FOOTBALL_DATA_KEY = process.env.FOOTBALL_DATA_KEY || '';
const FOOTBALL_DATA_BASE = process.env.FOOTBALL_DATA_BASE || 'https://api.football-data.org/v4';
const SPORTAPI_KEY = process.env.SPORTAPI_KEY || '';
const SPORTAPI_HOST = process.env.SPORTAPI_HOST || 'sportapi7.p.rapidapi.com';
const SPORTAPI_BASE = process.env.SPORTAPI_BASE || `https://${SPORTAPI_HOST}`;
const SPORTAPI_MIN_LEFT = 3; // stop calling SportAPI when this few requests remain, so the free plan is never exceeded

const fcache = new Map(), finflight = new Map();
const fstate = { remaining: null, limit: 10, lastError: null, lastOkAt: null };
const sstate = { remaining: null, limit: null, lastError: null, lastOkAt: null, calls: 0 };
const fixtureIndex = new Map(); // id -> slim fixture, so analysis does not need an extra request
const fdHits = [];
const FD_PER_MINUTE = parseInt(process.env.FOOTBALL_DATA_PER_MINUTE, 10) || 9; // free plan allows 10; keep one spare

// football-data.org free plan = 10 requests per minute. We keep under 9 and wait a few seconds if needed.
async function fdSlot() {
  for (;;) {
    const t = now();
    while (fdHits.length && t - fdHits[0] > 60000) fdHits.shift();
    if (fdHits.length < FD_PER_MINUTE) { fdHits.push(t); return; }
    const wait = 60000 - (t - fdHits[0]) + 50;
    if (wait > 8000) { const e = new Error(`Football data is busy (the free plan allows 10 requests a minute). Try again in ${Math.ceil(wait / 1000)} seconds.`); e.statusCode = 429; throw e; }
    await new Promise((r) => setTimeout(r, wait));
  }
}

async function cachedFetch(url, headers, ttl, kind) {
  const c = fcache.get(url);
  if (c && now() - c.at < ttl) return c.data;
  if (finflight.has(url)) return finflight.get(url);
  const st = kind === 'fd' ? fstate : sstate, name = kind === 'fd' ? 'football-data.org' : 'SportAPI';
  const p = (async () => {
    const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 12000);
    try {
      if (kind === 'fd') await fdSlot();
      const resp = await fetch(url, { headers, signal: ctl.signal });
      if (kind === 'fd') { const rem = resp.headers.get('x-requests-available-minute'); if (rem !== null) st.remaining = Number(rem); }
      else { const rem = resp.headers.get('x-ratelimit-requests-remaining'), lim = resp.headers.get('x-ratelimit-requests-limit'); if (rem !== null) st.remaining = Number(rem); if (lim !== null) st.limit = Number(lim); }
      let data = {}; try { data = await resp.json(); } catch { /* non-JSON error page */ }
      if (!resp.ok) {
        let msg = (data && (data.message || data.error)) || `HTTP ${resp.status}`;
        if (resp.status === 403) msg = kind === 'fd' ? 'This competition is not included in the free football-data.org plan.' : `SportAPI refused the request (${msg}). Check the key and that you subscribed to the free plan.`;
        if (resp.status === 429) msg = `${name} rate limit reached. Try again in a minute.`;
        const e = new Error(msg); e.statusCode = resp.status === 429 ? 429 : resp.status === 403 || resp.status === 404 ? resp.status : 502; throw e;
      }
      fcache.set(url, { at: now(), data }); st.lastOkAt = now(); st.lastError = null;
      if (fcache.size > 500) fcache.delete(fcache.keys().next().value);
      return data;
    } catch (e) {
      st.lastError = e.name === 'AbortError' ? `${name} timeout` : e.message;
      const stale = fcache.get(url);
      if (stale && now() - stale.at < 6 * 3600000 && e.statusCode !== 403 && e.statusCode !== 404) return Object.assign({}, stale.data, { stale: true });
      if (e.name === 'AbortError') { const t = new Error('The football data provider did not answer in time.'); t.statusCode = 504; throw t; }
      throw e;
    } finally { clearTimeout(to); finflight.delete(url); }
  })();
  finflight.set(url, p);
  return p;
}
async function footballApi(endpoint, params = {}, ttl = 60000) {
  if (!FOOTBALL_DATA_KEY) { const e = new Error('FOOTBALL_DATA_KEY is not configured on Render.'); e.statusCode = 503; throw e; }
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && String(v).trim() !== '') qs.set(k, String(v));
  return cachedFetch(`${FOOTBALL_DATA_BASE}/${endpoint}${qs.toString() ? '?' + qs : ''}`, { 'X-Auth-Token': FOOTBALL_DATA_KEY }, ttl, 'fd');
}
async function sportApi(path, ttl) {
  if (!SPORTAPI_KEY) return null;
  if (sstate.remaining !== null && sstate.remaining <= SPORTAPI_MIN_LEFT) { const e = new Error('SportAPI free quota is almost used up, odds are paused.'); e.statusCode = 429; throw e; }
  const url = `${SPORTAPI_BASE}${path}`;
  if (!fcache.has(url)) sstate.calls++;
  return cachedFetch(url, { 'x-rapidapi-key': SPORTAPI_KEY, 'x-rapidapi-host': SPORTAPI_HOST }, ttl, 'sa');
}

const FD_STATUS = { SCHEDULED: 'NS', TIMED: 'NS', IN_PLAY: 'LIVE', LIVE: 'LIVE', PAUSED: 'HT', FINISHED: 'FT', POSTPONED: 'PST', SUSPENDED: 'SUSP', CANCELLED: 'CANC', AWARDED: 'AWD' };
function shortStatus(m) {
  const s = FD_STATUS[m.status] || 'NS';
  if (s !== 'FT') return s;
  const d = m.score && m.score.duration;
  return d === 'EXTRA_TIME' ? 'AET' : d === 'PENALTY_SHOOTOUT' ? 'PEN' : 'FT';
}
const ninety = (m) => { const s = m.score || {}; return s.regularTime && s.regularTime.home != null ? s.regularTime : (s.fullTime || {}); }; // 90-minute score (extra time never counts)
const seasonYear = (m) => (m.season && m.season.startDate ? Number(String(m.season.startDate).slice(0, 4)) : null);
const roundLabel = (m) => (m.matchday ? 'Matchday ' + m.matchday : m.stage && m.stage !== 'REGULAR_SEASON' ? String(m.stage).replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase()) : null);
const teamName = (t) => (t && (t.shortName || t.name)) || 'TBD';

const slimFixture = (m) => {
  const ft = (m.score && m.score.fullTime) || {};
  const s = {
    id: m.id, kickoff: Date.parse(m.utcDate), status: shortStatus(m), elapsed: m.minute != null ? m.minute : null, round: roundLabel(m),
    league: { id: m.competition.id, name: m.competition.name, country: (m.area && m.area.name) || (m.competition.area && m.competition.area.name) || '', logo: m.competition.emblem || null, season: seasonYear(m) },
    home: { id: m.homeTeam.id, name: teamName(m.homeTeam), logo: m.homeTeam.crest || null },
    away: { id: m.awayTeam.id, name: teamName(m.awayTeam), logo: m.awayTeam.crest || null },
    goals: { home: ft.home != null ? ft.home : null, away: ft.away != null ? ft.away : null },
  };
  fixtureIndex.set(String(s.id), s);
  if (fixtureIndex.size > 3000) fixtureIndex.delete(fixtureIndex.keys().next().value);
  return s;
};
const dakarDay = (ms = now()) => new Date(ms).toLocaleDateString('en-CA', { timeZone: TZ });
const addDays = (ymd, n) => new Date(Date.parse(ymd + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);

async function fixturesForDay(date) {
  // One request covers the day before, the day and the day after, so the Dakar day is always complete whatever the time zone.
  const d = await footballApi('matches', { dateFrom: addDays(date, -1), dateTo: addDays(date, 1) }, date === dakarDay() ? 180000 : 1800000);
  return { stale: !!d.stale, fixtures: (d.matches || []).filter((m) => dakarDay(Date.parse(m.utcDate)) === date).map(slimFixture) };
}

// Standings zones are only marked where the rule is certain. Wording matches the front-end colour rules.
function zoneText(compId, rank, n) {
  const c = Number(compId);
  if ([2021, 2014, 2019, 2002].includes(c) && rank <= 4) return 'Promotion - Champions League';
  if (c === 2001) return rank <= 8 ? 'Promotion - Round of 16' : rank <= 24 ? 'Qualification: Play-offs' : '';
  if ([2021, 2014, 2019].includes(c) && rank > n - 3) return 'Relegation';
  if (c === 2002 && rank === 16) return 'Relegation Play-off';
  if (c === 2002 && rank > n - 2) return 'Relegation';
  if (c === 2015 && rank === 16) return 'Relegation Play-off';
  if (c === 2015 && rank > n - 2) return 'Relegation';
  return '';
}
function mapStandings(d) {
  const comp = d.competition || {};
  const groups = (d.standings || []).filter((g) => !g.type || g.type === 'TOTAL').map((g) => (g.table || []).map((t, _i, arr) => ({
    rank: t.position, team: teamName(t.team), logo: t.team && t.team.crest, played: t.playedGames, win: t.won, draw: t.draw, lose: t.lost,
    gf: t.goalsFor, ga: t.goalsAgainst, gd: t.goalDifference, points: t.points, form: t.form ? String(t.form).replace(/[^WDL]/g, '') : '',
    group: g.group ? String(g.group).replace(/_/g, ' ').toLowerCase().replace(/(^|\s)\S/g, (x) => x.toUpperCase()) : null, description: zoneText(comp.id, t.position, arr.length),
  })));
  return { stale: !!d.stale, league: { id: comp.id, name: comp.name, logo: comp.emblem, country: (d.area && d.area.name) || '' }, season: d.season && d.season.startDate ? String(d.season.startDate).slice(0, 4) : '', groups };
}

// ---------- MARKETS: tips linked to a real fixture settle themselves from the real final score ----------
const MARKETS = {
  home:   { label: (h) => `${h} to win`,           test: (h, a) => h > a },
  draw:   { label: () => 'Draw',                   test: (h, a) => h === a },
  away:   { label: (_h, a) => `${a} to win`,       test: (h, a) => a > h },
  dc1x:   { label: (h) => `${h} or draw (1X)`,     test: (h, a) => h >= a },
  dcx2:   { label: (_h, a) => `${a} or draw (X2)`, test: (h, a) => a >= h },
  dc12:   { label: () => 'Either team wins (12)',  test: (h, a) => h !== a },
  over15: { label: () => 'Over 1.5 goals',         test: (h, a) => h + a >= 2 },
  over25: { label: () => 'Over 2.5 goals',         test: (h, a) => h + a >= 3 },
  over35: { label: () => 'Over 3.5 goals',         test: (h, a) => h + a >= 4 },
  under25: { label: () => 'Under 2.5 goals',       test: (h, a) => h + a <= 2 },
  under35: { label: () => 'Under 3.5 goals',       test: (h, a) => h + a <= 3 },
  btts:   { label: () => 'Both teams to score',    test: (h, a) => h > 0 && a > 0 },
  nobtts: { label: () => 'Both teams NOT to score', test: (h, a) => h === 0 || a === 0 },
};
const VOID_STATUS = new Set(['CANC', 'AWD', 'PST']);
const DONE_STATUS = new Set(['FT', 'AET', 'PEN']);
let settling = false;
async function autoSettle() {
  if (settling || !FOOTBALL_DATA_KEY) return { checked: 0, settled: 0 };
  settling = true;
  try {
    // only tips created from a football-data.org fixture can be settled automatically
    const pend = rows(await q(
      `SELECT data FROM sp_predictions WHERE data->>'result'='pending' AND data->>'provider'='fd' AND data->>'fixtureId' IS NOT NULL AND data->>'market' IS NOT NULL AND data->>'market' <> 'custom' AND kickoff < $1`,
      [now() - 100 * 60000]));
    let settled = 0;
    for (let i = 0; i < pend.length; i += 20) {
      const chunk = pend.slice(i, i + 20);
      const data = await footballApi('matches', { ids: chunk.map((p) => p.fixtureId).join(',') }, 0);
      const byId = new Map((data.matches || []).map((m) => [String(m.id), m]));
      for (const p of chunk) {
        const m = byId.get(String(p.fixtureId)); if (!m) continue;
        const st = shortStatus(m);
        // a postponed match may still be replayed, so it is only voided after two days
        if (VOID_STATUS.has(st) && (st !== 'PST' || p.kickoff < now() - 2 * DAY)) { p.result = 'void'; p.autoSettled = true; await savePred(p); settled++; continue; }
        if (!DONE_STATUS.has(st)) continue;
        const ft = ninety(m); if (ft.home == null || ft.away == null) continue;
        const mk = MARKETS[p.market]; if (!mk) continue;
        p.result = mk.test(ft.home, ft.away) ? 'win' : 'loss'; p.finalScore = `${ft.home}-${ft.away}`; p.autoSettled = true;
        await savePred(p); settled++;
      }
    }
    return { checked: pend.length, settled };
  } catch (e) { console.error('autoSettle:', e.message); return { checked: 0, settled: 0, error: e.message }; }
  finally { settling = false; }
}

// ---------- MATCH ANALYSIS: only real data; nothing is estimated or invented ----------
const finished = (m) => DONE_STATUS.has(shortStatus(m)) && ninety(m).home != null;
function compactResult(m, teamId) {
  const g = ninety(m), hg = g.home, ag = g.away, isHome = Number(m.homeTeam.id) === Number(teamId);
  const mine = isHome ? hg : ag, theirs = isHome ? ag : hg;
  return { id: m.id, date: Date.parse(m.utcDate), league: m.competition && m.competition.name, home: teamName(m.homeTeam), away: teamName(m.awayTeam), homeGoals: hg, awayGoals: ag,
    result: mine > theirs ? 'W' : mine < theirs ? 'L' : 'D', venue: isHome ? 'H' : 'A' };
}
function teamBlock(res, teamId, name, logo, before) {
  const list = res.status === 'fulfilled' ? (res.value.matches || []).filter((m) => finished(m) && Date.parse(m.utcDate) < before).sort((a, b) => Date.parse(b.utcDate) - Date.parse(a.utcDate)).slice(0, 5) : [];
  const recent = list.map((x) => compactResult(x, teamId));
  const n = recent.length;
  const sum = (fn) => recent.reduce((a, r) => a + fn(r), 0);
  const gf = (r) => (r.venue === 'H' ? r.homeGoals : r.awayGoals), ga = (r) => (r.venue === 'H' ? r.awayGoals : r.homeGoals);
  return {
    id: teamId, name, logo, recent,
    goals: n ? { scored: Math.round(sum(gf) / n * 100) / 100, conceded: Math.round(sum(ga) / n * 100) / 100 } : { scored: null, conceded: null },
    trends: n ? { played: n, wins: recent.filter((r) => r.result === 'W').length, draws: recent.filter((r) => r.result === 'D').length, losses: recent.filter((r) => r.result === 'L').length,
      over25: recent.filter((r) => r.homeGoals + r.awayGoals >= 3).length, btts: recent.filter((r) => r.homeGoals > 0 && r.awayGoals > 0).length, cleanSheets: recent.filter((r) => ga(r) === 0).length } : null,
  };
}

// ----- optional odds from SportAPI (free plan). Event ids differ between providers, so the match is found by team names + kick-off time. -----
const normTeam = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, ' and ')
  .replace(/\b(fc|afc|cf|sc|ac|as|ssc|us|ud|rc|cd|sd|fk|sk|calcio|club|de|the)\b/g, ' ').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
function sameTeam(a, b) {
  const x = normTeam(a), y = normTeam(b); if (!x || !y) return false;
  if (x === y || x.includes(y) || y.includes(x)) return true;
  const tx = new Set(x.split(' ')), ty = new Set(y.split(' ')); const inter = [...tx].filter((t) => ty.has(t)).length;
  return inter / Math.min(tx.size, ty.size) >= 0.6;
}
const fracToDec = (c) => {
  if (c && c.decimalValue != null && Number(c.decimalValue) > 1) return Math.round(Number(c.decimalValue) * 100) / 100;
  const m = /^(\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)$/.exec(String(c && c.fractionalValue || '')); if (!m || !Number(m[2])) return null;
  return Math.round((1 + Number(m[1]) / Number(m[2])) * 100) / 100;
};
function parseSportApiOdds(d) {
  const markets = (d && d.markets) || [];
  const out = { bookmaker: 'SportAPI', home: null, draw: null, away: null, over25: null, under25: null, bttsYes: null, bttsNo: null };
  const pick = (mk, names) => { const c = (mk.choices || []).find((x) => names.includes(String(x.name).trim().toLowerCase())); return c ? fracToDec(c) : null; };
  for (const mk of markets) {
    const nm = String(mk.marketName || '').toLowerCase(), grp = String(mk.choiceGroup || '');
    if (nm === 'full time' || nm === '1x2') { out.home = pick(mk, ['1', 'home']); out.draw = pick(mk, ['x', 'draw']); out.away = pick(mk, ['2', 'away']); }
    else if (/match goals|total goals|over\/under/.test(nm) && grp === '2.5') { out.over25 = pick(mk, ['over']); out.under25 = pick(mk, ['under']); }
    else if (/both teams to score/.test(nm)) { out.bttsYes = pick(mk, ['yes']); out.bttsNo = pick(mk, ['no']); }
  }
  if (out.home && out.draw && out.away) {
    const s = 1 / out.home + 1 / out.draw + 1 / out.away; // market-implied probabilities, bookmaker margin removed
    out.implied = { home: Math.round(100 / out.home / s), draw: Math.round(100 / out.draw / s), away: Math.round(100 / out.away / s) };
  }
  return Object.values(out).some((v) => typeof v === 'number') ? out : null;
}
async function sportApiOdds(fx) {
  if (!SPORTAPI_KEY) return null;
  if (!['NS'].includes(fx.status)) return null; // odds only matter before kick-off; this also saves the free quota
  const day = dakarDay(fx.kickoff);
  const list = await sportApi(`/api/v1/sport/football/scheduled-events/${day}`, 3 * 3600000);
  const ev = ((list && list.events) || []).find((e) => e.homeTeam && e.awayTeam && sameTeam(e.homeTeam.name, fx.home.name) && sameTeam(e.awayTeam.name, fx.away.name)
    && Math.abs((e.startTimestamp || 0) * 1000 - fx.kickoff) < 4 * 3600000);
  if (!ev) { const e = new Error('SportAPI has no matching event for this fixture.'); throw e; }
  return parseSportApiOdds(await sportApi(`/api/v1/event/${ev.id}/odds/1/all`, 3 * 3600000));
}

async function analysis(fixtureId) {
  let fx = fixtureIndex.get(String(fixtureId));
  if (!fx) {
    const d = await footballApi(`matches/${fixtureId}`, {}, 10 * 60000);
    const m = d && (d.id ? d : d.match);
    if (!m || !m.homeTeam) { const e = new Error('This fixture is not available for analysis.'); e.statusCode = 404; throw e; }
    fx = slimFixture(m);
  }
  const hid = Number(fx.home.id), aid = Number(fx.away.id);
  const form = (tid) => footballApi(`teams/${tid}/matches`, { status: 'FINISHED', season: fx.league.season || '' }, 20 * 60000);
  const [hr, ar, hh, od] = await Promise.allSettled([
    form(hid), form(aid),
    footballApi(`matches/${fixtureId}/head2head`, { limit: 10 }, 6 * 3600000),
    sportApiOdds(fx),
  ]);
  const notes = [];
  const why = (label, r) => { if (r.status === 'rejected') notes.push(`${label}: ${r.reason && r.reason.message}`); };
  why('Recent form (home)', hr); why('Recent form (away)', ar); why('Head-to-head', hh); why('Odds', od);
  return {
    fixture: fx, home: teamBlock(hr, hid, fx.home.name, fx.home.logo, fx.kickoff), away: teamBlock(ar, aid, fx.away.name, fx.away.logo, fx.kickoff),
    h2h: hh.status === 'fulfilled' ? (hh.value.matches || []).filter(finished).sort((a, b) => Date.parse(b.utcDate) - Date.parse(a.utcDate)).slice(0, 5).map((x) => compactResult(x, hid)) : [],
    odds: od.status === 'fulfilled' ? od.value : null, notes, source: 'football-data.org' + (SPORTAPI_KEY ? ' + SportAPI' : ''), updatedAt: now(),
  };
}

// ---------- TIPS ----------
async function visiblePredictions(user) {
  const st = user ? userStatus(user) : 'none';
  const canSee = st === 'premium' || st === 'trial';
  return rows(await q('SELECT data FROM sp_predictions ORDER BY kickoff DESC LIMIT 300')).map((p) => {
    const locked = p.tier === 'premium' && !canSee;
    const base = { id: p.id, sport: p.sport, league: p.league, match: p.match, kickoff: p.kickoff, tier: p.tier, result: p.result || 'pending', locked, fixtureId: p.provider === 'fd' ? (p.fixtureId || null) : null, finalScore: p.finalScore || null, auto: !!p.autoSettled };
    if (locked && base.result === 'pending') return base; // pick hidden until the match is settled
    return Object.assign(base, { pick: p.pick, odds: p.odds, confidence: p.confidence, note: p.note });
  });
}
async function stats() {
  const r = await q(`SELECT data->>'result' AS r, count(*)::int AS n FROM sp_predictions GROUP BY 1`);
  const c = Object.fromEntries(r.rows.map((x) => [x.r || 'pending', x.n]));
  const wins = c.win || 0, losses = c.loss || 0, settled = wins + losses;
  const recent = (await q(`SELECT data->>'result' AS r FROM sp_predictions WHERE data->>'result' IN ('win','loss') ORDER BY kickoff DESC LIMIT 10`)).rows.map((x) => x.r);
  return { total: Object.values(c).reduce((a, b) => a + b, 0), settled, wins, losses, voids: c.void || 0, pending: c.pending || 0, rate: settled ? Math.round((wins / settled) * 1000) / 10 : null, recent };
}

// ---------- STATIC FILES ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };
const publicDir = path.resolve(__dirname, 'public');
const staticCache = new Map();
function serveStatic(req, res, pathname) {
  const f = pathname === '/' ? '/index.html' : pathname;
  let file;
  try { file = path.resolve(publicDir, '.' + path.normalize(decodeURIComponent(f))); } catch { res.writeHead(400); return res.end('Bad request'); }
  let st;
  try { st = fs.statSync(file); } catch { st = null; }
  if (!file.startsWith(publicDir + path.sep) || !st || st.isDirectory()) { res.writeHead(404, SEC_HEADERS); return res.end('Not found'); }
  let e = staticCache.get(file);
  if (!e || e.mtime !== st.mtimeMs) {
    const buf = fs.readFileSync(file);
    e = { mtime: st.mtimeMs, buf, gz: /\.(html|js|css|svg|webmanifest)$/.test(file) ? zlib.gzipSync(buf) : null, etag: '"' + crypto.createHash('md5').update(buf).digest('hex') + '"' };
    staticCache.set(file, e);
  }
  const h = Object.assign({ 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', ETag: e.etag, 'Cache-Control': 'no-cache' }, SEC_HEADERS);
  if (req.headers['if-none-match'] === e.etag) { res.writeHead(304, h); return res.end(); }
  if (e.gz && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) { h['Content-Encoding'] = 'gzip'; h['Vary'] = 'Accept-Encoding'; res.writeHead(200, h); return res.end(e.gz); }
  res.writeHead(200, h); res.end(e.buf);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const ip = clientIp(req);
  const S = (code, obj, headers) => send(req, res, code, obj, headers);
  try {
    if (url.pathname === '/health' || url.pathname === '/healthz') {
      try { await q('SELECT 1'); return S(200, { ok: true, service: 'matchpulse', database: 'connected' }); }
      catch { return S(503, { ok: false, database: 'unreachable' }); }
    }
    if (url.pathname.startsWith('/api/')) {
      const r = url.pathname.slice(5).replace(/\/$/, '');
      const POST = req.method === 'POST';
      const b = POST ? await body(req) : {};

      if (r === 'config') return S(200, { plans: PLANS, payNumbers: PAY_NUMBERS, whatsapp: WHATSAPP, whatsappDisplay: WHATSAPP_DISPLAY, trialDays: TRIAL_DAYS, currency: CURRENCY, footballEnabled: !!FOOTBALL_DATA_KEY, oddsEnabled: !!SPORTAPI_KEY, markets: Object.keys(MARKETS), topLeagues: TOP_LEAGUES });

      // ----- football data (public; the key never leaves the server) -----
      if (r.startsWith('football/')) {
        if (limited(ip, 'football', 120, 60000)) return S(429, { error: 'Too many requests. Please wait a moment.' });
        const cc = { 'Cache-Control': 'public, max-age=20' };
        try {
          if (r === 'football/fixtures') {
            const date = url.searchParams.get('date') || dakarDay();
            if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return S(400, { error: 'Date must use YYYY-MM-DD.' });
            const d = await fixturesForDay(date);
            return S(200, { date, stale: d.stale, fixtures: d.fixtures }, cc);
          }
          if (r === 'football/live') {
            const d = await footballApi('matches', { status: 'IN_PLAY,PAUSED' }, 60000);
            return S(200, { stale: !!d.stale, fixtures: (d.matches || []).map(slimFixture) }, cc);
          }
          if (r === 'football/leagues') {
            const search = String(url.searchParams.get('search') || '').trim().slice(0, 60).toLowerCase();
            if (search.length < 3) return S(400, { error: 'Type at least 3 letters.' });
            return S(200, { leagues: TOP_LEAGUES.filter((l) => (l.name + ' ' + l.country).toLowerCase().includes(search)) }, cc);
          }
          if (r === 'football/standings') {
            const league = url.searchParams.get('league'), season = url.searchParams.get('season');
            if (!/^\d+$/.test(league || '')) return S(400, { error: 'A numeric league ID is required.' });
            if (season && !/^\d{4}$/.test(season)) return S(400, { error: 'Season must be a four-digit year.' });
            const d = await footballApi(`competitions/${league}/standings`, { season }, 3600000);
            return S(200, mapStandings(d), cc);
          }
          if (r === 'football/analysis') {
            const fid = url.searchParams.get('fixture');
            if (!/^\d+$/.test(fid || '')) return S(400, { error: 'A valid fixture ID is required.' });
            if (limited(ip, 'analysis', 15, 60000)) return S(429, { error: 'Too many analysis requests. Please wait a moment.' });
            return S(200, await analysis(fid), cc);
          }
          return S(404, { error: 'Football endpoint not found.' });
        } catch (err) {
          console.error('Football data request failed:', err.message);
          return S(err.statusCode || 502, { error: err.message || 'Football data is temporarily unavailable.' });
        }
      }

      const user = await userFrom(req);

      if (r === 'stats') return S(200, await stats());

      if (r === 'signup' && POST) {
        if (limited(ip, 'signup', 8)) return S(429, { error: 'Too many attempts. Try later.' });
        const name = String(b.name || '').trim().slice(0, 60), phone = normPhone(b.phone), pw = String(b.password || '');
        if (!name || phone.length < 9 || pw.length < 6) return S(400, { error: 'Name, valid phone and a password of 6+ characters are required.' });
        if (await getUserByPhone(phone)) return S(409, { error: 'This phone number already has an account.' });
        const u = { id: rid(), name, phone, pass: await hashPw(pw), created: now(), trialEnds: now() + TRIAL_DAYS * DAY, premiumUntil: 0 };
        const t = tok();
        try { await withTx(async (c) => { await saveUser(u, c); await c.query('INSERT INTO sp_sessions(token,user_id,expires) VALUES($1,$2,$3)', [t, u.id, now() + 30 * DAY]); }); }
        catch (e) { if (e.code === '23505') return S(409, { error: 'This phone number already has an account.' }); throw e; }
        return S(200, { user: publicUser(u) }, { 'Set-Cookie': setCookie(req, 'sp', t, 30 * 86400) });
      }
      if (r === 'login' && POST) {
        if (limited(ip, 'login', 10)) return S(429, { error: 'Too many attempts. Try later.' });
        const u = await getUserByPhone(normPhone(b.phone));
        if (!u || !(await verifyPw(String(b.password || ''), u.pass))) return S(401, { error: 'Wrong phone or password.' });
        const t = tok();
        await q('INSERT INTO sp_sessions(token,user_id,expires) VALUES($1,$2,$3)', [t, u.id, now() + 30 * DAY]);
        return S(200, { user: publicUser(u) }, { 'Set-Cookie': setCookie(req, 'sp', t, 30 * 86400) });
      }
      if (r === 'logout') {
        const t = cookie(req, 'sp'); if (t) await q('DELETE FROM sp_sessions WHERE token=$1', [t]);
        return S(200, { ok: true }, { 'Set-Cookie': setCookie(req, 'sp', '', 0) });
      }
      if (r === 'me') return S(200, { user: user ? publicUser(user) : null, admin: await isAdmin(req) });
      if (r === 'predictions') return S(200, { predictions: await visiblePredictions(user) });
      if (r === 'my-requests') {
        if (!user) return S(401, { error: 'Sign in first.' });
        return S(200, { requests: rows(await q(`SELECT data FROM sp_payment_requests WHERE data->>'userId'=$1 ORDER BY created DESC LIMIT 20`, [user.id])) });
      }

      // ----- payments: member submits, you confirm on WhatsApp, then approve in Admin -----
      if (r === 'upgrade' && POST) {
        if (!user) return S(401, { error: 'Sign in first.' });
        if (limited(ip, 'upgrade', 10)) return S(429, { error: 'Too many requests.' });
        const plan = PLANS[b.plan];
        const method = ['wave', 'orange'].includes(b.method) ? b.method : null;
        const txRef = String(b.txRef || '').trim().slice(0, 40);
        if (!plan || !method || normTx(txRef).length < 4) return S(400, { error: 'Choose a plan, a method and enter the transaction ID from your payment SMS.' });
        const row = { id: rid(), userId: user.id, name: user.name, phone: user.phone, plan: b.plan, amount: plan.price, method, txRef, payerPhone: normPhone(b.payerPhone), status: 'pending', created: now() };
        try { await saveReq(row); } catch (e) { if (e.code === '23505') return S(409, { error: 'This transaction ID was already submitted.' }); throw e; }
        return S(200, { request: row });
      }

      // ----- admin -----
      if (r === 'admin/login' && POST) {
        if (!ADMIN_PASSWORD) return S(503, { error: 'Admin access is not configured. Set ADMIN_PASSWORD in the Render environment variables.' });
        if (limited(ip, 'admin', 6) || limited('all', 'admin', 30)) return S(429, { error: 'Too many attempts. Try later.' });
        if (!crypto.timingSafeEqual(sha(b.password || ''), sha(ADMIN_PASSWORD))) return S(401, { error: 'Wrong admin password.' });
        const t = tok();
        await q('INSERT INTO sp_admin_sessions(token,data) VALUES($1,$2::jsonb)', [t, JSON.stringify({ at: now() })]);
        return S(200, { ok: true }, { 'Set-Cookie': setCookie(req, 'spa', t, 7 * 86400) });
      }
      if (r === 'admin/logout') {
        const t = cookie(req, 'spa'); if (t) await q('DELETE FROM sp_admin_sessions WHERE token=$1', [t]);
        return S(200, { ok: true }, { 'Set-Cookie': setCookie(req, 'spa', '', 0) });
      }
      if (r.startsWith('admin/')) {
        if (!(await isAdmin(req))) return S(403, { error: 'Admin only.' });
        if (r === 'admin/requests') return S(200, { requests: rows(await q('SELECT data FROM sp_payment_requests ORDER BY created DESC LIMIT 200')) });
        if (r === 'admin/users') return S(200, { users: rows(await q(`SELECT data FROM sp_users ORDER BY COALESCE((data->>'created')::bigint,0) DESC LIMIT 500`)).map(publicUser) });
        if (r === 'admin/football-status') return S(200, { configured: !!FOOTBALL_DATA_KEY, remaining: fstate.remaining, limit: fstate.limit, lastError: fstate.lastError, lastOkAt: fstate.lastOkAt, plan: 'free, per minute', sportapi: { configured: !!SPORTAPI_KEY, remaining: sstate.remaining, limit: sstate.limit, calls: sstate.calls, lastError: sstate.lastError } });
        if (r === 'admin/check-results' && POST) return S(200, await autoSettle());

        if (r === 'admin/approve' && POST) {
          const result = await withTx(async (c) => {
            const rr = await c.query('SELECT data FROM sp_payment_requests WHERE id=$1 FOR UPDATE', [b.id]);
            const reqRow = rr.rows[0]?.data;
            if (!reqRow || reqRow.status !== 'pending') return 'handled';
            const u = (await c.query('SELECT data FROM sp_users WHERE id=$1 FOR UPDATE', [reqRow.userId])).rows[0]?.data;
            if (!u || !PLANS[reqRow.plan]) return 'missing';
            u.premiumUntil = Math.max(now(), u.premiumUntil || 0) + PLANS[reqRow.plan].days * DAY;
            reqRow.status = 'approved'; reqRow.handled = now();
            await saveUser(u, c); await saveReq(reqRow, c); return 'ok';
          });
          return result === 'ok' ? S(200, { ok: true }) : S(400, { error: result === 'missing' ? 'The member or payment plan could not be found.' : 'Request not found or already handled.' });
        }
        if (r === 'admin/reject' && POST) {
          const ok = await withTx(async (c) => {
            const reqRow = (await c.query('SELECT data FROM sp_payment_requests WHERE id=$1 FOR UPDATE', [b.id])).rows[0]?.data;
            if (!reqRow || reqRow.status !== 'pending') return false;
            reqRow.status = 'rejected'; reqRow.handled = now(); await saveReq(reqRow, c); return true;
          });
          return ok ? S(200, { ok: true }) : S(400, { error: 'Request not found or already handled.' });
        }
        if (r === 'admin/grant' && POST) {
          const u = await getUserByPhone(normPhone(b.phone));
          const days = Math.min(Math.max(parseInt(b.days, 10) || 0, 1), 3650);
          if (!u) return S(404, { error: 'No member with that phone.' });
          u.premiumUntil = Math.max(now(), u.premiumUntil || 0) + days * DAY; await saveUser(u);
          return S(200, { ok: true });
        }
        if (r === 'admin/prediction' && POST) {
          const mk = MARKETS[b.market] ? b.market : 'custom';
          const fixtureId = /^\d+$/.test(String(b.fixtureId || '')) ? String(b.fixtureId) : null; // football-data.org match id
          const homeName = String(b.homeName || '').slice(0, 60), awayName = String(b.awayName || '').slice(0, 60);
          if (mk !== 'custom' && !fixtureId) return S(400, { error: 'Pick a fixture from the list to use an auto-settled market, or choose "Custom pick".' });
          const p = {
            id: rid(), sport: String(b.sport || 'Football').slice(0, 30), league: String(b.league || '').slice(0, 60), match: String(b.match || '').slice(0, 100),
            pick: mk === 'custom' ? String(b.pick || '').slice(0, 100) : MARKETS[mk].label(homeName || 'Home', awayName || 'Away'),
            market: mk, fixtureId, provider: fixtureId ? 'fd' : null, odds: parseFloat(b.odds) || null, confidence: Math.min(Math.max(parseInt(b.confidence, 10) || 0, 0), 100),
            note: String(b.note || '').slice(0, 300), tier: b.tier === 'free' ? 'free' : 'premium',
            kickoff: Number(b.kickoffMs) || Date.parse(b.kickoff) || now(), result: 'pending', created: now(),
          };
          if (!p.match || !p.pick) return S(400, { error: 'Match and pick are required.' });
          await savePred(p); return S(200, { prediction: p });
        }
        if (r === 'admin/settle' && POST) {
          const p = (await q('SELECT data FROM sp_predictions WHERE id=$1', [b.id])).rows[0]?.data;
          if (!p || !['win', 'loss', 'void', 'pending'].includes(b.result)) return S(400, { error: 'Invalid.' });
          p.result = b.result; p.autoSettled = false; await savePred(p); return S(200, { ok: true });
        }
        if (r === 'admin/delete-prediction' && POST) { await q('DELETE FROM sp_predictions WHERE id=$1', [String(b.id || '')]); return S(200, { ok: true }); }
      }
      return S(404, { error: 'Not found' });
    }
    serveStatic(req, res, url.pathname);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) S(500, { error: 'Server error' });
  }
});

(async () => {
  try {
    if (IS_PRODUCTION && ADMIN_PASSWORD.length < 12) throw new Error('ADMIN_PASSWORD must be at least 12 characters in production. Set a strong password in Render > Environment.');
    pool = new Pool({
      connectionString: validateDatabaseUrl(process.env.DATABASE_URL),
      ssl: process.env.PGSSL === 'disable' ? false : { rejectUnauthorized: false }, // Neon requires TLS
      max: Math.min(Math.max(Number(process.env.PGPOOL_MAX || 5), 1), 10), idleTimeoutMillis: 30000, connectionTimeoutMillis: 15000, keepAlive: true,
    });
    pool.on('error', (err) => console.error('Unexpected PostgreSQL pool error:', err.message));
    await initDatabase();
    server.listen(PORT, () => {
      console.log('MatchPulse running on port ' + PORT + ' with Neon PostgreSQL');
      console.log('football-data.org: ' + (FOOTBALL_DATA_KEY ? 'configured' : 'NOT CONFIGURED (set FOOTBALL_DATA_KEY on Render)') + ' | SportAPI odds: ' + (SPORTAPI_KEY ? 'configured' : 'off'));
      if (process.env.API_FOOTBALL_KEY && !FOOTBALL_DATA_KEY) console.log('NOTE: API_FOOTBALL_KEY is no longer used. Create FOOTBALL_DATA_KEY instead.');
      if (!ADMIN_PASSWORD) console.log('WARNING: ADMIN_PASSWORD is not set; admin login is disabled.');
    });
    if (FOOTBALL_DATA_KEY) { setInterval(autoSettle, 15 * 60000).unref(); setTimeout(autoSettle, 30000).unref(); }
    setInterval(() => q('DELETE FROM sp_sessions WHERE expires IS NOT NULL AND expires < $1', [now()]).catch(() => {}), 6 * 3600000).unref();
  } catch (err) {
    console.error('Could not start:', err.message || err);
    if (err.code === 'ENOTFOUND') console.error('Check DATABASE_URL: its hostname must be the real Neon host, not a placeholder.');
    process.exit(1);
  }
})();
const shutdown = () => server.close(() => (pool ? pool.end() : Promise.resolve()).finally(() => process.exit(0)));
process.on('SIGTERM', shutdown); process.on('SIGINT', shutdown);
