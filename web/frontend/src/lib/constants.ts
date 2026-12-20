export const APP_CONFIG = {
  name: "AEROSENSE",
  description: "Air Quality Monitoring Dashboard",
  version: "0.1.0",
} as const;

export const BMKG_EARTHQUAKES_URL = "https://www.bmkg.go.id/gempabumi/gempabumi-m5";

export const ROUTES = {
  HOME: "/",
  LOGIN: "/login",
  REGISTER: "/register",
  DASHBOARD: "/dashboard",
  SENSOR_MAP: "/sensor-map",
  ANALYTICS: "/analytics",
  ESG_REPORTS: "/esg-reports",
  ALERTS: "/alerts",
  AEROBOT: "/aerobot",
  NODE_MONITORING: "/nodes",
  NODE_DETAIL: "/nodes/:id",
  SYSTEM: "/system",
  MANAGEMENT: "/management",
  ENVIRONMENT: "/environment",
  FAQ: "/faq",
  TERMS: "/terms",
  PRIVACY: "/privacy",
} as const;

export interface NavItemConfig {
  label: string;
  path: string;
  icon: string;
  badge?: string;
  badgeType?: "count" | "pill";
}

export const NAV_ITEMS: readonly NavItemConfig[] = [
  {
    label: "Ringkasan",
    path: ROUTES.DASHBOARD,
    icon: "LayoutGrid",
  },
  { label: "Cuaca & lingkungan", path: ROUTES.ENVIRONMENT, icon: "Leaf" },
  {
    label: "Tanya AERO-BOT",
    path: ROUTES.AEROBOT,
    icon: "MessageCircle",
  },
  { label: "Kelola kawasan", path: ROUTES.MANAGEMENT, icon: "Settings2" },
  {
    label: "Peta lingkungan",
    path: ROUTES.SENSOR_MAP,
    icon: "Map",
  },
  {
    label: "Riwayat & model",
    path: ROUTES.ANALYTICS,
    icon: "LineChart",
  },
  {
    label: "Laporan lingkungan",
    path: ROUTES.ESG_REPORTS,
    icon: "FileText",
  },
  {
    label: "Peringatan",
    path: ROUTES.ALERTS,
    icon: "Bell",
  },
  {
    label: "Perangkat sensor",
    path: ROUTES.NODE_MONITORING,
    icon: "Radio",
  },
] as const;

export const API_CONFIG = {
  baseUrl: import.meta.env.VITE_API_BASE_URL || "/api",
  timeout: 10000,
} as const;
