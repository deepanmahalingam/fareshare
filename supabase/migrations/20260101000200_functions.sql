-- API functions. Errors are raised as short codes (P0001) that the client maps
-- to readable messages. Functions are SECURITY INVOKER (RLS applies) unless noted.

-- ───────────────────────────── Internal ─────────────────────────────

-- Serialises balance-sensitive writes within one trip.
create function private.lock_trip(p_trip uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_member(p_trip) then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  perform 1 from public.trip_activity where trip_id = p_trip for update;
end $$;
revoke execute on function private.lock_trip(uuid) from public, anon;
grant execute on function private.lock_trip(uuid) to authenticated;

create function private.require_creator(p_trip uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_member(p_trip) then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  elsif not private.is_creator(p_trip) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  perform 1 from public.trip_activity where trip_id = p_trip for update;
end $$;
revoke execute on function private.require_creator(uuid) from public, anon, authenticated;

create function private.expense_json(e public.expenses) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', e.id, 'title', e.title, 'description', e.description,
    'amount_minor', e.amount_minor, 'currency', e.currency, 'category', e.category,
    'paid_by', e.paid_by, 'split_method', e.split_method, 'expense_at', e.expense_at,
    'created_by', e.created_by, 'version', e.version,
    'created_at', e.created_at, 'updated_at', e.updated_at,
    'splits', (select coalesce(jsonb_agg(jsonb_build_object('member_id', s.member_id,
                 'share_minor', s.share_minor, 'percent_bp', s.percent_bp)
                 order by m.created_at, m.id), '[]')
                 from public.expense_splits s
                 join public.trip_members m on m.id = s.member_id
                where s.expense_id = e.id))
$$;
revoke execute on function private.expense_json(public.expenses) from public, anon;
grant execute on function private.expense_json(public.expenses) to authenticated;

-- ───────────────────────────── Balances ─────────────────────────────

-- Always derived from expense and settlement rows; nothing is cached.
-- net = paid - share + sent - received
create function public.trip_balances(p_trip uuid)
returns table (member_id uuid, paid bigint, share bigint, sent bigint, received bigint, net bigint)
language sql stable set search_path = '' as $$
  select m.id, p.v, s.v, o.v, i.v, p.v - s.v + o.v - i.v
    from public.trip_members m
    cross join lateral (select coalesce(sum(amount_minor), 0)::bigint v
      from public.expenses where trip_id = p_trip and paid_by = m.id) p
    cross join lateral (select coalesce(sum(share_minor), 0)::bigint v
      from public.expense_splits where trip_id = p_trip and expense_splits.member_id = m.id) s
    cross join lateral (select coalesce(sum(amount_minor), 0)::bigint v
      from public.settlements
     where trip_id = p_trip and from_member = m.id and reversed_at is null) o
    cross join lateral (select coalesce(sum(amount_minor), 0)::bigint v
      from public.settlements
     where trip_id = p_trip and to_member = m.id and reversed_at is null) i
   where m.trip_id = p_trip
   order by m.created_at, m.id
$$;

-- ───────────────────────────── Reads ─────────────────────────────

create function public.my_trips() returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', t.id, 'name', t.name, 'destination', t.destination,
      'start_date', t.start_date, 'end_date', t.end_date, 'currency', t.currency,
      'archived_at', t.archived_at, 'is_creator', private.is_creator(t.id),
      'member_count', (select count(*) from public.trip_members m
                        where m.trip_id = t.id and m.removed_at is null),
      'total', (select coalesce(sum(amount_minor), 0) from public.expenses e where e.trip_id = t.id),
      'my_net', (select b.net from public.trip_balances(t.id) b
                  where b.member_id = private.my_member_id(t.id))
    ) order by t.start_date desc, t.created_at desc), '[]')
    from public.trips t
$$;

