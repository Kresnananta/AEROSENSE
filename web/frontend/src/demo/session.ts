import type { User } from "@supabase/supabase-js";

export const DEMO_ACCOUNTS = [
  {
    role: "viewer",
    label: "Pengguna",
    email: "warga@demo.aerosense.test",
    password: "WargaDemo2026!",
  },
  {
    role: "robot",
    label: "Robot",
    email: "robot@demo.aerosense.test",
    password: "RobotDemo2026!",
  },
  {
    role: "operator",
    label: "Operator",
    email: "pengelola@demo.aerosense.test",
    password: "PengelolaDemo2026!",
  },
  { role: "admin", label: "Admin", email: "admin@demo.aerosense.test", password: "AdminDemo2026!" },
] as const;
const kunciSesi = "aerosense-film-demo-account";
export const DEMO_AUTH_EVENT = "aerosense-demo-auth";
export function demoUser(role: string): User {
  const akun = DEMO_ACCOUNTS.find((akunDemo) => akunDemo.role === role);
  if (!akun) throw new Error("Akun demo tidak dikenal.");
  return {
    id:
      akun.role === "admin"
        ? "demo-admin"
        : akun.role === "operator"
          ? "demo-operator"
          : akun.role === "robot"
            ? "demo-robot"
            : "demo-warga",
    aud: "authenticated",
    role: "authenticated",
    email: akun.email,
    created_at: "2026-10-18T00:00:00Z",
    app_metadata: { demo_role: akun.role },
    user_metadata: { name: `${akun.label} Demo` },
  };
}
export function getDemoUser(): User | null {
  if (typeof window === "undefined") return null;
  try {
    const role = window.sessionStorage.getItem(kunciSesi);
    return role && DEMO_ACCOUNTS.some((akun) => akun.role === role) ? demoUser(role) : null;
  } catch {
    return null;
  }
}
export function authenticateDemo(email: string, password: string) {
  const akun = DEMO_ACCOUNTS.find(
    (akunDemo) => akunDemo.email === email.trim().toLowerCase() && akunDemo.password === password,
  );
  if (!akun) throw new Error("Gunakan email dan kata sandi akun demo yang tersedia.");
  if (typeof window !== "undefined") {
    try {
      window.sessionStorage.setItem(kunciSesi, akun.role);
    } catch {}
    window.dispatchEvent(new Event(DEMO_AUTH_EVENT));
  }
  return demoUser(akun.role);
}
export function logoutDemo() {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(kunciSesi);
  } catch {}
  window.dispatchEvent(new Event(DEMO_AUTH_EVENT));
}
