-- AEROSENSE: gateway Raspberry Pi (GRU fault detection + drift) ke Supabase.
-- Hanya menambah: tabel/fungsi baru, ae_ingest lebih toleran, dan pencabutan hak eksekusi anon.

-- 1. Kejadian kualitas data dari gateway: drift_suspected/cleared, serial_unavailable/reconnected, dll.
create table if not exists public.ae_quality_events (
  id uuid primary key default gen_random_uuid(),
  dedupe_key text not null unique,
  gateway_id text not null,
  node_id text references public.ae_nodes(id),
  event text not null check (event ~ '^[a-z0-9_]{1,64}$'),
  channel text,
  observed_at timestamptz not null,
  received_at timestamptz not null default now(),
  detail jsonb not null default '{}'::jsonb
);
create index if not exists ae_quality_events_node_time on public.ae_quality_events (node_id, observed_at desc);
alter table public.ae_quality_events enable row level security;
drop policy if exists quality_events_member on public.ae_quality_events;
create policy quality_events_member on public.ae_quality_events
  for select to authenticated using (node_id is not null and public.ae_can_read(node_id));

create or replace function public.ae_ingest_event(p jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare e ae_quality_events;
begin
 if p->>'node_id' is not null and not exists(select 1 from ae_nodes where id=p->>'node_id') then
  raise exception 'Unknown node %', p->>'node_id' using errcode='P0002';
 end if;
 insert into ae_quality_events(dedupe_key,gateway_id,node_id,event,channel,observed_at,detail)
 values(p->>'dedupe_key',p->>'gateway_id',p->>'node_id',p->>'event',p->>'channel',(p->>'observed_at')::timestamptz,coalesce(p->'detail','{}'::jsonb))
 on conflict(dedupe_key) do nothing returning * into e;
 return jsonb_build_object('event_id',e.id,'duplicate',e.id is null);
end $function$;
revoke execute on function public.ae_ingest_event(jsonb) from public, anon, authenticated;
grant execute on function public.ae_ingest_event(jsonb) to service_role;

-- 2. ae_ingest: GRU fault detection gateway adalah nowcast (horizon 0). Tanpa horizon_seconds,
--    predicted_for (NOT NULL) bernilai null dan seluruh bacaan gagal disimpan. calibration_version
--    diambil dari ae_nodes bila gateway tidak mengirimnya, agar bacaan asli bisa masuk ae_training_snapshot.
create or replace function public.ae_ingest(p jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare r ae_readings; n ae_nodes; q jsonb;
begin
 select * into strict n from ae_nodes where id=p->>'node_id' and enabled;
 q:=coalesce(p->'quality','{}'::jsonb);
 if not q ? 'calibration_version' and n.calibration_version is not null then
  q:=q||jsonb_build_object('calibration_version',n.calibration_version);
 end if;
 insert into ae_readings(node_id,boot_id,sequence,observed_at,metrics,gru,quality,raw_metrics,raw_payload,raw_sha256,processing)
 values(n.id,p->>'boot_id',(p->>'sequence')::bigint,(p->>'observed_at')::timestamptz,p->'metrics',p->'gru',q,p->'raw_metrics',p->'raw_payload',p->>'raw_sha256',coalesce(p->'processing','{}'))
 on conflict(node_id,boot_id,sequence) do nothing returning * into r;
 if r.id is null then return jsonb_build_object('duplicate',true); end if;
 if p->'gru' is not null and p->'gru'<>'null'::jsonb then
  insert into ae_model_runs(reading_id,node_id,model_version,artifact_sha256,manifest_sha256,input_features,normalized_input,input_readings,output,processed_at,predicted_for)
  values(r.id,n.id,p->'gru'->>'model_version',p->'gru'->>'artifact_sha256',p->'gru'->>'manifest_sha256',coalesce(p->'gru'->'input_features',r.metrics),p->'gru'->'normalized_input',coalesce(p->'gru'->'input_readings','[]'),p->'gru',coalesce((p->'gru'->>'processed_at')::timestamptz,now()),r.observed_at+make_interval(secs=>coalesce((p->'gru'->>'horizon_seconds')::int,0)));
 end if;
 insert into ae_latest values(n.id,r.id,r.observed_at,r.received_at,r.metrics,r.gru,r.quality)
 on conflict(node_id) do update set reading_id=excluded.reading_id,observed_at=excluded.observed_at,received_at=excluded.received_at,metrics=excluded.metrics,gru=excluded.gru,quality=excluded.quality
 where ae_latest.observed_at < excluded.observed_at;
 insert into ae_jobs(kind,dedupe_key,body) values('telemetry','reading:'||r.id,jsonb_build_object('reading_id',r.id));
 return jsonb_build_object('reading_id',r.id,'duplicate',false);
end $function$;
revoke execute on function public.ae_ingest(jsonb) from public, anon, authenticated;
grant execute on function public.ae_ingest(jsonb) to service_role;

-- 3. Advisor: fungsi trigger SECURITY DEFINER ini bisa dipanggil tanpa login lewat /rest/v1/rpc.
--    Trigger tetap berjalan; hak EXECUTE tidak diperiksa saat trigger dipicu.
revoke execute on function public.ae_sync_environment_node() from public, anon, authenticated;