-- Everything the dashboard, balances and settlement screens need, in one request.
create function public.trip_overview(p_trip uuid, p_tz text default 'UTC') returns jsonb
language plpgsql stable set search_path = '' as $$
declare v_trip public.trips;
begin
  select * into v_trip from public.trips where id = p_trip;
  if not found then raise exception 'NOT_FOUND' using errcode = 'P0001'; end if;
  return jsonb_build_object(
    'trip', to_jsonb(v_trip) - 'creator_id',
    'me', private.my_member_id(p_trip),
    'is_creator', private.is_creator(p_trip),
    'revision', (select revision from public.trip_activity where trip_id = p_trip),
    'members', (select jsonb_agg(jsonb_build_object(
        'id', m.id, 'name', m.display_name, 'claimed', m.user_id is not null,
        'removed', m.removed_at is not null,
        'is_creator', m.user_id is not null and m.user_id = v_trip.creator_id,
        'paid', b.paid, 'share', b.share, 'sent', b.sent, 'received', b.received, 'net', b.net)
        order by m.created_at, m.id)
        from public.trip_members m join public.trip_balances(p_trip) b on b.member_id = m.id),
    'total', (select coalesce(sum(amount_minor), 0) from public.expenses where trip_id = p_trip),
    'expense_count', (select count(*) from public.expenses where trip_id = p_trip),
    'categories', (select coalesce(jsonb_agg(to_jsonb(c) order by c.amount desc, c.category), '[]')
        from (select category, sum(amount_minor)::bigint amount
                from public.expenses where trip_id = p_trip group by 1) c),
    'daily', (select coalesce(jsonb_agg(to_jsonb(d) order by d.day), '[]')
        from (select (expense_at at time zone p_tz)::date as day, sum(amount_minor)::bigint amount
                from public.expenses where trip_id = p_trip group by 1) d),
    'recent', (select coalesce(jsonb_agg(private.expense_json(e) order by e.expense_at desc, e.id desc), '[]')
        from (select * from public.expenses where trip_id = p_trip
               order by expense_at desc, id desc limit 5) e),
    'settlements', (select coalesce(jsonb_agg(to_jsonb(s) - 'trip_id' order by s.created_at desc, s.id), '[]')
        from public.settlements s where s.trip_id = p_trip));
end $$;

-- Keyset-paginated, so pages stay stable while others add expenses.
create function public.list_expenses(
  p_trip uuid, p_category text default null, p_member uuid default null,
  p_from timestamptz default null, p_to timestamptz default null, p_search text default null,
  p_oldest_first boolean default false, p_after_at timestamptz default null,
  p_after_id uuid default null, p_limit integer default 30, p_id uuid default null
) returns jsonb
language sql stable set search_path = '' as $$
  with page as (
    select e.* from public.expenses e
     where e.trip_id = p_trip
       and (p_id is null or e.id = p_id)
       and (p_category is null or e.category = p_category)
       and (p_member is null or e.paid_by = p_member or exists (
             select 1 from public.expense_splits s
              where s.expense_id = e.id and s.member_id = p_member))
       and (p_from is null or e.expense_at >= p_from)
       and (p_to is null or e.expense_at < p_to)
       and (nullif(btrim(p_search), '') is null
            or strpos(lower(e.title || ' ' || e.description), lower(btrim(p_search))) > 0)
       and (p_after_at is null
            or (p_oldest_first and (e.expense_at, e.id) > (p_after_at, p_after_id))
            or (not p_oldest_first and (e.expense_at, e.id) < (p_after_at, p_after_id)))
     order by case when p_oldest_first then e.expense_at end asc,
              case when p_oldest_first then e.id end asc,
              e.expense_at desc, e.id desc
     limit least(greatest(p_limit, 1), 200)
  )
  select coalesce(jsonb_agg(private.expense_json(page) order by
           case when p_oldest_first then page.expense_at end asc,
           case when p_oldest_first then page.id end asc,
           page.expense_at desc, page.id desc), '[]')
    from page
$$;

-- ───────────────────────────── Expenses ─────────────────────────────

-- Creates (p_expected_version null) or edits an expense together with its splits.
-- Re-sending a create with the same id returns the stored expense unchanged.
create function public.save_expense(
  p_id uuid, p_trip uuid, p_title text, p_description text, p_amount_minor bigint,
  p_category text, p_paid_by uuid, p_expense_at timestamptz, p_split_method text,
  p_splits jsonb, p_expected_version integer default null
) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_me uuid := private.my_member_id(p_trip);
  v_row public.expenses;
