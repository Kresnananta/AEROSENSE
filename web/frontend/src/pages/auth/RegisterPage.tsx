import { AuthStory } from "./AuthStory";
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, Building2, ChevronDown, Eye, EyeOff, Lock, Mail, MapPin, Phone, Search, User } from "@/components/ui/aeroIcons";
import { MapContainer, TileLayer, CircleMarker, useMap } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import { ROUTES } from "@/lib/constants";
import { authService, type SignUpProfile } from "@/services/auth.service";
import { apiRequest } from "@/services/api";
import { DEMO_MODE } from "@/lib/demoMode";
import { MonitoringSelect } from "@/components/shared/MonitoringSelect";

type Place = { label: string; latitude: number; longitude: number };
const ROLES = [
  { value: "", label: "Pengguna", hint: "Melihat kondisi lingkungan, node publik, dan menerima peringatan." },
  { value: "operator", label: "Operator", hint: "Mengatur ambang peringatan dan WATERSENSE di kawasan." },
  { value: "auditor", label: "Auditor", hint: "Membaca laporan lingkungan dan detail model." },
  { value: "admin", label: "Admin", hint: "Mengelola akun, lokasi, perangkat, dan seluruh sistem." },
] as const;

function Recenter({ point }: { point: [number, number] }) {
  const map = useMap();
  useEffect(() => {
    map.invalidateSize();
    map.setView(point, 15);
  }, [map, point]);
  return null;
}

