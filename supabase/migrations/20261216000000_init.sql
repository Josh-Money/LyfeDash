create table users (
  hevy_user_id text primary key,
  username text,
  profile_pic text,
  created_at timestamptz default now(),
  first_sync_at timestamptz,
  last_sync_at timestamptz,
  sync_started_at timestamptz,
  events_since timestamptz,
  tz text not null default 'UTC',
  goal_history jsonb not null default '[]',
  cosmetics jsonb not null default '{"owned":[],"equipped":{}}'
);

create table tokens (
  hevy_user_id text primary key references users(hevy_user_id) on delete cascade,
  access_token text,
  access_expires_at timestamptz,
  refresh_token text,
  refreshing_until timestamptz,
  updated_at timestamptz
);

create table sessions (
  token_hash text primary key,
  hevy_user_id text not null references users(hevy_user_id) on delete cascade,
  created_at timestamptz default now(),
  last_seen_at timestamptz default now(),
  expires_at timestamptz not null
);
create index on sessions (hevy_user_id);

create table oauth_states (
  state text primary key,
  created_at timestamptz default now()
);

create table workouts (
  hevy_user_id text not null references users(hevy_user_id) on delete cascade,
  id text,
  routine_id text,
  start_time timestamptz,
  updated_at timestamptz,
  data jsonb,
  primary key (hevy_user_id, id)
);

create table templates (
  hevy_user_id text not null references users(hevy_user_id) on delete cascade,
  id text,
  data jsonb,
  primary key (hevy_user_id, id)
);

create table routines (
  hevy_user_id text not null references users(hevy_user_id) on delete cascade,
  id text,
  data jsonb,
  updated_at timestamptz,
  enabled boolean default false,
  seen_template_ids text[] default '{}',
  writing_until timestamptz,
  primary key (hevy_user_id, id)
);

create table exercise_settings (
  hevy_user_id text not null references users(hevy_user_id) on delete cascade,
  template_id text,
  jump_kg numeric,
  stall_reset_at timestamptz,
  primary key (hevy_user_id, template_id)
);

create table changes (
  id uuid primary key default gen_random_uuid(),
  hevy_user_id text not null references users(hevy_user_id) on delete cascade,
  routine_id text,
  workout_id text,
  kind text check (kind in ('target','deload','hold','range','undo')),
  summary text,
  diff jsonb,
  conflicts jsonb default '[]',
  created_at timestamptz default now(),
  undone_at timestamptz,
  undo_of uuid
);
create index on changes (hevy_user_id, created_at desc);

create table prompts (
  id uuid primary key default gen_random_uuid(),
  hevy_user_id text not null references users(hevy_user_id) on delete cascade,
  kind text check (kind in ('stall','new_exercise','range_setup')),
  routine_id text,
  template_id text,
  payload jsonb,
  created_at timestamptz default now(),
  resolved_at timestamptz,
  resolution jsonb
);
create unique index prompts_open_uniq on prompts (hevy_user_id, kind, routine_id, coalesce(template_id, ''))
  where resolved_at is null;

create table webhook_events (
  workout_id text primary key,
  hevy_user_id text not null references users(hevy_user_id) on delete cascade,
  received_at timestamptz default now(),
  processed_at timestamptz,
  error text,
  attempts int not null default 0,
  claimed_until timestamptz
);

create table pending_writes (
  id uuid primary key default gen_random_uuid(),
  hevy_user_id text not null references users(hevy_user_id) on delete cascade,
  routine_id text,
  workout_id text,
  attempts int default 0,
  next_try_at timestamptz
);
create index on pending_writes (next_try_at);

create table xp_events (
  hevy_user_id text not null references users(hevy_user_id) on delete cascade,
  key text,
  kind text check (kind in ('hit','pb','goal','milestone')),
  gainling_id text,
  xp numeric not null default 0,
  gains int not null default 0,
  at timestamptz,
  workout_id text,
  created_at timestamptz default now(),
  primary key (hevy_user_id, key)
);

create table rate_windows (
  key text primary key,
  window_start timestamptz,
  count int
);

alter table users enable row level security;
alter table tokens enable row level security;
alter table sessions enable row level security;
alter table oauth_states enable row level security;
alter table workouts enable row level security;
alter table templates enable row level security;
alter table routines enable row level security;
alter table exercise_settings enable row level security;
alter table changes enable row level security;
alter table prompts enable row level security;
alter table webhook_events enable row level security;
alter table pending_writes enable row level security;
alter table xp_events enable row level security;
alter table rate_windows enable row level security;

-- Parameters are named so they never clash with column names; call by position or name.
create function take_rate(p_key text, p_max int, p_window_s int) returns boolean
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  insert into rate_windows as r (key, window_start, count) values (p_key, now(), 1)
  on conflict (key) do update set
    window_start = case when r.window_start + make_interval(secs => p_window_s) <= now() then now() else r.window_start end,
    count = case when r.window_start + make_interval(secs => p_window_s) <= now() then 1 else r.count + 1 end
  returning r.count into n;
  return n <= p_max;
end $$;

create function claim_refresh(p_uid text, p_lease_s int) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  update tokens set refreshing_until = now() + make_interval(secs => p_lease_s)
  where hevy_user_id = p_uid and (refreshing_until is null or refreshing_until < now());
  return found;
end $$;

create function claim_routine(p_uid text, p_routine_id text, p_lease_s int) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  update routines set writing_until = now() + make_interval(secs => p_lease_s)
  where hevy_user_id = p_uid and id = p_routine_id and (writing_until is null or writing_until < now());
  return found;
end $$;

create function release_routine(p_uid text, p_routine_id text) returns void
language plpgsql security definer set search_path = public as $$
begin
  update routines set writing_until = null where hevy_user_id = p_uid and id = p_routine_id;
end $$;

revoke all on function take_rate(text, int, int) from public, anon, authenticated;
revoke all on function claim_refresh(text, int) from public, anon, authenticated;
revoke all on function claim_routine(text, text, int) from public, anon, authenticated;
revoke all on function release_routine(text, text) from public, anon, authenticated;
grant execute on function take_rate(text, int, int) to service_role;
grant execute on function claim_refresh(text, int) to service_role;
grant execute on function claim_routine(text, text, int) to service_role;
grant execute on function release_routine(text, text) to service_role;
