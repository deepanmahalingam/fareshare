# Architecture

```
Browser (GitHub Pages, vanilla JS)
  ├─ supabase-js ──► PostgreSQL: tables behind RLS, plus SQL functions
  ├─ WebSocket ────► Realtime: "trip X is at revision N"
  ├─ HTTPS ────────► Storage: private bucket trip-photos
  └─ HTTPS ────────► Edge Functions: manage-invitation, join-trip, clean-photos
```

supabase-js is the only runtime dependency. The first visit loads about 65 kB gzipped; each screen is a separate chunk of 1 to 4 kB.

## Data model

| Table | Holds |
|---|---|
| `profiles` | One row per anonymous user |
| `trips` | Trip details, creator, archive time |
| `trip_members` | Participants. `user_id` is null until a friend claims the name |
| `trip_invitations` | SHA-256 hash of the link token, expiry, revocation |
| `expenses`, `expense_splits` | An expense and each person's exact share |
| `settlements` | Payments made outside the app. Reversed, never deleted |
| `trip_photos` | Who added each photo, and its size. The files are in Storage |
| `trip_closures`, `trip_closure_votes` | The open request to archive or delete a trip, and who approved it |
| `trip_activity` | A revision number per trip, bumped by triggers |

Composite foreign keys such as `(trip_id, paid_by) → trip_members (trip_id, id)` make it impossible for a row to point at another trip's participant or use another currency.

## Money

- Amounts are integers in the smallest unit (`bigint` in SQL, safe integers in JavaScript). Input is parsed from digits, never through a fraction.
- **Equal and percentage splits** use the largest-remainder method: ₹100 between three is 33.34, 33.33, 33.33. Leftover paise go to the earliest participants, so every device agrees.
- **Splits always total the amount.** The form checks it, `save_expense` checks it, and a deferred database trigger checks it for any other write.
- **Balance** = paid − share + payments made − payments received. It is computed from the records on every load and never stored.

### Settlement plan

A group of *k* people whose balances cancel out settles in *k* − 1 payments, so the fewest payments come from dividing everyone into as many such groups as possible. `src/utils/settle.js` finds the best division exactly for up to 16 people with a non-zero balance. For more, it uses a greedy plan that is still correct and needs at most *n* − 1 payments, but may not be the shortest.

## Staying in sync

Any change bumps `trip_activity.revision` in the same transaction. Open apps hear about it and reload one `trip_overview` response, which feeds the dashboard, balances and settlements. Only the revision number goes over the socket, and deletions need no special handling.

| Situation | Handling |
|---|---|
| Connection drops | Status shown; reloads on reconnect, on returning to the tab, and every 45 s while disconnected. A refresh button is always there |
| Double tap or retry after a lost reply | The form creates the ID, so the same expense or payment is stored once |
| Two people edit one expense | `version` must match; the second person is told to refresh |
| Two people mark one debt as paid | Writes to a trip are serialised, and paying more than is owed needs confirmation |

The service worker stores only the built app files. Supabase responses are never cached.

## Photos

The browser resizes each photo to 1800 px plus a 360 px thumbnail and re-encodes it as JPEG, which also removes the location stored by the camera. `add_photo` registers the photo, which is what allows its two files to be uploaded; `finish_photo` makes it visible once both are stored. A trip holds up to 30 photos, roughly 15 MB. Supabase's free plan includes 1 GB of storage for the whole project, so the full collection belongs in a shared Google Photos album or Drive folder, whose link anyone on the trip can set (`set_album`).

Deleting a photo or a trip queues its files in `private.photo_cleanup`, because SQL can't remove stored files. The app then calls `clean-photos`, which deletes whatever is queued. If that call is lost, the next one picks the files up.

## Archiving and deleting a trip

Any participant can ask. The database carries it out only when every balance is zero **and** everyone who has joined has approved.

- Names nobody has claimed don't vote. Someone who joins during the vote has to approve too.
- One refusal cancels the request, and so does any change to expenses or payments, or removing or releasing someone who has joined.
- Each vote names the request it is for, so an approval to archive can never count towards deleting.

## Rules worth knowing

- An expense can be edited or deleted by whoever recorded it, or the trip creator.
- A payment can be reversed by whoever recorded it, whoever received it, or the trip creator.
- Archived trips are read-only, including payments, until the creator restores them.
- Removing a participant with records keeps their history and balance and ends their access. Without records, they are deleted.
- A trip's currency is fixed once it has an expense or payment.
