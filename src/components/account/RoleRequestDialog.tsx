import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { useLiveData } from "@/hooks/useLiveData";

type Me = { role_request?: { id: string; requested_role: string; status: string; review_note?: string | null } | null };
const ROLE_LABEL: Record<string, string> = {
  operator: "Operator",
  auditor: "Auditor",
  admin: "Admin",
  robot: "Robot",
};

export function RoleRequestDialog() {
  const { user } = useAuth();
  const me = useLiveData<Me>(user ? "/v1/me" : null, 300000);
  const ref = useRef<HTMLDialogElement>(null);
  const permintaanPeran = me.data?.role_request;
  const kunciPenyimpanan = permintaanPeran
    ? "aerosense-role-" + permintaanPeran.id + "-" + permintaanPeran.status
    : "";
  const [sudahDilihat, setSudahDilihat] = useState(true);
  useEffect(() => {
    if (!kunciPenyimpanan || permintaanPeran?.status === "cancelled") return;
    try {
      setSudahDilihat(localStorage.getItem(kunciPenyimpanan) === "1");
    } catch {
      setSudahDilihat(false);
    }
  }, [kunciPenyimpanan, permintaanPeran?.status]);
  useEffect(() => {
    if (kunciPenyimpanan && !sudahDilihat && !ref.current?.open) ref.current?.showModal();
  }, [kunciPenyimpanan, sudahDilihat]);
  if (!permintaanPeran || !kunciPenyimpanan) return null;
  const tutupDialog = () => {
    try {
      localStorage.setItem(kunciPenyimpanan, "1");
    } catch {

    }
    ref.current?.close();
    setSudahDilihat(true);
  };
  const labelPeran =
    ROLE_LABEL[permintaanPeran.requested_role] || permintaanPeran.requested_role;
  return (
    <dialog
      ref={ref}
      className="role-dialog"
      aria-labelledby="role-dialog-title"
      onCancel={tutupDialog}
    >
      {permintaanPeran.status === "pending" ? (
        <>
          <h2 id="role-dialog-title">Peran {labelPeran} sedang diverifikasi</h2>
          <p>
            Tim AEROSENSE akan memeriksa data Anda dan dapat menghubungi lewat email atau telepon yang Anda
            daftarkan. Sementara itu akun Anda aktif sebagai <strong>pengguna</strong>.
          </p>
          <ul>
            <li>Melihat kondisi udara dan semua node publik, di sekitar Anda maupun di tempat lain.</li>
            <li>Membuka Hub Lingkungan dan bertanya kepada AERO-BOT.</li>
            <li>Berlangganan peringatan WhatsApp untuk node publik.</li>
          </ul>
        </>
      ) : permintaanPeran.status === "approved" ? (
        <>
          <h2 id="role-dialog-title">Peran {labelPeran} disetujui</h2>
          <p>Menu pengelolaan sesuai peran Anda sudah aktif.</p>
        </>
      ) : (
        <>
          <h2 id="role-dialog-title">Permintaan peran {labelPeran} belum disetujui</h2>
          <p>{permintaanPeran.review_note || "Akun Anda tetap aktif sebagai pengguna."}</p>
        </>
      )}
      <button type="button" className="live-button" onClick={tutupDialog} autoFocus>
        Mengerti
      </button>
    </dialog>
  );
}
