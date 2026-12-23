import { useState, type FormEvent } from "react";
import { ChevronDown, Plus, Loader2 } from "@/components/ui/aeroIcons";
import { useLiveData } from "@/hooks/useLiveData";
import { api } from "@/services/api";
import { MonitoringSelect } from "@/components/shared/MonitoringSelect";
import "./nodeRegistration.css";

type Registration = {
  locations: { id: string; name: string; can_publish: boolean }[];
  gateways: string[];
  nodes?: SensorSettings[];
};

type GatewayItem = {
  id: string;
  name: string;
  location_id: string;
  enabled: boolean;
  created_at?: string;
};

type GatewayList = {
  gateways: GatewayItem[];
  env_gateways: string[];
};

function RegistrationChoice({
  name,
  label,
  hint,
  options,
  value,
  onChange,
}: {
  name: string;
  label: string;
  hint: string;
  options: { id: string; name: string }[];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <fieldset className="node-registration-choice">
      <legend>{label}</legend>
      <p>{hint}</p>
      {options.length === 1 ? (
        <strong className="node-registration-choice-value">{options[0].name}</strong>
      ) : (
        options.map((option) => (
          <label className="node-registration-option" key={option.id}>
            <input
              type="radio"
              name={name}
              value={option.id}
              checked={value === option.id}
              onChange={() => onChange(option.id)}
              required
            />
            {option.name}
          </label>
        ))
      )}
    </fieldset>
  );
}

