import { useRef, useState } from "react";
import { ChevronDown } from "@/components/ui/aeroIcons";
import { useLiveData } from "@/hooks/useLiveData";
import { api } from "@/services/api";
import { MonitoringSelect } from "@/components/shared/MonitoringSelect";

type Request = {
  id: string;
  requested_role: string;
  note: string | null;
  created_at: string;
  applicant: { name?: string; email?: string; phone?: string; organization?: string; address?: string };
};
type Queue = { requests: Request[]; locations: { id: string; nodes: string[] }[] };
const ROLES = [
  ["viewer", "Pengguna"],
  ["robot", "Robot"],
  ["operator", "Operator"],
  ["auditor", "Auditor"],
  ["admin", "Admin"],
] as const;

export function RoleRequestsPanel() {
  const antreanPermintaan = useLiveData<Queue>("/v1/role-requests", 60000);
  const [permintaanDiproses, setPermintaanDiproses] = useState<Set<string>>(() => new Set());
  const inFlightRef = useRef<Set<string>>(new Set());
  const [pesanStatus, setPesanStatus] = useState("");
  const [memberEmail, setMemberEmail] = useState("");
  const [memberLocation, setMemberLocation] = useState("");
  const [memberRole, setMemberRole] = useState("operator");
  const [memberBusy, setMemberBusy] = useState(false);
  if (antreanPermintaan.error || !antreanPermintaan.data) return null;
  async function tambahAnggota(e: React.FormEvent) {
    e.preventDefault();
    if (memberBusy) return;
    setMemberBusy(true);
    setPesanStatus("");
    try {
      await api.post("/v1/staff/members", {
        email: memberEmail.trim(),
        location_id: (memberLocation || antreanPermintaan.data?.locations[0]?.id || "").trim(),
        role: memberRole,
      });
      setPesanStatus("Anggota berhasil ditambahkan/diperbarui.");
      setMemberEmail("");
      antreanPermintaan.refresh();
    } catch (galat) {
      setPesanStatus(galat instanceof Error ? galat.message : "Gagal menambahkan anggota.");
    } finally {
      setMemberBusy(false);
    }
  }
  async function tinjauPermintaan(
    permintaan: Request,
    form: HTMLFormElement,
    action: "approve" | "reject",
  ) {
    if (inFlightRef.current.has(permintaan.id)) return;
    inFlightRef.current.add(permintaan.id);
    setPermintaanDiproses(new Set(inFlightRef.current));
    const dataForm = new FormData(form);
    setPesanStatus("");
    try {
      await api.post("/v1/role-requests/" + encodeURIComponent(permintaan.id), {
        action,
        location_id: String(dataForm.get("location") || "").trim(),
        role: dataForm.get("role"),
        note: dataForm.get("note"),
      });
      setPesanStatus(action === "approve" ? "Peran disetujui." : "Permintaan ditolak.");
      antreanPermintaan.refresh();
    } catch (galat) {
      setPesanStatus(galat instanceof Error ? galat.message : "Belum tersimpan.");
    } finally {
      inFlightRef.current.delete(permintaan.id);
      setPermintaanDiproses(new Set(inFlightRef.current));
    }
  }
  return (
    <section className="management-rules role-requests" aria-labelledby="role-requests-title">
      <h2 id="role-requests-title">Verifikasi peran</h2>
      {pesanStatus && <p role="status">{pesanStatus}</p>}
      {!antreanPermintaan.data.requests.length ? (
        <p>Tidak ada permintaan peran yang menunggu.</p>
      ) : (
        <details className="insight-disclosure role-requests-disclosure">
          <summary>
            <span>Lihat daftar permintaan peran ({antreanPermintaan.data.requests.length} menunggu)</span>
            <ChevronDown size={15} aria-hidden="true" />
          </summary>
          <div className="role-requests-list">
            {antreanPermintaan.data.requests.map((permintaan) => (
          <form
            key={permintaan.id}
            className="role-request"
            onSubmit={(e) => e.preventDefault()}
          >
            <dl>
              <dt>Pemohon</dt>
              <dd>{permintaan.applicant.name || "Tanpa nama"} · {permintaan.applicant.email}</dd>
              {permintaan.applicant.organization && (<><dt>Instansi</dt><dd>{permintaan.applicant.organization}</dd></>)}
              {permintaan.applicant.phone && (
                <>
                  <dt>Telepon</dt>
                  <dd>{permintaan.applicant.phone.startsWith("+") ? permintaan.applicant.phone : `+${permintaan.applicant.phone}`}</dd>
                </>
              )}
              {permintaan.applicant.address && (<><dt>Alamat</dt><dd>{permintaan.applicant.address}</dd></>)}
              <dt>Diminta</dt>
              <dd>{ROLES.find(([v]) => v === permintaan.requested_role)?.[1]} · {new Date(permintaan.created_at).toLocaleString("id-ID")}</dd>
              {permintaan.note && (<><dt>Keterangan</dt><dd>{permintaan.note}</dd></>)}
            </dl>
            <label>
              Lokasi
              <input name="location" list="role-locations" required pattern="[a-zA-Z0-9_-]{2,40}" placeholder="ID lokasi" />
            </label>
            <label>
              Peran yang diberikan
              <MonitoringSelect
                name="role"
                label="Peran yang diberikan"
                searchable={false}
                defaultValue={permintaan.requested_role}
                options={ROLES.map(([v, l]) => ({ value: v, label: l }))}
              />
            </label>
            <label>
              Catatan untuk pemohon
              <input name="note" maxLength={500} />
            </label>
            <div className="role-request-actions">
              <button type="button" className="live-button" disabled={permintaanDiproses.has(permintaan.id)}
                onClick={(e) => { const form = e.currentTarget.form!; if (form.reportValidity()) void tinjauPermintaan(permintaan, form, "approve"); }}>
                Setujui
              </button>
              <button type="button" className="live-button secondary" disabled={permintaanDiproses.has(permintaan.id)}
                onClick={(e) => void tinjauPermintaan(permintaan, e.currentTarget.form!, "reject")}>
                Tolak
              </button>
            </div>
          </form>
            ))}
          </div>
        </details>
      )}
      <datalist id="role-locations">
        {antreanPermintaan.data.locations.map((lokasi) => (
          <option key={lokasi.id} value={lokasi.id}>{lokasi.nodes.join(", ")}</option>
        ))}
      </datalist>
      <details className="insight-disclosure role-requests-disclosure" style={{ marginTop: 12 }}>
        <summary>
          <span>Tambah atau ubah peran anggota lewat email</span>
          <ChevronDown size={15} aria-hidden="true" />
        </summary>
        <form className="role-request" onSubmit={(e) => void tambahAnggota(e)}>
          <label>
            Email akun terdaftar
            <input
              type="email"
              required
              placeholder="nama@domain.com"
              value={memberEmail}
              onChange={(e) => setMemberEmail(e.target.value)}
            />
          </label>
          <label>
            Lokasi
            <input
              list="role-locations"
              required
              pattern="[a-zA-Z0-9_-]{2,40}"
              placeholder="ID lokasi"
              value={memberLocation || antreanPermintaan.data.locations[0]?.id || ""}
              onChange={(e) => setMemberLocation(e.target.value)}
            />
          </label>
          <label>
            Peran
            <MonitoringSelect
              label="Peran anggota baru"
              searchable={false}
              value={memberRole}
              onValueChange={setMemberRole}
              options={ROLES.map(([v, l]) => ({ value: v, label: l }))}
            />
          </label>
          <div className="role-request-actions">
            <button type="submit" className="live-button" disabled={memberBusy}>
              {memberBusy ? "Menyimpan…" : "Simpan anggota"}
            </button>
          </div>
        </form>
      </details>
    </section>
  );
}
