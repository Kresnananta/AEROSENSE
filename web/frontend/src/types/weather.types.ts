export interface WeatherHour {
  time: string;
  temperature: number | null;
  humidity?: number | null;
  wind?: number | null;
  cloud?: number | null;
  rain_chance: number | null;
  rain: number | null;
  code: number | null;
  cape: number | null;
  gust: number | null;
  is_day?: boolean | null;
  source?: "BMKG" | "Open-Meteo";
  label: string;
  icon: string;
}
export interface WeatherDay {
  date: string;
  code: number | null;
  label: string;
  icon: string;
  max: number | null;
  min: number | null;
  rain: number | null;
  rain_chance: number | null;
  gust: number | null;
  uv: number | null;
  source?: "BMKG" | "Open-Meteo";
}
export interface WeatherAlert {
  type: string;
  level: "warning" | "danger";
  title: string;
  text: string;
}
export interface WeatherOutlook {
  latitude: number;
  longitude: number;
  source: string;
  hourly_step?: "3h" | "1h";
  bmkg_location?: {
    adm4?: string | null;
    name?: string | null;
    latitude?: number | null;
    longitude?: number | null;
    distance_km?: number | null;
  } | null;
  field_sources?: Record<string, "BMKG" | "Open-Meteo">;
  valid_at: string | null;
  stale?: boolean;
  current: {
    temperature: number | null;
    feels_like: number | null;
    humidity: number | null;
    rain: number | null;
    cloud: number | null;
    wind: number | null;
    wind_direction: number | null;
    gust: number | null;
    is_day: boolean;
    code: number | null;
    label: string;
    icon: string;
  };
  hourly: WeatherHour[];
  day_hours?: WeatherHour[];
  daily: WeatherDay[];
  alerts: WeatherAlert[];
}
export interface Cyclone {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  level: string;
  severity: string;
  updated_at: string | null;
  url: string | null;
}
export interface Quake {
  id: string;
  latitude: number;
  longitude: number;
  magnitude: number;
  depth: string;
  region: string;
  potential: string;
  time: string;
}
export interface FeltQuake extends Quake {
  felt: string;
  date_label?: string | null;
  time_label?: string | null;
  shakemap?: string | null;
  shakemap_url?: string | null;
}
export interface MarineWaveDay {
  date: string;
  max_height: number | null;
  direction: number | null;
  direction_label: string | null;
  category: string;
  tone: string;
}
export interface MarineWavePoint {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  time: string | null;
  wave_height: number | null;
  wave_direction: number | null;
  wave_direction_label: string | null;
  wave_period: number | null;
  category: string;
  tone: string;
  daily: MarineWaveDay[];
}
export interface MarineWaveBundle {
  source: string;
  source_url: string;
  official_warning_url: string;
  updated_at: string;
  points: MarineWavePoint[];
}
export interface Hazards {
  cyclones: Cyclone[] | null;
  quakes: Quake[] | null;
  national_quakes?: Quake[] | null;
  quake_feed?: "bmkg_web" | "bmkg_json" | null;
  latest_quake?: FeltQuake | null;
  felt_quakes?: FeltQuake[] | null;
  marine_waves?: MarineWaveBundle | null;
  sources: string[];
  updated_at: string;
}
