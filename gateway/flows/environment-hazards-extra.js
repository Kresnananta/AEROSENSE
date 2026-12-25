// Helper normalizer untuk provider tambahan di Hub lingkungan (n8n)
// Provider: bmkg_quake_latest, bmkg_quake_felt, openmeteo_marine
function normalizeExtraProvider(provider, data, nowIso = new Date().toISOString()) {
  if (provider === "bmkg_quake_latest" || provider === "bmkg_quake_felt") {
    const raw = data?.Infogempa?.gempa;
    const rows = Array.isArray(raw) ? raw : raw ? [raw] : [];
    return rows.slice(0, 15).map((row) => {
      const [lat, lng] = String(row?.Coordinates || "").split(",").map(Number);
      const sm = typeof row?.Shakemap === "string" && /^[A-Za-z0-9._-]+\.(jpg|jpeg|png)$/i.test(row.Shakemap.trim())
        ? row.Shakemap.trim()
        : null;
      return {
        provider,
        category: "earthquake",
        magnitude: Number(String(row?.Magnitude || "").replace(",", ".")),
        depth: row?.Kedalaman || "",
        region: row?.Wilayah || "",
        potential: row?.Potensi || "",
        felt: row?.Dirasakan || "",
        latitude: Number.isFinite(lat) ? lat : null,
        longitude: Number.isFinite(lng) ? lng : null,
        observed_at: row?.DateTime || nowIso,
        shakemap: sm,
        shakemap_url: sm ? "https://cdn.bmkg.go.id/" + sm : null,
        source: "BMKG",
        source_url: "https://www.bmkg.go.id/data/gempabumi",
      };
    });
  }
  if (provider === "openmeteo_marine") {
    const names = ["Selat Malaka", "Barat Sumatra", "Selat Sunda", "Laut Jawa Barat", "Selatan Jawa Barat", "Laut Jawa (Utara Jatim)", "Selatan Jawa Timur", "Laut Bali & Selat Lombok", "Laut Flores & NTT", "Selat Makassar", "Laut Sulawesi", "Laut Banda & Maluku", "Utara Papua", "Laut Arafura"];
    const rows = Array.isArray(data) ? data : [data];
    return rows.map((row, i) => {
      const h = row?.current?.wave_height ?? null;
      const cat = h == null ? "Tidak tersedia" : h < 0.5 ? "Tenang" : h < 1.25 ? "Rendah" : h < 2.5 ? "Sedang" : h < 4 ? "Tinggi" : h < 6 ? "Sangat Tinggi" : "Ekstrem";
      return {
        provider,
        category: "marine",
        region: names[i] || ("Titik Laut " + (i + 1)),
        latitude: row?.latitude ?? null,
        longitude: row?.longitude ?? null,
        wave_height: h,
        wave_direction: row?.current?.wave_direction ?? null,
        wave_period: row?.current?.wave_period ?? null,
        category_label: cat,
        daily_max: row?.daily?.wave_height_max ?? [],
        daily_time: row?.daily?.time ?? [],
        observed_at: row?.current?.time || nowIso,
        source: "Open-Meteo Marine (CC BY 4.0)",
        source_url: "https://open-meteo.com/en/docs/marine-api",
        official_warning_url: "https://maritim.bmkg.go.id/cuaca/peringatan/gelombang",
      };
    });
  }
  return [];
}
if (typeof module !== "undefined") module.exports = { normalizeExtraProvider };
