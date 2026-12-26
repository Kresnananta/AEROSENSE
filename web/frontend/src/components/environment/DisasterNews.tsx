import { useState } from "react";
import {
  ArrowUpRight,
  ChevronDown,
  Flame,
  Waves,
  Activity,
  Mountain,
  HeartHandshake,
  RefreshCw,
} from "@/components/ui/aeroIcons";
import { useLiveData } from "@/hooks/useLiveData";
import { safeExternalUrl } from "@/lib/safeUrl";
import { BMKG_EARTHQUAKES_URL } from "@/lib/constants";
import { dateLabel } from "@/types/live.types";

interface DisasterItem {
  id: string;
  title: string;
  url: string;
  source: string;
  original_title: string;
  type: string;
  location: string;
  kind: string;
  published_at: string;
  stale: boolean;
  event_started_at?: string | null;
  map_url?: string | null;
  metrics: { value: number; unit: string; label: string }[];
}
interface DisasterResponse {
  status?: string;
  items: DisasterItem[];
}
const pilihanFilter = [
  { value: "Semua", label: "Semua" },
  { value: "Karhutla", label: "Kebakaran hutan & lahan" },
  { value: "Banjir", label: "Banjir" },
  { value: "gempa-longsor", label: "Gempa & longsor" },
];

function termasukGempaAtauLongsor(kabar: DisasterItem) {
  return kabar.type === "Gempa" || kabar.type === "Longsor";
}

type DisasterLockedFilter = "Karhutla" | "Banjir" | "gempa-longsor";

const LOCKED_HEADINGS: Record<DisasterLockedFilter, string> = {
  Karhutla: "Kabar seputar kebakaran hutan & lahan Indonesia",
  Banjir: "Kabar seputar banjir Indonesia",
  "gempa-longsor": "Kabar seputar gempa & longsor Indonesia",
};

