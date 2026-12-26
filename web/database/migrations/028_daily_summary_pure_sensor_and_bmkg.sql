-- 028_daily_summary_pure_sensor_and_bmkg.sql
-- Scheduled WhatsApp summary: pure AEROSENSE sensor for air quality (no CAMS/Open-Meteo air),
-- BMKG prioritized for weather + earthquakes, NASA FIRMS for fire, and adaptive per-node ae_rules.

CREATE OR REPLACE FUNCTION public.ae_daily_summary(p_slot text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  n ae_nodes;
  l ae_latest;
  rule ae_rules;
  v_metric text;
  val float8;
  status text;
  worst_rank int;
  rule_rank int;
  tip text;
  msg text;
  total int := 0;
  day text := to_char(now() at time zone 'Asia/Jakarta', 'YYYY-MM-DD');
  hr int := extract(hour from now() at time zone 'Asia/Jakarta')::int;
  part text := case
    when hr between 4 and 10 then 'PAGI'
    when hr between 11 and 14 then 'SIANG'
    when hr between 15 and 17 then 'SORE'
    else 'MALAM'
  end;
  part_emoji text := case
    when hr between 4 and 10 then '🌅'
    when hr between 11 and 14 then '☀️'
    when hr between 15 and 17 then '🌇'
    else '🌙'
  end;
  sensor_fresh boolean;
  area_key text;
  bmkg_wx_payload jsonb;
  om_wx_payload jsonb;
  fire_payload jsonb;
  quake_payload jsonb;
  wx_temp float8;
  wx_hum float8;
  wx_desc text;
  wx_rain_prob float8;
  wx_source text;
  wx_warn_title text;
  fire_count int;
  quake_line text;
  pub_lines text;
  pub_tip text;
  hook_tone text;
begin
  if p_slot not in ('pagi', 'siang', 'sore', 'malam') then
    raise exception 'slot tidak dikenal: %', p_slot;
  end if;

  for n in
    select x.* from ae_nodes x
    where x.enabled
      and exists(select 1 from ae_subscriptions s where s.node_id = x.id and s.active)
  loop
    if exists(select 1 from ae_rules where node_id = n.id and enabled and alert_band is not null) then
      continue;
    end if;

    select * into l from ae_latest where node_id = n.id;
    sensor_fresh := (l.node_id is not null and l.observed_at >= now() - interval '30 minutes');

    area_key := case
      when exists(
        select 1 from ae_environment_area_cache
        where area_id = 'node_' || n.id
          and last_attempt_at >= now() - interval '6 hours'
      ) then 'node_' || n.id
      else 'surabaya'
    end;

    -- Prioritaskan BMKG untuk cuaca; Open-Meteo hanya cadangan / peluang hujan
    select payload into bmkg_wx_payload
    from ae_environment_area_cache
    where area_id = area_key and provider = 'bmkg_weather'
      and last_attempt_at >= now() - interval '6 hours';

    select payload into om_wx_payload
    from ae_environment_area_cache
    where area_id = area_key and provider = 'openmeteo_weather'
      and last_attempt_at >= now() - interval '6 hours';

    select payload into fire_payload
    from ae_environment_area_cache
    where area_id = area_key and provider = 'firms'
      and last_attempt_at >= now() - interval '6 hours';

    select payload into quake_payload
    from ae_environment_area_cache
    where area_id = area_key and provider = 'bmkg_quake'
      and last_attempt_at >= now() - interval '6 hours';

    wx_temp := null; wx_hum := null; wx_desc := null; wx_rain_prob := null; wx_warn_title := null; wx_source := null;

    if bmkg_wx_payload is not null and jsonb_typeof(bmkg_wx_payload->'facts') = 'array' then
      select (f->>'value')::float8 into wx_temp
      from jsonb_array_elements(bmkg_wx_payload->'facts') f
      where f->>'category' = 'weather' and f->>'label' ilike 'Suhu udara%' and jsonb_typeof(f->'value') = 'number'
      limit 1;

      select (f->>'value')::float8 into wx_hum
      from jsonb_array_elements(bmkg_wx_payload->'facts') f
      where f->>'category' = 'weather' and f->>'label' ilike 'Kelembapan udara%' and jsonb_typeof(f->'value') = 'number'
      limit 1;

      select nullif(trim(f->>'value'), '') into wx_desc
      from jsonb_array_elements(bmkg_wx_payload->'facts') f
      where f->>'category' = 'weather' and f->>'label' ilike 'Kondisi cuaca%' and jsonb_typeof(f->'value') = 'string'
      limit 1;

      if wx_temp is not null or wx_desc is not null then
        wx_source := 'BMKG';
      end if;
    end if;

    if om_wx_payload is not null then
      if jsonb_typeof(om_wx_payload->'facts') = 'array' then
        if wx_temp is null then
          select (f->>'value')::float8 into wx_temp
          from jsonb_array_elements(om_wx_payload->'facts') f
          where f->>'category' = 'weather' and f->>'label' ilike 'Suhu udara%' and jsonb_typeof(f->'value') = 'number'
          limit 1;
          if wx_temp is not null and wx_source is null then
            wx_source := 'Open-Meteo (cadangan)';
          end if;
        end if;

        if wx_hum is null then
          select (f->>'value')::float8 into wx_hum
          from jsonb_array_elements(om_wx_payload->'facts') f
          where f->>'category' = 'weather' and f->>'label' ilike 'Kelembapan udara%' and jsonb_typeof(f->'value') = 'number'
          limit 1;
        end if;

        select (f->>'value')::float8 into wx_rain_prob
        from jsonb_array_elements(om_wx_payload->'facts') f
        where f->>'category' = 'weather' and f->>'label' ilike '%peluang%' and jsonb_typeof(f->'value') = 'number'
        limit 1;
      end if;
      if jsonb_typeof(om_wx_payload->'insights') = 'array' then
        select i->>'title' into wx_warn_title
        from jsonb_array_elements(om_wx_payload->'insights') i
        where i->>'category' = 'weather' and i->>'tone' in ('warning', 'danger')
        limit 1;
      end if;
    end if;

    fire_count := 0;
    if fire_payload is not null and jsonb_typeof(fire_payload->'facts') = 'array' then
      select coalesce(round((f->>'value')::numeric)::int, 0) into fire_count
      from jsonb_array_elements(fire_payload->'facts') f
      where f->>'category' = 'fire' and f->>'label' ilike '%titik panas%' and jsonb_typeof(f->'value') = 'number'
      limit 1;
    end if;

    quake_line := null;
    if quake_payload is not null and jsonb_typeof(quake_payload->'events') = 'array' then
      select '⚠️ Gempa BMKG: *M ' || replace(round((ev->>'magnitude')::numeric, 1)::text, '.', ',') || '*' ||
             coalesce(' · ' || nullif(ev->>'title', ''), '') ||
             case when jsonb_typeof(ev->'distance_km') = 'number'
               then ' (~' || round((ev->>'distance_km')::numeric)::int || ' km)'
               else '' end
      into quake_line
      from jsonb_array_elements(quake_payload->'events') ev
      where (ev->>'observed_at') ~ '^\d{4}-\d{2}-\d{2}T'
        and (ev->>'observed_at')::timestamptz >= now() - interval '24 hours'
        and jsonb_typeof(ev->'magnitude') = 'number'
      order by (ev->>'observed_at')::timestamptz desc
      limit 1;
    end if;

    -- Blok kondisi wilayah: HANYA BMKG (cuaca & gempa) + NASA FIRMS (titik panas).
    -- Kualitas udara TIDAK memakai CAMS/Open-Meteo — murni dari sensor fisik AEROSENSE.
    pub_lines := '';
    if wx_temp is not null or wx_desc is not null or wx_warn_title is not null then
      pub_lines := pub_lines || '🌡️ Cuaca (' || coalesce(wx_source, 'BMKG') || '): ' ||
        coalesce('*' || ae_num(wx_temp) || ' °C*', '') ||
        case when wx_temp is not null and wx_desc is not null then ' · ' else '' end ||
        coalesce(wx_desc, '') ||
        case when wx_hum is not null then ' · Lembap ' || round(wx_hum::numeric)::int || '%' else '' end ||
        case
          when wx_rain_prob is not null and wx_rain_prob >= 60 then ' · Peluang hujan *' || round(wx_rain_prob::numeric)::int || '%*'
          else ''
        end ||
        case when wx_warn_title is not null then chr(10) || '⚠️ Peringatan: *' || wx_warn_title || '*' else '' end ||
        chr(10);
    end if;

    if coalesce(fire_count, 0) > 0 then
      pub_lines := pub_lines || '🔥 Titik panas (NASA FIRMS): *' || fire_count || ' deteksi* (radius 50 km, 24 jam)' || chr(10);
    end if;

    if quake_line is not null then
      pub_lines := pub_lines || quake_line || chr(10);
    end if;

    pub_tip := case
      when wx_warn_title is not null then 'Waspadai cuaca ekstrem dan hindari berteduh di bawah pohon atau lapangan terbuka.'
      when wx_rain_prob is not null and wx_rain_prob >= 60 then 'Siapkan payung atau jas hujan sebelum beraktivitas di luar ya!'
      else 'Semoga harimu lancar dan tetap jaga kesehatan ya! 💙'
    end;

    msg := part_emoji || ' *RINGKASAN LINGKUNGAN · ' || part || '*' || chr(10) || '📍 ' || n.name || chr(10);
    status := null;
    tip := null;

    if not sensor_fresh then
      if pub_lines <> '' then
        hook_tone := case
          when wx_warn_title is not null or coalesce(fire_count, 0) > 0 or quake_line is not null then 'warning'
          else 'good'
        end;
        msg := ae_bot_hook('daily', hook_tone, '{}', now()) || chr(10) || chr(10) ||
          msg || '🕒 ' || ae_wib(now()) || chr(10) || chr(10) ||
          '📡 *Sensor udara AEROSENSE* belum mengirim data terbaru' || coalesce(' sejak ' || ae_wib(l.observed_at), '') || '.' || chr(10) || chr(10) ||
          '🌐 *CUACA & KEWASPADAAN WILAYAH*' || chr(10) || rtrim(pub_lines, chr(10)) || chr(10) || chr(10) || pub_tip;
      else
        msg := ae_bot_hook('stale', null, '{}', now()) || chr(10) || chr(10) ||
          msg || '🕒 ' || ae_wib(now()) || chr(10) || chr(10) ||
          '📡 Sensor AEROSENSE belum mengirim data terbaru' || coalesce(' sejak ' || ae_wib(l.observed_at), '') || '.';
      end if;
    else
      -- Evaluasi adaptif terhadap SEMUA aturan aktif milik node ini (high & danger_high)
      worst_rank := -1;
      for rule in
        select * from ae_rules where node_id = n.id and enabled
      loop
        if rule.metric = 'pm25_ug_m3' and not n.pm25_validated then
          continue;
        end if;
        if jsonb_typeof(l.metrics->rule.metric) <> 'number' then
          continue;
        end if;
        val := (l.metrics->>rule.metric)::float8;
        rule_rank := case
          when rule.danger_high is not null and val >= rule.danger_high then 2
          when val >= rule.high then 1
          else 0
        end;
        if rule_rank > worst_rank then
          worst_rank := rule_rank;
        end if;
      end loop;

      status := case
        when worst_rank = 2 then 'Bahaya'
        when worst_rank = 1 then 'Waspada'
        when worst_rank = 0 then 'Baik'
        else null
      end;

      v_metric := case
        when n.pm25_validated and jsonb_typeof(l.metrics->'pm25_ug_m3') = 'number' then 'pm25_ug_m3'
        when jsonb_typeof(l.metrics->'dust_ug_m3') = 'number' then 'dust_ug_m3'
      end;
      msg := msg || '🕒 ' || ae_wib(l.observed_at) || ' · _Sensor fisik AEROSENSE_' || chr(10) || chr(10);
      if v_metric is not null then
        val := (l.metrics->>v_metric)::float8;
        msg := msg || ae_metric_label(v_metric) || ': *' || ae_num(val) || ' µg/m³*' || coalesce(' · *' || status || '*', '') || chr(10);
      elsif status is not null then
        msg := msg || 'Status ambang node: *' || status || '*' || chr(10);
      end if;
      msg := msg || coalesce(ae_other_readings(l.metrics, v_metric), '');
      if pub_lines <> '' then
        msg := rtrim(msg, chr(10)) || chr(10) || chr(10) ||
          '🌐 *CUACA & KEWASPADAAN WILAYAH*' || chr(10) || rtrim(pub_lines, chr(10));
      end if;
      tip := case status
        when 'Bahaya' then 'Sebaiknya tetap di dalam ruangan, tutup jendela, dan pakai masker KN95/N95 bila terpaksa keluar ya! 💙'
        when 'Waspada' then 'Kurangi aktivitas berat di luar ruangan dan siapkan masker bila beraktivitas di luar ya! 💙'
        else pub_tip
      end;
      if tip is not null then msg := msg || chr(10) || chr(10) || tip; end if;
      hook_tone := case
        when status = 'Bahaya' then 'danger'
        when status = 'Waspada' or wx_warn_title is not null then 'warning'
        else 'good'
      end;
      msg := ae_bot_hook('daily', hook_tone, l.metrics, now()) || chr(10) || chr(10) || msg;
    end if;

    msg := msg || chr(10) || chr(10) || 'ℹ️ Pantau kondisi terbaru: https://aerosense.me';
    perform ae_queue_wa(n, 'daily:' || n.id || ':' || day || ':' || p_slot, msg, null, jsonb_build_array(n.name, p_slot));
    total := total + 1;
  end loop;

  return total;
end
$function$;
