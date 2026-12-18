-- Bigger milestone rewards (2026-12-18). Milestones already earned are re-priced; new ones are written by the next sync.
update xp_events set gains = case key
  when 'ms:streak4' then 50 when 'ms:streak8' then 100 when 'ms:streak12' then 150 when 'ms:streak20' then 250
  when 'ms:sessions50' then 150 when 'ms:sessions100' then 300
  when 'ms:volume100' then 25 when 'ms:volume500' then 100
  else gains end
where kind = 'milestone';