export function RegisterPage() {
  const navigate = useNavigate();
  const [showPassword, setShowPassword] = useState(false);
  const [form, setForm] = useState({
    name: "",
    email: "",
    password: "",
    organization: "",
    phone: "",
    address: "",
    requested_role: "",
    note: "",
  });
  const [profilTerbuka, setProfilTerbuka] = useState(false);
  const [koordinatTerpilih, setKoordinatTerpilih] = useState<[number, number] | null>(null);
  const [hasilAlamat, setHasilAlamat] = useState<Place[]>([]);
  const [pesanAlamat, setPesanAlamat] = useState("");
  const [sedangMencariAlamat, setSedangMencariAlamat] = useState(false);
  const [pesanStatus, setPesanStatus] = useState("");
  const [sedangMendaftar, setSedangMendaftar] = useState(false);
  const [alamatKonfirmasiTerkirim, setAlamatKonfirmasiTerkirim] = useState("");
  const ubahKolom = (kunci: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((dataSebelumnya) => ({ ...dataSebelumnya, [kunci]: e.target.value }));
  const peranTerpilih = ROLES.find((pilihan) => pilihan.value === form.requested_role)!;

  async function cariAlamat() {
    if (sedangMencariAlamat) return;
    if (form.address.trim().length < 3) return setPesanAlamat("Ketik minimal 3 huruf alamat.");
    setSedangMencariAlamat(true);
    setHasilAlamat([]);
    setKoordinatTerpilih(null);
    setPesanAlamat("");
    try {
      const { results: hasil } = await apiRequest<{ results: Place[] }>(
        "/v1/geocode?q=" + encodeURIComponent(form.address),
        {},
        false,
      );
      setHasilAlamat(hasil);
      if (hasil[0]) setKoordinatTerpilih([hasil[0].latitude, hasil[0].longitude]);
      else setPesanAlamat("Alamat belum ditemukan. Coba nama jalan dan kota, atau lewati bagian ini.");
    } catch (e) {
      setPesanAlamat(e instanceof Error ? e.message : "Pencarian alamat belum berhasil.");
    } finally {
      setSedangMencariAlamat(false);
    }
  }

  async function kirimPendaftaran(e: React.FormEvent) {
    e.preventDefault();
    setSedangMendaftar(true);
    setPesanStatus("");
    const profil: SignUpProfile = {
      organization: form.organization.trim() || undefined,
      phone: form.phone.trim() || undefined,
      address: form.address.trim() || undefined,
      ...(koordinatTerpilih
        ? { latitude: koordinatTerpilih[0], longitude: koordinatTerpilih[1] }
        : {}),
      ...(form.requested_role
        ? { requested_role: form.requested_role as SignUpProfile["requested_role"], note: form.note.trim() || undefined }
        : {}),
    };
    try {
      if (await authService.register(form.name.trim(), form.email.trim(), form.password, profil))
        navigate(ROUTES.DASHBOARD);
      else setAlamatKonfirmasiTerkirim(form.email.trim());
    } catch (err) {
      setPesanStatus(err instanceof Error ? err.message : "Pendaftaran belum berhasil.");
    } finally {
      setSedangMendaftar(false);
    }
  }

  return (
    <div className="login-page">
      <AuthStory />

      <section className="login-form-panel" aria-labelledby="register-heading">
        <div className="login-form-inner register-inner">
          <Link to={ROUTES.LOGIN} className="login-back">
            Kembali ke halaman masuk
          </Link>
          {alamatKonfirmasiTerkirim ? (
            <div className="register-sent" role="status">
              <span className="auth-status-icon"><Mail size={24} aria-hidden="true" /></span>
              <h1 id="register-heading">Periksa email Anda</h1>
              <p>
              Buka tautan konfirmasi yang dikirim ke <strong>{alamatKonfirmasiTerkirim}</strong>. Periksa folder spam jika email belum terlihat.
              </p>
              {form.requested_role && (
                <p>
                Permintaan peran <strong>{peranTerpilih.label}</strong> ditinjau setelah email dikonfirmasi.
                </p>
              )}
              <Link to={ROUTES.DASHBOARD} className="login-submit">
                Lihat kondisi udara <ArrowRight size={18} />
              </Link>
            </div>
          ) : (
            <>
              <h1 id="register-heading">Buat akun</h1>
              <form onSubmit={kirimPendaftaran} className="register-form">
                {pesanStatus && (
                  <p className="live-notice" role="alert">
                    {pesanStatus}
                  </p>
                )}
                <fieldset>
                  <legend>Akun</legend>
                  <label htmlFor="reg-name">Nama lengkap</label>
                  <div className="login-input">
                    <User size={18} />
                    <input id="reg-name" autoComplete="name" required minLength={2} maxLength={80}
                      value={form.name}                       onChange={ubahKolom("name")} placeholder="Nama Anda" />
                  </div>
                  <label htmlFor="reg-email">Email</label>
                  <div className="login-input">
                    <Mail size={18} />
                    <input id="reg-email" type="email" autoComplete="email" required
                      value={form.email} onChange={ubahKolom("email")} placeholder="nama@email.com" />
                  </div>
                  <label htmlFor="reg-password">Kata sandi</label>
                  <div className="login-input">
                    <Lock size={18} />
                    <input id="reg-password" type={showPassword ? "text" : "password"} autoComplete="new-password" required minLength={8}
                      value={form.password} onChange={ubahKolom("password")} placeholder="Minimal 8 karakter" />
                    <button
                      type="button"
                      className="password-toggle-btn"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
                      aria-pressed={showPassword}
                    >
                      {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  </div>
                </fieldset>

                <fieldset>
                  <legend>Peran</legend>
                  <label htmlFor="reg-role">Daftar sebagai</label>
                  <MonitoringSelect
                    id="reg-role"
                    className="register-select"
                    searchable={false}
                    label="Daftar sebagai"
                    value={form.requested_role}
                    options={ROLES.map((pilihan) => ({ value: pilihan.value, label: pilihan.label }))}
                    onValueChange={(value) => setForm((prev) => ({ ...prev, requested_role: value }))}
                  />
                  <p className="register-hint">{peranTerpilih.hint}</p>
                  {form.requested_role && (
                    <>
                      <p className="register-verify">
                        Akses sebagai pengguna berlaku sampai peran disetujui.
                      </p>
                      <label htmlFor="reg-note">Keterangan untuk verifikasi</label>
                      <textarea id="reg-note" className="register-note" maxLength={500} rows={3}
                        value={form.note} onChange={ubahKolom("note")}
                        placeholder="Contoh: Staf lingkungan PT X, mengelola kawasan Y." />
                    </>
                  )}
                </fieldset>

                <details className="register-profile" onToggle={(e) => setProfilTerbuka(e.currentTarget.open)}>
                  <summary>Lengkapi profil <span>(opsional)</span><ChevronDown size={16} aria-hidden="true" /></summary>
                  {profilTerbuka && (
                    <fieldset aria-label="Profil opsional">
                      <label htmlFor="reg-org">Instansi atau organisasi</label>
                      <div className="login-input">
                        <Building2 size={18} />
                        <input id="reg-org" autoComplete="organization" maxLength={120}
                          value={form.organization} onChange={ubahKolom("organization")} placeholder="Contoh: Kelurahan Keputih" />
                      </div>
                      <label htmlFor="reg-phone">Nomor telepon</label>
                      <div className="login-input">
                        <Phone size={18} />
                        <input id="reg-phone" type="tel" autoComplete="tel" inputMode="tel" maxLength={20}
                          value={form.phone} onChange={ubahKolom("phone")} placeholder="0812 3456 7890" />
                      </div>
                      <label htmlFor="reg-address">Alamat</label>
                      <div className="register-address">
                        <div className="login-input">
                          <MapPin size={18} />
                          <input id="reg-address" autoComplete="street-address" maxLength={240}
                            value={form.address} readOnly={sedangMencariAlamat}
                            onChange={(e) => {
                              ubahKolom("address")(e);
                              setHasilAlamat([]);
                              setKoordinatTerpilih(null);
                              setPesanAlamat("");
                            }}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                void cariAlamat();
                              }
                            }}
                            placeholder="Jalan, kelurahan, kota" />
                        </div>
                        <button type="button" className="register-search" onClick={cariAlamat} disabled={sedangMencariAlamat}>
                          <Search size={16} /> {sedangMencariAlamat ? "Mencari…" : "Cari"}
                        </button>
                      </div>
                      {pesanAlamat && <p className="register-hint" role="status">{pesanAlamat}</p>}
                      {hasilAlamat.length > 0 && (
                        <ul className="register-places" aria-label="Pilihan alamat">
                          {hasilAlamat.map((tempat) => (
                            <li key={tempat.label + tempat.latitude + "," + tempat.longitude}>
                              <button
                                type="button"
                                aria-pressed={koordinatTerpilih?.[0] === tempat.latitude && koordinatTerpilih?.[1] === tempat.longitude}
                                onClick={() => {
                                  setForm((dataSebelumnya) => ({ ...dataSebelumnya, address: tempat.label }));
                                  setKoordinatTerpilih([tempat.latitude, tempat.longitude]);
                                }}
                              >
                                {tempat.label}
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                      {koordinatTerpilih && <div className="register-map">
                        <MapContainer center={koordinatTerpilih} zoom={15} className="h-full w-full"
                          scrollWheelZoom={false}>
                          <TileLayer url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
                            attribution="&copy; OpenStreetMap" />
                          <Recenter point={koordinatTerpilih} />
                          <CircleMarker center={koordinatTerpilih} radius={9} pathOptions={{ color: "#0a63e8", fillOpacity: 0.6 }} />
                        </MapContainer>
                      </div>}
                      <p className="register-hint">Alamat membantu menampilkan peta di sekitar Anda.</p>
                    </fieldset>
                  )}
                </details>

                <button type="submit" className="login-submit" disabled={sedangMendaftar || sedangMencariAlamat || DEMO_MODE}>
                  {sedangMendaftar ? "Membuat akun…" : "Daftar"}
                  <ArrowRight size={18} />
                </button>
              </form>
              <p className="login-register">
                Sudah punya akun? <Link to={ROUTES.LOGIN}>Masuk</Link>
              </p>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
