# FareShare

Share trip expenses with friends through one link, see who owes whom, settle in the fewest payments, and keep the trip's photos together. No accounts, no server to maintain: static files on GitHub Pages plus a Supabase project.

- [Architecture](docs/ARCHITECTURE.md): how it fits together, and how money is calculated
- [Security model](docs/SECURITY.md): who can do what, and what happens on a new phone
- [Troubleshooting](docs/TROUBLESHOOTING.md)

## Try it locally

Needs Node.js 22.18 or newer. No Supabase project or Docker required.

```bash
npm install
```

```bash
npm run dev:local
```

This opens the app on <http://localhost:5173> with a temporary PostgreSQL database that runs the real migrations and Edge Function code. Data is deleted when you stop it. To act as a second person, open the invite link in a private window.

## Set up Supabase

1. Create a project at [supabase.com](https://supabase.com/dashboard).
2. **Authentication → Sign In / Providers**: turn on **Allow anonymous sign-ins**.
3. Sign in to the CLI, and link this folder to the project. The project ref is the part before `.supabase.co` in the project URL.

   ```bash
   npx supabase login
   ```

   ```bash
   npx supabase link --project-ref YOUR-PROJECT-REF
   ```

4. Create the tables, policies and functions in the linked project. (Without `--remote`, current CLI versions target a local database.)

   ```bash
   npx supabase db push --remote
   ```

   Without the CLI, paste the files in `supabase/migrations/` into the dashboard's SQL Editor and run them in filename order.

5. Deploy the three Edge Functions. Supabase gives them their secret key automatically.

   ```bash
   npx supabase functions deploy --use-api
   ```

6. Optional: accept invitation requests only from your site. Use the origin only, without a path.

   ```bash
   npx supabase secrets set ALLOWED_ORIGINS=https://YOUR-USERNAME.github.io
   ```

To run the app on your machine against this project, copy `.env.example` to `.env.local`, fill in the project URL and **publishable** key (Project Settings → API Keys), and run `npm run dev`.

## Deploy to GitHub Pages

1. Push this folder to the `main` branch of a GitHub repository.
2. **Settings → Pages → Source**: choose **GitHub Actions**.
3. **Settings → Secrets and variables → Actions → Variables**: add `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. They are variables, not secrets, because both are public in the browser.
4. Push to `main`, or run the workflow by hand from the Actions tab.

Every push to `main` is tested, built and deployed. Any repository name works: paths are relative, and hash routing (`/#/trip/…`) means refreshes and invite links never reach a 404. Database changes are not deployed by the workflow. Run steps 4 and 5 above after changing `supabase/`.

## Tests

```bash
npm test
```

| Command | Covers |
|---|---|
| `npm run test:unit` | Splitting, rounding, settlement plan, exports, escaping, routing |
| `npm run test:db` | On real PostgreSQL: RLS, trip isolation, invitations, photos, approval votes, concurrency, realtime, and the app's data layer through supabase-js |

Supabase's hosted Auth, API gateway, Storage and Realtime are replaced by a small stand-in (`tests/support/backend.mjs`), so do one check on the real project after setup: create a trip, join from a second phone, add an expense, and watch it appear on the first.

## Layout

```
src/app         shell: router, trip store, HTML escaping, error messages
src/pages       one file per screen
src/components  forms, sheets, charts, icons
src/database    Supabase client and every request the app makes
src/services    sign-in, realtime, sharing, exports
src/utils       money, splitting, balances, settlement plan (no dependencies)
supabase        migrations and Edge Functions
tests           unit, integration, and the local backend
```
