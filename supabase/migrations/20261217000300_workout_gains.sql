-- 100 Gains welcome grant and Gains per workout logged after sign-up: new xp_events kinds.
alter table xp_events drop constraint xp_events_kind_check;
alter table xp_events add constraint xp_events_kind_check check (kind in ('hit','pb','goal','milestone','first','workout','welcome'));