export function NodeRegistration({ onCreated }: { onCreated: (id: string) => void }) {
  const registration = useLiveData<Registration>("/v1/nodes/registration", 60000);
  const gatewayList = useLiveData<GatewayList>("/v1/gateways", 60000);
  const [open, setOpen] = useState(false);
  const [openGateway, setOpenGateway] = useState(false);
  const [busy, setBusy] = useState(false);
  const [gwBusy, setGwBusy] = useState(false);
  const [error, setError] = useState("");
  const [gwError, setGwError] = useState("");
  const [notice, setNotice] = useState("");
  const [createdSecret, setCreatedSecret] = useState<{ id: string; key: string } | null>(null);
  const [copiedId, setCopiedId] = useState("");
  const [location, setLocation] = useState("");
  const [gateway, setGateway] = useState("");
  const locations = registration.data?.locations || [];
  const gateways = registration.data?.gateways || [];
  const locationId = locations.length === 1
    ? locations[0].id
    : locations.find((option) => option.id === location)?.id || "";
  const gatewayId = gateways.length === 1 ? gateways[0] : gateways.includes(gateway) ? gateway : "";
  const canPublish = locations.find((l) => l.id === locationId)?.can_publish;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !locationId || !gatewayId) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const { node } = await api.post<{ node: { id: string; name: string } }>("/v1/nodes", {
        id: String(fields.get("id")).trim(),
        name: String(fields.get("name")).trim(),
        latitude: Number(fields.get("latitude")),
        longitude: Number(fields.get("longitude")),
        location_id: locationId,
        gateway_id: gatewayId,
        public_read: canPublish === true && fields.get("public_read") === "on",
      });
      form.reset();
      setOpen(false);
      setNotice(`${node.name} berhasil ditambahkan. Menunggu pembacaan dari gateway.`);
      registration.refresh();
      onCreated(node.id);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Node belum dapat ditambahkan.");
    } finally {
      setBusy(false);
    }
  }
  async function copyText(text: string, id: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((curr) => (curr === id ? "" : curr)), 2000);
    } catch {
      setGwError("Gagal menyalin ke clipboard.");
    }
  }

  async function submitGateway(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (gwBusy || !locationId) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    setGwBusy(true);
    setGwError("");
    setNotice("");
    setCreatedSecret(null);
    try {
      const res = await api.post<{ gateway: GatewayItem; secret_key: string }>("/v1/gateways", {
        id: String(fields.get("gw_id")).trim(),
        name: String(fields.get("gw_name")).trim(),
        location_id: locationId,
      });
      form.reset();
      setOpenGateway(false);
      setCreatedSecret({ id: res.gateway.id, key: res.secret_key });
      setGateway(res.gateway.id);
      setNotice(`Gateway ${res.gateway.id} berhasil ditambahkan.`);
      registration.refresh();
      gatewayList.refresh();
    } catch (failure) {
      setGwError(failure instanceof Error ? failure.message : "Gateway belum dapat ditambahkan.");
    } finally {
      setGwBusy(false);
    }
  }

  return (
    <div className="node-registration">
      <div className="node-registration-actions">
        <button
          className="btn-primary"
          type="button"
          aria-expanded={open}
          onClick={() => { setOpen(!open); setOpenGateway(false); }}
        >
          <Plus size={17} /> Tambah node
        </button>
        <button
          className="btn-secondary"
          type="button"
          aria-expanded={openGateway}
          onClick={() => { setOpenGateway(!openGateway); setOpen(false); setGwError(""); }}
        >
          <Plus size={17} /> Tambah gateway
        </button>
      </div>
      {notice && <p role="status">{notice}</p>}
      {createdSecret && (
        <div className="node-registration-form" role="status">
          <div>
            <h3>Secret key untuk {createdSecret.id}</h3>
            <p>Pasang key ini di Raspberry Pi gateway. Admin dapat melihatnya lagi di <strong>Kelola gateway</strong>.</p>
          </div>
          <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
            <code style={{ padding: "0.5rem 0.75rem", background: "rgba(0,0,0,0.06)", borderRadius: "6px", wordBreak: "break-all", flex: 1 }}>{createdSecret.key}</code>
            <button type="button" className="btn-secondary" onClick={() => copyText(createdSecret.key, "new")}>
              {copiedId === "new" ? "Tersalin" : "Copy key"}
            </button>
          </div>
        </div>
      )}
      {openGateway && (
        <form onSubmit={submitGateway} className="node-registration-form">
          <div>
            <h3>Tambah gateway baru</h3>
            <p>Daftarkan Raspberry Pi atau receiver LoRa tanpa mengubah file .env backend.</p>
          </div>
          <div className="node-registration-fields">
            <label>Nama gateway<input name="gw_name" required maxLength={100} placeholder="Contoh: Gateway Lab ITS" /></label>
            <label>ID gateway<input name="gw_id" required pattern="[a-zA-Z0-9_\-]{1,40}" maxLength={40} placeholder="Contoh: gateway-its-02" /></label>
          </div>
          {locations.length > 1 && (
            <RegistrationChoice name="gw_location" label="Lokasi gateway" hint="Lokasi pengelola gateway ini." options={locations} value={locationId} onChange={setLocation} />
          )}
          {gwError && <p role="alert">{gwError}</p>}
          <div className="node-registration-actions">
            <button type="submit" className="btn-primary" disabled={gwBusy || !locationId}>
              {gwBusy && <Loader2 size={16} className="animate-spin" />} {gwBusy ? "Menyimpan…" : "Simpan gateway"}
            </button>
            <button type="button" className="btn-secondary" disabled={gwBusy} onClick={() => setOpenGateway(false)}>Batal</button>
          </div>
        </form>
      )}
      {gatewayList.data?.gateways?.length ? (
        <GatewayManager gateways={gatewayList.data.gateways} locations={locations} onCopy={copyText} copiedId={copiedId} />
      ) : null}
      {registration.data?.nodes?.length ? (
        <SensorEditor
          nodes={registration.data.nodes}
          locations={locations}
          onSaved={onCreated}
        />
      ) : null}
      {open && (
        <form onSubmit={submit} className="node-registration-form">
          <div>
            <h3>Tambah node sensor</h3>
            <p>Daftarkan perangkat pada lokasi yang Anda kelola.</p>
          </div>
          {registration.error && <p role="alert">{registration.error}</p>}
          <div className="node-registration-fields">
            <label>
              Nama node
              <input
                name="name"
                required
                maxLength={100}
                placeholder="Contoh: Sensor Gerbang Timur"
              />
            </label>
            <label>
              ID perangkat
              <input
                name="id"
                required
                pattern="[a-zA-Z0-9_\-]{1,40}"
                maxLength={40}
                placeholder="Sesuai ID pada firmware"
              />
            </label>
            <label>
              Latitude
              <input
                name="latitude"
                type="number"
                step="any"
                min={-90}
                max={90}
                required
                placeholder="-7.28"
              />
            </label>
            <label>
              Longitude
              <input
                name="longitude"
                type="number"
                step="any"
                min={-180}
                max={180}
                required
                placeholder="112.79"
              />
            </label>
          </div>
          <fieldset className="node-registration-routing" disabled={busy}>
            <legend>Akses dan pengiriman data</legend>
            {registration.loading && !registration.data && <p role="status">Memuat lokasi dan gateway…</p>}
            {registration.data && (
              <div className="node-registration-choices">
                <RegistrationChoice
                  name="location"
                  label="Lokasi penugasan"
                  hint={locations.length
                    ? "Menentukan siapa yang dapat mengelola node ini."
                    : "Belum ada lokasi yang ditugaskan ke akun Anda."}
                  options={locations}
                  value={locationId}
                  onChange={setLocation}
                />
                <RegistrationChoice
                  name="gateway"
                  label="Gateway"
                  hint={gateways.length
                    ? "Beberapa node dapat menggunakan gateway yang sama."
                    : "Belum ada gateway terdaftar. Hubungi admin AEROSENSE."}
                  options={gateways.map((id) => ({ id, name: id }))}
                  value={gatewayId}
                  onChange={setGateway}
                />
              </div>
            )}
          </fieldset>
          {canPublish && (
            <label className="node-registration-public">
              <input key={locationId} name="public_read" type="checkbox" /> Tampilkan lokasi dan
              pembacaan untuk publik
            </label>
          )}
          <p>
            ID harus sama dengan perangkat yang mengirim data. Pendaftaran tidak membuat pembacaan
            sensor.
          </p>
          {error && <p role="alert">{error}</p>}
          <div className="node-registration-actions">
            <button
              type="submit"
              className="btn-primary"
              disabled={busy || !gatewayId || !locationId}
            >
              {busy && <Loader2 size={16} className="animate-spin" />}{" "}
              {busy ? "Menyimpan…" : "Simpan node"}
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={busy}
              onClick={() => setOpen(false)}
            >
              Batal
            </button>
          </div>
        </form>
      )}
    </div>
  );
}


