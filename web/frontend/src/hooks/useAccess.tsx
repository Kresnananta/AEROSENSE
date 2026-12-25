import { createContext, useContext } from "react";

export type AccessRole = "guest" | "robot" | "viewer" | "operator" | "auditor" | "admin" | "super_admin";

export const AccessContext = createContext({
  role: "guest" as AccessRole,
  canAudit: false,
  canViewModel: false,
  canManage: false,
  canUseRobotScreen: false,
  loading: true,
  signedIn: false,
  error: "",
});
export const useAccess = () => useContext(AccessContext);

export const ROLE_LABELS: Record<AccessRole, string> = {
  guest: "Tamu",
  robot: "Robot",
  viewer: "Pengguna",
  operator: "Operator",
  auditor: "Auditor",
  admin: "Admin",
  super_admin: "Super Admin",
};
