import { ChevronDown } from "@/components/ui/aeroIcons";
import { NearbyAlerts } from "@/components/live/NearbyAlerts";
import { NodeAlertsLog } from "@/components/live/NodeAlertsLog";
import { WhatsAppSettings } from "@/components/live/WhatsAppSettings";
import { useAuth } from "@/hooks/useAuth";
import { WhatsAppEntry } from "@/components/live/WhatsAppEntry";

export function AlertsPage() {
  const { user } = useAuth();
  return (
    <div className="app-section-stack">
      <NearbyAlerts />
      {user && <NodeAlertsLog />}
      <section className="wa-alert-entry shadow-sm" aria-labelledby="alert-whatsapp-title">
        <div className="wa-alert-header d-flex flex-wrap align-items-center justify-content-between gap-3">
          <div>
            <h2 id="alert-whatsapp-title" className="mb-1">Peringatan lewat WhatsApp</h2>
            <p className="mb-0">Terima peringatan sensor atau tanya AERO-BOT.</p>
          </div>
          <WhatsAppEntry />
        </div>
        {user && (
          <details className="insight-disclosure wa-subscription">
            <summary>
              <span>Atur langganan WhatsApp</span>
              <ChevronDown size={16} aria-hidden="true" />
            </summary>
            <WhatsAppSettings embedded />
          </details>
        )}
      </section>
    </div>
  );
}