type SensorSettings = {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  location_id: string;
  public_read: boolean;
};

function SensorEditor({ nodes, locations, onSaved }: {
  nodes: SensorSettings[];
  locations: Registration["locations"];
  onSaved: (id: string) => void;
}) {
  const [selected, setSelected] = useState("");
  const [savedNodes, setSavedNodes] = useState<Record<string, SensorSettings>>({});
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const current = nodes.find((item) => item.id === selected) ?? nodes[0];
  const node = savedNodes[current.id] ?? current;
  const canPublish = locations.some((location) => location.id === node.location_id && location.can_publish);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const { node: updated } = await api.patch<{ node: SensorSettings }>("/v1/nodes/" + encodeURIComponent(node.id), {
        name: data.get("name"),
        latitude: Number(data.get("latitude")),
        longitude: Number(data.get("longitude")),
        ...(canPublish ? { public_read: data.has("public_read") } : {}),
      });
      setSavedNodes((items) => ({ ...items, [updated.id]: updated }));
      setStatus("Pengaturan sensor tersimpan.");
      onSaved(node.id);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Pengaturan belum tersimpan.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="insight-disclosure">
      <summary><span>Pengaturan sensor</span><ChevronDown size={16} aria-hidden="true" /></summary>
      <div className="settings-form">
        <label>Perangkat
          <MonitoringSelect
            label="Perangkat"
            value={node.id}
            disabled={busy}
            options={nodes.map((item) => ({ value: item.id, label: `${item.name} · ${item.id}` }))}
            onValueChange={(value) => {
              setSelected(value);
              setStatus("");
              setError("");
            }}
          />
        </label>
        <form key={node.id} className="settings-form" onSubmit={save}>
          <fieldset disabled={busy}>
            <label>Nama sensor<input name="name" defaultValue={node.name} required maxLength={100} /></label>
            <label>Lintang<input name="latitude" type="number" step="any" min="-90" max="90" defaultValue={node.latitude} required /></label>
            <label>Bujur<input name="longitude" type="number" step="any" min="-180" max="180" defaultValue={node.longitude} required /></label>
            {canPublish && <label className="settings-check"><input type="checkbox" name="public_read" defaultChecked={node.public_read} /> Tampilkan sensor di peta publik</label>}
          </fieldset>
          <button className="live-button" disabled={busy}>{busy ? "Menyimpan…" : "Simpan sensor"}</button>
          {status && <p role="status">{status}</p>}
          {error && <p role="alert">{error}</p>}
        </form>
      </div>
    </details>
  );
}


