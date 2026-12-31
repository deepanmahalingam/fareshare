# Troubleshooting

| Symptom | Cause and fix |
|---|---|
| **Setup needed** | The build had no `VITE_SUPABASE_*` values. Set them, then rebuild or re-run the workflow |
| “Anonymous sign-ins are turned off” | Turn them on: Authentication → Sign In / Providers |
| Creating a trip fails with “Something went wrong” | The migrations are not applied. Run `npx supabase db push --remote`. The browser console shows the real error |
| Trip is created, but “the invite link failed” | The Edge Functions are not deployed, or `ALLOWED_ORIGINS` does not match the site's origin exactly (`https://name.github.io`, no path or trailing slash) |
| Invitation calls fail with 401 before reaching the function | The functions were deployed without `supabase/config.toml`. Deploy from the project folder: it sets `verify_jwt = false`, and the functions check the user themselves |
| “Reconnecting…” stays on | Check that `trip_activity` is in the `supabase_realtime` publication (Database → Publications). The app still updates every 45 s and through the refresh button |
| Everything fails after a quiet period | Free Supabase projects pause when inactive. Resume it in the dashboard |
| “Too many attempts” | Wait 10 minutes |
| Several friends can't join from the same Wi-Fi | Supabase limits anonymous sign-ups per IP address. Raise it under Authentication → Rate Limits, or use mobile data |
| A friend sees “Trip unavailable” | They are on a new browser or were removed. See [Identity on a device](SECURITY.md#identity-on-a-device) |
| The deploy job fails at “Check configuration” | Add both repository **variables**, not secrets |
| The deploy job fails at the Pages step | Settings → Pages → Source must be **GitHub Actions** |
| An old version still shows after a deploy | Reload once more. The service worker switches over in the background |
| Database tests fail to start | They need to run as a normal user; PostgreSQL refuses to run as root. Delete `node_modules` and run `npm ci` if its binaries are missing |
