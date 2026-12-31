-- Service-only throttle for passwordless email. Store neither email nor OTP.
create table private.sign_in_email_limits (
  user_id uuid primary key,
  last_sent_at timestamptz not null,
  window_start timestamptz not null,
  sends integer not null
);
alter table private.sign_in_email_limits enable row level security;
revoke all on private.sign_in_email_limits from public, anon, authenticated;

create function private.reserve_sign_in_email(p_email text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  account record;
begin
  select u.id,u.email into account
    from auth.users u join private.owner_access o on o.email=lower(u.email)
    where o.email=lower(btrim(p_email)) and u.email_confirmed_at is not null
      and u.deleted_at is null and not u.is_sso_user and not u.is_anonymous
      and (u.banned_until is null or u.banned_until<=now());
  if not found then return null; end if;

  insert into private.sign_in_email_limits as lim values (account.id,now(),now(),1)
    on conflict (user_id) do update set last_sent_at=now(),
      window_start=case when lim.window_start<=now()-interval '1 hour' then now() else lim.window_start end,
      sends=case when lim.window_start<=now()-interval '1 hour' then 1 else lim.sends+1 end
    where lim.last_sent_at<=now()-interval '1 minute'
      and (lim.sends<6 or lim.window_start<=now()-interval '1 hour');
  if not found then return null; end if;
  return jsonb_build_object('id',account.id,'email',account.email);
end $$;
revoke all on function private.reserve_sign_in_email(text) from public, anon, authenticated;
grant usage on schema private to service_role;
grant execute on function private.reserve_sign_in_email(text) to service_role;

create function public.reserve_sign_in_email(p_email text)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.reserve_sign_in_email(p_email)
$$;
revoke all on function public.reserve_sign_in_email(text) from public, anon, authenticated;
grant execute on function public.reserve_sign_in_email(text) to service_role;
