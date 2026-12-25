import { useRef, useState, type FormEvent } from "react";
import { Droplets, Square, Radio, Loader2, MapPin, ArrowUpRight } from "@/components/ui/aeroIcons";
import { Link } from "react-router-dom";
import { useLiveData } from "@/hooks/useLiveData";
import { api } from "@/services/api";
import { MonitoringSelect } from "@/components/shared/MonitoringSelect";
import "./sprinklerControl.css";
type Command = {
  id: string;
  action: "pulse" | "session" | "stop";
  state: string;
  reason?: string;
  issued_at: string;
  expires_at: string;
  trigger_band?: "warning" | "danger" | null;
};
type Actuator = {
  id: string;
  name: string;
  enabled: boolean;
  online: boolean;
  can_run: boolean;
  latitude?: number | null;
  longitude?: number | null;
  auto_metric?: string | null;
  espnow_auto?: boolean;
  espnow_duration_ms?: number;
  espnow_policy?: { revision: string; enabled: boolean };
  next_run_at?: string;
  status: {
    output?: string;
    battery_v?: number;
    session_active?: boolean;
    manual_restart?: boolean;
    max_session_duration_ms?: number;
    session_burst_ms?: number | null;
    session_pause_ms?: number | null;
    espnow_paired?: boolean;
    espnow_fresh?: boolean;
    espnow_policy_rev?: string | null;
  };
  commands: Command[];
};
function toSlug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
}
const labels: Record<string, string> = {
  queued: "Menunggu pengiriman",
  dispatching: "Mengirim ke perangkat",
  published: "Menunggu balasan ESP32",
  accepted: "Perintah berjalan",
  completed: "Selesai",
  rejected: "Ditolak perangkat",
  fault: "Dihentikan pengaman",
  expired: "Balasan belum diterima",
  cancelled: "Dibatalkan",
  stopped: "Dihentikan",
};
function SprinklerCard({ actuator: a, canManage, nodeId }: {
  actuator: Actuator; canManage: boolean; nodeId: string;
}) {
  const [minutes, setMinutes] = useState("30"),
    [busy, setBusy] = useState(false),
    [stopping, setStopping] = useState(false),
    [error, setError] = useState(""),
    [confirm, setConfirm] = useState(false),
    [pending, setPending] = useState<Command | null>(null);
  const durationMs = Number(minutes) * 60000;
  const durationSupported = (a.status.max_session_duration_ms ?? 0) >= durationMs;
  const durationLabel = minutes === "60" ? "1 jam" : `${minutes} menit`;
  const burstMs = a.status.session_burst_ms;
  const burstLabel = burstMs && (burstMs % 60000 === 0 ? `${burstMs / 60000} menit` : `${burstMs / 1000} detik`);
  const latest = a.commands[0];
  const command =
    latest && (!pending || Date.parse(latest.issued_at) >= Date.parse(pending.issued_at))
      ? latest
      : pending;
  const active =
    (a.online && a.status.session_active) || (command &&
    ["queued", "dispatching", "published", "accepted"].includes(command.state) &&
    Date.parse(command.expires_at) > Date.now());
  const inFlightRef = useRef(false);
  const requestIdRef = useRef<string | null>(null);
  async function send(action: "session" | "stop") {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    if (action === "stop") setStopping(true);
    else setBusy(true);
    setError("");
    const requestId =
      action === "session"
        ? (requestIdRef.current ??= crypto.randomUUID())
        : crypto.randomUUID();
    try {
      const result = await api.post<{ command: Command }>("/v1/actuators/commands", {
        actuator_id: a.id,
        action,
        duration_ms: action === "session" ? durationMs : 0,
        request_id: requestId,
      });
      setPending((previous) =>
        !previous || Date.parse(result.command.issued_at) >= Date.parse(previous.issued_at)
          ? result.command
          : previous,
      );
      if (action === "session") requestIdRef.current = null;
      setConfirm(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Perintah belum dapat dikirim.");
    } finally {
      inFlightRef.current = false;
      if (action === "stop") setStopping(false);
      else setBusy(false);
    }
  }
  return (
    <article className="sprinkler-card">
      <div className="sprinkler-card-heading">
        <div className="sprinkler-device-icon">
          <Droplets size={24} aria-hidden="true" />
        </div>
        <div>
          <h3>{a.name}</h3>
          <p>WATERSENSE · {a.id}</p>
        </div>
        <span className={"sprinkler-connection " + (a.online ? "online" : "")}>
          <Radio size={14} aria-hidden="true" />
          {a.online ? "Terhubung" : "Offline"}
        </span>
      </div>
      <dl className="sprinkler-facts">
        <div>
          <dt>Perangkat</dt>
          <dd>{a.enabled ? "Kontrol diaktifkan" : "Belum diaktifkan admin"}</dd>
        </div>
        <div>
          <dt>Baterai</dt>
          <dd>
            {a.online && typeof a.status.battery_v === "number"
              ? `${a.status.battery_v.toFixed(1)} V`
              : "Belum tersedia"}
          </dd>
        </div>
        <div>
          <dt>Keluaran ESP32</dt>
          <dd>
            {a.online ? (a.status.output === "on" ? "Aktif" : "Mati") : "Belum terkonfirmasi"}
          </dd>
        </div>
        <div>
          <dt>Aktivasi otomatis</dt>
          <dd>{a.auto_metric && a.enabled ? (a.espnow_auto ? (a.auto_metric === "pm25_ug_m3" ? "ESP-NOW · PM2.5 estimasi" : "ESP-NOW · debu optik") : a.auto_metric === "pm25_ug_m3" ? "PM2.5 estimasi" : "Debu optik") : "Nonaktif"}</dd>
        </div>
        {a.espnow_auto && (
          <div>
            <dt>Link sensor lokal</dt>
            <dd>{!a.online ? "Belum terpantau dari web" : a.status.espnow_fresh ? "Data diterima" : a.status.espnow_paired ? "Menunggu data" : "Belum dipasangkan"}</dd>
          </div>
        )}
      </dl>
      {a.latitude != null && a.longitude != null && (
        <div className="sprinkler-map-action">
          <Link
            className="live-button secondary rounded-pill sprinkler-map-pill"
            to={`/sensor-map?node_id=${encodeURIComponent(nodeId)}&watersense=${encodeURIComponent(a.id)}`}
          >
            <MapPin size={15} aria-hidden="true" />
            <span>Lihat di peta</span>
            <ArrowUpRight size={14} aria-hidden="true" />
          </Link>
        </div>
      )}
      <div className="sprinkler-command-status" role="status" aria-live="polite">
        <strong>
          {a.online && a.status.session_active
            ? (a.status.output === "on" ? "Sesi berlangsung · menyemprot" : "Sesi berlangsung · jeda")
            : command ? labels[command.state] || command.state : a.can_run ? "Siap menerima perintah" : "Perangkat belum siap"}
        </strong>
        {command?.trigger_band && <span>Otomatis · {command.trigger_band === "danger" ? "Bahaya" : "Waspada"}</span>}
        <span>
          {!a.online
            ? "Periksa Wi-Fi dan daya WATERSENSE."
            : !a.status.manual_restart && !a.status.session_active && a.next_run_at && Date.parse(a.next_run_at) > Date.now()
              ? `Kendali berikutnya tersedia pukul ${new Date(a.next_run_at).toLocaleTimeString("id-ID")}.`
              : "Durasi dibatasi dan pompa berhenti otomatis."}
        </span>
      </div>
      {canManage ? (
        <>
          <label className="sprinkler-duration">
            Durasi sesi
            <MonitoringSelect
              label={"Durasi sesi " + a.name}
              searchable={false}
              value={minutes}
              onValueChange={(v) => {
                setMinutes(v);
                setConfirm(false);
              }}
              options={[30, 45, 60].map((value) => ({
                value: String(value),
                label: value === 60 ? "1 jam" : `${value} menit`,
              }))}
            />
          </label>
          <p className="sprinkler-readonly">
            {a.online && burstLabel && a.status.session_pause_ms != null
              ? `Total sesi mencakup siklus semprot ${burstLabel} dan jeda ${a.status.session_pause_ms / 1000} detik.`
              : "Total sesi mencakup waktu semprot dan jeda perangkat."}
            {a.online && !durationSupported && " Perbarui firmware WATERSENSE untuk menjalankan sesi."}
          </p>
          <div className="sprinkler-actions">
            <button
              type="button"
              className="live-button"
              disabled={busy || stopping || !a.can_run || !!active || !durationSupported}
              onClick={() => {
                requestIdRef.current = crypto.randomUUID();
                setConfirm(true);
              }}
            >
              <Droplets size={16} aria-hidden="true" />
              Aktifkan sprinkler
            </button>
            <button
              type="button"
              className="sprinkler-stop"
              disabled={busy || stopping || !active}
              onClick={() => void send("stop")}
            >
              <Square size={16} aria-hidden="true" />
              Hentikan
            </button>
          </div>
          {confirm && (
            <div className="sprinkler-confirm">
              <p>
                Mulai sesi semprot berjeda selama <strong>{durationLabel}</strong> pada <strong>{a.name}</strong>?
              </p>
              <div>
                <button
                  type="button"
                  className="live-button"
                  disabled={busy || stopping || !a.can_run || !!active || !durationSupported}
                  onClick={() => void send("session")}
                >
                  {busy ? <Loader2 size={16} className="animate-spin" /> : null}Ya, mulai sesi
                </button>
                <button
                  type="button"
                  className="live-button secondary"
                  disabled={busy || stopping}
                  onClick={() => {
                    requestIdRef.current = null;
                    setConfirm(false);
                  }}
                >
                  Batal
                </button>
              </div>
            </div>
          )}
        </>
      ) : (
        <p className="sprinkler-readonly">
          Kontrol memerlukan penugasan admin atau pengelola pada lokasi ini.
        </p>
      )}
      {error && (
        <p className="threshold-error" role="alert">
          {error}
        </p>
      )}
    </article>
  );
}

function SprinklerSettings({
  nodeId,
  actuators,
  pm25,
  mode,
  selectedId,
  onSelectChange,
  onCloseAdd,
  onSaved,
}: {
  nodeId: string;
  actuators: Actuator[];
  pm25: boolean;
  mode: "add" | "edit";
  selectedId?: string;
  onSelectChange?: (id: string) => void;
  onCloseAdd?: () => void;
  onSaved?: () => void;
}) {
  const [selected, setSelected] = useState(actuators[0]?.id ?? "");
  const [addName, setAddName] = useState("");
  const [addId, setAddId] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const isAdd = mode === "add";
  const activeId = selectedId ?? selected;
  const actuator = isAdd ? undefined : actuators.find((item) => item.id === activeId) ?? actuators[0];
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const element = event.currentTarget;
    const form = new FormData(element);
    const coordinate = (key: string): number | null | "invalid" => {
      const raw = String(form.get(key) || "").trim();
      if (!raw) return null;
      const value = raw.replace(",", ".");
      return /^-?\d+(\.\d+)?$/.test(value) ? Number(value) : "invalid";
    };
    const lat = coordinate("latitude");
    const lng = coordinate("longitude");
    if (lat === "invalid" || lng === "invalid") {
      setMessage("Format koordinat harus berupa angka desimal yang valid.");
      return;
    }
    const values = {
      id: actuator?.id || form.get("id"),
      node_id: nodeId,
      name: form.get("name"),
      latitude: lat,
      longitude: lng,
      enabled: isAdd ? true : form.has("enabled"),
      auto_metric: form.get("auto_metric") || null,
      espnow_auto: form.has("espnow_auto"),
      espnow_duration_ms: Number(form.get("espnow_duration_ms")) || 1800000,
    };
    if (
      values.enabled &&
      values.auto_metric &&
      (!actuator?.enabled ||
        values.auto_metric !== actuator.auto_metric ||
        values.espnow_auto !== Boolean(actuator.espnow_auto)) &&
      !window.confirm("Aktifkan semprotan otomatis saat ambang lokasi terpenuhi?")
    )
      return;
    setBusy(true);
    setMessage("");
    try {
      if (actuator) {
        await api.patch("/v1/actuators", values);
        onSaved?.();
      } else {
        await api.post("/v1/actuators", values);
        element.reset();
        setAddName("");
        setAddId("");
        onSaved?.();
      }
      setMessage(actuator ? "Pengaturan tersimpan." : "Perangkat WATERSENSE berhasil ditambahkan.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Pengaturan belum tersimpan.");
    } finally {
      setBusy(false);
    }
  }

  if (isAdd) {
    return (
      <div className="sprinkler-add-panel">
        <div className="sprinkler-add-head">
          <div>
            <h3>Tambah perangkat WATERSENSE</h3>
            <p>Masukkan identitas dan koordinat pemasangan perangkat baru pada titik ini.</p>
          </div>
          {onCloseAdd && (
            <button type="button" className="sprinkler-cancel-btn" onClick={onCloseAdd}>
              Tutup
            </button>
          )}
        </div>
        <form key="add-watersense" onSubmit={(event) => void save(event)}>
          <div className="sprinkler-field-group">
            <label>
              Nama perangkat
              <input
                name="name"
                required
                maxLength={80}
                placeholder="WATERSENSE Taman Utara"
                value={addName}
                onChange={(e) => {
                  const val = e.target.value;
                  setAddName(val);
                  if (!addId || addId === toSlug(addName)) setAddId(toSlug(val));
                }}
              />
            </label>
            <label>
              ID perangkat
              <input
                name="id"
                required
                maxLength={40}
                pattern="[a-z0-9\-]+"
                placeholder="Otomatis dari nama (mis. mist-02)"
                value={addId}
                onChange={(e) => setAddId(e.target.value)}
              />
            </label>
          </div>
          <div className="sprinkler-field-group">
            <label>
              Latitude
              <input name="latitude" inputMode="decimal" required placeholder="-7.2815" />
            </label>
            <label>
              Longitude
              <input name="longitude" inputMode="decimal" required placeholder="112.7944" />
            </label>
          </div>
          <div className="sprinkler-actions">
            <button className="live-button" disabled={busy}>
              {busy ? "Menambahkan…" : "Tambah WATERSENSE"}
            </button>
            {message && <span role="status">{message}</span>}
          </div>
        </form>
      </div>
    );
  }

  if (!actuator) return null;

  return (
    <details className="sprinkler-settings">
      <summary>Pengaturan perangkat WATERSENSE</summary>
      {actuators.length > 1 && (
        <label className="sprinkler-settings-picker">
          Pilih perangkat
          <MonitoringSelect
            label="Perangkat"
            value={actuator.id}
            disabled={busy}
            options={actuators.map((item) => ({ value: item.id, label: `${item.name} · ${item.id}` }))}
            onValueChange={(value) => {
              setSelected(value);
              onSelectChange?.(value);
              setMessage("");
            }}
          />
        </label>
      )}
      <form key={actuator.id} onSubmit={(event) => void save(event)}>
        <div className="sprinkler-field-group">
          <label>
            Nama perangkat
            <input name="name" required maxLength={80} defaultValue={actuator.name} />
          </label>
          <label>
            Aktivasi otomatis
            <MonitoringSelect
              name="auto_metric"
              label="Aktivasi otomatis"
              searchable={false}
              defaultValue={actuator.auto_metric ?? ""}
              options={[
                { value: "", label: "Nonaktif" },
                { value: "dust_ug_m3", label: "Ambang debu optik" },
                ...(pm25 ? [{ value: "pm25_ug_m3", label: "Ambang PM2.5 estimasi" }] : []),
              ]}
            />
          </label>
        </div>
        <label className="sprinkler-settings-switch">
          <input name="enabled" type="checkbox" defaultChecked={actuator.enabled} /> Izinkan kendali perangkat
        </label>
        <details className="sprinkler-advanced">
          <summary>Opsi lanjutan (koordinat &amp; ESP-NOW)</summary>
          <div className="sprinkler-advanced-body">
            <div className="sprinkler-field-group">
              <label>
                Latitude
                <input name="latitude" inputMode="decimal" required defaultValue={actuator.latitude ?? ""} />
              </label>
              <label>
                Longitude
                <input name="longitude" inputMode="decimal" required defaultValue={actuator.longitude ?? ""} />
              </label>
            </div>
            <label className="sprinkler-settings-switch">
              <input name="espnow_auto" type="checkbox" defaultChecked={actuator.espnow_auto} /> Otomatis lewat ESP-NOW
            </label>
            <label>
              Durasi otomatis ESP-NOW
              <MonitoringSelect
                name="espnow_duration_ms"
                label="Durasi otomatis ESP-NOW"
                searchable={false}
                defaultValue={String(actuator.espnow_duration_ms ?? 1800000)}
                options={[
                  { value: "1800000", label: "30 menit" },
                  { value: "2700000", label: "45 menit" },
                  { value: "3600000", label: "1 jam" },
                ]}
              />
            </label>
            {actuator.espnow_policy && (
              <div className="sprinkler-settings-picker">
                <button
                  type="button"
                  className="live-button secondary"
                  onClick={async () => {
                    try {
                      const result = await api.get<{ actuators: Actuator[] }>(
                        `/v1/actuators?node_id=${encodeURIComponent(nodeId)}`,
                      );
                      const policy = result.actuators.find((item) => item.id === actuator.id)?.espnow_policy;
                      if (!policy) throw new Error("Profil tidak tersedia.");
                      await navigator.clipboard.writeText(`POLICY ${JSON.stringify(policy)}`);
                      setMessage("Profil disalin. Tempel di Serial Monitor WATERSENSE dengan newline.");
                    } catch {
                      setMessage("Profil belum bisa disalin. Coba lagi.");
                    }
                  }}
                >
                  Salin profil ESP-NOW untuk USB
                </button>
                <p className="sprinkler-readonly">
                  {actuator.online && actuator.status.espnow_policy_rev === actuator.espnow_policy.revision
                    ? "Profil terbaru tersimpan di perangkat."
                    : "Sinkronkan lewat MQTT atau masukkan profil terbaru lewat USB."}
                </p>
              </div>
            )}
          </div>
        </details>
        <div className="sprinkler-actions">
          <button className="live-button" disabled={busy}>
            {busy ? "Menyimpan…" : "Simpan pengaturan WATERSENSE"}
          </button>
          {message && <span role="status">{message}</span>}
        </div>
      </form>
    </details>
  );
}
export function SprinklerControl({ nodeId, nodeName }: { nodeId: string; nodeName?: string }) {
  const [adding, setAdding] = useState(false);
  const [selectedId, setSelectedId] = useState("");
  const data = useLiveData<{ actuators: Actuator[]; can_manage: boolean; can_register: boolean; pm25_validated: boolean }>(
    `/v1/actuators?node_id=${encodeURIComponent(nodeId)}`,
    10000,
  );
  const actuators = data.data?.actuators ?? [];
  const activeActuator = actuators.find((a) => a.id === selectedId) ?? actuators[0];
  return (
    <section className="sprinkler-section" aria-labelledby="sprinkler-heading">
      <header>
        <div>
          <h2 id="sprinkler-heading">Kendali sprinkler</h2>
          <p>Aktifkan WATERSENSE pada area yang menjadi tanggung jawab Anda.</p>
        </div>
        <div className="sprinkler-header-actions">
          {data.data?.can_register && (
            <button
              type="button"
              className="live-button"
              onClick={() => setAdding((v) => !v)}
            >
              {adding ? "Tutup form" : "+ Tambah WATERSENSE"}
            </button>
          )}
        </div>
      </header>
      {adding && data.data?.can_register && (
        <SprinklerSettings
          key={`${nodeId}-add`}
          nodeId={nodeId}
          actuators={data.data.actuators}
          pm25={data.data.pm25_validated}
          mode="add"
          onCloseAdd={() => setAdding(false)}
          onSaved={() => {
            data.refresh();
          }}
        />
      )}
      {data.loading && !data.data ? (
        <div className="aero-skeleton-panel" role="status" aria-label="Memeriksa perangkat WATERSENSE">
          <div className="aero-skeleton aero-skeleton-title" />
          <div className="aero-skeleton-grid">
            <div className="aero-skeleton aero-skeleton-card" />
            <div className="aero-skeleton aero-skeleton-card" />
          </div>
        </div>
      ) : data.error ? (
        <div role="alert" className="sprinkler-empty">
          <Droplets size={24} aria-hidden="true" />
          <div>
            <h3>Status WATERSENSE belum bisa dimuat</h3>
            <p>{data.error}</p>
            <button type="button" className="live-button" onClick={data.refresh}>
              Coba kembali
            </button>
          </div>
        </div>
      ) : !data.data?.actuators.length ? (
        <div className="sprinkler-empty">
          <Droplets size={24} aria-hidden="true" />
          <div>
            <h3>Belum ada perangkat WATERSENSE di titik ini</h3>
            <p>
              Status koneksi, riwayat penyiraman, dan tombol kendali sprinkler akan tampil di sini
              setelah perangkat WATERSENSE didaftarkan.
            </p>
            {data.data?.can_register && !adding && (
              <button
                type="button"
                className="live-button"
                onClick={() => setAdding(true)}
              >
                + Tambah WATERSENSE
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="sprinkler-workspace">
          {actuators.length > 1 && (
            <div className="sprinkler-directory">
              <div className="sprinkler-directory-head">
                <span>Daftar perangkat node {nodeName || nodeId} ({actuators.length})</span>
                {actuators.length > 3 && activeActuator && (
                  <div className="sprinkler-directory-search">
                    <MonitoringSelect
                      label="Cari perangkat WATERSENSE"
                      searchable={true}
                      value={activeActuator.id}
                      options={actuators.map((item) => ({
                        value: item.id,
                        label: `${item.name} · ${item.id}`,
                      }))}
                      onValueChange={(value) => setSelectedId(value)}
                    />
                  </div>
                )}
              </div>
              <div className="sprinkler-directory-rows" role="listbox" aria-label="Pilih perangkat WATERSENSE">
                {actuators.map((item) => {
                  const isSelected = activeActuator?.id === item.id;
                  const metaParts = [
                    item.id,
                    item.online && typeof item.status.battery_v === "number"
                      ? `${item.status.battery_v.toFixed(1)} V`
                      : null,
                    item.online && item.status.session_active
                      ? "Menyemprot"
                      : item.enabled
                        ? "Siap"
                        : "Nonaktif",
                  ].filter(Boolean);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      className={`sprinkler-directory-row${isSelected ? " is-selected" : ""}`}
                      onClick={() => setSelectedId(item.id)}
                    >
                      <div className="sprinkler-directory-info">
                        <strong>{item.name}</strong>
                        <span>{metaParts.join(" · ")}</span>
                      </div>
                      <span className={`sprinkler-connection${item.online ? " online" : ""}`}>
                        <Radio size={13} aria-hidden="true" />
                        {item.online ? "Terhubung" : "Offline"}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {activeActuator && (
            <SprinklerCard
              key={activeActuator.id}
              actuator={activeActuator}
              canManage={data.data!.can_manage}
              nodeId={nodeId}
            />
          )}
        </div>
      )}
      {data.data?.can_register && actuators.length > 0 && (
        <SprinklerSettings
          key={nodeId}
          nodeId={nodeId}
          actuators={actuators}
          pm25={data.data.pm25_validated}
          mode="edit"
          selectedId={activeActuator?.id}
          onSelectChange={setSelectedId}
          onSaved={data.refresh}
        />
      )}
    </section>
  );
}
