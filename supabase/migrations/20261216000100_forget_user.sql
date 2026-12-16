-- Hevy Developer Terms s.9 wipe in one transaction. users cascades; rate_windows is keyed by text.
create function forget_user(p_uid text) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from users where hevy_user_id = p_uid;
  delete from rate_windows where key in ('put:' || p_uid, 'sync:' || p_uid);
end $$;

revoke all on function forget_user(text) from public, anon, authenticated;
grant execute on function forget_user(text) to service_role;
