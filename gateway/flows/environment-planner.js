function planRequests(input, settings, now = Date.now()) {
  const nodes = (input.areas || []).filter(
    (n) =>
      n.enabled === true &&
      n.coordinate_source === "robot_node" &&
      typeof n.source_node_id === "string" &&
      n.id === `node_${n.source_node_id}` &&
      Number.isFinite(n.latitude) &&
      Number.isFinite(n.longitude) &&
      Math.abs(n.latitude) <= 90 &&
      Math.abs(n.longitude) <= 180,
  );
  const cache = input.cache || [];
  const planned = [];

  const due = (provider, n) =>
    !cache.some(
      (c) =>
        c.provider === provider &&
        c.area_id === n.id &&
        Date.parse(c.refresh_after) > now + 60000 &&
        c.request_latitude === n.latitude &&
        c.request_longitude === n.longitude,
    );
  const put = (provider, source, source_url, ttl, targets, url, extra = {}) => {
    if (targets.length)
      planned.push({ json: { provider, source, source_url, ttl, targets, url, ...extra } });
  };
  for (const n of nodes) {
    const lat = n.latitude,
      lon = n.longitude,
      coords = `latitude=${lat}&longitude=${lon}`;
    if (due("openmeteo_weather", n))
      put(
        "openmeteo_weather",
        "Open-Meteo / model cuaca",
        "https://open-meteo.com/en/docs",
        3600,
        [n],
        `https://api.open-meteo.com/v1/forecast?${coords}&current=temperature_2m,relative_humidity_2m,precipitation,wind_speed_10m,weather_code&hourly=soil_temperature_0cm,soil_moisture_0_to_1cm,precipitation,precipitation_probability,weather_code&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,uv_index_max&cell_selection=nearest&past_days=3&forecast_days=2&timezone=Asia%2FJakarta`,
      );
    if (due("openmeteo_air", n))
      put(
        "openmeteo_air",
        "Open-Meteo / CAMS global",
        "https://open-meteo.com/en/docs/air-quality-api",
        10800,
        [n],
        `https://air-quality-api.open-meteo.com/v1/air-quality?${coords}&domains=cams_global&current=pm2_5,pm10,carbon_monoxide,nitrogen_dioxide,sulphur_dioxide,ozone&hourly=pm2_5&past_days=1&forecast_days=1&timezone=Asia%2FJakarta`,
      );
    if (due("openmeteo_flood", n))
      put(
        "openmeteo_flood",
        "Open-Meteo / GloFAS",
        "https://open-meteo.com/en/docs/flood-api",
        86400,
        [n],
        `https://flood-api.open-meteo.com/v1/flood?${coords}&daily=river_discharge&forecast_days=3`,
      );
    if (settings.soilgrids_enabled === true && due("soilgrids", n))
      put(
        "soilgrids",
        "ISRIC SoilGrids",
        "https://isric.org/explore/soilgrids",
        2592000,
        [n],
        `https://rest.isric.org/soilgrids/v2.0/properties/query?lon=${lon}&lat=${lat}&property=phh2o&property=soc&property=clay&property=sand&depth=0-5cm&value=mean`,
      );
    const adm4 = settings.bmkg_adm4_by_area?.[n.id];
    if (
      typeof adm4 === "string" &&
      /^\d{2}\.\d{2}\.\d{2}\.\d{4}$/.test(adm4) &&
      due("bmkg_weather", n)
    )
      put(
        "bmkg_weather",
        "BMKG",
        "https://www.bmkg.go.id/cuaca/prakiraan-cuaca",
        3600,
        [n],
        `https://www.bmkg.go.id/publik/cuaca/${adm4}`,
      );
    if (settings.iqair_enabled === true && due("iqair", n))
      put(
        "iqair",
        "IQAir / AirVisual",
        "https://www.iqair.com/",
        7200,
        [n],
        `https://api.airvisual.com/v2/nearest_city?lat=${lat}&lon=${lon}`,
      );
  }
  put(
    "firms",
    "NASA FIRMS / VIIRS",
    "https://firms.modaps.eosdis.nasa.gov/",
    3600,
    nodes.filter((n) => due("firms", n)),
    "https://firms.modaps.eosdis.nasa.gov/data/active_fire/noaa-21-viirs-c2/csv/J2_VIIRS_C2_SouthEast_Asia_24h.csv",
    { radius_km: 50 },
  );
  put(
    "bmkg_quake",
    "BMKG",
    "https://www.bmkg.go.id/gempabumi/gempabumi-m5",
    3600,
    nodes.filter((n) => due("bmkg_quake", n)),
    "https://www.bmkg.go.id/publik/gempa/m5",
    { radius_km: 500 },
  );
  put(
    "bmkg_quake_latest",
    "BMKG",
    "https://www.bmkg.go.id/data/gempabumi",
    1800,
    nodes.filter((n) => due("bmkg_quake_latest", n)),
    "https://www.bmkg.go.id/publik/gempa",
    { radius_km: 500 },
  );
  put(
    "bmkg_quake_felt",
    "BMKG",
    "https://www.bmkg.go.id/data/gempabumi",
    1800,
    nodes.filter((n) => due("bmkg_quake_felt", n)),
    "https://www.bmkg.go.id/publik/gempa/dirasakan",
    { radius_km: 500 },
  );
  put(
    "openmeteo_marine",
    "Open-Meteo Marine",
    "https://open-meteo.com/en/docs/marine-api",
    3600,
    nodes.filter((n) => due("openmeteo_marine", n)),
    "https://marine-api.open-meteo.com/v1/marine?latitude=3.9,-1.1,-6.1,-5.5,-8.1,-6.75,-8.75,-8.5,-8.1,-2.0,2.3,-4.8,-1.6,-6.5&longitude=99.6,99.4,105.5,107.0,107.5,112.75,112.75,115.8,121.5,117.6,122.0,128.0,138.0,136.5&current=wave_height,wave_direction,wave_period&daily=wave_height_max,wave_direction_dominant&timezone=Asia%2FJakarta&forecast_days=3",
    { official_warning_url: "https://maritim.bmkg.go.id/cuaca/peringatan/gelombang" },
  );
  return planned;
}
return planRequests($input.first().json, $("Pengaturan Hub Lingkungan").first().json);