export function DisasterNews({
  compact = false,
  lockedFilter,
}: {
  compact?: boolean;
  lockedFilter?: DisasterLockedFilter;
}) {
  const { data, error, loading, refresh } = useLiveData<DisasterResponse>(
    "/v1/disasters",
    300000,
    false,
  );
  const [jenisFilter, setJenisFilter] = useState("Semua");
  const [tampilkanSemua, setTampilkanSemua] = useState(false);
  const activeFilter = lockedFilter ?? jenisFilter;
  const headingText = lockedFilter ? LOCKED_HEADINGS[lockedFilter] : "Kabar seputar bencana Indonesia";
  const showBmkgLink = !lockedFilter || lockedFilter === "gempa-longsor";
  const kabarTerkait = (data?.items ?? []).filter((kabar) =>
    !termasukGempaAtauLongsor(kabar) || (kabar.kind === "news" && kabar.source === "ANTARA"),
  );
  const kabarTersaring = kabarTerkait.filter((kabar) =>
    activeFilter === "Semua" ||
    kabar.type === activeFilter ||
    (activeFilter === "gempa-longsor" && termasukGempaAtauLongsor(kabar)),
  );
  const kabarDitampilkan = kabarTersaring.slice(0, tampilkanSemua ? 24 : compact ? 2 : 3);
  return (
    <section className="disaster-section" id="kabar-bencana" aria-labelledby="disaster-heading">
      <header className="disaster-heading">
        <div>
          <h2 id="disaster-heading">{headingText}</h2>
          <p>7 hari terakhir · Sumber publik</p>
        </div>
        <button
          className="live-icon-button"
          aria-label="Perbarui kabar bencana"
          disabled={loading}
          onClick={refresh}
        >
          <RefreshCw size={17} className={loading ? "refreshing" : ""} />
        </button>
      </header>
      <div className="disaster-toolbar">
        {!lockedFilter && (
          <div className="disaster-filters" role="group" aria-label="Filter kabar bencana">
            {pilihanFilter.map(({ value, label }) => (
              <button
                type="button"
                key={value}
                aria-pressed={jenisFilter === value}
                onClick={() => {
                  setJenisFilter(value);
                  setTampilkanSemua(false);
                }}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        <div className="disaster-toolbar-meta">
          {data && data.status !== "unavailable" && (
            <span className="disaster-result-count" role="status">{kabarTersaring.length} kabar</span>
          )}
          {showBmkgLink && (
            <a className="insight-text-link" href={BMKG_EARTHQUAKES_URL} target="_blank" rel="noreferrer">
              Data gempa BMKG <ArrowUpRight size={15} aria-hidden="true" />
            </a>
          )}
        </div>
      </div>
      {loading && !data ? (
        <div className="aero-skeleton-panel" role="status" aria-label="Memuat kabar bencana terbaru">
          <div className="aero-skeleton aero-skeleton-title" />
          <div className="aero-skeleton-grid">
            <div className="aero-skeleton aero-skeleton-card" />
            <div className="aero-skeleton aero-skeleton-card" />
          </div>
        </div>
      ) : !data ? (
        <div className="disaster-empty">
          <p>Ringkasan kabar bencana resmi dari BMKG, BNPB, dan ANTARA akan tampil di sini.</p>
          <button type="button" className="live-button" onClick={refresh}>
            Muat ulang kabar
          </button>
        </div>
      ) : (
        <>
          {error && (
            <p className="disaster-notice" role="status">
              Pembaruan tertunda. Periksa waktu sumber.
            </p>
          )}
          {kabarDitampilkan.length ? (
            <div className={`disaster-grid ${compact ? "disaster-compact" : ""} ${tampilkanSemua ? "is-expanded" : "is-carousel"}`}>
              {kabarDitampilkan.map((kabar) => {
                const Icon =
                  kabar.type === "Karhutla"
                    ? Flame
                    : kabar.type === "Banjir"
                      ? Waves
                      : kabar.type === "Longsor"
                        ? Mountain
                        : Activity;
                const metrik = kabar.metrics[0];
                return (
                  <article
                    key={kabar.id}
                    className={`disaster-card ${kabar.type === "Karhutla" ? "disaster-fire" : ""}`}
                  >
                    <div className="disaster-card-top">
                      <span>
                        <Icon size={16} aria-hidden="true" />
                        {pilihanFilter.find(({ value }) => value === kabar.type)?.label ?? kabar.type}
                      </span>
                      <small>{kabar.location}</small>
                    </div>
                    <h3>
                      {(() => {
                        const articleUrl = safeExternalUrl(kabar.url);
                        return articleUrl ? (
                          <a
                            href={articleUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={kabar.original_title}
                          >
                            {kabar.title}
                            <ArrowUpRight size={17} />
                          </a>
                        ) : (
                          <span title={kabar.original_title}>{kabar.title}</span>
                        );
                      })()}
                    </h3>
                    {(() => {
                      const mapUrl = safeExternalUrl(kabar.map_url);
                      return mapUrl && kabar.kind === "monitoring" ? (
                        <figure className="disaster-map" key={mapUrl}>
                          <a href={mapUrl} target="_blank" rel="noopener noreferrer">
                            <img
                              src={mapUrl}
                              alt={"Buka peta pantauan " + kabar.type.toLowerCase() + " GDACS"}
                              loading="lazy"
                              decoding="async"
                              referrerPolicy="no-referrer"
                              onError={(event) => event.currentTarget.closest("figure")?.setAttribute("hidden", "")}
                            />
                          </a>
                          <figcaption>
                            © Uni Eropa · EC-JRC/GDACS ·{" "}
                            <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>
                          </figcaption>
                        </figure>
                      ) : null;
                    })()}
                    {kabar.event_started_at && (
                      <small className="disaster-note disaster-event-date">
                        Mulai dipantau{" "}
                        {new Date(kabar.event_started_at).toLocaleDateString("id-ID", {
                          timeZone: "Asia/Jakarta",
                          day: "numeric",
                          month: "short",
                          year: "numeric",
                        })}
                      </small>
                    )}
                    {metrik && (
                      <div className="disaster-metric">
                        <strong>
                          {metrik.value.toLocaleString("id-ID", { maximumFractionDigits: 1 })}
                          <small>{metrik.unit}</small>
                        </strong>
                        <span>{metrik.label}</span>
                      </div>
                    )}
                    <footer>
                      {(() => {
                        const articleUrl = safeExternalUrl(kabar.url);
                        const label = kabar.source === "ANTARA" ? "Lihat di ANTARA" : kabar.source;
                        return articleUrl ? (
                          <a href={articleUrl} target="_blank" rel="noopener noreferrer">
                            {label}
                            <ArrowUpRight size={12} />
                          </a>
                        ) : (
                          <span>{label}</span>
                        );
                      })()}
                      <time dateTime={kabar.published_at}>{dateLabel(kabar.published_at)}</time>
                    </footer>
                    {(kabar.kind === "monitoring" || kabar.stale) && (
                      <small className="disaster-note">
                        {kabar.stale ? "Pembaruan sumber tertunda. " : ""}
                        {kabar.kind === "monitoring"
                          ? "Pantauan model, belum konfirmasi lapangan."
                          : ""}
                      </small>
                    )}
                  </article>
                );
              })}
            </div>
          ) : (
            <p className="disaster-empty">
              {data.status === "unavailable"
                ? "Sumber berita belum berhasil diperbarui. Coba lagi nanti."
                : activeFilter === "Semua"
                  ? "Belum ada kabar dari sumber yang dipantau."
                  : activeFilter === "gempa-longsor"
                    ? "Belum ada kabar gempa atau longsor dalam 7 hari terakhir."
                    : `Belum ada kabar ${pilihanFilter.find(({ value }) => value === activeFilter)?.label.toLowerCase()} dalam 7 hari terakhir.`}
            </p>
          )}
          {kabarTersaring.length > (compact ? 2 : 3) && (
            <button
              type="button"
              className="disaster-more"
              aria-expanded={tampilkanSemua}
              onClick={() => setTampilkanSemua((v) => !v)}
            >
              <span>
                {tampilkanSemua
                  ? "Ringkas kabar"
                  : `Lihat semua (${kabarTersaring.length} kabar)`}
              </span>
              <ChevronDown
                size={16}
                style={{
                  transform: tampilkanSemua ? "rotate(180deg)" : undefined,
                  transition: "transform 200ms cubic-bezier(0.23, 1, 0.32, 1)",
                }}
              />
            </button>
          )}
        </>
      )}
      <div className="disaster-help">
        <HeartHandshake size={21} aria-hidden="true" />
        <strong>Ingin membantu?</strong>
        <a
          href="https://donasi.pmi.or.id/donation/monetary/donate-now"
          target="_blank"
          rel="noreferrer"
        >
          Bantu lewat PMI <ArrowUpRight size={14} aria-hidden="true" />
        </a>
      </div>
    </section>
  );
}
