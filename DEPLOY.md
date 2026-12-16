# Deploy LyfeDash

Run everything from the repo root in PowerShell. Nothing here prints or commits a secret.

Fixed values: Supabase project ref `djteoxyhhtuxckrzdryh`, Cloudflare Pages project `lyfedash`, app address `https://lyfedash.pages.dev` (use the real address if that name was taken).

## 1. Log in to Supabase and link the project

```powershell
npx supabase login
```

`npm run deploy:backend` links the project for you the first time, so there is nothing else to do here.

## 2. Register the Hevy app

In the Hevy developer area, create an app with:

- Scopes: `read-workout read-routine modify-routine read-exercise`
- Redirect URI: `https://djteoxyhhtuxckrzdryh.supabase.co/functions/v1/oauth/callback`
- Webhook URL: `https://djteoxyhhtuxckrzdryh.supabase.co/functions/v1/webhook`

Keep the client ID and client secret. You need them in the next step.

## 3. Fill in your secrets

Make two local files. Both are already gitignored (`.env.*` and `.env`).

`.env.functions` holds what the functions need. Push only this file:

```
HEVY_CLIENT_ID=...
HEVY_CLIENT_SECRET=...
HEVY_REDIRECT_URI=https://djteoxyhhtuxckrzdryh.supabase.co/functions/v1/oauth/callback
LD_APP_ORIGIN=https://lyfedash.pages.dev
```

`.env` holds the same four lines plus `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. Those last two are only for the live check in step 7. Do not push `.env` with `secrets set`: the hosted runtime already provides those two, and setting them yourself is not allowed.

Push the function secrets:

```powershell
npx supabase secrets set --env-file .env.functions
```

## 4. Deploy the back end

This links the project if needed, pushes the database migrations, and deploys the four functions. It does not touch secrets.

```powershell
npm run deploy:backend
```

## 5. Deploy the web app

Log in to Cloudflare once:

```powershell
npx wrangler@4 login
```

Then build, check and publish. The API address defaults to the hosted project; set `LD_API_BASE` only to override it.

```powershell
npm run deploy:web
```

## 6. Schedule the sync cron

In the Supabase dashboard, enable the `pg_cron`, `pg_net` and `supabase_vault` extensions. Then open the SQL editor.

Store the service role key in Vault once. Replace `<SERVICE_ROLE_KEY>` (dashboard, Project Settings, API) and do not save this query anywhere:

```sql
select vault.create_secret('<SERVICE_ROLE_KEY>', 'lyfedash_service_role');
```

Pick one random minute `<M>` between 1 and 59 (not 0, so it never lands on the hour). Run:

```sql
select cron.schedule('lyfedash-sync', '<M> */3 * * *', $$
  select net.http_post(
    url := 'https://djteoxyhhtuxckrzdryh.supabase.co/functions/v1/sync',
    headers := jsonb_build_object('Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'lyfedash_service_role')),
    timeout_milliseconds := 120000
  );
$$);
```

## 7. Run the live check

First open the app and press Connect Hevy, so the database holds your tokens. Leave every routine off: nothing is written until a routine is turned on.

In the Hevy app, make a routine titled exactly `LyfeDash test` with a routine note, one exercise note, a superset pair and a non-default rest time. Then run it with your Hevy user id (the `hevy_user_id` column of the `users` table in the dashboard):

```powershell
deno run -A --env-file=.env scripts/live-check.ts <hevy_user_id>
```

It reads the routine, writes it back unchanged, reads it again and prints `PASS` or `FAIL` with the differences. On `FAIL` it restores the exercises. It cannot see routine notes, so open `LyfeDash test` in Hevy and check the note is still there, then tell Claude.

## 8. Live checklist

Do these on the hosted app once the live check passes.

1. Connect Hevy: you land back signed in, the six Gainlings replay, `firstSyncAt` is set.
2. Range setup: press "Looks right" on one routine. The ranges show in the Hevy app and the routine is enabled.
3. Log a short workout from that routine in Hevy. The webhook arrives within a minute, a change shows in Recent changes, the new targets are in the Hevy routine, and notes, supersets and rests are intact.
4. Undo that change. The Hevy routine is back as it was.
5. Edit a set in Hevy, then undo another change. The edited set is skipped and the row says so.
6. Settings: Sync now, set a weight jump override, Log out, Connect again.
7. Wait for one cron run. `sync_started_at` clears and the function logs show no errors.
8. Delete my data, on a second test account only.
