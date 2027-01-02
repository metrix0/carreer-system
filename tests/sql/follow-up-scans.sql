begin;

set local role service_role;
do $$
declare
  address text := 'synthetic-' || gen_random_uuid()::text || '@example.com';
  scan_run uuid := gen_random_uuid();
  previous_cutoff timestamptz := now() - interval '2 hours';
  next_cutoff timestamptz := now() - interval '1 hour';
begin
  begin
    perform private.advance_follow_up_scan(address, scan_run, previous_cutoff);
    raise exception 'Scan advanced without a claim';
  exception when insufficient_privilege then null;
  end;

  assert private.recruiting_claim('follow-up:' || address, scan_run, 'acquire');
  assert private.advance_follow_up_scan(upper(address), scan_run, previous_cutoff) = previous_cutoff;
  assert private.advance_follow_up_scan(address, scan_run, next_cutoff) = next_cutoff;
  assert private.advance_follow_up_scan(address, scan_run, previous_cutoff) = next_cutoff;
  assert (select scanned_through from private.follow_up_scans where mailbox = address) = next_cutoff;

  begin
    perform private.advance_follow_up_scan(address, scan_run, now() + interval '1 hour');
    raise exception 'Future cutoff accepted';
  exception when invalid_parameter_value then null;
  end;

  assert private.recruiting_claim('follow-up:' || address, scan_run, 'release');
  begin
    perform private.advance_follow_up_scan(address, scan_run, next_cutoff);
    raise exception 'Released claim accepted';
  exception when insufficient_privilege then null;
  end;
end
$$;
reset role;

do $$
begin
  assert not has_function_privilege('anon', 'public.get_follow_up_scan()', 'execute');
  assert not has_table_privilege('authenticated', 'private.follow_up_scans', 'select');
  assert not has_function_privilege('authenticated',
    'private.advance_follow_up_scan(text,uuid,timestamptz)', 'execute');
end
$$;

set local role authenticated;
select set_config('request.jwt.claim.sub', gen_random_uuid()::text, true) is not null as set_test_identity;
do $$
begin
  begin
    perform public.get_follow_up_scan();
    raise exception 'Non-owner read accepted';
  exception when insufficient_privilege then null;
  end;
end
$$;

select 'follow-up marker checks passed' as result;
rollback;