function GatewayManager({
  gateways,
  locations,
  onCopy,
  copiedId,
}: {
  gateways: GatewayItem[];
  locations: Registration["locations"];
  onCopy: (text: string, id: string) => void;
  copiedId: string;
}) {
  const [secrets, setSecrets] = useState<Record<string, string>>({});
  const [loadingId, setLoadingId] = useState("");
  const [error, setError] = useState("");

  async function toggleSecret(id: string) {
    if (secrets[id]) {
      setSecrets((prev) => { const n = { ...prev }; delete n[id]; return n; });
      return;
    }
    setLoadingId(id);
    setError("");
    try {
      const res = await api.get<{ id: string; secret_key: string }>(`/v1/gateways/${encodeURIComponent(id)}/secret`);
      setSecrets((prev) => ({ ...prev, [id]: res.secret_key }));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Gagal memuat secret key.");
    } finally {
      setLoadingId("");
    }
  }

  return (
    <details className="insight-disclosure">
      <summary><span>Kelola gateway &amp; key ({gateways.length})</span><ChevronDown size={16} aria-hidden="true" /></summary>
      <div className="settings-form">
        {error && <p role="alert">{error}</p>}
        {gateways.map((gw) => {
          const isAdmin = locations.some((l) => l.id === gw.location_id && l.can_publish);
          const revealed = secrets[gw.id];
          return (
            <div key={gw.id} style={{ display: "flex", flexDirection: "column", gap: "0.4rem", padding: "0.65rem 0", borderBottom: "1px solid rgba(0,0,0,0.08)" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
                <div><strong>{gw.name}</strong> <span style={{ opacity: 0.7 }}>({gw.id})</span></div>
                {isAdmin && (
                  <div style={{ display: "flex", gap: "0.4rem" }}>
                    <button type="button" className="btn-secondary" disabled={loadingId === gw.id} onClick={() => toggleSecret(gw.id)}>
                      {loadingId === gw.id ? "Memuat…" : revealed ? "Sembunyikan" : "Tampilkan key"}
                    </button>
                    {revealed && (
                      <button type="button" className="btn-secondary" onClick={() => onCopy(revealed, gw.id)}>
                        {copiedId === gw.id ? "Tersalin" : "Copy key"}
                      </button>
                    )}
                  </div>
                )}
              </div>
              {revealed && <code style={{ padding: "0.4rem 0.6rem", background: "rgba(0,0,0,0.05)", borderRadius: "6px", wordBreak: "break-all", fontSize: "0.85em" }}>{revealed}</code>}
            </div>
          );
        })}
      </div>
    </details>
  );
}
