# Trakex
https://gokulsivakumar23.github.io/Trakex/
> *இயற்றலும் ஈட்டலுங் காத்தலும் காத்த வகுத்தலும் வல்ல தரசு*

A responsive **Progressive Web App (PWA)** for tracking expenses across **mobile, tablet, and desktop**.

## What's included right now
- **Welcome screen** — Deep Emerald Green & Gold multi-currency coins artwork with the *"Welcome homies"* greeting and Thirukkural subtitle.
- **Sign in / Sign up / Forgot Password** — Connected to **Supabase Auth** so passwords are securely hashed (bcrypt) and never stored in GitHub or plaintext.
- **Post-login Home screen** — Clean blank state (*"Yet to be seen"*), ready for the transactions module in the next task.
- **Dynamic color themes** — Change colors in one place inside `styles/theme.css`, or toggle between **Emerald & Gold**, **Navy & Gold**, and **Teal & Amber** live.
- **Installable PWA** — Works in any browser and can be added to a phone, tablet, or desktop home screen.

## Database setup (Supabase — Accounts only for now)
1. Open your project in [Supabase](https://supabase.com/dashboard).
2. Go to **SQL Editor → New query**, paste the contents of [`supabase/01_auth_and_users.sql`](./supabase/01_auth_and_users.sql), and click **Run**.
   - This creates your **first database table** (`public.user_accounts`) synced with Supabase's built-in `auth.users` (which stores bcrypt-hashed passwords).
   - Row Level Security (RLS) ensures each user can only access their own record.
   - *(The second table for **expenses** will be added as `supabase/02_expenses.sql` in the next task.)*
3. Go to **Authentication → Providers → Email** and make sure Email sign-in is enabled.
4. Go to **Project Settings → API** and copy your:
   - **Project URL** (`https://YOUR_PROJECT_REF.supabase.co`)
   - **anon / public key** *(never copy or share the `service_role` key!)*

## Connect your local copy to Supabase
```bash
cp config.example.js config.js
```
Then edit `config.js` and paste your **Project URL** and **anon key**.
`config.js` is listed in `.gitignore`, so your keys are never committed to GitHub.

## Run locally
Because the app uses ES modules and a service worker, serve it over HTTP:
```bash
python -m http.server 8080
```
Then open `http://localhost:8080`.

## Changing colors later
Open [`styles/theme.css`](./styles/theme.css) and edit the CSS custom properties inside `[data-theme="emerald-gold"]` (or switch the default `data-theme` attribute on `<html>` in `index.html`).
