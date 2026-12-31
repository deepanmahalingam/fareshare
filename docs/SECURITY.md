# Security model

The browser is not trusted. Every rule below is enforced in PostgreSQL or an Edge Function, and tested in `tests/integration/`.

## Who can do what

| Action | Outsider | Member | Recorder | Trip creator |
|---|---|---|---|---|
| Read the trip, expenses, payments | No | Yes | Yes | Yes |
| Add expenses, record payments (as themselves) | No | Yes | Yes | Yes |
| Edit or delete an expense | No | No | Yes | Yes |
| Reverse a payment | No | If they received it | Yes | Yes |
| Add photos, see all photos, set the album link | No | Yes | Yes | Yes |
| Delete a photo | No | No | Yes | Yes |
| Ask to archive or delete the trip, and vote | No | Yes | Yes | Yes |
| Archive or delete without everyone's approval, or with money owed | No | No | No | **No** |
| Edit or restore the trip; manage people and the link | No | No | No | Yes |
| Rename a participant | No | Themselves | Themselves | Themselves, and names nobody has claimed |

## How it is enforced

- **RLS on every table.** The `anon` role has no privileges at all. Signed-in users get only the columns and operations they need, so `creator_id`, `created_by` and membership cannot be changed even by a direct API call.
- **Membership changes** go through `SECURITY DEFINER` functions that check the caller first.
- **Server-only functions** (`service_*`) can be run only by the service role, which only the Edge Functions hold.
- **In the page**, user text is always escaped, and a Content Security Policy allows scripts only from the site and connections only to your Supabase project. CSV exports neutralise spreadsheet formulas.

## Photos and votes

- The photo bucket is private. Storage policies let only current participants read a trip's files, and let you upload only a photo you have just registered. Clients can't overwrite or delete stored files.
- Photos are shown through signed links that work for an hour. Anyone given such a link can open that one photo until it expires, and someone removed from the trip can still use links they already loaded.
- The album link must be a shared Google Photos or Drive address; the database refuses anything else. The album follows Google's own sharing settings: anyone with its link can open it, and it is not deleted with the trip.
- Nobody can write votes directly or delete a trip through the API, including the creator.
- **The creator can still remove people from a trip**, and removed people have no vote. Removing someone cancels any open request, so it can't push through a vote already under way, but a new request then needs only the people left. The same applies when a lost phone leaves someone unable to vote: use **New phone** or remove them, then ask again.

## Invitations

- Tokens are 256 random bits. Only their SHA-256 hash is stored, and no client can read it.
- The token is in the URL fragment (`#/join/…`), which browsers do not send to GitHub or in referrers. It is sent to Supabase only in the body of an HTTPS request.
- A trip has one working link. Replacing or turning it off takes effect immediately; an expiry is optional.
- **Rate limits**, per 10 minutes: 30 attempts per user and 20 failures per IP address. IPs are stored only as keyed hashes, for a day. The IP limit is best-effort, as forwarding headers can be forged; the token's length is the real protection.
- Because the link can only be shown where it was created, that browser keeps a copy in local storage.

**Anyone with the link can join, and can pick any name that is still unclaimed.** Share it only with the group, and turn it off once everyone is in.

## Identity on a device

Friends are signed in anonymously, and that identity exists only in their browser's storage.

| What happens | Result | Fix |
|---|---|---|
| Browser data cleared, new phone, or a different browser | They are a new visitor. Their expenses and name stay in the trip | Creator: **Trip → their name → New phone**. Friend: open the link and pick their name |
| Safari on iPhone, no visit for 7 days | Safari may delete the site's storage | Add FareShare to the Home Screen first, open it there, and use **Join with a link**. The Home Screen app has separate storage from Safari, and tapped links always open in Safari |
| Removed participant | The same identity cannot rejoin. A cleared browser looks new, so could | Replace the link after removing someone |
| **The creator** loses their identity | Nobody can manage the trip; everything else still works | Below |

### Restoring the creator

The owner of the Supabase project can do this in the SQL Editor. Replace the ID, which is in the trip's URL after `/trip/`.

1. Free the creator's name:

   ```sql
   update public.trip_members m set user_id = null, joined_at = null
     from public.trips t
    where t.id = 'TRIP-ID' and m.trip_id = t.id and m.user_id = t.creator_id;
   ```

2. The creator opens the invite link on the new device and picks their name.
3. Give them the trip back:

   ```sql
   update public.trips set creator_id = (
     select user_id from public.trip_members
      where trip_id = 'TRIP-ID' and display_name = 'CREATOR-NAME' and removed_at is null)
    where id = 'TRIP-ID';
   ```

If there is no working link, one can't be made without the creator. Then set `user_id` in step 1 directly to the creator's new ID from **Authentication → Users**, after they open the app on the new device and create any trip.

## Keys

| Key | Where | Public? |
|---|---|---|
| Project URL, publishable key | `.env.local`, GitHub repository variables | Yes. RLS protects the data |
| Secret key (`sb_secret_…`, `service_role`) | Nowhere in this project. Supabase injects it into Edge Functions | **Never** |

If a secret key ever reaches the repository or the browser, rotate it in Project Settings → API Keys.

## Worth adding if the app becomes public

Anonymous sign-up is open to anyone who finds the site. They can see no trips, but can create their own. Supabase limits sign-ups per IP address (Authentication → Rate Limits) and also supports CAPTCHA, which this app does not include.
