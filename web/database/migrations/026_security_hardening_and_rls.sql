-- Fase 1 security hardening:
-- 1. Re-query ae_nodes inside ae_queue_wa so caller-supplied composite fields are never trusted.
-- 2. Revoke EXECUTE on all public.ae_* functions (except ae_can_read) from public/anon/authenticated.
-- 3. Revoke direct SELECT on ae_environment_areas, ae_environment_area_cache, and ae_model_runs
--    from anon/authenticated (frontend accesses these solely via aerosense-api).
-- 4. Restore cache invalidation in ae_sync_environment_node() (dropped in 009).
-- 5. Update ae_evaluate() to route WhatsApp alerts through ae_queue_wa() for public-node subscribers.
--
-- Additive and idempotent: safe to re-run against existing production databases.
begin;

-- 1. Harden ae_queue_wa: preserve signature for callers like ae_daily_summary(text),
--    but re-read authoritative node flags (enabled, public_read, location_id) from public.ae_nodes.
create or replace function public.ae_queue_wa(
  p_node public.ae_nodes,
  p_key text,
  p_text text,
  p_alert uuid,
  p_vars jsonb
) returns void
language sql
security definer
set search_path = public
as $$
  insert into public.ae_jobs(kind, dedupe_key, owner_id, body)
  select
    'wa_send',
    p_key || ':' || s.phone,
    s.user_id,
    jsonb_build_object(
      'phone', s.phone,
      'text', p_text,
      'alert_id', p_alert,
      'node_id', n.id,
      'template_vars', p_vars
    )
  from public.ae_nodes n
  join public.ae_subscriptions s
    on s.node_id = n.id
   and s.active
  where n.id = p_node.id
    and n.enabled
    and (
      n.public_read
      or exists(
        select 1
        from public.ae_members m
        where m.user_id = s.user_id
          and m.location_id = n.location_id
      )
    )
  on conflict(dedupe_key) do nothing
$$;

-- 2. Tighten RLS & grants on environment areas/cache (prevents enumerating private node coords).
drop policy if exists environment_reference_read on public.ae_environment_areas;
drop policy if exists environment_reference_cache_read on public.ae_environment_area_cache;
revoke all on public.ae_environment_areas, public.ae_environment_area_cache from anon, authenticated;
grant all on public.ae_environment_areas, public.ae_environment_area_cache to service_role;

-- 3. Tighten RLS & grants on ae_model_runs (enforces canViewModel confidentiality boundary).
drop policy if exists model_runs_member on public.ae_model_runs;
revoke all on public.ae_model_runs from anon, authenticated;
grant select, insert on public.ae_model_runs to service_role;

-- 4. Restore cache invalidation in ae_sync_environment_node() when node coords or enabled change.
create or replace function public.ae_sync_environment_node()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  area_key text := 'node_' || new.id;
begin
  if tg_op = 'UPDATE' and (
    old.latitude is distinct from new.latitude or
    old.longitude is distinct from new.longitude or
    old.enabled is distinct from new.enabled
  ) then
    delete from public.ae_environment_area_cache where area_id = area_key;
  end if;

  insert into public.ae_environment_areas(
    id, name, latitude, longitude, coordinate_source, timezone, enabled, source_node_id
  ) values (
    area_key, new.name, new.latitude, new.longitude, 'robot_node', 'Asia/Jakarta', new.enabled, new.id
  )
  on conflict (source_node_id) where source_node_id is not null
  do update set
    name = excluded.name,
    latitude = excluded.latitude,
    longitude = excluded.longitude,
    enabled = excluded.enabled;
  return new;
end $$;

-- 5. Route alert WhatsApp notifications through ae_queue_wa so public-node subscribers receive alerts.
create or replace function public.ae_evaluate(p_reading uuid)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.ae_readings;
  rule public.ae_rules;
  val float8;
  aid uuid;
  count_alerts int := 0;
  message text;
  n public.ae_nodes;
begin
  select * into strict r from public.ae_readings where id = p_reading;
  select * into strict n from public.ae_nodes where id = r.node_id;
  if r.observed_at < now() - interval '10 minutes' or coalesce((r.quality->>'invalid')::boolean, false) then
    return 0;
  end if;

  for rule in
    select *
    from public.ae_rules
    where node_id = r.node_id
      and enabled
    order by id
    for update
  loop
    if rule.metric = 'pm25_ug_m3' and not n.pm25_validated then
      continue;
    end if;
    if not r.metrics ? rule.metric or jsonb_typeof(r.metrics->rule.metric) <> 'number' then
      continue;
    end if;

    val := (r.metrics->>rule.metric)::float8;
    if val <= rule.clear_below then
      update public.ae_rules set active = false where id = rule.id;
    end if;

    if val >= rule.high and (
      not rule.active
      or rule.last_alert_at is null
      or rule.last_alert_at < now() - make_interval(secs => rule.cooldown_seconds)
    ) then
      insert into public.ae_alerts(node_id, reading_id, rule_id, metric, value, threshold, unit)
      values(r.node_id, r.id, rule.id, rule.metric, val, rule.high, rule.unit)
      on conflict(reading_id, rule_id) do nothing
      returning id into aid;

      if aid is not null then
        update public.ae_rules set active = true, last_alert_at = now() where id = rule.id;
        message := format(
          'AEROSENSE: %s. %s terukur %s %s, melewati ambang operasional %s. Waktu %s. Kurangi paparan dan periksa sumber polusi. Hubungi pengelola bila kondisi memburuk.',
          n.name,
          rule.metric,
          val,
          rule.unit,
          rule.high,
          to_char(r.observed_at at time zone 'Asia/Jakarta', 'DD Mon HH24:MI') || ' WIB'
        );
        perform public.ae_queue_wa(
          n,
          'alert:' || aid,
          message,
          aid,
          jsonb_build_array(n.name, rule.metric, val || ' ' || rule.unit || ' pada ' || r.observed_at)
        );
        insert into public.ae_commands(robot_id, dedupe_key, priority, body, expires_at)
        select
          id,
          'alert:' || aid || ':' || id,
          100,
          jsonb_build_object(
            'action', 'alert',
            'text', message,
            'face', 'alert',
            'interrupt', true,
            'fallback', 'alert'
          ),
          now() + interval '5 minutes'
        from public.ae_robots
        where node_id = n.id
          and enabled
        on conflict(dedupe_key) do nothing;
        count_alerts := count_alerts + 1;
      end if;
    end if;
  end loop;

  return count_alerts;
end $$;

-- 6. Blanket-revoke EXECUTE on all public.ae_* functions (except ae_can_read) from public/anon/authenticated.
--    Covers ae_queue_wa, ae_daily_summary, ae_pair, ae_evaluate, ae_sync_environment_node, etc.
do $$
declare
  f record;
begin
  for f in
    select oid::regprocedure as signature
    from pg_proc
    where pronamespace = 'public'::regnamespace
      and proname like 'ae_%'
      and proname <> 'ae_can_read'
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.signature);
    execute format('grant execute on function %s to service_role', f.signature);
  end loop;
end $$;

revoke execute on function public.ae_can_read(text) from public, anon;
grant execute on function public.ae_can_read(text) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
