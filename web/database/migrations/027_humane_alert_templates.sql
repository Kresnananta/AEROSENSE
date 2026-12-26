-- 027_humane_alert_templates.sql
-- Humane, caring, threshold-aware WhatsApp & AERO-BOT alert templates for ordinary citizens.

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
  val_text text;
  high_text text;
  aid uuid;
  count_alerts int := 0;
  metric_label text;
  metric_spoken text;
  metric_emoji text;
  level_emoji text;
  level_title text;
  level_lead text;
  tips_block text;
  closing_line text;
  wib_time text;
  wa_message text;
  robot_text text;
  robot_face text;
  is_danger boolean;
  n public.ae_nodes;
begin
  select * into strict r from public.ae_readings where id = p_reading;
  select * into strict n from public.ae_nodes where id = r.node_id;
  if r.observed_at < now() - interval '10 minutes' or coalesce((r.quality->>'invalid')::boolean, false) then
    return 0;
  end if;

  wib_time := public.ae_wib(r.observed_at);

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

        val_text := replace(to_char(round(val::numeric, 1), 'FM999999990.##'), '.', ',');
        high_text := replace(to_char(round(rule.high::numeric, 1), 'FM999999990.##'), '.', ',');
        is_danger :=
          (rule.danger_high is not null and val >= rule.danger_high)
          or (
            rule.danger_high is null and (
              (rule.metric in ('pm25_ug_m3', 'dust_ug_m3') and val >= 150)
              or (rule.metric = 'eco2_ppm' and val >= 2000)
              or (rule.metric = 'temperature_c' and val >= 37)
              or (rule.high > 0 and val >= rule.high * 2.5)
            )
          );

        if rule.metric in ('pm25_ug_m3', 'dust_ug_m3') then
          metric_label := case when rule.metric = 'pm25_ug_m3' then 'PM2.5' else 'Debu halus' end;
          metric_spoken := case when rule.metric = 'pm25_ug_m3' then 'PM2 koma 5' else 'debu halus' end;
          metric_emoji := '🌫️';

          if is_danger then
            level_emoji := '🚨';
            level_title := 'Peringatan Kualitas Udara';
            level_lead := format('Hai! Udara di sekitar *%s* sedang *sangat tidak sehat* saat ini 😷', n.name);
            tips_block :=
              '🛡️ *Yang bisa kamu lakukan sekarang:*' || chr(10) ||
              '• Sebaiknya tetap di dalam ruangan dan tutup pintu serta jendela rapat-rapat' || chr(10) ||
              '• Pakai masker *N95 / KN95* bila terpaksa harus keluar rumah' || chr(10) ||
              '• Tunda dulu olahraga atau aktivitas fisik di luar ruangan' || chr(10) ||
              '• Nyalakan air purifier bila ada, dan perhatikan anak-anak, lansia, atau yang punya riwayat asma';
            closing_line := 'Jaga kesehatan dan keselamatanmu ya! 💙';
            robot_face := 'danger';
            robot_text := format(
              'Aduh, hati-hati ya! Udara di sekitar %s sedang sangat tidak sehat. Kadar %s mencapai %s mikrogram per meter kubik, jauh di atas batas aman %s. Sebaiknya tetap di dalam ruangan, tutup jendela, dan pakai masker N95 atau KN95 kalau terpaksa harus keluar. Jaga kesehatan ya!',
              n.name, metric_spoken, val_text, high_text
            );
          elsif val >= 55 then
            level_emoji := '⚠️';
            level_title := 'Udara Kurang Sehat';
            level_lead := format('Hai! Kualitas udara di sekitar *%s* sedang menurun nih 🌫️', n.name);
            tips_block :=
              '🛡️ *Saran untuk aktivitasmu:*' || chr(10) ||
              '• Gunakan masker saat beraktivitas di luar ruangan' || chr(10) ||
              '• Kurangi olahraga berat di luar dan lebih sering istirahat di dalam ruangan' || chr(10) ||
              '• Tutup jendela rumah bila udara luar terasa pengap atau berdebu' || chr(10) ||
              '• Anak-anak, lansia, dan penderita asma sebaiknya tetap di dalam ruangan dulu';
            closing_line := 'Tetap jaga kondisi tubuh ya! 💙';
            robot_face := 'warning';
            robot_text := format(
              'Halo, aku izin mengingatkan ya. Udara di sekitar %s sedang kurang sehat, kadar %s terukur %s mikrogram per meter kubik. Kalau kamu mau keluar ruangan, jangan lupa pakai masker dan kurangi olahraga berat di luar ya.',
              n.name, metric_spoken, val_text
            );
          else
            level_emoji := '🟡';
            level_title := 'Waspada Kualitas Udara';
            level_lead := format('Hai! Debu halus di sekitar *%s* mulai melewati batas nyaman 🌬️', n.name);
            tips_block :=
              '🛡️ *Tips singkat buat kamu:*' || chr(10) ||
              '• Siapkan masker jika berencana berada di luar ruangan cukup lama' || chr(10) ||
              '• Hindari area padat asap kendaraan atau asap pembakaran' || chr(10) ||
              '• Perbanyak minum air putih agar tenggorokan tetap nyaman';
            closing_line := 'Semoga harimu tetap lancar dan sehat! 💙';
            robot_face := 'warning';
            robot_text := format(
              'Halo, izin mengingatkan ya. Debu halus di sekitar %s mulai naik ke angka %s mikrogram per meter kubik. Kalau mau beraktivitas lama di luar, siapkan masker dan banyak minum air putih ya.',
              n.name, val_text
            );
          end if;

        elsif rule.metric = 'eco2_ppm' then
          metric_label := 'eCO₂ (Sirkulasi Udara)';
          metric_spoken := 'karbon dioksida';
          metric_emoji := '💨';

          if is_danger then
            level_emoji := '🚨';
            level_title := 'Udara Ruangan Sangat Pengap';
            level_lead := format('Hai! Sirkulasi udara di *%s* sedang *sangat pengap* 😮‍💨', n.name);
            tips_block :=
              '🛡️ *Yang bisa kamu lakukan sekarang:*' || chr(10) ||
              '• Segera buka jendela atau pintu agar udara segar dari luar masuk' || chr(10) ||
              '• Nyalakan kipas angin atau exhaust untuk membantu sirkulasi' || chr(10) ||
              '• Ambil jeda sejenak di area terbuka bila kepala mulai terasa berat atau mengantuk';
            closing_line := 'Yuk segarkan udara di sekitarmu! 💙';
            robot_face := 'danger';
            robot_text := format(
              'Aduh, udaranya terasa pengap banget di %s! Kadar %s sudah di angka %s ppm. Yuk segera buka jendela atau pintu supaya udara segar masuk, dan istirahat sebentar kalau mulai merasa mengantuk ya.',
              n.name, metric_spoken, val_text
            );
          else
            level_emoji := '🟡';
            level_title := 'Udara Mulai Pengap';
            level_lead := format('Hai! Udara di sekitar *%s* mulai terasa kurang segar 💨', n.name);
            tips_block :=
              '🛡️ *Tips singkat buat kamu:*' || chr(10) ||
              '• Buka jendela atau ventilasi sedikit agar udara tetap berganti' || chr(10) ||
              '• Minum air putih dan regangkan badan sejenak supaya tetap fokus';
            closing_line := 'Tetap nyaman beraktivitas ya! 💙';
            robot_face := 'warning';
            robot_text := format(
              'Halo! Udara di %s mulai agak pengap dengan kadar %s di angka %s ppm. Yuk buka jendela sedikit biar udara segar masuk ya.',
              n.name, metric_spoken, val_text
            );
          end if;

        elsif rule.metric = 'tvoc_ppb' then
          metric_label := 'TVOC (Uap & Bau Kimia)';
          metric_spoken := 'uap gas organik';
          metric_emoji := '🧪';
          level_emoji := case when is_danger then '🚨' else '⚠️' end;
          level_title := 'Terdeteksi Uap / Bau Menyengat';
          level_lead := format('Hai! Sensor di *%s* mendeteksi peningkatan uap gas atau bau menyengat 🌬️', n.name);
          tips_block :=
            '🛡️ *Yang bisa kamu lakukan sekarang:*' || chr(10) ||
            '• Buka jendela atau pintu agar ruangan cepat teraliri udara segar' || chr(10) ||
            '• Menjauh dulu dari area berbau tajam seperti asap, cat, atau cairan pembersih' || chr(10) ||
            '• Gunakan masker atau pindah ke ruangan lain bila mata dan hidung terasa perih';
          closing_line := 'Utamakan kenyamanan dan kesehatanmu ya! 💙';
          robot_face := case when is_danger then 'danger' else 'warning' end;
          robot_text := format(
            'Hati-hati ya, sensorku mendeteksi peningkatan %s di sekitar %s sebesar %s ppb. Sebaiknya buka ventilasi agar udara berganti dan menjauh dulu kalau tercium bau menyengat.',
            metric_spoken, n.name, val_text
          );

        elsif rule.metric = 'temperature_c' then
          metric_label := 'Suhu Udara';
          metric_spoken := 'suhu udara';
          metric_emoji := '🌡️';
          level_emoji := case when is_danger then '🚨' else '⚠️' end;
          level_title := 'Cuaca Terasa Sangat Panas';
          level_lead := format('Hai! Suhu di sekitar *%s* sedang cukup tinggi nih ☀️', n.name);
          tips_block :=
            '🛡️ *Yang bisa kamu lakukan sekarang:*' || chr(10) ||
            '• Perbanyak minum air putih walau belum merasa haus' || chr(10) ||
            '• Pilih tempat teduh dan kurangi aktivitas fisik berat di bawah terik matahari' || chr(10) ||
            '• Gunakan pakaian yang ringan dan nyaman';
          closing_line := 'Jangan lupa minum air putih ya! 💙';
          robot_face := case when is_danger then 'danger' else 'warning' end;
          robot_text := format(
            'Wah, suhu di sekitar %s sedang panas di angka %s derajat Celsius. Jangan lupa perbanyak minum air putih dan berteduh dulu kalau beraktivitas di luar ya!',
            n.name, val_text
          );

        elsif rule.metric = 'humidity_pct' then
          metric_label := 'Kelembapan Udara';
          metric_spoken := 'kelembapan udara';
          metric_emoji := '💧';
          level_emoji := case when is_danger then '🚨' else '⚠️' end;
          level_title := 'Udara Terasa Sangat Lembap';
          level_lead := format('Hai! Kelembapan udara di sekitar *%s* sedang cukup tinggi saat ini 💧', n.name);
          tips_block :=
            '🛡️ *Tips nyaman untuk kamu:*' || chr(10) ||
            '• Buka ventilasi atau nyalakan kipas agar udara di dalam ruangan tetap mengalir' || chr(10) ||
            '• Pakai pakaian yang ringan dan mudah menyerap keringat' || chr(10) ||
            '• Jaga ruangan tetap kering agar tidak mudah berjamur atau pengap';
          closing_line := 'Semoga tetap nyaman beraktivitas ya! 💙';
          robot_face := case when is_danger then 'danger' else 'warning' end;
          robot_text := format(
            'Halo! Kelembapan udara di sekitar %s sedang tinggi di angka %s persen. Yuk buka ventilasi atau nyalakan kipas supaya ruangan terasa lebih segar dan tidak pengap ya.',
            n.name, val_text
          );

        else
          metric_label := rule.metric;
          metric_spoken := rule.metric;
          metric_emoji := '📊';
          level_emoji := case when is_danger then '🚨' else '⚠️' end;
          level_title := 'Peringatan Kondisi Lingkungan';
          level_lead := format('Hai! Kondisi lingkungan di sekitar *%s* melewati batas nyaman saat ini.', n.name);
          tips_block :=
            '🛡️ *Saran singkat buat kamu:*' || chr(10) ||
            '• Kurangi aktivitas berat di sekitar area ini untuk sementara' || chr(10) ||
            '• Pantau pembaruan terbaru di aplikasi AEROSENSE sebelum beraktivitas di luar';
          closing_line := 'Jaga kesehatan selalu ya! 💙';
          robot_face := case when is_danger then 'danger' else 'warning' end;
          robot_text := format(
            'Halo, kondisi lingkungan di sekitar %s terukur %s %s, melewati batas aman %s. Sebaiknya berhati-hati saat beraktivitas ya.',
            n.name, val_text, rule.unit, high_text
          );
        end if;

        wa_message :=
          level_emoji || ' *' || level_title || ' — ' || n.name || '*' || chr(10) || chr(10) ||
          level_lead || chr(10) ||
          metric_emoji || ' *' || metric_label || ':* *' || val_text || ' ' || rule.unit || '* _(ambang aman: ' || high_text || ' ' || rule.unit || ')_' || chr(10) ||
          '🕒 *Waktu:* ' || wib_time || chr(10) || chr(10) ||
          tips_block || chr(10) || chr(10) ||
          closing_line || chr(10) ||
          'ℹ️ Pantau kondisi terbaru: https://aerosense.me';

        perform public.ae_queue_wa(
          n,
          'alert:' || aid,
          wa_message,
          aid,
          jsonb_build_array(n.name, metric_label, val_text || ' ' || rule.unit || ' · ' || wib_time)
        );

        insert into public.ae_commands(robot_id, dedupe_key, priority, body, expires_at)
        select
          id,
          'alert:' || aid || ':' || id,
          100,
          jsonb_build_object(
            'action', 'alert',
            'text', robot_text,
            'face', robot_face,
            'severity', robot_face,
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
