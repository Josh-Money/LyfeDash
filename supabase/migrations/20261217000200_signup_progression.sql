-- Sign-up flow and progression reset (SIGNUP.md). Only workouts at or after xp_since earn XP, Gains and milestones.
alter table users
  add column xp_since timestamptz not null default now(),
  add column onboarding_step text not null default 'grow' check (onboarding_step in ('grow','goal','routines')),
  add column onboarded_at timestamptz,
  add column sync_done int,
  add column sync_total int;

alter table xp_events drop constraint xp_events_kind_check;
alter table xp_events add constraint xp_events_kind_check check (kind in ('hit','pb','goal','milestone','first'));

-- Everyone, existing users included, starts again at level 1; existing users skip the flow.
delete from xp_events;
update users set xp_since = now(), onboarded_at = now(), cosmetics = '{"owned":[],"equipped":{}}', goal_history = '[]';
