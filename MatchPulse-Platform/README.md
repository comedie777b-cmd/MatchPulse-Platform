# MatchPulse

Football fixtures, live scores, match analysis, predictions and membership management.

## Stack and runtime

- Node.js 20+
- Native Node HTTP server
- PostgreSQL (Neon supported) via `pg`
- Multi-provider football data: SportAPI (primary), API-Football and football-data.org (automatic fallback for fixtures, live scores, leagues and standings)
- Static browser application served from `public/index.html`

## Authentication architecture

### Member registration

1. The browser sends `POST /api/signup` with name, phone and password.
2. The server normalizes the phone number and validates required fields.
3. Passwords are stored as `salt:scrypt-hash`, using a random 16-byte salt and scrypt (32-byte derived key). Plain-text passwords are not stored.
4. A cryptographically random 24-byte session token is issued in the `sp` cookie.
5. Only a SHA-256 digest of the token is stored in `sp_sessions`, alongside the member ID and server-side expiry.

### Member login and authenticated requests

- `POST /api/login` verifies the supplied password using scrypt and a timing-safe comparison.
- On success, the server issues a fresh `sp` cookie.
- The browser sends that cookie automatically on same-origin requests.
- The server hashes the presented token, checks its session record and expiry, then resolves the member.
- `GET /api/me` returns the public member profile and admin status. It never returns the password hash or session token.
- `POST /api/logout` deletes the server-side session and expires the cookie.

### Administrator authentication

- `POST /api/admin/login` checks the configured `ADMIN_PASSWORD` using a timing-safe comparison.
- Successful login issues a separate `spa` cookie with its own server-side expiry.
- Admin routes check that session before allowing payment approval/rejection, member listing, prediction publishing or settlement.
- `POST /api/admin/logout` revokes the admin session and clears its cookie.

### Cookie and request protections

- Cookies are `HttpOnly`, `SameSite=Lax`, scoped to `Path=/`, and marked `Secure` in production.
- Member sessions expire server-side after 30 days; admin sessions expire after 7 days.
- Existing raw-token session rows are migrated to SHA-256 lookup keys at startup and given a bounded expiry window.
- Mutating API requests with an explicitly cross-site Fetch Metadata header or a mismatched Origin are rejected.
- Login, signup and admin login have per-process rate limits. For multi-instance production deployments, replace this with a shared rate limiter (for example Redis).

## Main API routes

| Route | Purpose |
|---|---|
| `GET /api/config` | Public membership plans and payment instructions |
| `POST /api/signup`, `POST /api/login` | Member registration and login |
| `GET /api/me`, `POST /api/logout` | Current session and logout |
| `GET /api/predictions`, `GET /api/stats` | Predictions and aggregate results |
| `GET /api/football/fixtures`, `GET /api/football/live` | Fixtures and live matches |
| `GET /api/football/leagues`, `GET /api/football/standings` | League selection and tables |
| `GET /api/football/analysis` | Recent form, head-to-head, match statistics and estimated goals analysis |
| `POST /api/upgrade`, `GET /api/my-requests` | Member payment request workflow |
| `POST /api/admin/login`, `POST /api/admin/logout` | Administrator session lifecycle |
| `GET /api/admin/requests`, `GET /api/admin/users` | Admin-only lists |
| `POST /api/admin/approve`, `POST /api/admin/reject` | Payment request review |
| `POST /api/admin/prediction`, `POST /api/admin/settle`, `POST /api/admin/delete-prediction` | Prediction management |

## Required Render environment variables

- `DATABASE_URL`: Neon/PostgreSQL connection string
- `ADMIN_PASSWORD`: strong administrator password (at least 12 characters in production)
- `SPORTAPI_KEY`: SportAPI key (starts with `sk_live_`); send it only as a server environment variable
- `API_FOOTBALL_KEY`: optional API-Football key for automatic fallback
- `FOOTBALL_DATA_KEY`: optional football-data.org v4 token for a third data source
- `FOOTBALL_PROVIDER_ORDER`: optional comma-separated provider order; defaults to `sportapi,api-football,football-data`
- `NODE_ENV=production`

Optional: `PGSSL=disable` only for a database that explicitly does not require TLS; `PGPOOL_MAX` controls the bounded PostgreSQL pool size.

Never commit `.env`, database credentials, administrator passwords or API keys.

## Multi-provider behavior

- The server tries configured providers in `FOOTBALL_PROVIDER_ORDER` and falls back when a provider errors or is rate-limited.
- Provider responses are normalized to the existing MatchPulse fixture and standings shapes; no browser-side API keys are exposed.
- Responses are cached in memory (live scores about 30 seconds, fixtures about 60 seconds, league lists about 6 hours, standings about 30 minutes). A provider that returns repeated errors is temporarily skipped for 30 seconds.
- `GET /api/football/providers` reports which providers are configured and temporarily cooling down, without exposing credentials.
- Detailed recent-form, head-to-head and match-statistics analysis still uses SportAPI-specific endpoints and therefore requires `SPORTAPI_KEY`. Other providers currently back fixtures, live scores, featured matches, leagues and standings.
- Provider coverage and free-plan limits differ. Confirm each provider's supported competitions, quotas and terms before relying on it in production.

## Run locally

```bash
npm install
npm start
```

Open `http://localhost:3000`. The server requires a valid `DATABASE_URL` at startup.

## Validation and deployment notes

- Run `npm run check` to syntax-check the server.
- Test signup, login, refresh persistence, member logout, admin login/logout, expired sessions and cross-origin POST rejection against a staging database.
- Verify SportAPI quotas and league coverage with the configured provider key. The published Free plan currently has 1,000 requests/day and 7,000 requests/month; cache responses and avoid unnecessary polling.
- Verify Wave/Orange Money payment details with the account owner. Payment approval remains a manual administrator action; this code does not independently verify a provider payment.
- A successful Git commit or static syntax check is not proof of a successful Render deployment or a live integration test.
