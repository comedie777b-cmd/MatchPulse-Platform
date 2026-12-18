# MatchPulse (v3)

Football fixtures, match analysis from real data (football-data.org free plan), a public track record, and Premium access paid by Wave / Orange Money and confirmed by hand on WhatsApp.

## Deploy on Render (free)
1. Replace the files in your GitHub repo with the files in this folder (keep `.git`). Commit and push.
2. Render > your service `matchpulse-platform` > **Environment**. Set:
   - `DATABASE_URL` : your Neon connection string (ends with `?sslmode=require`)
   - `ADMIN_PASSWORD` : at least **12 characters** (in production the app refuses to start with a shorter one)
   - `FOOTBALL_DATA_KEY` : your football-data.org token (free account, see below)
   - `SPORTAPI_KEY` : optional, SportAPI (RapidAPI) key, only used for bookmaker odds
   - `SPORTAPI_HOST` : optional, default `sportapi7.p.rapidapi.com`; change it if your RapidAPI subscription shows another host
   - `NODE_ENV` : `production`
3. Build command `npm install`, start command `npm start`. Health check path `/health`.
4. Wait for the deploy, then reload the site with a hard refresh (Ctrl+Shift+R).

## Admin
Open `https://YOUR-SITE/#admin` and sign in with `ADMIN_PASSWORD`. To change it: edit the variable in Render, save, let it redeploy.
Tabs: Payments (approve / reject, two taps), Tips (pick a match, pick a market, publish), Members (grant days), Tools (API quota, check results now).

## Keep the free server awake
Render free services sleep after 15 minutes. Create a free monitor at uptimerobot.com that calls `https://YOUR-SITE/health` every 5 minutes. The site also shows a "server is waking up" notice when a visitor hits a sleeping instance.

## Payments
Plans: 5 000 / 12 000 / 40 000 FCFA for 30 / 90 / 365 days. Trial: 3 days. Members send money to the Wave / Orange number shown, enter the transaction ID, and tap the WhatsApp button (+221 70 758 94 47). You check the payment, then approve it in Admin and Premium unlocks.

## What was fixed in this version
- Sign in / Join now opens as a real pop-up (before it appeared at the bottom of the page, so the buttons looked dead).
- Guide, FAQ and notices no longer show on every tab (mismatched closing tags).
- Tabs and error handlers were registered twice, so each click sent every request twice and wasted API quota.
- The rate limiter used Render's proxy address, so all visitors shared one limit and anyone could lock the admin out. It is now per visitor.
- `+221 77...` and `77...` counted as two different members (free trial could be repeated). Numbers are normalised.
- Database saves no longer delete and rewrite every table; approval is transactional so a payment cannot be approved twice.
- Fixtures are slim, sorted, grouped by league, with Top leagues / All / With a tip filters and a day strip.
- Tables: league search and chips instead of a 1000-item list; full standings with zones and form.
- Analysis uses fewer API calls and shows market-implied probabilities, form, trends and head-to-head.
- Tips settle automatically from the real 90-minute score; postponed matches are void.
- Full English / French, light / dark, mobile bottom bar, desktop side rail.
- Members can see their payment status; the WhatsApp message now includes name, plan and transaction ID.
- Stray ad-script errors no longer pop up as error toasts. Admin link moved out of the header.
- `render.yaml` renamed to `matchpulse-platform`.

## Data sources (free plans only)
- **football-data.org** (main): fixtures, scores, tables, recent form and head-to-head. Free plan = 12 competitions: Premier League, La Liga, Serie A, Bundesliga, Ligue 1, Champions League, Eredivisie, Primeira Liga, Championship, Brasileirao Serie A, World Cup, European Championship. 10 requests per minute; the app stays under 9, caches everything and shows saved data if the provider is slow. Free scores can be a few minutes late. Get the token free at football-data.org (Register), then paste it in `FOOTBALL_DATA_KEY`.
- **SportAPI** (optional, odds only): when you open an upcoming match, the app looks the match up by team names and kick-off time and reads bookmaker odds, then shows the market-implied chances. Results are cached 3 hours. The app stops calling SportAPI when only 3 requests remain, so the free quota is never exceeded. Without a key, the odds block is simply hidden.
- Not available on these free plans: African competitions (AFCON, CAF Champions League, Senegal Ligue 1), live minute-by-minute data, lineups.

## Changing from API-Football
Replace `API_FOOTBALL_KEY` with `FOOTBALL_DATA_KEY` in Render. Old tips keep working in the Record tab, but they can no longer be linked to a match or settled automatically (match ids are different). Settle them by hand in Admin once. New tips settle automatically.

## Honest notes
- No guaranteed win rate. The Record tab only counts real, settled tips.
- Odds-based percentages are the bookmaker's view, not a prediction.
- Table zone colours are only shown where the rule is certain (top 4 / bottom places in the big leagues, Champions League league phase).
- The SportAPI part follows the public Sofascore-style layout of that API and was tested here only against a simulated copy, not your real subscription. If odds never appear, open Admin > Tools: it shows SportAPI errors and remaining requests.
- The Adsterra ad (one unit) shows in the right sidebar on desktop and at the page bottom on phones, lazy loaded. The ad network itself was not reachable from the test environment. For a second ad spot you need a second ad unit from your Adsterra account.
- Tested locally against PostgreSQL 16 and simulated football-data.org / SportAPI responses: 36 API checks and a full browser run. The live Render, Neon and your real keys were not reachable from the test environment, so do one quick check after deploy.
- A second Adsterra unit (script `bauval.org/14/...`) loads once per visit after the first tap or scroll. Its look (Social Bar, Popunder, etc.) is decided by the format you chose in Adsterra; change it there, not in the code. Pop-unders can annoy visitors and lower trust in a paid app.
