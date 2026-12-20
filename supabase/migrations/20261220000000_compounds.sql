-- Compounds: one 4-week training block per user and lift. Cascades from users, so forget_user covers it.
create table if not exists compounds (
  hevy_user_id text not null references users(hevy_user_id) on delete cascade,
  lift text not null check (lift in ('squat','bench','deadlift')),
  template_id text not null,
  focus text not null check (focus in ('very','slightly','inline')),
  heavy_routine_id text not null,
  max_kg numeric not null,
  max_start_kg numeric not null,
  week int not null default 1 check (week between 1 and 4),
  misses int not null default 0 check (misses between 0 and 1),
  goal_kg numeric,
  goal_date date,
  layout jsonb not null default '{}', -- saved set layout per routine, handed back when turned off
  enabled boolean not null default true,
  last_heavy_start timestamptz, -- start of the newest heavy session counted, so a workout synced twice moves the block once
  started_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (hevy_user_id, lift)
);

alter table compounds enable row level security;

-- Block writes are logged as their own change kind.
alter table changes drop constraint if exists changes_kind_check;
alter table changes add constraint changes_kind_check check (kind in ('target','deload','hold','range','undo','compound'));
