-- Row Level Security and privileges.
-- Supabase grants broad table privileges by default, so start from nothing.

revoke all on all tables in schema public from public, anon, authenticated;
revoke all on all tables in schema private from public, anon, authenticated;

-- ─────────────────────── Membership helpers ───────────────────────
-- SECURITY DEFINER so policies on trip_members do not recurse into themselves.
-- They only ever answer questions about the calling user.

create function private.my_member_id(p_trip uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select id from public.trip_members
   where trip_id = p_trip and user_id = (select auth.uid()) and removed_at is null
$$;

create function private.is_member(p_trip uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.my_member_id(p_trip) is not null
$$;

create function private.is_creator(p_trip uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.trips where id = p_trip and creator_id = (select auth.uid()))
$$;

-- Archived trips are read-only.
create function private.can_write(p_trip uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_member(p_trip)
     and exists (select 1 from public.trips where id = p_trip and archived_at is null)
$$;

-- An expense is edited by whoever recorded it, or by the trip creator.
create function private.can_edit_expense(p_expense uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.expenses e
     where e.id = p_expense and private.can_write(e.trip_id)
       and (e.created_by = private.my_member_id(e.trip_id) or private.is_creator(e.trip_id)))
$$;

revoke execute on all functions in schema private from public, anon, authenticated;
grant usage on schema private to authenticated;
grant execute on function private.my_member_id(uuid), private.is_member(uuid),
  private.is_creator(uuid), private.can_write(uuid), private.can_edit_expense(uuid)
  to authenticated;

-- ───────────────────────────── RLS ─────────────────────────────

alter table public.profiles         enable row level security;
alter table public.trips            enable row level security;
alter table public.trip_members     enable row level security;
alter table public.trip_invitations enable row level security;
alter table public.expenses         enable row level security;
alter table public.expense_splits   enable row level security;
alter table public.settlements      enable row level security;
alter table public.trip_activity    enable row level security;
alter table private.invitation_attempts enable row level security;

-- profiles: strictly your own row
grant select, insert (id, display_name), update (display_name) on public.profiles to authenticated;
create policy "read own profile" on public.profiles for select to authenticated
  using (id = (select auth.uid()));
create policy "create own profile" on public.profiles for insert to authenticated
  with check (id = (select auth.uid()));
create policy "update own profile" on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- trips: members read; the creator manages. Created through create_trip().
-- creator_id is not in the update grant, so ownership cannot be reassigned.
grant select, delete on public.trips to authenticated;
grant update (name, destination, start_date, end_date, currency, description, archived_at)
  on public.trips to authenticated;
create policy "members read trips" on public.trips for select to authenticated
  using (private.is_member(id));
create policy "creator updates trip" on public.trips for update to authenticated
  using (private.is_creator(id)) with check (private.is_creator(id));
create policy "creator deletes trip" on public.trips for delete to authenticated
  using (private.is_creator(id));

-- trip_members: read only. All changes go through the functions in the next
-- migration, so nobody can edit another member's identity.
grant select on public.trip_members to authenticated;
create policy "members read members" on public.trip_members for select to authenticated
  using (private.is_member(trip_id));

-- trip_invitations: the creator sees status, and nobody can select the hash
grant select (id, trip_id, expires_at, revoked_at, created_at)
  on public.trip_invitations to authenticated;
create policy "creator reads invitations" on public.trip_invitations for select to authenticated
  using (private.is_creator(trip_id));

-- expenses
grant select, delete on public.expenses to authenticated;
grant insert (id, trip_id, title, description, amount_minor, currency, category, paid_by,
  split_method, expense_at, created_by) on public.expenses to authenticated;
grant update (title, description, amount_minor, category, paid_by, split_method, expense_at)
  on public.expenses to authenticated;
create policy "members read expenses" on public.expenses for select to authenticated
  using (private.is_member(trip_id));
create policy "members add expenses as themselves" on public.expenses for insert to authenticated
  with check (private.can_write(trip_id) and created_by = private.my_member_id(trip_id));
create policy "recorder or creator edits expenses" on public.expenses for update to authenticated
  using (private.can_edit_expense(id)) with check (private.can_edit_expense(id));
create policy "recorder or creator deletes expenses" on public.expenses for delete to authenticated
  using (private.can_edit_expense(id));

-- expense_splits: follow their expense
grant select, delete on public.expense_splits to authenticated;
grant insert (trip_id, expense_id, member_id, share_minor, percent_bp),
  update (share_minor, percent_bp) on public.expense_splits to authenticated;
create policy "members read splits" on public.expense_splits for select to authenticated
  using (private.is_member(trip_id));
create policy "expense editor adds splits" on public.expense_splits for insert to authenticated
  with check (private.can_edit_expense(expense_id));
create policy "expense editor updates splits" on public.expense_splits for update to authenticated
  using (private.can_edit_expense(expense_id)) with check (private.can_edit_expense(expense_id));
create policy "expense editor deletes splits" on public.expense_splits for delete to authenticated
  using (private.can_edit_expense(expense_id));

-- settlements: append-only for clients; reversal goes through reverse_settlement()
grant select on public.settlements to authenticated;
grant insert (id, trip_id, from_member, to_member, amount_minor, currency, paid_on, note, recorded_by)
  on public.settlements to authenticated;
create policy "members read settlements" on public.settlements for select to authenticated
  using (private.is_member(trip_id));
create policy "members record settlements as themselves" on public.settlements for insert to authenticated
  with check (private.can_write(trip_id) and recorded_by = private.my_member_id(trip_id));

-- trip_activity: written by triggers only
grant select on public.trip_activity to authenticated;
create policy "members read activity" on public.trip_activity for select to authenticated
  using (private.is_member(trip_id));
