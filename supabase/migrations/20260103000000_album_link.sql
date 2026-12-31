-- A link to a shared Google album per trip, and a smaller limit for photos kept here.

-- Only shared Google Photos and Drive links, so the button can't lead elsewhere.
-- album_by is who last set it; it has no foreign key, so people can still be removed.
alter table public.trips
  add column album_url text check (char_length(album_url) <= 500 and album_url ~
    '^https://(photos\.app\.goo\.gl/|photos\.google\.com/share/|drive\.google\.com/(drive/|file/|open\?))[^\s"<>]+$'),
  add column album_by uuid;

-- Anyone on the trip can add, change or (with null) remove it.
create function public.set_album(p_trip uuid, p_url text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.lock_trip(p_trip); -- raises NOT_FOUND for non-members
  if not private.can_write(p_trip) then
    raise exception 'TRIP_ARCHIVED' using errcode = 'P0001';
  end if;
  update public.trips set album_url = p_url, album_by = case when p_url is not null then private.my_member_id(p_trip) end
   where id = p_trip;
exception when check_violation then
  raise exception 'BAD_ALBUM_LINK' using errcode = 'P0001';
end $$;
revoke execute on function public.set_album(uuid, text) from public, anon, authenticated;
grant execute on function public.set_album(uuid, text) to authenticated;

-- As before, with 30 photos instead of 300, and unfinished uploads cleared after an hour.
create or replace function public.add_photo(p_id uuid, p_trip uuid, p_width integer, p_height integer) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.my_member_id(p_trip);
begin
  perform private.lock_trip(p_trip); -- raises NOT_FOUND for non-members
  if not private.can_write(p_trip) then
    raise exception 'TRIP_ARCHIVED' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.trip_photos where id = p_id and trip_id = p_trip and uploaded_by = v_me) then
    return; -- retry
  end if;
  -- Uploads that never finished.
  delete from public.trip_photos
   where trip_id = p_trip and not ready and created_at < now() - interval '1 hour';
  if (select count(*) from public.trip_photos where trip_id = p_trip) >= 30 then
    raise exception 'TOO_MANY_PHOTOS' using errcode = 'P0001';
  end if;
  insert into public.trip_photos (id, trip_id, uploaded_by, width, height)
    values (p_id, p_trip, v_me, p_width, p_height);
end $$;