begin
  if v_me is null then raise exception 'NOT_FOUND' using errcode = 'P0001'; end if;
  perform private.lock_trip(p_trip);
  if not private.can_write(p_trip) then
    raise exception 'TRIP_ARCHIVED' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_splits) is distinct from 'array' or jsonb_array_length(p_splits) = 0
     or (select sum((s ->> 'share_minor')::bigint) from jsonb_array_elements(p_splits) s)
        is distinct from p_amount_minor::numeric then
    raise exception 'SPLIT_MISMATCH' using errcode = 'P0001';
  end if;

  select * into v_row from public.expenses where id = p_id and trip_id = p_trip;
  if p_expected_version is null then
    if found then
      if v_row.created_by <> v_me then raise exception 'FORBIDDEN' using errcode = 'P0001'; end if;
      return private.expense_json(v_row);
    end if;
    insert into public.expenses (id, trip_id, title, description, amount_minor, currency, category,
                                 paid_by, split_method, expense_at, created_by)
    select p_id, p_trip, btrim(p_title), btrim(coalesce(p_description, '')), p_amount_minor,
           t.currency, p_category, p_paid_by, p_split_method, p_expense_at, v_me
      from public.trips t where t.id = p_trip;
  else
    if not found then raise exception 'NOT_FOUND' using errcode = 'P0001'; end if;
    if not private.can_edit_expense(p_id) then
      raise exception 'FORBIDDEN' using errcode = 'P0001';
    end if;
    if v_row.version <> p_expected_version then
      raise exception 'CONFLICT' using errcode = 'P0001';
    end if;
    update public.expenses
       set title = btrim(p_title), description = btrim(coalesce(p_description, '')),
           amount_minor = p_amount_minor, category = p_category, paid_by = p_paid_by,
           split_method = p_split_method, expense_at = p_expense_at
     where id = p_id;
    delete from public.expense_splits
     where expense_id = p_id
       and member_id not in (select (s ->> 'member_id')::uuid from jsonb_array_elements(p_splits) s);
  end if;

  -- Update existing sharers in place: a removed participant stays valid on
  -- expenses they were already part of.
  update public.expense_splits x
     set share_minor = (s ->> 'share_minor')::bigint, percent_bp = (s ->> 'percent_bp')::integer
    from jsonb_array_elements(p_splits) s
   where x.expense_id = p_id and x.member_id = (s ->> 'member_id')::uuid;
  insert into public.expense_splits (trip_id, expense_id, member_id, share_minor, percent_bp)
  select p_trip, p_id, (s ->> 'member_id')::uuid, (s ->> 'share_minor')::bigint,
         (s ->> 'percent_bp')::integer
    from jsonb_array_elements(p_splits) s
   where not exists (select 1 from public.expense_splits x
                      where x.expense_id = p_id and x.member_id = (s ->> 'member_id')::uuid);

  select * into v_row from public.expenses where id = p_id;
  return private.expense_json(v_row);
end $$;

create function public.delete_expense(p_id uuid) returns void
language plpgsql set search_path = '' as $$
declare v_trip uuid;
begin
  select trip_id into v_trip from public.expenses where id = p_id;
  if not found then raise exception 'NOT_FOUND' using errcode = 'P0001'; end if;
  perform private.lock_trip(v_trip);
  if not private.can_write(v_trip) then
    raise exception 'TRIP_ARCHIVED' using errcode = 'P0001';
  end if;
  delete from public.expenses where id = p_id;
  if not found then raise exception 'FORBIDDEN' using errcode = 'P0001'; end if;
end $$;

-- ───────────────────────────── Settlements ─────────────────────────────

-- Refuses to pay more than is currently owed unless p_allow_excess is set. With
-- the trip lock, two people marking the same payment cannot record it twice.
create function public.record_settlement(
  p_id uuid, p_trip uuid, p_from uuid, p_to uuid, p_amount_minor bigint,
  p_paid_on date, p_note text default '', p_allow_excess boolean default false
) returns void
language plpgsql set search_path = '' as $$
declare
  v_me uuid := private.my_member_id(p_trip);
  v_old public.settlements;
  v_from_net bigint;
  v_to_net bigint;
begin
  if v_me is null then raise exception 'NOT_FOUND' using errcode = 'P0001'; end if;
  perform private.lock_trip(p_trip);
  select * into v_old from public.settlements
   where id = p_id and trip_id = p_trip and recorded_by = v_me;
  if found then -- retry of a request that already succeeded
    if (v_old.from_member, v_old.to_member, v_old.amount_minor) = (p_from, p_to, p_amount_minor) then
      return;
    end if;
    raise exception 'CONFLICT' using errcode = 'P0001';
  end if;
  if not private.can_write(p_trip) then
    raise exception 'TRIP_ARCHIVED' using errcode = 'P0001';
  end if;
  if not p_allow_excess then
    select net into v_from_net from public.trip_balances(p_trip) where member_id = p_from;
    select net into v_to_net from public.trip_balances(p_trip) where member_id = p_to;
    if p_amount_minor > least(-v_from_net, v_to_net) then
      raise exception 'EXCEEDS_BALANCE' using errcode = 'P0001';
    end if;
  end if;
  insert into public.settlements (id, trip_id, from_member, to_member, amount_minor, currency,
                                  paid_on, note, recorded_by)
  select p_id, p_trip, p_from, p_to, p_amount_minor, t.currency, p_paid_on,
         btrim(coalesce(p_note, '')), v_me
    from public.trips t where t.id = p_trip;
