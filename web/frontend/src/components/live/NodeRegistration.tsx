import { useMemo, useState, type FormEvent, useEffect } from "react";
import { Loader2 } from "@/components/ui/aeroIcons";
import { useLiveData } from "@/hooks/useLiveData";
import { api } from "@/services/api";
import { MonitoringSelect } from "@/components/shared/MonitoringSelect";
import "./nodeRegistration.css";

type LocationOption = {
  id: string;
  name: string;
  can_publish: boolean;
};

type SensorSettings = {
  id: string;
  name: string;
  location_id: string;
  gateway_id?: string;
  latitude: number;
  longitude: number;
  public_read: boolean;
};

type Registration = {
  locations: LocationOption[];
  gateways: string[];
  nodes?: SensorSettings[];
};

type GatewayItem = {
  id: string;
  name: string;
  location_id: string;
  enabled: boolean;
  latitude?: number | null;
  longitude?: number | null;
  created_at?: string;
};

type GatewayList = {
  gateways: GatewayItem[];
  env_gateways: string[];
  can_manage_all?: boolean;
};

function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

function formatDistance(meters: number): string {
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(2)} km`;
}

function toSlug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
}

export function NodeRegistration({ onCreated }: { onCreated: (nodeId: string) => void }) {
  const registration = useLiveData<Registration>("/v1/nodes/registration", 60000);
  const gatewaysRes = useLiveData<GatewayList>("/v1/gateways", 60000);

  const [tab, setTab] = useState<"node" | "gateway">("node");
  const [notice, setNotice] = useState("");
  const [copiedId, setCopiedId] = useState("");

  // Node form state
  const [nodeName, setNodeName] = useState("");
  const [nodeIdInput, setNodeIdInput] = useState("");
  const [nodeLat, setNodeLat] = useState("");
  const [nodeLng, setNodeLng] = useState("");
  const [nodeGpsBusy, setNodeGpsBusy] = useState(false);
  const [nodeBusy, setNodeBusy] = useState(false);
  const [nodeError, setNodeError] = useState("");
  const [selectedLocation, setLocation] = useState("");
  const [selectedGateway, setGateway] = useState("");

  // Inline create location state
  const [creatingLocation, setCreatingLocation] = useState(false);
  const [newLocName, setNewLocName] = useState("");
  const [newLocId, setNewLocId] = useState("");
  const [locBusy, setLocBusy] = useState(false);
  const [locError, setLocError] = useState("");

  // Gateway form state
  const [gwName, setGwName] = useState("");
  const [gwIdInput, setGwIdInput] = useState("");
  const [gwLat, setGwLat] = useState("");
  const [gwLng, setGwLng] = useState("");
  const [gwGpsBusy, setGwGpsBusy] = useState(false);
  const [gwBusy, setGwBusy] = useState(false);
  const [gwError, setGwError] = useState("");
  const [createdKey, setCreatedKey] = useState<{ id: string; key: string } | null>(null);

  const locations: LocationOption[] = registration.data?.locations || [];
  const gatewayIds: string[] = registration.data?.gateways || [];
  const dbGateways: GatewayItem[] = gatewaysRes.data?.gateways || [];
  const canManageAll = Boolean(gatewaysRes.data?.can_manage_all);

  const locationId =
    locations.length === 1
      ? locations[0].id
      : locations.find((l: LocationOption) => l.id === selectedLocation)?.id || locations[0]?.id || "";

  const gatewayId =
    gatewayIds.length === 1
      ? gatewayIds[0]
      : gatewayIds.includes(selectedGateway)
        ? selectedGateway
        : gatewayIds[0] || "";

  const canPublish = locations.find((l: LocationOption) => l.id === locationId)?.can_publish;

  const nearestGateway = useMemo(() => {
    const lat = Number(nodeLat);
    const lng = Number(nodeLng);
    if (nodeLat.trim() === "" || nodeLng.trim() === "" || !Number.isFinite(lat) || !Number.isFinite(lng)) {
      return null;
    }
    const candidates = dbGateways
      .filter(
        (g: GatewayItem) =>
          g.enabled &&
          typeof g.latitude === "number" &&
          typeof g.longitude === "number" &&
          Number.isFinite(g.latitude) &&
          Number.isFinite(g.longitude),
      )
      .map((g: GatewayItem) => ({
        gateway: g,
        distance: haversineMeters(lat, lng, g.latitude as number, g.longitude as number),
      }))
      .sort((a: { distance: number }, b: { distance: number }) => a.distance - b.distance);
    return candidates[0] || null;
  }, [dbGateways, nodeLat, nodeLng]);

  function fillGps(
    setLat: (v: string) => void,
    setLng: (v: string) => void,
    setBusy: (v: boolean) => void,
    setErr: (v: string) => void,
  ) {
    if (!navigator.geolocation) {
      setErr("Browser ini tidak mendukung GPS / Geolocation.");
      return;
    }
    setBusy(true);
    setErr("");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLat(pos.coords.latitude.toFixed(6));
        setLng(pos.coords.longitude.toFixed(6));
        setBusy(false);
      },
      (err) => {
        setErr(
          err.code === err.PERMISSION_DENIED
            ? "Izin lokasi ditolak. Aktifkan izin lokasi di browser atau isi koordinat secara manual."
            : "Tidak dapat mengambil koordinat GPS. Silakan isi manual.",
        );
        setBusy(false);
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }

  async function copyText(text: string, id: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? "" : prev)), 2000);
    } catch {
      setGwError("Gagal menyalin ke clipboard.");
    }
  }

  async function handleCreateLocation() {
    if (locBusy) return;
    const id = newLocId.trim();
    const name = newLocName.trim();
    if (!id || !name) {
      setLocError("Nama lokasi dan ID lokasi wajib diisi.");
      return;
    }
    setLocBusy(true);
    setLocError("");
    try {
      const res = await api.post<{ location: { id: string; name: string } }>("/v1/locations", {
        id,
        name,
      });
      setLocation(res.location.id);
      setCreatingLocation(false);
      setNewLocName("");
      setNewLocId("");
      setNotice(`Lokasi ${res.location.name} berhasil ditambahkan.`);
      registration.refresh();
    } catch (failure) {
      setLocError(failure instanceof Error ? failure.message : "Lokasi belum dapat ditambahkan.");
    } finally {
      setLocBusy(false);
    }
  }

  async function handleCreateNode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (nodeBusy || !locationId || !gatewayId) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    setNodeBusy(true);
    setNodeError("");
    setNotice("");
    try {
      const { node } = await api.post<{ node: SensorSettings }>("/v1/nodes", {
        id: String(data.get("id")).trim(),
        name: String(data.get("name")).trim(),
        latitude: Number(nodeLat),
        longitude: Number(nodeLng),
        location_id: locationId,
        gateway_id: gatewayId,
        public_read: canPublish === true && data.get("public_read") === "on",
      });
      form.reset();
      setNodeName("");
      setNodeIdInput("");
      setNodeLat("");
      setNodeLng("");
      setNotice(`${node.name} berhasil ditambahkan. Menunggu pembacaan dari gateway.`);
      registration.refresh();
      onCreated(node.id);
    } catch (failure) {
      setNodeError(failure instanceof Error ? failure.message : "Node belum dapat ditambahkan.");
    } finally {
      setNodeBusy(false);
    }
  }

  async function handleCreateGateway(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (gwBusy || !locationId) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    setGwBusy(true);
    setGwError("");
    setNotice("");
    setCreatedKey(null);
    try {
      const payload: Record<string, unknown> = {
        id: String(data.get("gw_id")).trim(),
        name: String(data.get("gw_name")).trim(),
        location_id: locationId,
      };
      if (gwLat.trim() !== "" && Number.isFinite(Number(gwLat))) payload.latitude = Number(gwLat);
      if (gwLng.trim() !== "" && Number.isFinite(Number(gwLng))) payload.longitude = Number(gwLng);

      const res = await api.post<{ gateway: { id: string }; secret_key: string }>("/v1/gateways", payload);
      form.reset();
      setGwName("");
      setGwIdInput("");
      setGwLat("");
      setGwLng("");
      setCreatedKey({ id: res.gateway.id, key: res.secret_key });
      setGateway(res.gateway.id);
      setNotice(`Gateway ${res.gateway.id} berhasil ditambahkan.`);
      registration.refresh();
      gatewaysRes.refresh();
    } catch (failure) {
      setGwError(failure instanceof Error ? failure.message : "Gateway belum dapat ditambahkan.");
    } finally {
      setGwBusy(false);
    }
  }

  return (
    <div className="node-registration">
      <div className="node-registration-actions" role="tablist" aria-label="Pengelolaan perangkat">
        <button
          role="tab"
          aria-selected={tab === "node"}
          className={tab === "node" ? "live-button" : "live-button secondary"}
          type="button"
          onClick={() => setTab("node")}
        >
          Node
        </button>
        <button
          role="tab"
          aria-selected={tab === "gateway"}
          className={tab === "gateway" ? "live-button" : "live-button secondary"}
          type="button"
          onClick={() => setTab("gateway")}
        >
          Gateway
        </button>
      </div>

      {notice && <p role="status">{notice}</p>}

      {tab === "node" && (
        <div role="tabpanel" aria-label="Section Node" className="node-registration-form">
          <form onSubmit={handleCreateNode} className="node-registration-subform">
            <div>
              <h3>Konfigurasi node</h3>
              <p>Daftarkan perangkat node pada lokasi dan gateway penerima.</p>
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
                    value={nodeName}
                    onChange={(e) => {
                      const val = e.target.value;
                      setNodeName(val);
                      if (!nodeIdInput || nodeIdInput === toSlug(nodeName)) {
                        setNodeIdInput(toSlug(val));
                      }
                    }}
                  />
              </label>
              <label>
                ID perangkat
                <input
                  name="id"
                  required
                  pattern="[a-zA-Z0-9_\-]{1,40}"
                  maxLength={40}
                  placeholder="Otomatis dari nama / sesuai firmware"
                  value={nodeIdInput}
                  onChange={(e) => setNodeIdInput(e.target.value)}
                />
              </label>
              </div>

              <div className="node-registration-coord-group">
                <div className="node-registration-coord-head">
                  <span>Koordinat GPS</span>
                  <button
                type="button"
                className="live-button secondary"
                disabled={nodeGpsBusy}
                onClick={() => fillGps(setNodeLat, setNodeLng, setNodeGpsBusy, setNodeError)}
              >
                {nodeGpsBusy && <Loader2 size={15} className="animate-spin" />}
                {nodeGpsBusy ? "Mengambil GPS…" : "Isi koordinat dari GPS"}
              </button>
                </div>
                <div className="node-registration-fields">
                  <label>
                Latitude
                <input
                  name="latitude"
                  type="number"
                  step="any"
                  min={-90}
                  max={90}
                  required
                  value={nodeLat}
                  onChange={(e) => setNodeLat(e.target.value)}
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
                  value={nodeLng}
                  onChange={(e) => setNodeLng(e.target.value)}
                  placeholder="112.79"
                />
              </label>
                </div>
                <div className="node-registration-coord-hint">{nearestGateway && (
                <span style={{ fontSize: "0.9rem" }}>
                  Gateway terdekat:{" "}
                  <strong>
                    {nearestGateway.gateway.name} ({nearestGateway.gateway.id})
                  </strong>{" "}
                  · {formatDistance(nearestGateway.distance)}
                </span>
              )}</div>
              </div>

            <fieldset className="node-registration-routing" disabled={nodeBusy}>
              <legend>Akses dan pengiriman data</legend>
              {registration.loading && !registration.data && <p role="status">Memuat lokasi dan gateway…</p>}
              {registration.data && (
                <div className="node-registration-choices">
                  <div className="node-registration-location-field">
                    <label className="node-registration-field-label">
                        Lokasi penugasan
                        <MonitoringSelect
                          label="Lokasi penugasan"
                          value={locationId}
                          disabled={nodeBusy}
                          options={locations.map((loc: LocationOption) => ({
                            value: loc.id,
                            label: `${loc.name} (${loc.id})`,
                          }))}
                          onValueChange={(val: string) => {
                            setCreatingLocation(false);
                            setLocation(val);
                          }}
                          footerAction={{
                            label: "+ Tambah lokasi baru",
                            onClick: () => {
                              setCreatingLocation(true);
                              setLocError("");
                            },
                          }}
                        />
                      </label>
                    {creatingLocation && (
                      <div className="node-registration-inline-loc">
                        <input
                          type="text"
                          placeholder="Nama lokasi (mis. Kampus ITS Sukolilo)"
                          value={newLocName}
                          onChange={(e) => {
                            const val = e.target.value;
                            setNewLocName(val);
                            if (!newLocId || newLocId === toSlug(newLocName)) {
                              setNewLocId(toSlug(val));
                            }
                          }}
                        />
                        <input
                          type="text"
                          placeholder="ID lokasi (otomatis, mis. kampus-its-sukolilo)"
                          value={newLocId}
                          onChange={(e) => setNewLocId(e.target.value)}
                        />
                        {locError && (
                          <p role="alert" style={{ color: "#dc2626", fontSize: "0.85rem" }}>
                            {locError}
                          </p>
                        )}
                        <div style={{ display: "flex", gap: "0.5rem" }}>
                          <button
                            type="button"
                            className="live-button"
                            disabled={locBusy}
                            onClick={handleCreateLocation}
                          >
                            {locBusy ? "Menyimpan…" : "Simpan lokasi"}
                          </button>
                          <button
                            type="button"
                            className="live-button secondary"
                            disabled={locBusy}
                            onClick={() => {
                              setCreatingLocation(false);
                              setLocError("");
                            }}
                          >
                            Batal
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="node-registration-location-field">
                      <label className="node-registration-field-label">
                        Gateway penerima
                        <MonitoringSelect
                          label="Gateway penerima"
                          value={gatewayId}
                          disabled={nodeBusy || !gatewayIds.length}
                          options={
                            gatewayIds.length
                              ? gatewayIds.map((id: string) => {
                                  const gw = dbGateways.find((g: GatewayItem) => g.id === id);
                                  const isNearest = nearestGateway?.gateway.id === id;
                                  return {
                                    value: id,
                                    label: `${gw ? `${gw.name} (${id})` : id}${
                                      isNearest ? ` · terdekat (${formatDistance(nearestGateway.distance)})` : ""
                                    }`,
                                  };
                                })
                              : [{ value: "", label: "Belum ada gateway" }]
                          }
                          onValueChange={(val: string) => setGateway(val)}
                        />
                      </label>
                    </div>
                </div>
              )}
            </fieldset>

            {canPublish && (
              <label key={locationId} className="node-registration-public">
                <input name="public_read" type="checkbox" /> Tampilkan lokasi dan pembacaan untuk publik
              </label>
            )}
            {nodeError && <p role="alert">{nodeError}</p>}
            <div className="node-registration-actions">
              <button
                type="submit"
                className="live-button"
                disabled={nodeBusy || !gatewayId || !locationId}
              >
                {nodeBusy && <Loader2 size={16} className="animate-spin" />}
                {nodeBusy ? "Menyimpan…" : "Simpan node"}
              </button>
            </div>
          </form>

          {registration.data?.nodes?.length ? (
            <NodeSettings
              nodes={registration.data.nodes}
              locations={locations}
              gatewayIds={gatewayIds}
              gateways={dbGateways}
              onSaved={onCreated}
            />
          ) : null}
        </div>
      )}

      {tab === "gateway" && (
        <div role="tabpanel" aria-label="Section Gateway" style={{ display: "grid", gap: "1rem" }}>
          {createdKey && (
            <div className="node-registration-form" role="status">
              <div>
                <h3>Secret key untuk {createdKey.id}</h3>
                <p>
                  Pasang key ini di Raspberry Pi gateway. Kamu bisa melihatnya lagi di daftar{" "}
                  <strong>Kelola gateway &amp; key</strong> di bawah.
                </p>
              </div>
              <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
                <code
                  style={{
                    padding: "0.5rem 0.75rem",
                    background: "rgba(0,0,0,0.06)",
                    borderRadius: "6px",
                    wordBreak: "break-all",
                    flex: 1,
                  }}
                >
                  {createdKey.key}
                </code>
                <button
                  type="button"
                  className="live-button secondary"
                  onClick={() => copyText(createdKey.key, "new")}
                >
                  {copiedId === "new" ? "Tersalin" : "Copy key"}
                </button>
              </div>
            </div>
          )}

          <div className="node-registration-form">
            <form onSubmit={handleCreateGateway} className="node-registration-subform">
            <div>
              <h3>Konfigurasi gateway</h3>
              <p>Daftarkan Raspberry Pi / receiver LoRa beserta lokasi dan koordinatnya.</p>
            </div>
            <div className="node-registration-fields">
              <label>
                Nama gateway
                <input
                    name="gw_name"
                    required
                    maxLength={100}
                    placeholder="Contoh: Gateway Lab ITS"
                    value={gwName}
                    onChange={(e) => {
                      const val = e.target.value;
                      setGwName(val);
                      if (!gwIdInput || gwIdInput === toSlug(gwName)) {
                        setGwIdInput(toSlug(val));
                      }
                    }}
                  />
              </label>
              <label>
                ID gateway
                <input
                  name="gw_id"
                  required
                  pattern="[a-zA-Z0-9_\-]{1,40}"
                  maxLength={40}
                  placeholder="Otomatis dari nama (mis. gateway-lab-its)"
                  value={gwIdInput}
                  onChange={(e) => setGwIdInput(e.target.value)}
                />
              </label>
              </div>

              <div className="node-registration-coord-group">
                <div className="node-registration-coord-head">
                  <span>Koordinat GPS</span>
                  <button
                type="button"
                className="live-button secondary"
                disabled={gwGpsBusy}
                onClick={() => fillGps(setGwLat, setGwLng, setGwGpsBusy, setGwError)}
              >
                {gwGpsBusy && <Loader2 size={15} className="animate-spin" />}
                {gwGpsBusy ? "Mengambil GPS…" : "Isi koordinat dari GPS"}
              </button>
                </div>
                <div className="node-registration-fields">
                  <label>
                Latitude
                <input
                  name="gw_latitude"
                  type="number"
                  step="any"
                  min={-90}
                  max={90}
                  value={gwLat}
                  onChange={(e) => setGwLat(e.target.value)}
                  placeholder="-7.28"
                />
              </label>
              <label>
                Longitude
                <input
                  name="gw_longitude"
                  type="number"
                  step="any"
                  min={-180}
                  max={180}
                  value={gwLng}
                  onChange={(e) => setGwLng(e.target.value)}
                  placeholder="112.79"
                />
              </label>
                </div>
              </div>

            <label className="node-registration-field-label">
                Lokasi gateway
                <MonitoringSelect
                  label="Lokasi gateway"
                  value={locationId}
                  disabled={gwBusy || !locations.length}
                  options={
                    locations.length
                      ? locations.map((loc: LocationOption) => ({
                          value: loc.id,
                          label: `${loc.name} (${loc.id})`,
                        }))
                      : [{ value: "", label: "Belum ada lokasi" }]
                  }
                  onValueChange={(val: string) => {
                    setCreatingLocation(false);
                    setLocation(val);
                  }}
                  footerAction={{
                    label: "+ Tambah lokasi baru",
                    onClick: () => {
                      setCreatingLocation(true);
                      setLocError("");
                    },
                  }}
                />
              </label>
              {creatingLocation && (
                <div className="node-registration-inline-loc">
                  <input
                    type="text"
                    placeholder="Nama lokasi (mis. Kampus ITS Sukolilo)"
                    value={newLocName}
                    onChange={(e) => {
                      const val = e.target.value;
                      setNewLocName(val);
                      if (!newLocId || newLocId === toSlug(newLocName)) {
                        setNewLocId(toSlug(val));
                      }
                    }}
                  />
                  <input
                    type="text"
                    placeholder="ID lokasi (otomatis, mis. kampus-its-sukolilo)"
                    value={newLocId}
                    onChange={(e) => setNewLocId(e.target.value)}
                  />
                  {locError && (
                    <p role="alert" style={{ color: "#dc2626", fontSize: "0.85rem" }}>
                      {locError}
                    </p>
                  )}
                  <div style={{ display: "flex", gap: "0.5rem" }}>
                    <button
                      type="button"
                      className="live-button"
                      disabled={locBusy}
                      onClick={handleCreateLocation}
                    >
                      {locBusy ? "Menyimpan…" : "Simpan lokasi"}
                    </button>
                    <button
                      type="button"
                      className="live-button secondary"
                      disabled={locBusy}
                      onClick={() => {
                        setCreatingLocation(false);
                        setLocError("");
                      }}
                    >
                      Batal
                    </button>
                  </div>
                </div>
              )}

            {gwError && <p role="alert">{gwError}</p>}
            <div className="node-registration-actions">
              <button type="submit" className="live-button" disabled={gwBusy || !locationId}>
                {gwBusy && <Loader2 size={16} className="animate-spin" />}
                {gwBusy ? "Menyimpan…" : "Simpan gateway"}
              </button>
            </div>
          </form>

            {dbGateways.length > 0 && (
              <GatewaySettings
                gateways={dbGateways}
                locations={locations}
                onSaved={() => {
                  gatewaysRes.refresh();
                }}
              />
            )}
          </div>

          {dbGateways.length > 0 && (
            <>
              <GatewayList
                gateways={dbGateways}
              locations={locations}
              canManageAll={canManageAll}
                onCopy={copyText}
                copiedId={copiedId}
              />
            </>
          )}
        </div>
      )}
    </div>
  );
}

function NodeSettings({
  nodes,
  locations,
  gatewayIds,
  gateways,
  onSaved,
}: {
  nodes: SensorSettings[];
  locations: LocationOption[];
  gatewayIds: string[];
  gateways: GatewayItem[];
  onSaved: (nodeId: string) => void;
}) {
  const [selected, setSelected] = useState("");
  const [overrides, setOverrides] = useState<Record<string, SensorSettings>>({});
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  const [selectedGwMap, setSelectedGwMap] = useState<Record<string, string>>({});
  const current = nodes.find((n: SensorSettings) => n.id === selected) ?? nodes[0];
  const node = overrides[current.id] ?? current;
  const activeGatewayId = selectedGwMap[node.id] ?? node.gateway_id ?? gatewayIds[0] ?? "";
  const canPublish = locations.some((l: LocationOption) => l.id === node.location_id && l.can_publish);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const { node: saved } = await api.patch<{ node: SensorSettings }>(
        "/v1/nodes/" + encodeURIComponent(node.id),
        {
          name: form.get("name"),
          latitude: Number(form.get("latitude")),
          longitude: Number(form.get("longitude")),
          ...(form.get("gateway_id") ? { gateway_id: String(form.get("gateway_id")) } : {}),
          ...(canPublish ? { public_read: form.has("public_read") } : {}),
        },
      );
      setOverrides((prev) => ({ ...prev, [saved.id]: saved }));
      setStatus("Pengaturan node tersimpan.");
      onSaved(node.id);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Pengaturan belum tersimpan.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="sprinkler-settings">
      <summary>Pengaturan node</summary>
      <div className="settings-form">
        <label>
          Perangkat
          <MonitoringSelect
            label="Perangkat"
            value={node.id}
            disabled={busy}
            options={nodes.map((n: SensorSettings) => ({ value: n.id, label: `${n.name} · ${n.id}` }))}
            onValueChange={(value: string) => {
              setSelected(value);
              setStatus("");
              setError("");
            }}
          />
        </label>
        <form key={node.id} className="settings-form" onSubmit={submit}>
          <fieldset disabled={busy}>
            <label>
              Nama node
              <input name="name" defaultValue={node.name} required maxLength={100} />
            </label>
            <label>
              Latitude
              <input name="latitude" type="number" step="any" min={-90} max={90} defaultValue={node.latitude} required />
            </label>
            <label>
              Longitude
              <input name="longitude" type="number" step="any" min={-180} max={180} defaultValue={node.longitude} required />
            </label>
            <label className="node-registration-field-label">
                Gateway penerima
                <input type="hidden" name="gateway_id" value={activeGatewayId} />
                <MonitoringSelect
                  label="Gateway penerima"
                  value={activeGatewayId}
                  disabled={busy || !gatewayIds.length}
                  options={
                    gatewayIds.length
                      ? gatewayIds.map((id: string) => {
                          const gw = gateways.find((g: GatewayItem) => g.id === id);
                          const hasCoords =
                            gw &&
                            typeof gw.latitude === "number" &&
                            typeof gw.longitude === "number" &&
                            Number.isFinite(gw.latitude) &&
                            Number.isFinite(gw.longitude);
                          const dist = hasCoords
                            ? haversineMeters(node.latitude, node.longitude, gw.latitude as number, gw.longitude as number)
                            : null;
                          return {
                            value: id,
                            label: `${gw ? `${gw.name} (${id})` : id}${dist !== null ? ` · ${formatDistance(dist)}` : ""}`,
                          };
                        })
                      : [{ value: "", label: "Belum ada gateway" }]
                  }
                  onValueChange={(val: string) =>
                    setSelectedGwMap((prev) => ({ ...prev, [node.id]: val }))
                  }
                />
              </label>
            {canPublish && (
              <label className="settings-check">
                <input type="checkbox" name="public_read" defaultChecked={node.public_read} /> Tampilkan node di peta publik
              </label>
            )}
          </fieldset>
          <button className="live-button" disabled={busy}>
            {busy ? "Menyimpan…" : "Simpan pengaturan node"}
          </button>
          {status && <p role="status">{status}</p>}
          {error && <p role="alert">{error}</p>}
        </form>
      </div>
    </details>
  );
}

function GatewayList({
  gateways,
  locations,
  canManageAll,
  onCopy,
  copiedId,
}: {
  gateways: GatewayItem[];
  locations: LocationOption[];
  canManageAll: boolean;
  onCopy: (text: string, id: string) => void;
  copiedId: string;
}) {
  const [secrets, setSecrets] = useState<Record<string, string>>({});
  const [loadingId, setLoadingId] = useState("");
  const [error, setError] = useState("");

  async function toggleSecret(id: string) {
    if (secrets[id]) {
      setSecrets((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      return;
    }
    setLoadingId(id);
    setError("");
    try {
      const res = await api.get<{ secret_key: string }>(`/v1/gateways/${encodeURIComponent(id)}/secret`);
      setSecrets((prev) => ({ ...prev, [id]: res.secret_key }));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Gagal memuat secret key.");
    } finally {
      setLoadingId("");
    }
  }

  const [gwSearch, setGwSearch] = useState("");
  const normalizedGwQuery = gwSearch.trim().toLowerCase();
  const filteredGateways = gateways.filter((gw: GatewayItem) => {
    if (!normalizedGwQuery) return true;
    const locName = locations.find((l: LocationOption) => l.id === gw.location_id)?.name || gw.location_id;
    return `${gw.name} ${gw.id} ${locName} ${gw.location_id}`.toLowerCase().includes(normalizedGwQuery);
  });
  const MAX_VISIBLE_GATEWAYS = 10;
  const visibleGateways = filteredGateways.slice(0, MAX_VISIBLE_GATEWAYS);

  return (
    <details className="insight-disclosure" open>
      <summary>
        <span>Kelola gateway &amp; key ({gateways.length})</span>
      </summary>
      <div className="settings-form">
        <div className="node-registration-fields">
          <label>
            Cari gateway
            <input
              type="search"
              placeholder="Cari nama, lokasi, atau ID gateway..."
              value={gwSearch}
              onChange={(e) => setGwSearch(e.target.value)}
            />
          </label>
        </div>
        {filteredGateways.length > MAX_VISIBLE_GATEWAYS && (
          <p className="sprinkler-readonly">
            Menampilkan {MAX_VISIBLE_GATEWAYS} dari {filteredGateways.length} gateway. Ketik nama, lokasi, atau ID di atas untuk menemukan gateway lainnya.
          </p>
        )}
        {filteredGateways.length === 0 && (
          <p className="sprinkler-readonly">Tidak ada gateway yang cocok dengan pencarian &ldquo;{gwSearch}&rdquo;.</p>
        )}
        {error && <p role="alert">{error}</p>}
        {visibleGateways.map((gw: GatewayItem) => {
          const canViewKey =
            canManageAll || locations.some((l: LocationOption) => l.id === gw.location_id && l.can_publish);
          const locName = locations.find((l: LocationOption) => l.id === gw.location_id)?.name || gw.location_id;
          const secret = secrets[gw.id];
          return (
            <div key={gw.id} className="node-registration-gw-row">
                <div className="node-registration-gw-main">
                  <div className="node-registration-gw-meta">
                    <strong>{gw.name}</strong> <span>({gw.id})</span>
                    <p>
                      Lokasi: {locName}
                      {typeof gw.latitude === "number" && typeof gw.longitude === "number"
                        ? ` · ${gw.latitude.toFixed(6)}, ${gw.longitude.toFixed(6)}`
                        : " · koordinat belum diisi"}
                    </p>
                  </div>
                  {canViewKey && (
                    <div className="node-registration-gw-actions">
                    <button
                      type="button"
                      className="live-button secondary"
                      disabled={loadingId === gw.id}
                      onClick={() => toggleSecret(gw.id)}
                    >
                      {loadingId === gw.id ? "Memuat…" : secret ? "Sembunyikan key" : "Tampilkan key"}
                    </button>
                    {secret && (
                      <button
                        type="button"
                        className="live-button secondary"
                        onClick={() => onCopy(secret, gw.id)}
                      >
                        {copiedId === gw.id ? "Tersalin" : "Copy key"}
                      </button>
                    )}
                  </div>
                )}
              </div>
              {secret && (
                <code
                  style={{
                    padding: "0.4rem 0.6rem",
                    background: "rgba(0,0,0,0.05)",
                    borderRadius: "6px",
                    wordBreak: "break-all",
                    fontSize: "0.85em",
                  }}
                >
                  {secret}
                </code>
              )}
            </div>
          );
        })}
      </div>
    </details>
  );
}


function GatewaySettings({
  gateways,
  locations,
  onSaved,
}: {
  gateways: GatewayItem[];
  locations: LocationOption[];
  onSaved: () => void;
}) {
  const [selectedId, setSelectedId] = useState(gateways[0]?.id || "");
  const active = gateways.find((g) => g.id === selectedId) || gateways[0];
  const [name, setName] = useState(active?.name || "");
  const [locId, setLocId] = useState(active?.location_id || "");
  const [lat, setLat] = useState(active?.latitude != null ? String(active.latitude) : "");
  const [lng, setLng] = useState(active?.longitude != null ? String(active.longitude) : "");
  const [busy, setBusy] = useState(false);
  const [gpsBusy, setGpsBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!active) return;
    setName(active.name || "");
    setLocId(active.location_id || "");
    setLat(active.latitude != null ? String(active.latitude) : "");
    setLng(active.longitude != null ? String(active.longitude) : "");
    setNotice("");
    setError("");
  }, [active?.id]);

  if (!active) return null;

  function fillCoords() {
    if (!navigator.geolocation) {
      setError("Browser tidak mendukung pembacaan GPS.");
      return;
    }
    setGpsBusy(true);
    setError("");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLat(pos.coords.latitude.toFixed(6));
        setLng(pos.coords.longitude.toFixed(6));
        setGpsBusy(false);
      },
      () => {
        setError("Gagal mengambil koordinat GPS. Pastikan izin lokasi diaktifkan.");
        setGpsBusy(false);
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }

  async function saveGateway(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setNotice("");
    setError("");
    try {
      await api.patch(`/v1/gateways/${encodeURIComponent(active.id)}`, {
        name: name.trim(),
        location_id: locId,
        latitude: lat.trim() === "" ? null : Number(lat),
        longitude: lng.trim() === "" ? null : Number(lng),
      });
      setNotice("Pengaturan gateway berhasil disimpan.");
      onSaved();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Gagal menyimpan pengaturan gateway.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="sprinkler-settings">
      <summary>Pengaturan gateway</summary>
      <form className="settings-form" onSubmit={saveGateway}>
        <label className="node-registration-field-label">
          Pilih gateway
          <MonitoringSelect
            label="Pilih gateway"
            value={active.id}
            disabled={busy}
            options={gateways.map((g) => ({
              value: g.id,
              label: `${g.name} · ${g.id}`,
            }))}
            onValueChange={(val: string) => setSelectedId(val)}
          />
        </label>

        <div className="node-registration-fields">
          <label>
            Nama gateway
            <input
              type="text"
              required
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label className="node-registration-field-label">
            Lokasi gateway
            <MonitoringSelect
              label="Lokasi gateway"
              value={locId}
              disabled={busy || !locations.length}
              options={locations.map((loc) => ({
                value: loc.id,
                label: `${loc.name} (${loc.id})`,
              }))}
              onValueChange={(val: string) => setLocId(val)}
            />
          </label>
        </div>

        <div className="node-registration-coord-group">
          <div className="node-registration-coord-head">
            <span>Koordinat GPS</span>
            <button
              type="button"
              className="live-button secondary"
              disabled={gpsBusy || busy}
              onClick={fillCoords}
            >
              {gpsBusy && <Loader2 size={15} className="animate-spin" />}
              {gpsBusy ? "Mengambil GPS…" : "Isi koordinat dari GPS"}
            </button>
          </div>
          <div className="node-registration-fields">
            <label>
              Latitude
              <input
                type="number"
                step="any"
                min={-90}
                max={90}
                value={lat}
                onChange={(e) => setLat(e.target.value)}
                placeholder="-7.28"
              />
            </label>
            <label>
              Longitude
              <input
                type="number"
                step="any"
                min={-180}
                max={180}
                value={lng}
                onChange={(e) => setLng(e.target.value)}
                placeholder="112.79"
              />
            </label>
          </div>
        </div>

        {error && <p role="alert" style={{ color: "#dc2626", fontSize: "0.85rem" }}>{error}</p>}
        {notice && <p role="status" style={{ color: "#17634b", fontSize: "0.85rem" }}>{notice}</p>}

        <div>
          <button type="submit" className="live-button" disabled={busy}>
            {busy && <Loader2 size={16} className="animate-spin" />}
            {busy ? "Menyimpan…" : "Simpan pengaturan gateway"}
          </button>
        </div>
      </form>
    </details>
  );
}
