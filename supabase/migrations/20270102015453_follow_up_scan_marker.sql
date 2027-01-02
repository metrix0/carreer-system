-- Resume each recruiting mailbox from the last fully checked cutoff.
create table private.follow_up_scans (
  mailbox text primary key check (mailbox <> '' and mailbox = lower(btrim(mailbox))),
  scanned_through timestamptz not null check (isfinite(scanned_through))
);
alter table private.follow_up_scans enable row level security;
revoke all on private.follow_up_scans from public, anon, authenticated, service_role;
grant select, insert, update on private.follow_up_scans to service_role;

create function private.advance_follow_up_scan(p_mailbox text, p_run uuid, p_scanned_through timestamptz)
returns timestamptz language plpgsql security invoker set search_path = '' as $$
declare
  address text := lower(btrim(p_mailbox));
begin
  if address is null or address = '' or p_run is null or p_scanned_through is null
     or not isfinite(p_scanned_through) or p_scanned_through > clock_timestamp() then
    raise exception 'Valid mailbox, run and completed scan cutoff required' using errcode = '22023';
  end if;

  perform 1 from private.recruiting_claims
  where resource = 'follow-up:' || address and run_id = p_run and expires_at > clock_timestamp()
  for share;
  if not found then
    raise exception 'Active Gmail scan claim required' using errcode = '42501';
  end if;

  insert into private.follow_up_scans as marker (mailbox, scanned_through)
  values (address, p_scanned_through)
  on conflict (mailbox) do update set scanned_through = excluded.scanned_through
  where marker.scanned_through < excluded.scanned_through;

  return (select scanned_through from private.follow_up_scans where mailbox = address);
end
$$;
revoke all on function private.advance_follow_up_scan(text, uuid, timestamptz) from public, anon, authenticated;
grant execute on function private.advance_follow_up_scan(text, uuid, timestamptz) to service_role;

create function private.read_follow_up_scan()
returns timestamptz language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_owner() then
    raise exception 'Workspace owner required' using errcode = '42501';
  end if;

  return (
    select marker.scanned_through
    from vault.decrypted_secrets as secret
    join private.follow_up_scans as marker on marker.mailbox =
      lower(private.cv_text(secret.decrypted_secret::jsonb #> '{contact,recruitment_email}'))
    where secret.name = 'career_radar_candidate_answers'
  );
end
$$;
revoke all on function private.read_follow_up_scan() from public, anon, authenticated, service_role;
grant execute on function private.read_follow_up_scan() to authenticated;

create function public.get_follow_up_scan()
returns timestamptz language sql stable security invoker set search_path = '' as $$
  select private.read_follow_up_scan()
$$;
revoke all on function public.get_follow_up_scan() from public, anon, authenticated, service_role;
grant execute on function public.get_follow_up_scan() to authenticated;