end $$;

-- Allowed for the person who recorded it, the person who received the money, or
-- the trip creator. SECURITY DEFINER because clients hold no update privilege.
create function public.reverse_settlement(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_row public.settlements;
  v_me uuid;
begin
  select * into v_row from public.settlements where id = p_id;
  v_me := private.my_member_id(v_row.trip_id);
  if v_me is null then raise exception 'NOT_FOUND' using errcode = 'P0001'; end if;
  perform private.lock_trip(v_row.trip_id);
  if not private.can_write(v_row.trip_id) then
    raise exception 'TRIP_ARCHIVED' using errcode = 'P0001';
  end if;
  if v_me not in (v_row.recorded_by, v_row.to_member) and not private.is_creator(v_row.trip_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  update public.settlements set reversed_at = now(), reversed_by = v_me
   where id = p_id and reversed_at is null;
end $$;

-- ───────────────────── Trips and participants ─────────────────────
-- SECURITY DEFINER: clients have no direct write access to membership.

create function public.create_trip(
  p_id uuid, p_name text, p_destination text, p_start_date date, p_end_date date,
  p_currency text, p_description text, p_my_name text, p_participants text[] default '{}'
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_name text;
  v_at timestamptz := clock_timestamp();
begin
  if v_uid is null then raise exception 'UNAUTHENTICATED' using errcode = 'P0001'; end if;
  if exists (select 1 from public.trips where id = p_id and creator_id = v_uid) then
    return p_id; -- retry
  end if;
  if coalesce(array_length(p_participants, 1), 0) > 49 then
    raise exception 'TOO_MANY_MEMBERS' using errcode = 'P0001';
  end if;
  insert into public.profiles (id, display_name) values (v_uid, btrim(p_my_name))
    on conflict (id) do update set display_name = excluded.display_name;
  insert into public.trips (id, name, destination, start_date, end_date, currency, description, creator_id)
    values (p_id, btrim(p_name), btrim(coalesce(p_destination, '')), p_start_date, p_end_date,
            p_currency, btrim(coalesce(p_description, '')), v_uid);
  insert into public.trip_members (trip_id, user_id, display_name, joined_at, created_at)
    values (p_id, v_uid, btrim(p_my_name), now(), v_at);
  foreach v_name in array p_participants loop
    v_at := v_at + interval '1 millisecond'; -- keeps the order they were typed in
    insert into public.trip_members (trip_id, display_name, created_at)
      values (p_id, btrim(v_name), v_at);
  end loop;
  return p_id;
exception when unique_violation then
  raise exception 'NAME_TAKEN' using errcode = 'P0001';
end $$;

create function public.add_participant(p_trip uuid, p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform private.require_creator(p_trip);
  if not private.can_write(p_trip) then
    raise exception 'TRIP_ARCHIVED' using errcode = 'P0001';
  end if;
  if (select count(*) from public.trip_members where trip_id = p_trip) >= 100 then
    raise exception 'TOO_MANY_MEMBERS' using errcode = 'P0001';
  end if;
  insert into public.trip_members (trip_id, display_name) values (p_trip, btrim(p_name))
    returning id into v_id;
  return v_id;
exception when unique_violation then
  raise exception 'NAME_TAKEN' using errcode = 'P0001';
end $$;

-- You can rename yourself; the creator can rename names nobody has claimed yet.
create function public.rename_participant(p_member uuid, p_name text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_row public.trip_members;
begin
  select * into v_row from public.trip_members where id = p_member;
  if not found or not private.is_member(v_row.trip_id) then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if not (v_row.user_id is not distinct from auth.uid()
          or (v_row.user_id is null and private.is_creator(v_row.trip_id))) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  update public.trip_members set display_name = btrim(p_name)
   where id = p_member and user_id is not distinct from v_row.user_id;
exception when unique_violation then
  raise exception 'NAME_TAKEN' using errcode = 'P0001';
end $$;

-- With no financial records the participant is deleted. With records they are
-- marked removed: access ends, history and balance stay. An outstanding balance
-- needs p_force, which the app only sends after an explicit warning.
create function public.remove_participant(p_member uuid, p_force boolean default false) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_row public.trip_members;
  v_has_records boolean;
begin
  select * into v_row from public.trip_members where id = p_member;
  if not found then raise exception 'NOT_FOUND' using errcode = 'P0001'; end if;
  perform private.require_creator(v_row.trip_id);
  if v_row.user_id = auth.uid() then
    raise exception 'CANNOT_REMOVE_CREATOR' using errcode = 'P0001';
  end if;
  v_has_records :=
       exists (select 1 from public.expenses where trip_id = v_row.trip_id
                and p_member in (paid_by, created_by))
    or exists (select 1 from public.expense_splits where trip_id = v_row.trip_id
                and member_id = p_member)
    or exists (select 1 from public.settlements where trip_id = v_row.trip_id
                and p_member in (from_member, to_member, recorded_by, reversed_by));
  if not v_has_records then
    delete from public.trip_members where id = p_member;
    return 'deleted';
  end if;
  if not p_force and (select net from public.trip_balances(v_row.trip_id) where member_id = p_member) <> 0 then
    raise exception 'OUTSTANDING_BALANCE' using errcode = 'P0001';
  end if;
  update public.trip_members set removed_at = now() where id = p_member and removed_at is null;
  return 'removed';
end $$;

create function public.restore_participant(p_member uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_trip uuid;
begin
  select trip_id into v_trip from public.trip_members where id = p_member;
  if not found then raise exception 'NOT_FOUND' using errcode = 'P0001'; end if;
  perform private.require_creator(v_trip);
  update public.trip_members set removed_at = null where id = p_member;
exception when unique_violation then
  raise exception 'NAME_TAKEN' using errcode = 'P0001';
end $$;

-- For a friend who changed phone or cleared their browser: unlinks the old
-- device so they can open the invite link again and pick their own name.
create function public.release_participant(p_member uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_row public.trip_members;
begin
  select * into v_row from public.trip_members where id = p_member;
  if not found then raise exception 'NOT_FOUND' using errcode = 'P0001'; end if;
  perform private.require_creator(v_row.trip_id);
  if v_row.user_id = auth.uid() then
    raise exception 'CANNOT_REMOVE_CREATOR' using errcode = 'P0001';
  end if;
  update public.trip_members set user_id = null, joined_at = null where id = p_member;
end $$;

-- ───────────────────────────── Invitations ─────────────────────────────
-- Callable by the service role only, i.e. from the Edge Functions, which verify
-- the user's token first and pass its id as p_user.

create function public.service_create_invitation(
  p_user uuid, p_trip uuid, p_token_hash text, p_expires_at timestamptz
) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.trips where id = p_trip and creator_id = p_user for update;
  if not found then return false; end if;
  update public.trip_invitations set revoked_at = now() where trip_id = p_trip and revoked_at is null;
  insert into public.trip_invitations (trip_id, token_hash, expires_at, created_by)
    values (p_trip, p_token_hash, p_expires_at, p_user);
  return true;
end $$;

create function public.service_revoke_invitation(p_user uuid, p_trip uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.trips where id = p_trip and creator_id = p_user for update;
  if not found then return false; end if;
  update public.trip_invitations set revoked_at = now() where trip_id = p_trip and revoked_at is null;
  return true;
end $$;

-- Validates a token hash and logs the attempt. In any 10 minutes: 30 attempts per
-- user, 20 failed attempts per IP (successes do not count, so a group on one
-- hotspot can join together).
create function private.check_invitation(p_user uuid, p_ip_key text, p_token_hash text,
  out status text, out trip_id uuid)
language plpgsql security definer set search_path = '' as $$
declare
  v_inv public.trip_invitations;
  v_since timestamptz := now() - interval '10 minutes';
begin
  delete from private.invitation_attempts where attempted_at < now() - interval '1 day';
  if (select count(*) from private.invitation_attempts a
       where a.user_id = p_user and a.attempted_at > v_since) >= 30
     or (select count(*) from private.invitation_attempts a
          where a.ip_key = p_ip_key and not a.succeeded and a.attempted_at > v_since) >= 20 then
    status := 'rate_limited';
    return;
  end if;
  select * into v_inv from public.trip_invitations i where i.token_hash = p_token_hash;
  if not found or v_inv.revoked_at is not null then
    status := 'invalid';
  elsif v_inv.expires_at <= now() then
    status := 'expired';
  else
    status := 'ok';
    trip_id := v_inv.trip_id;
  end if;
  insert into private.invitation_attempts (user_id, ip_key, succeeded)
    values (p_user, p_ip_key, status = 'ok');
end $$;
revoke execute on function private.check_invitation(uuid, text, text) from public, anon, authenticated;

create function public.service_preview_invitation(p_user uuid, p_ip_key text, p_token_hash text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_check record;
begin
  select * into v_check from private.check_invitation(p_user, p_ip_key, p_token_hash);
  if v_check.status <> 'ok' then return jsonb_build_object('status', v_check.status); end if;
  return (select jsonb_build_object('status', 'ok',
      'trip', jsonb_build_object('id', t.id, 'name', t.name, 'destination', t.destination,
                                 'start_date', t.start_date, 'end_date', t.end_date),
      'already_member', exists (select 1 from public.trip_members m
         where m.trip_id = t.id and m.user_id = p_user and m.removed_at is null),
      'unclaimed', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'name', m.display_name)
                      order by m.created_at, m.id), '[]')
         from public.trip_members m
        where m.trip_id = t.id and m.user_id is null and m.removed_at is null))
    from public.trips t where t.id = v_check.trip_id);
end $$;

-- Either claims a name the creator added (p_member) or joins under a new one.
create function public.service_join_trip(
  p_user uuid, p_ip_key text, p_token_hash text, p_name text, p_member uuid default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_check record;
  v_existing public.trip_members;
  v_name text := btrim(p_name);
begin
  select * into v_check from private.check_invitation(p_user, p_ip_key, p_token_hash);
  if v_check.status <> 'ok' then return jsonb_build_object('status', v_check.status); end if;
  perform 1 from public.trip_activity where trip_id = v_check.trip_id for update;

  select * into v_existing from public.trip_members
   where trip_id = v_check.trip_id and user_id = p_user;
  if found then
    if v_existing.removed_at is not null then return jsonb_build_object('status', 'removed'); end if;
    return jsonb_build_object('status', 'ok', 'trip_id', v_check.trip_id);
  end if;

  if p_member is not null then
    select display_name into v_name from public.trip_members
     where id = p_member and trip_id = v_check.trip_id and user_id is null and removed_at is null;
    if not found then return jsonb_build_object('status', 'name_taken'); end if;
  elsif v_name is null or char_length(v_name) not between 1 and 40 then
    return jsonb_build_object('status', 'invalid_name');
  elsif exists (select 1 from public.trip_members where trip_id = v_check.trip_id
                 and lower(display_name) = lower(v_name) and removed_at is null) then
    return jsonb_build_object('status', 'name_taken');
  elsif (select count(*) from public.trip_members where trip_id = v_check.trip_id) >= 100 then
    return jsonb_build_object('status', 'trip_full');
  end if;

  insert into public.profiles (id, display_name) values (p_user, v_name)
    on conflict (id) do nothing;
  if p_member is not null then
    update public.trip_members set user_id = p_user, joined_at = now() where id = p_member;
  else
    insert into public.trip_members (trip_id, user_id, display_name, joined_at)
      values (v_check.trip_id, p_user, v_name, now());
  end if;
  return jsonb_build_object('status', 'ok', 'trip_id', v_check.trip_id);
end $$;

-- ───────────────────────────── Privileges ─────────────────────────────

revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function
  public.trip_balances(uuid), public.my_trips(), public.trip_overview(uuid, text),
  public.list_expenses(uuid, text, uuid, timestamptz, timestamptz, text, boolean, timestamptz, uuid, integer, uuid),
  public.save_expense(uuid, uuid, text, text, bigint, text, uuid, timestamptz, text, jsonb, integer),
  public.delete_expense(uuid),
  public.record_settlement(uuid, uuid, uuid, uuid, bigint, date, text, boolean),
  public.reverse_settlement(uuid),
  public.create_trip(uuid, text, text, date, date, text, text, text, text[]),
  public.add_participant(uuid, text), public.rename_participant(uuid, text),
  public.remove_participant(uuid, boolean), public.restore_participant(uuid),
  public.release_participant(uuid)
  to authenticated;
grant execute on function
  public.service_create_invitation(uuid, uuid, text, timestamptz),
  public.service_revoke_invitation(uuid, uuid),
  public.service_preview_invitation(uuid, text, text),
  public.service_join_trip(uuid, text, text, text, uuid)
  to service_role;
